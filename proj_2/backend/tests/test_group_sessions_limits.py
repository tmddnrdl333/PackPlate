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
from app.services.group_sessions import MissBudget
from db.models import GroupMember, GroupSession

HEADER = "X-Group-Member-Token"


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


@pytest.fixture
def clock(client):
    """Limits on (5 s to create; 5 misses per 60 s), after conftest's reset."""
    fake = Clock()
    api.reset_throttles(create_seconds=5, miss_seconds=60, clock=fake, miss_budget=5)
    return fake


def _from(ip: str) -> TestClient:
    return TestClient(app, client=(ip, 50000))


def _sessions(db) -> int:
    return db.scalar(select(func.count()).select_from(GroupSession))


def _members(db) -> int:
    return db.scalar(select(func.count()).select_from(GroupMember))


def _group(client, clock, nickname="Sam") -> tuple[str, dict]:
    """A group with one member; moves the clock past the create cooldown."""
    code = client.post("/group-sessions").json()["code"]
    clock.advance(5)
    joined = client.post(
        f"/group-sessions/{code}/members", json={"nickname": nickname}
    ).json()
    return code, joined


def _use_up_budget(client):
    for _ in range(5):
        assert client.get("/group-sessions/ZZZZZZ").status_code == 404


def test_defaults_match_the_plan():
    assert api.CREATE_COOLDOWN_SECONDS == 5
    assert api.MISS_BUDGET == 5
    assert api.MISS_WINDOW_SECONDS == 60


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


# The budget of lookups that answer 404


def test_a_few_typos_fit_in_the_budget(client, clock):
    code, _ = _group(client, clock)
    for _ in range(4):
        assert client.get("/group-sessions/ZZZZZZ").status_code == 404
    assert client.get(f"/group-sessions/{code}").status_code == 200
    assert client.get("/group-sessions/ZZZZZZ").status_code == 404  # the 5th


def test_once_the_budget_is_used_every_lookup_is_429(client, clock):
    _use_up_budget(client)
    response = client.get("/group-sessions/YYYYYY")
    assert response.status_code == 429
    assert response.json()["detail"] == "Too many attempts. Try again in 60 seconds."
    assert response.headers["Retry-After"] == "60"


@pytest.mark.parametrize(
    "lookup",
    [
        lambda c, code: c.get(f"/group-sessions/{code}"),
        lambda c, code: c.post(
            f"/group-sessions/{code}/members", json={"nickname": "Alex"}
        ),
        lambda c, code: c.post(
            f"/group-sessions/{code}/members/1/restrictions",
            json={"token": "t", "restrictions": {}},
        ),
    ],
    ids=["get", "join", "update"],
)
def test_a_real_code_guessed_during_a_block_is_429_not_found(client, db, clock, lookup):
    code, _ = _group(client, clock)
    _use_up_budget(client)
    assert lookup(client, code).status_code == 429
    assert lookup(client, code.lower()).status_code == 429
    assert lookup(client, "ZZZZZZ").status_code == 429  # same answer as a real one
    assert _members(db) == 1  # nobody joined


def test_the_block_ends_with_the_window(client, clock):
    _use_up_budget(client)
    clock.advance(45)
    detail = client.get("/group-sessions/ZZZZZZ").json()["detail"]
    assert detail == "Too many attempts. Try again in 15 seconds."
    clock.advance(14.9)
    assert client.get("/group-sessions/ZZZZZZ").status_code == 429
    clock.advance(0.1)
    assert client.get("/group-sessions/ZZZZZZ").status_code == 404  # a new window
    for _ in range(4):
        client.get("/group-sessions/ZZZZZZ")
    assert client.get("/group-sessions/ZZZZZZ").status_code == 429


def test_the_budget_is_per_address(client, clock):
    for _ in range(5):
        _from("10.0.0.1").get("/group-sessions/ZZZZZZ")
    assert _from("10.0.0.1").get("/group-sessions/ZZZZZZ").status_code == 429
    assert _from("10.0.0.2").get("/group-sessions/ZZZZZZ").status_code == 404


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
def test_every_kind_of_lookup_uses_the_budget(client, clock, miss):
    for _ in range(5):
        assert miss(client).status_code == 404
    assert client.get("/group-sessions/YYYYYY").status_code == 429


def test_expired_groups_count_as_misses(client, db, clock, monkeypatch):
    code = client.post("/group-sessions").json()["code"]
    expires = db.get(GroupSession, code).expires_at
    monkeypatch.setattr(api, "_now", lambda: expires + timedelta(seconds=1))
    for _ in range(5):
        assert client.get(f"/group-sessions/{code}").status_code == 404
    assert client.get(f"/group-sessions/{code}").status_code == 429


def test_a_stale_member_or_wrong_token_in_a_real_group_is_not_a_miss(client, clock):
    """Only a code that leads nowhere counts."""
    code, joined = _group(client, clock)
    for _ in range(5):
        stale = client.post(
            f"/group-sessions/{code}/members/999/restrictions",
            json={"token": "t", "restrictions": {}},
        )
        assert stale.status_code == 404
        wrong = client.post(
            f"/group-sessions/{code}/members/{joined['id']}/restrictions",
            json={"token": "not-it", "restrictions": {}},
        )
        assert wrong.status_code == 403
    assert client.get("/group-sessions/ZZZZZZ").status_code == 404  # not 429


# Members are exempt


def test_a_members_poll_works_during_a_block(client, clock):
    code, joined = _group(client, clock)
    _use_up_budget(client)
    for _ in range(20):  # four polls a minute and then some
        response = client.get(
            f"/group-sessions/{code}", headers={HEADER: joined["token"]}
        )
        assert response.status_code == 200
    lower = client.get(
        f"/group-sessions/{code.lower()}", headers={HEADER: joined["token"]}
    )
    assert lower.status_code == 200


def test_a_members_update_works_during_a_block(client, clock):
    code, joined = _group(client, clock)
    _use_up_budget(client)
    response = client.post(
        f"/group-sessions/{code}/members/{joined['id']}/restrictions",
        json={"token": joined["token"], "restrictions": {"diets": ["vegan"]}},
    )
    assert response.status_code == 200


def test_another_members_token_still_gets_403_not_429(client, clock):
    """Exempt from the budget, but still only your own restrictions."""
    code, sam = _group(client, clock)
    alex = client.post(
        f"/group-sessions/{code}/members", json={"nickname": "Alex"}
    ).json()
    _use_up_budget(client)
    response = client.post(
        f"/group-sessions/{code}/members/{sam['id']}/restrictions",
        json={"token": alex["token"], "restrictions": {}},
    )
    assert response.status_code == 403


@pytest.mark.parametrize("token", ["", "not-a-real-token"])
def test_a_wrong_token_gets_no_exemption(client, clock, token):
    code, _ = _group(client, clock)
    _use_up_budget(client)
    response = client.get(f"/group-sessions/{code}", headers={HEADER: token})
    assert response.status_code == 429


def test_another_groups_token_gets_no_exemption(client, clock):
    code, _ = _group(client, clock)
    other, joined = _group(client, clock, nickname="Alex")
    _use_up_budget(client)
    for lookup in (code, "ZZZZZZ"):
        response = client.get(
            f"/group-sessions/{lookup}", headers={HEADER: joined["token"]}
        )
        assert response.status_code == 429
    update = client.post(
        f"/group-sessions/{code}/members/{joined['id']}/restrictions",
        json={"token": joined["token"], "restrictions": {}},
    )
    assert update.status_code == 429


def test_an_expired_groups_token_gets_no_exemption(client, db, clock, monkeypatch):
    code, joined = _group(client, clock)
    _use_up_budget(client)
    expires = db.get(GroupSession, code).expires_at
    monkeypatch.setattr(api, "_now", lambda: expires)
    response = client.get(f"/group-sessions/{code}", headers={HEADER: joined["token"]})
    assert response.status_code == 429


def test_the_token_is_never_sent_back(client, clock):
    code, joined = _group(client, clock)
    response = client.get(f"/group-sessions/{code}", headers={HEADER: joined["token"]})
    assert response.status_code == 200
    assert joined["token"] not in response.text
    assert joined["token"] not in str(response.headers)


def test_joining_has_no_cooldown(client, clock):
    """Students on campus Wi-Fi may share one address: 10 joins back to back."""
    code = client.post("/group-sessions").json()["code"]
    for i in range(10):
        response = client.post(
            f"/group-sessions/{code}/members", json={"nickname": f"Person {i}"}
        )
        assert response.status_code == 201


# MissBudget on its own


def test_budget_blocks_after_limit_misses():
    clock = Clock()
    budget = MissBudget(2, 10, clock)
    assert budget.blocked("a") == 0
    budget.miss("a")
    assert budget.blocked("a") == 0
    budget.miss("a")
    assert budget.blocked("a") == 10
    clock.advance(4)
    assert budget.blocked("a") == 6
    assert budget.blocked("b") == 0


def test_budget_window_starts_at_the_first_miss():
    clock = Clock()
    budget = MissBudget(2, 10, clock)
    budget.miss("a")
    clock.advance(9)
    budget.miss("a")
    assert budget.blocked("a") == 1
    clock.advance(1)
    assert budget.blocked("a") == 0


def test_zero_seconds_turns_the_budget_off():
    budget = MissBudget(1, 0, Clock())
    for _ in range(5):
        budget.miss("a")
    assert budget.blocked("a") == 0


def test_budget_forgets_old_windows_when_full(monkeypatch):
    clock = Clock()
    budget = MissBudget(1, 10, clock)
    monkeypatch.setattr(MissBudget, "MAX_KEYS", 3)
    for key in "abc":
        budget.miss(key)
    clock.advance(10)
    budget.miss("d")
    budget.miss("e")
    assert set(budget._windows) == {"d", "e"}
    assert budget.blocked("e") == 10
