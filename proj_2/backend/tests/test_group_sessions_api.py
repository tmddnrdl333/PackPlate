"""Group session routes (Project 3, M1) against the test database."""

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.api import group_sessions as api
from app.deps import get_db
from app.main import app
from app.services import group_sessions as service
from db.models import GroupMember, GroupSession
from db.session import make_session_factory


def _create(client) -> str:
    response = client.post("/group-sessions")
    assert response.status_code == 201
    return response.json()["code"]


def _join(client, code, nickname="Sam", **restrictions):
    return client.post(
        f"/group-sessions/{code}/members",
        json={"nickname": nickname, "restrictions": restrictions},
    )


def _member_count(db) -> int:
    return db.scalar(select(func.count()).select_from(GroupMember))


# Create


def test_create_returns_a_code_that_expires_in_24_hours(client):
    before = datetime.now(UTC)
    response = client.post("/group-sessions")
    after = datetime.now(UTC)

    assert response.status_code == 201
    body = response.json()
    assert len(body["code"]) == service.CODE_LENGTH
    assert set(body["code"]) <= set(service.CODE_ALPHABET)
    expires = datetime.fromisoformat(body["expires_at"])
    assert before + timedelta(hours=24) <= expires <= after + timedelta(hours=24)


def test_create_draws_another_code_on_a_clash(client, monkeypatch):
    codes = iter(["AAAAAA", "AAAAAA", "BBBBBB"])
    monkeypatch.setattr(service, "new_code", lambda: next(codes))
    assert _create(client) == "AAAAAA"
    assert _create(client) == "BBBBBB"


def test_create_gives_up_after_repeated_clashes(client, db, monkeypatch):
    monkeypatch.setattr(service, "new_code", lambda: "AAAAAA")
    _create(client)
    response = client.post("/group-sessions")
    assert response.status_code == 503
    assert db.scalar(select(func.count()).select_from(GroupSession)) == 1


# Join and get


def test_join_then_get_lists_members_in_join_order(client):
    code = _create(client)
    sam = _join(client, code, "Sam", avoid=["nuts"])
    alex = _join(client, code, "  Alex  ", diets=["vegan"])

    assert sam.status_code == alex.status_code == 201
    assert alex.json()["nickname"] == "Alex"
    assert sam.json()["token"] != alex.json()["token"]

    body = client.get(f"/group-sessions/{code}").json()
    assert body["code"] == code
    assert body["max_members"] == 10
    assert [m["nickname"] for m in body["members"]] == ["Sam", "Alex"]
    assert [m["id"] for m in body["members"]] == [
        sam.json()["id"],
        alex.json()["id"],
    ]


def test_get_shows_restrictions_but_never_tokens(client):
    code = _create(client)
    token = _join(client, code, "Sam", avoid=["nuts"], diets=["halal"]).json()["token"]
    response = client.get(f"/group-sessions/{code}")
    [member] = response.json()["members"]
    assert member == {
        "id": member["id"],
        "nickname": "Sam",
        "restrictions": {
            "avoid": ["nuts"],
            "diets": ["halal"],
            "min_protein_g": None,
            "max_calories": None,
            "max_sodium_mg": None,
        },
    }
    assert token not in response.text
    assert service.hash_token(token) not in response.text


def test_join_stores_the_restrictions_and_only_a_hash_of_the_token(client, db):
    code = _create(client)
    token = _join(client, code, "Sam", avoid=["nuts"], min_protein_g=25).json()["token"]

    member = db.scalars(select(GroupMember)).one()
    assert member.restrictions == {
        "avoid": ["nuts"],
        "diets": [],
        "min_protein_g": 25,
        "max_calories": None,
        "max_sodium_mg": None,
    }
    assert member.token_hash == service.hash_token(token)
    assert token not in member.token_hash


def test_codes_are_case_insensitive(client):
    code = _create(client)
    assert _join(client, code.lower(), "Sam").status_code == 201
    assert client.get(f"/group-sessions/{code.lower()}").json()["code"] == code


# Unknown and expired


def test_unknown_code_is_404(client):
    for response in [
        client.get("/group-sessions/ZZZZZZ"),
        _join(client, "ZZZZZZ", "Sam"),
    ]:
        assert response.status_code == 404
        assert response.json()["detail"] == api.NOT_FOUND


@pytest.mark.parametrize(
    ("after", "status"),
    [
        (timedelta(hours=23, minutes=59, seconds=59), 200),
        (timedelta(hours=24), 404),
        (timedelta(days=2), 404),
    ],
)
def test_sessions_expire_after_24_hours(client, db, monkeypatch, after, status):
    code = _create(client)
    created = db.get(GroupSession, code).created_at
    monkeypatch.setattr(api, "_now", lambda: created + after)

    assert client.get(f"/group-sessions/{code}").status_code == status
    joined = _join(client, code, "Sam")
    assert joined.status_code == (201 if status == 200 else 404)


def test_expired_session_is_404_even_with_members(client, db):
    code = _create(client)
    _join(client, code, "Sam")
    session = db.get(GroupSession, code)  # created 25 hours ago
    session.created_at = datetime.now(UTC) - timedelta(hours=25)
    session.expires_at = service.expires_at(session.created_at)
    db.commit()

    response = client.get(f"/group-sessions/{code}")
    assert response.status_code == 404
    assert response.json()["detail"] == api.NOT_FOUND
    assert _join(client, code, "Alex").status_code == 404
    assert _member_count(db) == 1  # nothing deleted, nothing added


# Cap


def test_session_holds_at_most_10_members(client, db):
    code = _create(client)
    for i in range(10):
        assert _join(client, code, f"Person {i}").status_code == 201

    response = _join(client, code, "One too many")
    assert response.status_code == 409
    assert response.json()["detail"] == "This group is full (10 people)."
    assert _member_count(db) == 10


def test_simultaneous_joins_never_pass_the_cap(client, db, pg_engine):
    """20 people join at once, each request on its own database connection."""
    code = _create(client)
    factory = make_session_factory(pg_engine)

    def own_session():
        session = factory()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = own_session  # the client fixture resets it

    def join(i):
        with TestClient(app) as c:
            return _join(c, code, f"Person {i}").status_code

    with ThreadPoolExecutor(max_workers=20) as pool:
        statuses = list(pool.map(join, range(20)))

    assert sorted(statuses) == [201] * 10 + [409] * 10
    assert _member_count(db) == 10


# Nicknames


@pytest.mark.parametrize("again", ["Sam", "sam", "  SAM "])
def test_duplicate_nickname_is_409(client, db, again):
    code = _create(client)
    _join(client, code, "Sam")
    response = _join(client, code, again)
    assert response.status_code == 409
    assert response.json()["detail"] == "That nickname is taken."
    assert _member_count(db) == 1


def test_same_nickname_is_fine_in_another_group(client):
    first, second = _create(client), _create(client)
    assert _join(client, first, "Sam").status_code == 201
    assert _join(client, second, "Sam").status_code == 201


def test_nickname_clash_caught_by_the_database_is_still_409(client, db, monkeypatch):
    """If the pre-check misses (say, a different casefold), the unique index answers."""
    code = _create(client)
    _join(client, code, "Sam")
    monkeypatch.setattr(api, "_live_session", _without_members(api._live_session))
    response = _join(client, code, "Sam")
    assert response.status_code == 409
    assert response.json()["detail"] == "That nickname is taken."
    assert _member_count(db) == 1


def _without_members(live_session):
    class NoMembers:
        def __init__(self, session):
            self.code, self.members = session.code, []

    return lambda db, code, http, **options: NoMembers(
        live_session(db, code, http, **options)
    )


# Validation


@pytest.mark.parametrize(
    "body",
    [
        {"nickname": ""},
        {"nickname": "Sam", "restrictions": {"avoid": ["peanuts"]}},
        {"nickname": "Sam", "restrictions": {"diets": ["keto"]}},
        {"nickname": "Sam", "restrictions": {"min_protein_g": -5}},
        {"nickname": "Sam", "restrictions": {"name": "Alex"}},
        {"nickname": "Sam", "restrictions": {"favorite": "pizza"}},
        {"nickname": "Sam", "extra": 1},
    ],
)
def test_bad_join_is_422_and_saves_nothing(client, db, body):
    code = _create(client)
    response = client.post(f"/group-sessions/{code}/members", json=body)
    assert response.status_code == 422
    assert _member_count(db) == 0
