"""group sessions: shared groups joined by a short code (Project 3, M1)

Revision ID: 0006
Revises: 0005
Create Date: 2026-11-28
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "group_sessions",
        sa.Column("code", sa.String(8), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("expires_at > created_at", name="ck_group_sessions_expiry"),
        sa.PrimaryKeyConstraint("code"),
    )
    op.create_table(
        "group_members",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("session_code", sa.String(8), nullable=False),
        sa.Column("nickname", sa.String(50), nullable=False),
        sa.Column("restrictions", postgresql.JSONB(), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False),
        sa.ForeignKeyConstraint(
            ["session_code"], ["group_sessions.code"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "session_code", "nickname", name="uq_group_members_session_nickname"
        ),
        sa.UniqueConstraint("token_hash", name="uq_group_members_token_hash"),
    )
    op.create_index("ix_group_members_session_code", "group_members", ["session_code"])


def downgrade():
    op.drop_table("group_members")
    op.drop_table("group_sessions")
