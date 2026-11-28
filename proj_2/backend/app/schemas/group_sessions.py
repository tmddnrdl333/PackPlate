"""Request models for shared group sessions (Project 3, M1).

A member's restrictions are PackPlate's own filter Profile (schemas/filters.py),
so the same rules apply: unknown fields, allergens, or diets are rejected (422),
never ignored. The person's name comes from the nickname, not the profile.
"""

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.filters import Profile


def _no_profile_name(restrictions: Profile) -> Profile:
    if restrictions.name is not None:
        raise ValueError("set the nickname instead of restrictions.name")
    return restrictions


class JoinRequest(BaseModel):
    """Join a session: a nickname and that person's restrictions."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    nickname: str = Field(min_length=1, max_length=50)
    restrictions: Profile = Profile()

    _check_restrictions = field_validator("restrictions")(_no_profile_name)


class UpdateRestrictionsRequest(BaseModel):
    """Replace a member's restrictions. The member token proves who is asking."""

    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=1, max_length=200)
    restrictions: Profile

    _check_restrictions = field_validator("restrictions")(_no_profile_name)
