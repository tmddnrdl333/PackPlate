"""Shared group sessions (Project 3, M1): codes, member tokens, expiry, profiles.

Pure functions and the in-memory MissBudget, no database. The matching itself is PackPlate's own group
filter (api/filters.py filter_group); nothing here decides what anyone can eat.
"""

import hashlib
import hmac
import logging
import math
import os
import secrets
import threading
import time
from datetime import datetime, timedelta

from app.schemas.filters import MAX_PROFILES, Profile

log = logging.getLogger(__name__)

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


def seconds_from_env(name: str, default: float) -> float:
    """A rate-limit length in seconds from the environment variable `name`.

    Must be a finite number >= 0 (0 turns the limit off). Anything else
    (not a number, inf, nan, negative) falls back to `default`, with a warning.
    """
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        value = float(raw)
    except ValueError:
        value = math.nan
    if not math.isfinite(value) or value < 0:
        log.warning("%s=%r is not a number >= 0; using %s", name, raw, default)
        return default
    return value


def count_from_env(name: str, default: int) -> int:
    """A whole number >= 0 from the environment variable `name`.

    Anything else (not a whole number, negative) falls back to `default`,
    with a warning.
    """
    raw = os.getenv(name)
    if raw is None:
        return default
    try:
        value = int(raw)
    except ValueError:
        value = -1
    if value < 0:
        log.warning("%s=%r is not a whole number >= 0; using %s", name, raw, default)
        return default
    return value


class MissBudget:
    """At most `limit` lookups that lead nowhere per key in a fixed window.

    The window starts at a key's first miss and lasts `seconds`. Once `limit`
    misses are used, the key is blocked until the window ends. In memory only,
    like crowd.Throttle; `seconds` = 0 turns it off. Checking and recording are
    separate calls, so requests checked at the same moment can each pass and
    go a miss or two over the limit.
    """

    MAX_KEYS = 10_000

    def __init__(self, limit: int, seconds: float, clock=time.monotonic):
        self.limit = limit
        self.seconds = seconds
        self._clock = clock
        self._windows: dict = {}  # key -> [window start, misses]
        self._lock = threading.Lock()

    def _window(self, key, now: float):
        window = self._windows.get(key)
        if window is not None and now - window[0] >= self.seconds:
            del self._windows[key]
            return None
        return window

    def blocked(self, key) -> float:
        """0 if key may look up a code, else seconds until its window ends."""
        if self.seconds <= 0:
            return 0.0
        now = self._clock()
        with self._lock:
            window = self._window(key, now)
            if window is None or window[1] < self.limit:
                return 0.0
            return window[0] + self.seconds - now

    def miss(self, key) -> None:
        """Record a lookup that led nowhere."""
        if self.seconds <= 0:
            return
        now = self._clock()
        with self._lock:
            window = self._window(key, now)
            if window is None:
                self._windows[key] = [now, 1]
            else:
                window[1] += 1
            if len(self._windows) > self.MAX_KEYS:
                self._windows = {
                    k: w for k, w in self._windows.items() if now - w[0] < self.seconds
                }
