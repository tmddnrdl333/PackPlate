"""Routes for shared group sessions (Project 3, M1).

One person creates a session and shares its code; everyone joins on their own
phone with a nickname and their own restrictions. There are no accounts: joining
returns a member token, and only that token can change that member's
restrictions. A session past its expires_at answers 404, like an unknown code.

Rate limits, per client address, in memory like the crowd-report throttle:
creating a group, and lookups that answer 404 (so codes can't be guessed
quickly). Real codes are never limited, and neither is joining, since students
on campus Wi-Fi may share one address. Over a limit: 429 with Retry-After.

The "where can everyone eat" results are PackPlate's own group filter: GET calls
api/filters.py filter_group with every member's profile, unchanged.
"""

import math
import os
import time
from datetime import UTC, datetime
from typing import NoReturn

from fastapi import APIRouter, Depends, HTTPException, Request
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

CREATE_COOLDOWN_SECONDS = float(os.getenv("GROUP_CREATE_COOLDOWN_SECONDS", "5"))
MISS_COOLDOWN_SECONDS = float(os.getenv("GROUP_LOOKUP_MISS_COOLDOWN_SECONDS", "2"))
_limits: dict[str, Throttle] = {}


def reset_throttles(
    create_seconds: float = CREATE_COOLDOWN_SECONDS,
    miss_seconds: float = MISS_COOLDOWN_SECONDS,
    clock=time.monotonic,
) -> None:
    """Start the rate limits afresh (0 seconds turns one off). Tests use this."""
    _limits["create"] = Throttle(create_seconds, clock)
    _limits["miss"] = Throttle(miss_seconds, clock)


reset_throttles()


def _now() -> datetime:
    return datetime.now(UTC)


def _fail(
    db: Session, status: int, detail: str, headers: dict | None = None
) -> NoReturn:
    db.rollback()  # ends the transaction, releasing any row lock
    raise HTTPException(status_code=status, detail=detail, headers=headers)


def _limit(db: Session, kind: str, http: Request):
    """429 if this client used `kind` ("create" or "miss") too recently."""
    client = http.client.host if http.client else None
    retry_after = _limits[kind].hit(client)
    if retry_after:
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


def _live_session(
    db: Session, code: str, http: Request, lock: bool = False
) -> GroupSession:
    session = sessions_repo.get_session(db, service.normalize_code(code), lock=lock)
    if session is None or service.is_expired(session.expires_at, _now()):
        _limit(db, "miss", http)  # 429 instead of 404 when guessing too fast
        _fail(db, 404, NOT_FOUND)
    return session


@router.post("", response_model=SessionCreated, status_code=201)
def create_session(http: Request, db: Session = Depends(get_db)):
    """Start a group. Returns its code; the group expires 24 hours from now.

    One group per client every GROUP_CREATE_COOLDOWN_SECONDS (429 otherwise).
    Expired groups, and their members, are deleted first: there is no
    separate cleanup job.
    """
    _limit(db, "create", http)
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

    404 if the group is unknown or expired (429 if this client has had a 404
    too recently); 409 if it is full or the nickname is taken
    (case-insensitive). The token in the response is the only way to change
    these restrictions later, and is never shown again.
    """
    session = _live_session(db, code, http, lock=True)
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
    """
    session = _live_session(db, code, http)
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
    code: str, http: Request, at: datetime | None = None, db: Session = Depends(get_db)
):
    """A group, its members in join order, and where everyone can eat.

    `results` is exactly what POST /filters/group returns for the members'
    profiles (nickname as the name), checked at `at` (default now). It is
    empty until someone joins. `at` never changes whether the group has
    expired. 404 if unknown or expired (429 if this client has had a 404 too
    recently). Never includes tokens or token hashes.
    """
    session = _live_session(db, code, http)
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
