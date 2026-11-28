"""Updating your own restrictions in a group session (Project 3, M1)."""

from datetime import timedelta

import pytest

from app.api import group_sessions as api
from app.schemas.filters import Profile
from app.schemas.group_sessions import Restrictions
from app.services import group_sessions as service
from db.models import GroupMember, GroupSession

NO_RESTRICTIONS = {
    "avoid": [],
    "diets": [],
    "min_protein_g": None,
    "max_calories": None,
    "max_sodium_mg": None,
}


@pytest.fixture
def group(client):
    """A session with Sam (avoids nuts) and Alex (no restrictions)."""
    code = client.post("/group-sessions").json()["code"]
    sam = client.post(
        f"/group-sessions/{code}/members",
        json={"nickname": "Sam", "restrictions": {"avoid": ["nuts"]}},
    ).json()
    alex = client.post(
        f"/group-sessions/{code}/members", json={"nickname": "Alex"}
    ).json()
    return code, sam, alex


def _update(client, code, member_id, token, **restrictions):
    return client.post(
        f"/group-sessions/{code}/members/{member_id}/restrictions",
        json={"token": token, "restrictions": restrictions},
    )


def _stored(db, member_id) -> dict:
    db.expire_all()
    return db.get(GroupMember, member_id).restrictions


def test_restrictions_response_matches_their_profile_fields():
    assert set(Restrictions.model_fields) == set(Profile.model_fields) - {"name"}


def test_your_token_replaces_your_restrictions(client, db, group):
    code, sam, _ = group
    response = _update(
        client, code, sam["id"], sam["token"], diets=["vegan"], max_calories=800
    )

    assert response.status_code == 200
    expected = {**NO_RESTRICTIONS, "diets": ["vegan"], "max_calories": 800}
    assert response.json() == {
        "id": sam["id"],
        "nickname": "Sam",
        "restrictions": expected,
    }
    assert _stored(db, sam["id"]) == expected  # replaced: "nuts" is gone
    assert sam["token"] not in response.text


def test_update_shows_up_in_get(client, group):
    code, sam, alex = group
    _update(client, code, alex["id"], alex["token"], avoid=["dairy", "egg"])
    members = client.get(f"/group-sessions/{code}").json()["members"]
    assert [m["restrictions"]["avoid"] for m in members] == [
        ["nuts"],
        ["dairy", "egg"],
    ]


def test_clearing_restrictions(client, db, group):
    code, sam, _ = group
    assert _update(client, code, sam["id"], sam["token"]).status_code == 200
    assert _stored(db, sam["id"]) == NO_RESTRICTIONS


def test_the_token_still_works_after_an_update(client, group):
    code, sam, _ = group
    _update(client, code, sam["id"], sam["token"], diets=["halal"])
    assert _update(client, code, sam["id"], sam["token"]).status_code == 200


@pytest.mark.parametrize(
    "token",
    [
        "not-a-token",
        "ALEX",  # replaced below with Alex's real token
        "HASH",  # replaced below with Sam's stored hash
    ],
)
def test_wrong_token_is_403_and_changes_nothing(client, db, group, token):
    code, sam, alex = group
    token = {"ALEX": alex["token"], "HASH": service.hash_token(sam["token"])}.get(
        token, token
    )

    response = _update(client, code, sam["id"], token, diets=["vegan"])

    assert response.status_code == 403
    assert response.json()["detail"] == "You can only change your own restrictions."
    assert _stored(db, sam["id"]) == {**NO_RESTRICTIONS, "avoid": ["nuts"]}


@pytest.mark.parametrize(
    "body",
    [
        {"restrictions": {"diets": ["vegan"]}},  # no token
        {"token": "", "restrictions": {"diets": ["vegan"]}},
        {"token": "x"},  # no restrictions
    ],
)
def test_missing_token_or_restrictions_is_422_and_changes_nothing(
    client, db, group, body
):
    code, sam, _ = group
    response = client.post(
        f"/group-sessions/{code}/members/{sam['id']}/restrictions", json=body
    )
    assert response.status_code == 422
    assert _stored(db, sam["id"])["avoid"] == ["nuts"]


@pytest.mark.parametrize(
    "restrictions",
    [
        {"avoid": ["peanuts"]},
        {"diets": ["keto"]},
        {"max_sodium_mg": -1},
        {"name": "Someone else"},
        {"favorite": "pizza"},
    ],
)
def test_bad_restrictions_are_422_and_change_nothing(client, db, group, restrictions):
    code, sam, _ = group
    response = client.post(
        f"/group-sessions/{code}/members/{sam['id']}/restrictions",
        json={"token": sam["token"], "restrictions": restrictions},
    )
    assert response.status_code == 422
    assert _stored(db, sam["id"])["avoid"] == ["nuts"]


def test_member_of_another_group_is_404(client, group):
    code, sam, _ = group
    other = client.post("/group-sessions").json()["code"]
    response = _update(client, other, sam["id"], sam["token"], diets=["vegan"])
    assert response.status_code == 404
    assert response.json()["detail"] == "That person isn't in this group."


def test_unknown_member_is_404(client, group):
    code, sam, _ = group
    assert _update(client, code, 999999, sam["token"]).status_code == 404


def test_unknown_group_is_404(client, group):
    _, sam, _ = group
    response = _update(client, "ZZZZZZ", sam["id"], sam["token"])
    assert response.status_code == 404
    assert response.json()["detail"] == api.NOT_FOUND


def test_expired_group_is_404_and_changes_nothing(client, db, group, monkeypatch):
    code, sam, _ = group
    expires = db.get(GroupSession, code).expires_at
    monkeypatch.setattr(api, "_now", lambda: expires + timedelta(seconds=1))

    response = _update(client, code, sam["id"], sam["token"], diets=["vegan"])

    assert response.status_code == 404
    assert response.json()["detail"] == api.NOT_FOUND
    assert _stored(db, sam["id"])["diets"] == []


def test_codes_are_case_insensitive(client, group):
    code, sam, _ = group
    assert _update(client, code.lower(), sam["id"], sam["token"]).status_code == 200
