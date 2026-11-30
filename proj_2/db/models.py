"""Tables.

Single writer per table (proj_1b report, Figure 1):
    ingestion/  writes locations, hours_days, menus, menu_items, nutrition, ingest_runs,
                label_reviews
    backend/    reads those; writes only crowd_reports, and (Project 3, M1)
                group_sessions and group_members

Unknown stays unknown: a NULL nutrient or a missing label means "not published",
never zero or safe.
"""

from datetime import date, datetime

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    """Base class for every table below. Its metadata lists them all, for Alembic."""

    pass


class Location(Base):
    """A NetNutrition dining unit. Writer: ingestion."""

    __tablename__ = "locations"

    id: Mapped[int] = mapped_column(
        Integer, primary_key=True, autoincrement=False
    )  # NetNutrition unitOid
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    dining_slug: Mapped[str | None] = mapped_column(
        String(100)
    )  # dining.ncsu.edu/location/<slug>/
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    menus: Mapped[list["Menu"]] = relationship(back_populates="location")


class LocationCoordinate(Base):
    """Curated coordinates keyed by NetNutrition unit, seeded before ingestion."""

    __tablename__ = "location_coordinates"
    __table_args__ = (
        CheckConstraint("latitude BETWEEN -90 AND 90", name="ck_latitude"),
        CheckConstraint("longitude BETWEEN -180 AND 180", name="ck_longitude"),
    )

    location_id: Mapped[int] = mapped_column(
        Integer, primary_key=True, autoincrement=False
    )
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)


class HoursDay(Base):
    """Hours for one location on one date, from dining.ncsu.edu. Writer: ingestion.

    status is 'open', 'closed' (the site said "Closed all day"), or 'unknown'.
    windows is a list of [open_minute, close_minute] after midnight; a close at or
    past 1440 means the location closes at or after midnight.
    """

    __tablename__ = "hours_days"

    location_id: Mapped[int] = mapped_column(
        ForeignKey("locations.id", ondelete="CASCADE"), primary_key=True
    )
    date: Mapped[date] = mapped_column(Date, primary_key=True)
    status: Mapped[str] = mapped_column(String(10))
    windows: Mapped[list] = mapped_column(JSONB, default=list)
    raw_text: Mapped[str | None] = mapped_column(Text)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Menu(Base):
    """One meal on one day at one location. Writer: ingestion."""

    __tablename__ = "menus"

    id: Mapped[int] = mapped_column(
        Integer, primary_key=True, autoincrement=False
    )  # NetNutrition menuOid
    location_id: Mapped[int] = mapped_column(
        ForeignKey("locations.id", ondelete="CASCADE"), index=True
    )
    date: Mapped[date] = mapped_column(Date, index=True)
    meal: Mapped[str] = mapped_column(
        String(50)
    )  # Breakfast / Lunch / Dinner / Daily / ...
    fetched_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True)
    )  # NULL = listed, items not scraped

    location: Mapped[Location] = relationship(back_populates="menus")
    items: Mapped[list["MenuItem"]] = relationship(
        back_populates="menu", cascade="all, delete-orphan", passive_deletes=True
    )


class Nutrition(Base):
    """One nutrition label. Writer: ingestion.

    key is "<location_id>|<name>|<serving size>" (lowercased): the same dish at the
    same location is fetched once and re-fetched when older than the cache limit.
    Scoped per location because two halls can serve different recipes under one name.
    """

    __tablename__ = "nutrition"

    key: Mapped[str] = mapped_column(String(500), primary_key=True)
    location_id: Mapped[int] = mapped_column(
        ForeignKey("locations.id", ondelete="CASCADE"), index=True
    )
    source_detail_oid: Mapped[int] = mapped_column(Integer)
    serving_size: Mapped[str | None] = mapped_column(String(200))
    calories: Mapped[float | None] = mapped_column(Float)
    protein_g: Mapped[float | None] = mapped_column(Float)
    fat_g: Mapped[float | None] = mapped_column(Float)
    carbs_g: Mapped[float | None] = mapped_column(Float)
    sodium_mg: Mapped[float | None] = mapped_column(Float)
    nutrients_raw: Mapped[dict] = mapped_column(
        JSONB, default=dict
    )  # every row as printed, "Cholesterol": "NA"
    ingredients: Mapped[str | None] = mapped_column(Text)
    contains: Mapped[list] = mapped_column(
        JSONB, default=list
    )  # the label's "Contains:" names, as printed
    missing_fields: Mapped[list] = mapped_column(
        JSONB, default=list
    )  # flagged Incomplete or unparseable
    ingredient_flags: Mapped[dict] = mapped_column(
        JSONB, default=dict
    )  # possible allergens the ingredients mention, {"dairy": ["whey"]}; never confirmed
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class MenuItem(Base):
    """One dish on one menu. Writer: ingestion (replaced wholesale on each scrape).

    allergens = the item's icon traits plus its label's "Contains:" list.
    unrecognized_traits holds any icon or "Contains:" name we have no key for; the
    filter engine must treat a non-empty list as "data incomplete", not as safe.
    nutrition_key is NULL when no label was fetched or it failed verification.
    """

    __tablename__ = "menu_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    menu_id: Mapped[int] = mapped_column(
        ForeignKey("menus.id", ondelete="CASCADE"), index=True
    )
    detail_oid: Mapped[int] = mapped_column(Integer)
    name: Mapped[str] = mapped_column(String(300))
    course: Mapped[str | None] = mapped_column(String(200))  # station, e.g. "Deli"
    serving_size: Mapped[str | None] = mapped_column(String(200))
    traits_raw: Mapped[list] = mapped_column(
        JSONB, default=list
    )  # icon titles as published
    allergens: Mapped[list] = mapped_column(
        JSONB, default=list
    )  # normalized keys, see normalize.py
    diets: Mapped[list] = mapped_column(
        JSONB, default=list
    )  # halal / sustainable / vegan / vegetarian
    unrecognized_traits: Mapped[list] = mapped_column(JSONB, default=list)
    nutrition_key: Mapped[str | None] = mapped_column(
        ForeignKey("nutrition.key", ondelete="SET NULL")
    )

    menu: Mapped[Menu] = relationship(back_populates="items")
    nutrition: Mapped[Nutrition | None] = relationship()


class IngestRun(Base):
    """One run of the ingestion job: status, options, stats, errors. Writer: ingestion.

    The API can read the latest row to show how fresh the data is.
    """

    __tablename__ = "ingest_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(20))  # running / ok / partial / failed
    options: Mapped[dict] = mapped_column(JSONB, default=dict)
    stats: Mapped[dict] = mapped_column(JSONB, default=dict)
    errors: Mapped[list] = mapped_column(JSONB, default=list)


CROWD_LEVELS = ("not_busy", "moderate", "crowded")


class CrowdReport(Base):
    """One student's report of how busy a location is. Writer: backend (the API).

    Append-only: the API never updates a row, and the crowd level is computed from
    recent rows on read, so two reports at once can't race. Nothing about the
    reporter is stored.
    """

    __tablename__ = "crowd_reports"
    __table_args__ = (
        CheckConstraint(
            "level IN ('not_busy', 'moderate', 'crowded')",
            name="ck_crowd_reports_level",
        ),
        Index("ix_crowd_reports_location_id_created_at", "location_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    location_id: Mapped[int] = mapped_column(
        ForeignKey("locations.id", ondelete="CASCADE")
    )
    level: Mapped[str] = mapped_column(String(20))  # one of CROWD_LEVELS
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class LabelReview(Base):
    """A diet tag that NC State's own ingredients contradict, for a person to decide.
    Writer: ingestion (the scraper adds pending rows; the review command decides).

    A dish is a location plus its name (NetNutrition gives it a new item id on
    every menu). ingredients_hash pins the decision to the ingredient text it was
    made on: if NC State changes the ingredients, a new review is needed.
    Approved rows tell the API to remove `tags` from the dish; NC State's own
    data in menu_items is never changed.
    """

    __tablename__ = "label_reviews"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'approved', 'rejected')",
            name="ck_label_reviews_status",
        ),
        Index(
            "uq_label_reviews_dish_ingredients",
            "location_id",
            "dish",
            "ingredients_hash",
            unique=True,
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    location_id: Mapped[int] = mapped_column(
        ForeignKey("locations.id", ondelete="CASCADE")
    )
    dish: Mapped[str] = mapped_column(String(300))  # item name, lowercased
    item_name: Mapped[str] = mapped_column(String(300))  # as NC State shows it
    tags: Mapped[list] = mapped_column(JSONB)  # contradicted diet tags, ["vegan"]
    words: Mapped[list] = mapped_column(JSONB)  # ingredient words, ["chicken"]
    ingredients_hash: Mapped[str] = mapped_column(String(64))  # sha256 of the text
    status: Mapped[str] = mapped_column(String(10), default="pending")
    first_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decided_by: Mapped[str | None] = mapped_column(String(100))
    reason: Mapped[str | None] = mapped_column(Text)


class GroupSession(Base):
    """A shared group, joined by its short code (Project 3, M1). Writer: backend.

    No accounts and no cleanup job: the API treats a session past expires_at as
    gone (404), and expired rows are deleted when the next session is created.
    """

    __tablename__ = "group_sessions"
    __table_args__ = (
        CheckConstraint("expires_at > created_at", name="ck_group_sessions_expiry"),
    )

    code: Mapped[str] = mapped_column(String(8), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    members: Mapped[list["GroupMember"]] = relationship(
        back_populates="session",
        order_by="GroupMember.id",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class GroupMember(Base):
    """One person in a group session (Project 3, M1). Writer: backend.

    Stores only a nickname and the person's restrictions, in the same shape as
    a filter profile. The member token itself stays in that person's browser;
    only its sha256 is kept here, so the table can't be used to edit anyone.
    """

    __tablename__ = "group_members"
    __table_args__ = (
        UniqueConstraint(
            "session_code", "nickname", name="uq_group_members_session_nickname"
        ),
        UniqueConstraint("token_hash", name="uq_group_members_token_hash"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_code: Mapped[str] = mapped_column(
        ForeignKey("group_sessions.code", ondelete="CASCADE"), index=True
    )
    nickname: Mapped[str] = mapped_column(String(50))
    # {"avoid": [...], "diets": [...], "min_protein_g": ..., "max_calories": ...,
    #  "max_sodium_mg": ...}, checked against schemas/filters.py Profile on save
    restrictions: Mapped[dict] = mapped_column(JSONB, default=dict)
    token_hash: Mapped[str] = mapped_column(String(64))  # sha256 hex of the token

    session: Mapped[GroupSession] = relationship(back_populates="members")
