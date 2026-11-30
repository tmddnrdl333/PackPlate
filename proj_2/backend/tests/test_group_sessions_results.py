"""Group session results come from PackPlate's own group filter (Project 3, M1).

Every comparison here is against the real POST /filters/group endpoint, called
with the same profiles, so the session can't drift from their matching logic.
"""

from datetime import date, timedelta

import pytest

from app.api import group_sessions as api
from db.models import GroupSession

TUE = date(2026, 10, 6)
NOON = "2026-10-06T12:00:00-04:00"


@pytest.fixture
def campus(seed):
    """Tuesday: Fountain open all day, Case closed by noon, Clark with hours unknown.

    Fountain: labelled vegan pita (gluten), labelled nut bar, unlabelled salad.
    Case: labelled vegan tofu, 20 g protein.
    Clark: labelled grilled chicken, 30 g protein, 900 mg sodium.
    """
    seed.location(1, "Fountain Dining Hall", "fountain")
    seed.hours(1, TUE, windows=[(420, 1260)])
    seed.menu(11, 1, TUE, "Lunch")
    seed.nutrition("1|pita|1 each", protein_g=6, calories=170, sodium_mg=320)
    seed.nutrition(
        "1|nut bar|1 each",
        protein_g=8,
        calories=250,
        sodium_mg=90,
        contains=["Contains Nuts"],
    )
    seed.item(11, "Pita", "1|pita|1 each", allergens=["gluten"], diets=["vegan"])
    seed.item(
        11, "Nut Bar", "1|nut bar|1 each", allergens=["nuts"], diets=["vegetarian"]
    )
    seed.item(11, "Garden Salad", diets=["vegan"])

    seed.location(2, "Case Dining Hall", "case")
    seed.hours(2, TUE, windows=[(420, 600)])
    seed.menu(21, 2, TUE, "Lunch")
    seed.nutrition(
        "2|tofu|1 each", location_id=2, protein_g=20, calories=300, sodium_mg=400
    )
    seed.item(21, "Tofu", "2|tofu|1 each", allergens=["soy"], diets=["vegan"])

    seed.location(3, "Clark Dining Hall", "clark")
    seed.menu(31, 3, TUE, "Lunch")
    seed.nutrition(
        "3|chicken|1 each", location_id=3, protein_g=30, calories=350, sodium_mg=900
    )
    seed.item(31, "Grilled Chicken", "3|chicken|1 each")


def _group(client, members: list[dict]) -> str:
    code = client.post("/group-sessions").json()["code"]
    for member in members:
        restrictions = {k: v for k, v in member.items() if k != "name"}
        response = client.post(
            f"/group-sessions/{code}/members",
            json={"nickname": member["name"], "restrictions": restrictions},
        )
        assert response.status_code == 201
    return code


def _session_results(client, code, at=NOON):
    response = client.get(f"/group-sessions/{code}", params={"at": at})
    assert response.status_code == 200
    return response.json()["results"]


def _their_results(client, profiles, at=NOON):
    response = client.post(
        "/filters/group", params={"at": at}, json={"profiles": profiles}
    )
    assert response.status_code == 200
    return response.json()


ALLERGENS = ["dairy", "egg", "gluten", "nuts", "pork", "seafood", "sesame", "soy"]

GROUPS = {
    "one person, no restrictions": [{"name": "Sam"}],
    "nuts and vegan": [
        {"name": "Sam", "avoid": ["nuts"]},
        {"name": "Ana", "diets": ["vegan"]},
    ],
    "goals": [
        {"name": "Sam", "min_protein_g": 15},
        {"name": "Ana", "diets": ["vegan"], "max_sodium_mg": 350},
        {"name": "Jo", "max_calories": 200},
    ],
    "nobody fits anywhere": [
        {"name": "Sam", "diets": ["vegan"], "avoid": ["gluten", "soy"]},
    ],
    "full group of 10": [
        {
            "name": f"Person {i}",
            "avoid": [ALLERGENS[i % 8]],
            "diets": [["halal"], ["vegan"], ["vegetarian"], []][i % 4],
            "min_protein_g": [None, 5, 25][i % 3],
        }
        for i in range(10)
    ],
}


@pytest.mark.parametrize("members", GROUPS.values(), ids=GROUPS.keys())
def test_results_match_their_group_endpoint(client, campus, members):
    code = _group(client, members)
    ours = _session_results(client, code)
    assert ours == _their_results(client, members)
    assert len(ours) == 3  # every location, ranked
    assert [p["name"] for p in ours[0]["profiles"]] == [m["name"] for m in members]


def test_results_are_not_trivially_equal(client, campus):
    """The scenarios above really do produce different answers."""
    nuts_vegan = _session_results(client, _group(client, GROUPS["nuts and vegan"]))
    # Clark's chicken isn't tagged vegan; open Fountain ranks above closed Case.
    assert [r["name"] for r in nuts_vegan if r["everyone_fits"]] == [
        "Fountain Dining Hall",
        "Case Dining Hall",
    ]
    nobody = _session_results(client, _group(client, GROUPS["nobody fits anywhere"]))
    assert not any(r["everyone_fits"] for r in nobody)


def test_results_follow_an_update(client, campus):
    """The demo: a second person adds vegan, and the results change to match."""
    code = client.post("/group-sessions").json()["code"]
    client.post(f"/group-sessions/{code}/members", json={"nickname": "Sam"})
    alex = client.post(
        f"/group-sessions/{code}/members", json={"nickname": "Alex"}
    ).json()
    before = _session_results(client, code)
    assert all(r["everyone_fits"] for r in before if r["items_checked"])

    client.post(
        f"/group-sessions/{code}/members/{alex['id']}/restrictions",
        json={"token": alex["token"], "restrictions": {"diets": ["vegan"]}},
    )
    after = _session_results(client, code)

    assert after != before
    assert after == _their_results(
        client, [{"name": "Sam"}, {"name": "Alex", "diets": ["vegan"]}]
    )
    clark = next(r for r in after if r["name"] == "Clark Dining Hall")
    assert clark["everyone_fits"] is False  # chicken isn't tagged vegan


def test_results_use_the_time_given(client, campus):
    code = _group(client, [{"name": "Sam"}])
    evening = "2026-10-06T22:00:00-04:00"
    at_night = _session_results(client, code, at=evening)
    assert at_night == _their_results(client, [{"name": "Sam"}], at=evening)
    fountain = next(r for r in at_night if r["name"] == "Fountain Dining Hall")
    assert fountain["is_open"] is False


def test_no_members_means_no_results(client, campus):
    code = client.post("/group-sessions").json()["code"]
    assert _session_results(client, code) == []


def test_results_without_at_use_now(client, campus):
    code = _group(client, [{"name": "Sam"}])
    response = client.get(f"/group-sessions/{code}")
    assert response.status_code == 200
    assert len(response.json()["results"]) == 3


def test_at_cannot_bring_back_an_expired_group(client, db, campus, monkeypatch):
    code = _group(client, [{"name": "Sam"}])
    expires = db.get(GroupSession, code).expires_at
    monkeypatch.setattr(api, "_now", lambda: expires + timedelta(seconds=1))
    response = client.get(f"/group-sessions/{code}", params={"at": NOON})
    assert response.status_code == 404
