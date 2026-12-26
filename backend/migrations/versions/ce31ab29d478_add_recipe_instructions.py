"""Add user-owned recipe instructions.

Revision ID: ce31ab29d478
Revises: ab12cd34ef56
"""
from alembic import op
import sqlalchemy as sa


revision = "ce31ab29d478"
down_revision = "ab12cd34ef56"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "recipe_instruction",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("recipe_id", sa.Integer(), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("text", sa.String(length=2000), nullable=False),
        sa.ForeignKeyConstraint(["recipe_id"], ["recipe.id"]),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("recipe_id", "ordinal", name="uq_recipe_instruction_ordinal"),
    )


def downgrade():
    op.drop_table("recipe_instruction")
