"""Rename the food vendor column to brand.

Revision ID: ab12cd34ef56
Revises: a1b2c3d4e5f7
"""
from alembic import op
import sqlalchemy as sa


revision = "ab12cd34ef56"
down_revision = "a1b2c3d4e5f7"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("food", schema=None) as batch_op:
        batch_op.alter_column(
            "vendor",
            new_column_name="brand",
            existing_type=sa.String(length=50),
        )


def downgrade():
    with op.batch_alter_table("food", schema=None) as batch_op:
        batch_op.alter_column(
            "brand",
            new_column_name="vendor",
            existing_type=sa.String(length=50),
        )
