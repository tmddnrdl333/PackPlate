"""Group session helpers and request models (Project 3, M1). No database."""

from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError

from app.schemas.filters import MAX_PROFILES, Profile
from app.schemas.group_sessions import JoinRequest, UpdateRestrictionsRequest
from app.services import group_sessions as gs

NOW = datetime(2026, 11, 28, 12, 0, tzinfo=UTC)


# Codes


def test_code_has_the_right_length_and_alphabet():
    for _ in range(200):
        code = gs.new_code()
        assert len(code) == gs.CODE_LENGTH
        assert set(code) <= set(gs.CODE_ALPHABET)


def test_alphabet_has_no_look_alike_characters():
    assert not set("0O1IL") & set(gs.CODE_ALPHABET)
    assert len(set(gs.CODE_ALPHABET)) == len(gs.CODE_ALPHABET)


def test_codes_are_random():
    assert len({gs.new_code() for _ in range(1000)}) > 990


def test_code_fits_the_column():
    assert gs.CODE_LENGTH <= 8  # group_sessions.code is String(8)


@pytest.mark.parametrize("typed", ["k7mp3q", " K7MP3Q ", "K7mp3Q\n"])
def test_codes_are_case_insensitive(typed):
    assert gs.normalize_code(typed) == "K7MP3Q"


# Tokens


def test_tokens_are_unique_and_long():
    tokens = {gs.new_token() for _ in range(100)}
    assert len(tokens) == 100
    assert all(len(t) >= 40 for t in tokens)


def test_hash_is_sha256_hex_and_stable():
    assert gs.hash_token("abc") == gs.hash_token("abc")
    assert len(gs.hash_token("abc")) == 64  # fits group_members.token_hash
    assert gs.hash_token("abc") != "abc"


def test_token_matches_only_its_own_hash():
    token = gs.new_token()
    stored = gs.hash_token(token)
    assert gs.token_matches(token, stored)
    assert not gs.token_matches(gs.new_token(), stored)
    assert not gs.token_matches("", stored)
    assert not gs.token_matches(stored, stored)  # the hash is not a token


# Expiry


def test_sessions_last_24_hours():
    assert gs.expires_at(NOW) == NOW + timedelta(hours=24)


@pytest.mark.parametrize(
    ("after", "expired"),
    [
        (timedelta(0), False),
        (timedelta(hours=23, minutes=59, seconds=59), False),
        (timedelta(hours=24), True),
        (timedelta(days=3), True),
    ],
)
def test_is_expired(after, expired):
    assert gs.is_expired(gs.expires_at(NOW), NOW + after) is expired


# Profiles


def test_member_cap_matches_their_group_filter():
    assert gs.MAX_MEMBERS == MAX_PROFILES == 10


def test_restrictions_round_trip_through_their_profile():
    profile = Profile(avoid=["nuts"], diets=["vegan"], min_protein_g=30)
    stored = gs.to_restrictions(profile)
    assert stored == {
        "avoid": ["nuts"],
        "diets": ["vegan"],
        "min_protein_g": 30,
        "max_calories": None,
        "max_sodium_mg": None,
    }
    assert gs.member_profile("Sam", stored) == profile.model_copy(
        update={"name": "Sam"}
    )


def test_empty_restrictions_are_a_valid_profile():
    assert gs.member_profile("Sam", {}) == Profile(name="Sam")


@pytest.mark.parametrize(
    "bad",
    [
        {"avoid": ["peanuts"]},  # not one of their allergen keys
        {"diets": ["keto"]},
        {"min_protein_g": -1},
        {"favorite_food": "pizza"},  # unknown fields are rejected, not ignored
    ],
)
def test_stored_restrictions_are_checked_by_their_schema(bad):
    with pytest.raises(ValidationError):
        gs.member_profile("Sam", bad)


# Request models


def test_join_request_strips_the_nickname_and_defaults_restrictions():
    request = JoinRequest.model_validate({"nickname": "  Sam  "})
    assert request.nickname == "Sam"
    assert request.restrictions == Profile()


@pytest.mark.parametrize(
    "body",
    [
        {"nickname": ""},
        {"nickname": "   "},
        {"nickname": "x" * 51},
        {},
        {"nickname": "Sam", "restrictions": {"avoid": ["peanuts"]}},
        {"nickname": "Sam", "restrictions": {"name": "Alex"}},
        {"nickname": "Sam", "token": "abc"},
    ],
)
def test_join_request_rejects(body):
    with pytest.raises(ValidationError):
        JoinRequest.model_validate(body)


def test_update_request_needs_a_token_and_valid_restrictions():
    ok = UpdateRestrictionsRequest.model_validate(
        {"token": "t", "restrictions": {"diets": ["halal"]}}
    )
    assert ok.restrictions.diets == ["halal"]
    for body in [
        {"restrictions": {}},
        {"token": "", "restrictions": {}},
        {"token": "t"},
        {"token": "t", "restrictions": {"name": "Alex"}},
        {"token": "t", "restrictions": {"max_calories": 20000}},
    ]:
        with pytest.raises(ValidationError):
            UpdateRestrictionsRequest.model_validate(body)
