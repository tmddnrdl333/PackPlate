"""Expired group sessions are deleted when a new one is created (Project 3, M1)."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select

from app.api import group_sessions as api
from app.repositories import group_sessions as sessions_repo
from db.models import GroupMember, GroupSession

NOW = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)


def _session(db, code, expires_in: timedelta, members=0):
    created = NOW + expires_in - timedelta(hours=24)
    db.add(GroupSession(code=code, created_at=created, expires_at=NOW + expires_in))
    for i in range(members):
        db.add(
            GroupMember(
                session_code=code,
                nickname=f"Person {i}",
                restrictions={},
                token_hash=f"{code}-{i}".ljust(64, "0"),
            )
        )
    db.commit()


def _codes(db) -> set[str]:
    db.expire_all()
    return set(db.scalars(select(GroupSession.code)))


def _member_codes(db) -> list[str]:
    return sorted(db.scalars(select(GroupMember.session_code)))


def test_creating_deletes_expired_groups_and_their_members(client, db, monkeypatch):
    _session(db, "OLDAAA", timedelta(hours=-3), members=2)
    _session(db, "OLDBBB", timedelta(seconds=-1), members=1)
    _session(db, "LIVEAA", timedelta(hours=5), members=2)
    monkeypatch.setattr(api, "_now", lambda: NOW)

    new = client.post("/group-sessions").json()["code"]

    assert _codes(db) == {"LIVEAA", new}
    assert _member_codes(db) == ["LIVEAA", "LIVEAA"]  # members cascade away


def test_the_boundary_matches_expiry(client, db, monkeypatch):
    """A group is expired from the moment expires_at is reached, as on lookup."""
    _session(db, "EXACT2", timedelta(0))
    _session(db, "LATER2", timedelta(seconds=1))
    monkeypatch.setattr(api, "_now", lambda: NOW)

    client.post("/group-sessions")

    codes = _codes(db)
    assert "EXACT2" not in codes
    assert "LATER2" in codes


def test_nothing_to_delete(client, db, monkeypatch):
    _session(db, "LIVEAA", timedelta(hours=1), members=1)
    monkeypatch.setattr(api, "_now", lambda: NOW)
    new = client.post("/group-sessions").json()["code"]
    assert _codes(db) == {"LIVEAA", new}
    assert _member_codes(db) == ["LIVEAA"]


def test_a_rate_limited_create_deletes_nothing(client, db, monkeypatch):
    api.reset_throttles(create_seconds=60, miss_seconds=0)
    client.post("/group-sessions")  # uses up this client's create
    _session(db, "OLDAAA", timedelta(hours=-1), members=1)
    response = client.post("/group-sessions")
    assert response.status_code == 429
    assert "OLDAAA" in _codes(db)


def test_delete_expired_reports_how_many(db):
    _session(db, "OLDAAA", timedelta(hours=-1), members=3)
    _session(db, "OLDBBB", timedelta(hours=-2))
    _session(db, "LIVEAA", timedelta(hours=1))
    assert sessions_repo.delete_expired(db, NOW) == 2
    assert sessions_repo.delete_expired(db, NOW) == 0
    assert _codes(db) == {"LIVEAA"}
    assert db.scalar(select(func.count()).select_from(GroupMember)) == 0
