"""Which database errors become which answers on join (Project 3, M1)."""

import typing
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.api import group_sessions as api
from app.main import app
from app.services import group_sessions as service
from db.models import GroupMember


def _join(client, code, nickname):
    return client.post(f"/group-sessions/{code}/members", json={"nickname": nickname})


def _members(db) -> int:
    return db.scalar(select(func.count()).select_from(GroupMember))


def test_nickname_constraint_name_matches_the_model():
    names = {c.name for c in GroupMember.__table__.constraints}
    assert api.NICKNAME_CONSTRAINT in names


def test_fail_never_returns():
    assert typing.get_type_hints(api._fail)["return"] is typing.NoReturn


def test_other_constraint_is_not_called_a_taken_nickname(client, db, monkeypatch):
    """Two members with the same token hash: a fault, not a nickname clash."""
    code = client.post("/group-sessions").json()["code"]
    monkeypatch.setattr(service, "new_token", lambda: "same-token-every-time")
    assert _join(client, code, "Sam").status_code == 201

    with pytest.raises(IntegrityError, match="uq_group_members_token_hash"):
        _join(client, code, "Alex")  # the test client re-raises server errors

    db.rollback()
    assert _members(db) == 1


def test_other_constraint_is_a_500_without_the_nickname_message(
    client, db, monkeypatch
):
    code = client.post("/group-sessions").json()["code"]
    monkeypatch.setattr(service, "new_token", lambda: "same-token-every-time")
    _join(client, code, "Sam")

    response = TestClient(app, raise_server_exceptions=False).post(
        f"/group-sessions/{code}/members", json={"nickname": "Alex"}
    )

    assert response.status_code == 500
    assert "nickname" not in response.text.lower()
    db.rollback()
    assert _members(db) == 1


@pytest.mark.parametrize(
    ("orig", "name"),
    [
        (SimpleNamespace(diag=SimpleNamespace(constraint_name="uq_x")), "uq_x"),
        (SimpleNamespace(diag=SimpleNamespace(constraint_name=None)), None),
        (SimpleNamespace(), None),  # a driver without diag
        (None, None),
    ],
)
def test_violated_reads_the_constraint_name(orig, name):
    assert api._violated(IntegrityError("stmt", {}, orig)) == name
