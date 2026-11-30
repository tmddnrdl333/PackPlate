"""Queries for shared group sessions (Project 3, M1)."""

from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from db.models import GroupMember, GroupSession


def add_session(
    db: Session, code: str, created_at: datetime, expires_at: datetime
) -> GroupSession:
    """Store a new session. Raises IntegrityError if the code is already used."""
    session = GroupSession(code=code, created_at=created_at, expires_at=expires_at)
    db.add(session)
    db.commit()
    return session


def delete_expired(db: Session, at: datetime) -> int:
    """Delete sessions expired at `at` (expires_at <= at) and commit.

    Their members go too, through ON DELETE CASCADE. Returns how many sessions.
    """
    result = db.execute(
        delete(GroupSession)
        .where(GroupSession.expires_at <= at)
        .execution_options(synchronize_session=False)
    )
    db.commit()
    return result.rowcount


def get_session(db: Session, code: str, lock: bool = False) -> GroupSession | None:
    """The session with `code`, expired or not.

    lock=True holds the row until the transaction ends (SELECT ... FOR UPDATE),
    so two people joining at once are checked against the cap one at a time.
    """
    query = select(GroupSession).where(GroupSession.code == code)
    if lock:
        query = query.with_for_update()
    return db.scalars(query).one_or_none()


def member_with_token(db: Session, code: str, token_hash: str) -> GroupMember | None:
    """The member of session `code` whose token hashes to `token_hash`, if any.

    Uses the unique token_hash index, so it finds nothing without a real token.
    """
    query = select(GroupMember).where(
        GroupMember.token_hash == token_hash, GroupMember.session_code == code
    )
    return db.scalars(query).one_or_none()


def add_member(
    db: Session,
    session: GroupSession,
    nickname: str,
    restrictions: dict,
    token_hash: str,
) -> GroupMember:
    """Store a member and commit, which also releases the session lock."""
    member = GroupMember(
        session_code=session.code,
        nickname=nickname,
        restrictions=restrictions,
        token_hash=token_hash,
    )
    db.add(member)
    db.commit()
    return member


def set_restrictions(db: Session, member: GroupMember, restrictions: dict) -> None:
    """Replace a member's restrictions and commit."""
    member.restrictions = restrictions
    db.commit()
