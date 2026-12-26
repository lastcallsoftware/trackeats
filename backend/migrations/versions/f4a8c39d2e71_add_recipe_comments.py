"""Add general comments to recipes.

Revision ID: f4a8c39d2e71
Revises: ce31ab29d478
"""
from alembic import op
import sqlalchemy as sa


revision = "f4a8c39d2e71"
down_revision = "ce31ab29d478"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("recipe", sa.Column("comments", sa.Text(), nullable=True))


def downgrade():
    op.drop_column("recipe", "comments")
