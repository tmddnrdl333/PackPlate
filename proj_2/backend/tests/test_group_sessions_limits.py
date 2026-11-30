"""Rate limits on group sessions (Project 3, M1), per client address.

conftest turns the limits off for every other test; here they are on, with a
fake clock so nothing waits in real time.
"""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.api import group_sessions as api
from app.main import app
from db.models import GroupSession


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


@pytest.fixture
def clock(client):
    """Limits on (5 s to create, 2 s between misses), after conftest's reset."""
    fake = Clock()
    api.reset_throttles(create_seconds=5, miss_seconds=2, clock=fake)
    return fake


def _from(ip: str) -> TestClient:
    return TestClient(app, client=(ip, 50000))


def _sessions(db) -> int:
    return db.scalar(select(func.count()).select_from(GroupSession))


def test_defaults_match_the_plan():
    assert api.CREATE_COOLDOWN_SECONDS == 5
    assert api.MISS_COOLDOWN_SECONDS == 2


# Creating


def test_second_create_too_soon_is_429_and_creates_nothing(client, db, clock):
    assert client.post("/group-sessions").status_code == 201
    response = client.post("/group-sessions")
    assert response.status_code == 429
    assert response.json()["detail"] == "Too many attempts. Try again in 5 seconds."
    assert response.headers["Retry-After"] == "5"
    assert _sessions(db) == 1


def test_create_works_again_after_the_cooldown(client, clock):
    client.post("/group-sessions")
    clock.advance(4.9)
    assert client.post("/group-sessions").status_code == 429
    clock.advance(0.1)
    assert client.post("/group-sessions").status_code == 201


def test_create_limit_is_per_address(client, clock):
    assert _from("10.0.0.1").post("/group-sessions").status_code == 201
    assert _from("10.0.0.2").post("/group-sessions").status_code == 201
    assert _from("10.0.0.1").post("/group-sessions").status_code == 429


def test_one_second_left_reads_naturally(client, clock):
    client.post("/group-sessions")
    clock.advance(4.5)
    detail = client.post("/group-sessions").json()["detail"]
    assert detail == "Too many attempts. Try again in 1 second."


# Lookups that answer 404


def test_second_miss_too_soon_is_429(client, clock):
    assert client.get("/group-sessions/ZZZZZZ").status_code == 404
    response = client.get("/group-sessions/YYYYYY")
    assert response.status_code == 429
    assert response.json()["detail"] == "Too many attempts. Try again in 2 seconds."
    assert response.headers["Retry-After"] == "2"
    clock.advance(2)
    assert client.get("/group-sessions/YYYYYY").status_code == 404


def test_real_codes_are_never_limited(client, clock):
    code = client.post("/group-sessions").json()["code"]
    assert client.get("/group-sessions/ZZZZZZ").status_code == 404  # a miss
    for _ in range(20):  # polling right after a miss
        assert client.get(f"/group-sessions/{code}").status_code == 200
    joined = client.post(
        f"/group-sessions/{code}/members", json={"nickname": "Sam"}
    ).json()
    update = client.post(
        f"/group-sessions/{code}/members/{joined['id']}/restrictions",
        json={"token": joined["token"], "restrictions": {}},
    )
    assert update.status_code == 200


@pytest.mark.parametrize(
    "miss",
    [
        lambda c: c.get("/group-sessions/ZZZZZZ"),
        lambda c: c.post("/group-sessions/ZZZZZZ/members", json={"nickname": "Sam"}),
        lambda c: c.post(
            "/group-sessions/ZZZZZZ/members/1/restrictions",
            json={"token": "t", "restrictions": {}},
        ),
    ],
    ids=["get", "join", "update"],
)
def test_every_lookup_counts_as_a_miss(client, clock, miss):
    assert miss(client).status_code == 404
    assert miss(client).status_code == 429
    assert client.get("/group-sessions/YYYYYY").status_code == 429


def test_expired_groups_count_as_misses(client, db, clock, monkeypatch):
    code = client.post("/group-sessions").json()["code"]
    expires = db.get(GroupSession, code).expires_at
    monkeypatch.setattr(api, "_now", lambda: expires + timedelta(seconds=1))
    assert client.get(f"/group-sessions/{code}").status_code == 404
    assert client.get(f"/group-sessions/{code}").status_code == 429


def test_misses_are_limited_per_address(client, clock):
    assert _from("10.0.0.1").get("/group-sessions/ZZZZZZ").status_code == 404
    assert _from("10.0.0.2").get("/group-sessions/ZZZZZZ").status_code == 404
    assert _from("10.0.0.1").get("/group-sessions/ZZZZZZ").status_code == 429


def test_unknown_member_in_a_real_group_is_not_a_miss(client, clock):
    """Only a code that leads nowhere counts; a stale member id does not."""
    code = client.post("/group-sessions").json()["code"]
    response = client.post(
        f"/group-sessions/{code}/members/999/restrictions",
        json={"token": "t", "restrictions": {}},
    )
    assert response.status_code == 404
    assert client.get("/group-sessions/ZZZZZZ").status_code == 404  # not 429


# Joining


def test_joining_has_no_cooldown(client, clock):
    """Students on campus Wi-Fi may share one address: 10 joins back to back."""
    code = client.post("/group-sessions").json()["code"]
    for i in range(10):
        response = client.post(
            f"/group-sessions/{code}/members", json={"nickname": f"Person {i}"}
        )
        assert response.status_code == 201
