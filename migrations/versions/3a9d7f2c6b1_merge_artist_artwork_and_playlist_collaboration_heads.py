"""Merge the final artist-artwork and playlist-collaboration branches.

Revision ID: 3a9d7f2c6b1
Revises: 2d6a8b4c1e9f, d1a8c6e2b9f4
"""

from collections.abc import Sequence

revision: str = "3a9d7f2c6b1"
down_revision: str | Sequence[str] | None = (
    "2d6a8b4c1e9f",
    "d1a8c6e2b9f4",
)
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
