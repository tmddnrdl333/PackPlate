"""Group session tables (Project 3, M1) against the test database."""

import hashlib
from datetime import UTC, datetime, timedelta

import pytest
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from db.models import Base, GroupMember, GroupSession

NOW = datetime(2026, 11, 28, 12, 0, tzinfo=UTC)
GROUP_TABLES = {"group_sessions", "group_members"}


def _session(db, code="ABC234", hours=24):
    session = GroupSession(
        code=code, created_at=NOW, expires_at=NOW + timedelta(hours=hours)
    )
    db.add(session)
    db.commit()
    return session


def _member(db, code="ABC234", nickname="Sam", token="token-1", **restrictions):
    member = GroupMember(
        session_code=code,
        nickname=nickname,
        restrictions=restrictions,
        token_hash=hashlib.sha256(token.encode()).hexdigest(),
    )
    db.add(member)
    db.commit()
    return member


def test_migration_matches_the_models(db):
    """The hand-written 0006 migration builds exactly what db/models.py declares."""
    context = MigrationContext.configure(db.connection(), opts={"compare_type": True})
    diffs = [
        diff
        for diff in compare_metadata(context, Base.metadata)
        if any(table in repr(diff) for table in GROUP_TABLES)
    ]
    assert diffs == []


def test_tables_are_emptied_between_tests():
    """conftest truncates every table in Base.metadata, so these must be in it."""
    assert GROUP_TABLES <= {t.name for t in Base.metadata.sorted_tables}


def test_member_round_trips_restrictions(db):
    _session(db)
    _member(db, avoid=["nuts"], diets=["vegan"], min_protein_g=30, max_calories=None)
    db.expire_all()

    [member] = db.get(GroupSession, "ABC234").members
    assert member.nickname == "Sam"
    assert member.restrictions == {
        "avoid": ["nuts"],
        "diets": ["vegan"],
        "min_protein_g": 30,
        "max_calories": None,
    }
    assert len(member.token_hash) == 64


def test_created_at_defaults_to_now(db):
    db.add(GroupSession(code="XYZ789", expires_at=datetime.now(UTC) + timedelta(1)))
    db.commit()
    assert db.get(GroupSession, "XYZ789").created_at is not None


def test_members_listed_in_join_order(db):
    _session(db)
    for i, name in enumerate(["Sam", "Alex", "Jo"]):
        _member(db, nickname=name, token=f"t{i}")
    db.expire_all()
    assert [m.nickname for m in db.get(GroupSession, "ABC234").members] == [
        "Sam",
        "Alex",
        "Jo",
    ]


def test_deleting_a_session_deletes_its_members(db):
    _session(db)
    _member(db)
    db.delete(db.get(GroupSession, "ABC234"))
    db.commit()
    assert db.scalar(select(func.count()).select_from(GroupMember)) == 0


def test_deleting_a_session_in_sql_cascades_too(db):
    """ON DELETE CASCADE in the database, not just in the ORM."""
    _session(db)
    _member(db)
    db.execute(GroupSession.__table__.delete())
    db.commit()
    assert db.scalar(select(func.count()).select_from(GroupMember)) == 0


def test_nickname_is_unique_within_a_session(db):
    _session(db)
    _member(db, nickname="Sam", token="a")
    with pytest.raises(IntegrityError, match="uq_group_members_session_nickname"):
        _member(db, nickname="Sam", token="b")


def test_same_nickname_allowed_in_another_session(db):
    _session(db, "ABC234")
    _session(db, "DEF567")
    _member(db, "ABC234", nickname="Sam", token="a")
    _member(db, "DEF567", nickname="Sam", token="b")
    assert db.scalar(select(func.count()).select_from(GroupMember)) == 2


def test_token_hash_is_unique(db):
    _session(db, "ABC234")
    _session(db, "DEF567")
    _member(db, "ABC234", nickname="Sam", token="same")
    with pytest.raises(IntegrityError, match="uq_group_members_token_hash"):
        _member(db, "DEF567", nickname="Alex", token="same")


def test_member_needs_an_existing_session(db):
    with pytest.raises(IntegrityError):
        _member(db, code="NOPE22")


@pytest.mark.parametrize("hours", [0, -1])
def test_expiry_must_be_after_creation(db, hours):
    with pytest.raises(IntegrityError, match="ck_group_sessions_expiry"):
        _session(db, hours=hours)
