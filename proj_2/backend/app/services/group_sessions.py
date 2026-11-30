"""Shared group sessions (Project 3, M1): codes, member tokens, expiry, profiles.

Pure functions, no database. The matching itself is PackPlate's own group
filter (api/filters.py filter_group); nothing here decides what anyone can eat.
"""

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta

from app.schemas.filters import MAX_PROFILES, Profile

# No 0/O, 1/I/L: a code read off a friend's screen can't be mistyped as another.
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CODE_LENGTH = 6
SESSION_LIFETIME = timedelta(hours=24)
MAX_MEMBERS = MAX_PROFILES  # their group filter takes at most this many profiles


def new_code() -> str:
    """A random session code, like "K7MP3Q"."""
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def normalize_code(code: str) -> str:
    """Codes are case-insensitive and may be typed with spaces around them."""
    return code.strip().upper()


def new_token() -> str:
    """A member token: returned once on join, kept only in that person's browser."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """What the database keeps instead of the token (sha256, hex)."""
    return hashlib.sha256(token.encode()).hexdigest()


def token_matches(token: str, token_hash: str) -> bool:
    """Whether `token` is the one behind `token_hash`, compared in constant time."""
    return hmac.compare_digest(hash_token(token), token_hash)


def expires_at(created_at: datetime) -> datetime:
    """When a session created at `created_at` stops working."""
    return created_at + SESSION_LIFETIME


def is_expired(expires: datetime, at: datetime) -> bool:
    """Expired from the moment `expires` is reached."""
    return at >= expires


def to_restrictions(profile: Profile) -> dict:
    """The JSON stored in group_members.restrictions: the profile without a name."""
    return profile.model_dump(exclude={"name"})


def member_profile(nickname: str, restrictions: dict) -> Profile:
    """A stored member as a filter Profile, checked again by their schema."""
    return Profile.model_validate({**restrictions, "name": nickname})
