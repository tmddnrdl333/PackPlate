"""Routes for shared group sessions (Project 3, M1).

One person creates a session and shares its code; everyone joins on their own
phone with a nickname and their own restrictions. There are no accounts: joining
returns a member token, and only that token can change that member's
restrictions. A session past its expires_at answers 404, like an unknown code.

Rate limits, per client address, in memory like the crowd-report throttle:
one new group per GROUP_CREATE_COOLDOWN_SECONDS, and a budget of lookups that
answer 404 (GROUP_LOOKUP_MISS_BUDGET per GROUP_LOOKUP_MISS_WINDOW_SECONDS), so
codes can't be guessed quickly. A few typos on shared campus Wi-Fi fit in the
budget. Once it is used up, every lookup from that address (GET, join,
update) answers 429 before the database is asked, for real and made-up codes
alike, so a 429 says nothing about a code. Members are exempt: a request that
carries a valid member token for that group (the X-Group-Member-Token header
on GET, the body's token on update) is never limited, so polling keeps
working. Over a limit: 429 with Retry-After.

The "where can everyone eat" results are PackPlate's own group filter: GET calls
api/filters.py filter_group with every member's profile, unchanged.
"""

import math
import time
from datetime import UTC, datetime
from typing import NoReturn

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.filters import filter_group
from app.deps import get_db
from app.repositories import group_sessions as sessions_repo
from app.schemas.filters import FilterRequest
from app.schemas.group_sessions import (
    GroupSessionView,
    JoinRequest,
    MemberJoined,
    SessionCreated,
    SessionMember,
    UpdateRestrictionsRequest,
)
from app.services import group_sessions as service
from app.services.crowd import Throttle
from db.models import GroupMember, GroupSession

router = APIRouter(prefix="/group-sessions", tags=["group sessions"])

CODE_ATTEMPTS = 5  # 31^6 codes: a clash is rare, several in a row is a fault
NOT_FOUND = "This group doesn't exist or has expired."
FULL = f"This group is full ({service.MAX_MEMBERS} people)."
NICKNAME_TAKEN = "That nickname is taken."
NO_SUCH_MEMBER = "That person isn't in this group."
NOT_YOUR_MEMBER = "You can only change your own restrictions."
# The unique index behind NICKNAME_TAKEN (db/models.py GroupMember).
NICKNAME_CONSTRAINT = "uq_group_members_session_nickname"

# Bad values (not a number, inf, nan, negative) fall back to these defaults.
CREATE_COOLDOWN_SECONDS = service.seconds_from_env("GROUP_CREATE_COOLDOWN_SECONDS", 5)
MISS_BUDGET = service.count_from_env("GROUP_LOOKUP_MISS_BUDGET", 5)
MISS_WINDOW_SECONDS = service.seconds_from_env("GROUP_LOOKUP_MISS_WINDOW_SECONDS", 60)
MEMBER_TOKEN_HEADER = "X-Group-Member-Token"
_create_limit: list[Throttle] = []
_miss_budget: list[service.MissBudget] = []


def reset_throttles(
    create_seconds: float = CREATE_COOLDOWN_SECONDS,
    miss_seconds: float = MISS_WINDOW_SECONDS,
    clock=time.monotonic,
    miss_budget: int = MISS_BUDGET,
) -> None:
    """Start the rate limits afresh. Tests use this.

    `miss_seconds` is the length of the miss window. 0 seconds turns a limit off.
    """
    _create_limit[:] = [Throttle(create_seconds, clock)]
    _miss_budget[:] = [service.MissBudget(miss_budget, miss_seconds, clock)]


reset_throttles()


def _now() -> datetime:
    return datetime.now(UTC)


def _fail(
    db: Session, status: int, detail: str, headers: dict | None = None
) -> NoReturn:
    db.rollback()  # ends the transaction, releasing any row lock
    raise HTTPException(status_code=status, detail=detail, headers=headers)


def _client(http: Request) -> str | None:
    return http.client.host if http.client else None


def _too_many(db: Session, retry_after: float) -> NoReturn:
    seconds = math.ceil(retry_after)
    _fail(
        db,
        429,
        f"Too many attempts. Try again in {seconds} "
        f"second{'' if seconds == 1 else 's'}.",
        {"Retry-After": str(seconds)},
    )


def _violated(error: IntegrityError) -> str | None:
    """The name of the constraint behind an IntegrityError, if the driver says."""
    diag = getattr(error.orig, "diag", None)
    return getattr(diag, "constraint_name", None)


def _is_member(db: Session, code: str, token: str | None) -> bool:
    """Whether `token` belongs to a member of the live group `code`."""
    if not token:
        return False
    member = sessions_repo.member_with_token(db, code, service.hash_token(token))
    return member is not None and not service.is_expired(
        member.session.expires_at, _now()
    )


def _live_session(
    db: Session,
    code: str,
    http: Request,
    token: str | None = None,
    lock: bool = False,
) -> GroupSession:
    """The live group `code`, or 404; 429 first if this address is blocked.

    The miss budget is checked before the group is looked up, so a blocked
    address gets 429 for real and made-up codes alike. A valid member token
    for this group skips the budget.
    """
    code = service.normalize_code(code)
    client = _client(http)
    if not _is_member(db, code, token):
        retry_after = _miss_budget[0].blocked(client)
        if retry_after:
            _too_many(db, retry_after)
    session = sessions_repo.get_session(db, code, lock=lock)
    if session is None or service.is_expired(session.expires_at, _now()):
        _miss_budget[0].miss(client)
        _fail(db, 404, NOT_FOUND)
    return session


@router.post("", response_model=SessionCreated, status_code=201)
def create_session(http: Request, db: Session = Depends(get_db)):
    """Start a group. Returns its code; the group expires 24 hours from now.

    One group per client every GROUP_CREATE_COOLDOWN_SECONDS (429 otherwise).
    Expired groups, and their members, are deleted first: there is no
    separate cleanup job.
    """
    retry_after = _create_limit[0].hit(_client(http))
    if retry_after:
        _too_many(db, retry_after)
    now = _now()
    sessions_repo.delete_expired(db, now)
    for _ in range(CODE_ATTEMPTS):
        try:
            session = sessions_repo.add_session(
                db, service.new_code(), now, service.expires_at(now)
            )
        except IntegrityError:
            db.rollback()  # that code is taken; draw another
            continue
        return {"code": session.code, "expires_at": session.expires_at}
    _fail(db, 503, "Couldn't create a group right now. Try again.")


@router.post("/{code}/members", response_model=MemberJoined, status_code=201)
def join_session(
    code: str, request: JoinRequest, http: Request, db: Session = Depends(get_db)
):
    """Join a group with a nickname and your restrictions.

    404 if the group is unknown or expired (429 once this client has used up
    its budget of 404s); 409 if it is full or the nickname is taken
    (case-insensitive). The token in the response is the only way to change
    these restrictions later, and is never shown again.
    """
    session = _live_session(db, code, http, lock=True)  # never exempt
    if len(session.members) >= service.MAX_MEMBERS:
        _fail(db, 409, FULL)
    wanted = request.nickname.casefold()
    if any(m.nickname.casefold() == wanted for m in session.members):
        _fail(db, 409, NICKNAME_TAKEN)
    token = service.new_token()
    try:
        member = sessions_repo.add_member(
            db,
            session,
            request.nickname,
            service.to_restrictions(request.restrictions),
            service.hash_token(token),
        )
    except IntegrityError as error:
        if _violated(error) == NICKNAME_CONSTRAINT:
            _fail(db, 409, NICKNAME_TAKEN)
        db.rollback()
        raise  # anything else is a real fault (500), not a taken nickname
    return {"id": member.id, "nickname": member.nickname, "token": token}


def _member_view(member: GroupMember) -> dict:
    # Rebuilt through their Profile, so stored restrictions are checked on the way out.
    profile = service.member_profile(member.nickname, member.restrictions)
    return {
        "id": member.id,
        "nickname": member.nickname,
        "restrictions": service.to_restrictions(profile),
    }


@router.post("/{code}/members/{member_id}/restrictions", response_model=SessionMember)
def update_restrictions(
    code: str,
    member_id: int,
    request: UpdateRestrictionsRequest,
    http: Request,
    db: Session = Depends(get_db),
):
    """Replace your restrictions. Needs the token you got when you joined.

    404 if the group is unknown or expired, or the member isn't in it; 403 if
    the token isn't that member's. Nothing changes unless the token matches.
    A token of this group skips the 404 budget (429 otherwise once it is used).
    """
    session = _live_session(db, code, http, token=request.token)
    member = next((m for m in session.members if m.id == member_id), None)
    if member is None:
        _fail(db, 404, NO_SUCH_MEMBER)
    if not service.token_matches(request.token, member.token_hash):
        _fail(db, 403, NOT_YOUR_MEMBER)
    sessions_repo.set_restrictions(
        db, member, service.to_restrictions(request.restrictions)
    )
    return _member_view(member)


@router.get("/{code}", response_model=GroupSessionView)
def get_session(
    code: str,
    http: Request,
    at: datetime | None = None,
    member_token: str | None = Header(None, alias=MEMBER_TOKEN_HEADER),
    db: Session = Depends(get_db),
):
    """A group, its members in join order, and where everyone can eat.

    `results` is exactly what POST /filters/group returns for the members'
    profiles (nickname as the name), checked at `at` (default now). It is
    empty until someone joins. `at` never changes whether the group has
    expired. 404 if unknown or expired (429 once this client has used up its
    budget of 404s, unless X-Group-Member-Token is a member's token for this
    group, as on members' polls). Never includes tokens or token hashes.
    """
    session = _live_session(db, code, http, token=member_token)
    profiles = [
        service.member_profile(m.nickname, m.restrictions) for m in session.members
    ]
    results = (
        filter_group(FilterRequest(profiles=profiles), at=at, db=db) if profiles else []
    )
    return {
        "code": session.code,
        "created_at": session.created_at,
        "expires_at": session.expires_at,
        "max_members": service.MAX_MEMBERS,
        "members": [_member_view(m) for m in session.members],
        "results": results,
    }
