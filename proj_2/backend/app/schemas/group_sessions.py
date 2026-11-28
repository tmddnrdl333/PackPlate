"""Request and response models for shared group sessions (Project 3, M1).

A member's restrictions are PackPlate's own filter Profile (schemas/filters.py),
so the same rules apply: unknown fields, allergens, or diets are rejected (422),
never ignored. The person's name comes from the nickname, not the profile.

Responses list members by nickname only. Each person's restrictions go to the
server once and come back to nobody, matching the privacy note in the plan.
"""

from datetime import datetime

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


class SessionCreated(BaseModel):
    """A new session: share the code (or /group/<code>) with the group."""

    code: str
    expires_at: datetime


class MemberJoined(BaseModel):
    """The new member. `token` is shown once: keep it to edit your restrictions."""

    id: int
    nickname: str
    token: str


class SessionMember(BaseModel):
    """One person in a session, as everyone in it sees them."""

    id: int
    nickname: str


class GroupSessionView(BaseModel):
    """A session and who is in it, in join order."""

    code: str
    created_at: datetime
    expires_at: datetime
    max_members: int
    members: list[SessionMember]
