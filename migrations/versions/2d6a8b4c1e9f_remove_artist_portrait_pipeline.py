"""remove artist portrait pipeline metadata

Revision ID: 2d6a8b4c1e9f
Revises: 8c4d2e7a1b9f
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "2d6a8b4c1e9f"
down_revision: str | Sequence[str] | None = "8c4d2e7a1b9f"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_artist_profiles_artwork_worker")
    for column in (
        "artwork_temporary_url",
        "artwork_lease_until",
        "artwork_next_retry_at",
        "artwork_attempts",
        "artwork_status",
        "has_profile_picture",
        "artwork_credit",
        "artwork_license",
        "artwork_source_page_url",
        "artwork_source_url",
        "artwork_artist_qid",
        "artwork_object_key",
    ):
        op.execute(f"ALTER TABLE artist_profiles DROP COLUMN IF EXISTS {column}")


def downgrade() -> None:
    op.add_column("artist_profiles", sa.Column("artwork_object_key", sa.Text(), nullable=True))
    op.add_column("artist_profiles", sa.Column("artwork_artist_qid", sa.String(32), nullable=True))
    op.add_column("artist_profiles", sa.Column("artwork_source_url", sa.Text(), nullable=True))
    op.add_column("artist_profiles", sa.Column("artwork_source_page_url", sa.Text(), nullable=True))
    op.add_column("artist_profiles", sa.Column("artwork_license", sa.String(120), nullable=True))
    op.add_column("artist_profiles", sa.Column("artwork_credit", sa.Text(), nullable=True))
    op.add_column("artist_profiles", sa.Column("has_profile_picture", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("artist_profiles", sa.Column("artwork_status", sa.String(24), nullable=False, server_default="missing"))
    op.add_column("artist_profiles", sa.Column("artwork_attempts", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("artist_profiles", sa.Column("artwork_next_retry_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("artist_profiles", sa.Column("artwork_lease_until", sa.DateTime(timezone=True), nullable=True))
    op.add_column("artist_profiles", sa.Column("artwork_temporary_url", sa.Text(), nullable=True))
    op.create_index("ix_artist_profiles_artwork_worker", "artist_profiles", ["artwork_status", "artwork_next_retry_at", "artwork_lease_until"])
