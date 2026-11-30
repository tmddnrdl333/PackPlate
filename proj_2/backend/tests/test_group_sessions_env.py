"""Rate-limit settings from the environment (Project 3, M1).

Values must be finite and >= 0; anything else falls back to the default.
"""

import os
import subprocess
import sys
from pathlib import Path

import pytest

from app.services.group_sessions import count_from_env, seconds_from_env

NAME = "GROUP_TEST_SETTING"
PROJ = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize(
    "raw",
    ["abc", "", "  ", "5s", "inf", "-inf", "Infinity", "nan", "NaN", "-1", "-0.5"],
)
def test_bad_seconds_fall_back_to_the_default(monkeypatch, caplog, raw):
    monkeypatch.setenv(NAME, raw)
    assert seconds_from_env(NAME, 5) == 5
    assert NAME in caplog.text  # a warning names the setting


@pytest.mark.parametrize(
    ("raw", "value"),
    [("0", 0), ("2.5", 2.5), (" 7 ", 7), ("1e2", 100), ("-0", 0)],
)
def test_good_seconds_are_used(monkeypatch, caplog, raw, value):
    monkeypatch.setenv(NAME, raw)
    assert seconds_from_env(NAME, 5) == value
    assert caplog.text == ""


def test_unset_seconds_use_the_default_quietly(monkeypatch, caplog):
    monkeypatch.delenv(NAME, raising=False)
    assert seconds_from_env(NAME, 5) == 5
    assert caplog.text == ""


@pytest.mark.parametrize("raw", ["abc", "", "inf", "nan", "-1", "2.5", "1e2", "five"])
def test_bad_counts_fall_back_to_the_default(monkeypatch, caplog, raw):
    monkeypatch.setenv(NAME, raw)
    assert count_from_env(NAME, 5) == 5
    assert NAME in caplog.text


@pytest.mark.parametrize(("raw", "value"), [("0", 0), ("3", 3), (" 12 ", 12)])
def test_good_counts_are_used(monkeypatch, caplog, raw, value):
    monkeypatch.setenv(NAME, raw)
    assert count_from_env(NAME, 5) == value
    assert caplog.text == ""


def test_unset_count_uses_the_default_quietly(monkeypatch, caplog):
    monkeypatch.delenv(NAME, raising=False)
    assert count_from_env(NAME, 5) == 5
    assert caplog.text == ""


def _settings(env: dict) -> list[str]:
    """The API's limits when it starts with `env`, in a fresh interpreter."""
    code = (
        "from app.api import group_sessions as api; "
        "print(api.CREATE_COOLDOWN_SECONDS, api.MISS_BUDGET, api.MISS_WINDOW_SECONDS)"
    )
    result = subprocess.run(
        [sys.executable, "-c", code],
        env={
            **os.environ,
            "PYTHONPATH": os.pathsep.join([str(PROJ / "backend"), str(PROJ)]),
            **env,
        },
        capture_output=True,
        text=True,
        check=True,
    )
    return result.stdout.split()


def test_the_api_reads_its_limits_safely():
    bad = {
        "GROUP_CREATE_COOLDOWN_SECONDS": "nan",
        "GROUP_LOOKUP_MISS_BUDGET": "-3",
        "GROUP_LOOKUP_MISS_WINDOW_SECONDS": "inf",
    }
    assert _settings(bad) == ["5", "5", "60"]


def test_the_api_uses_good_limits():
    good = {
        "GROUP_CREATE_COOLDOWN_SECONDS": "0",
        "GROUP_LOOKUP_MISS_BUDGET": "10",
        "GROUP_LOOKUP_MISS_WINDOW_SECONDS": "30.5",
    }
    assert _settings(good) == ["0.0", "10", "30.5"]
