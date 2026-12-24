"""Add nullable food_serving_id foreign key to ingredient.

Revision ID: a1b2c3d4e5f7
Revises: f8a0b2c4d6e8
"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "a1b2c3d4e5f7"
down_revision = "f8a0b2c4d6e8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("ingredient") as batch_op:
        batch_op.add_column(sa.Column("food_serving_id", sa.Integer(), nullable=True))
        batch_op.create_foreign_key(
            "fk_ingredient_food_serving_id",
            "food_serving",
            ["food_serving_id"],
            ["id"],
        )


def downgrade() -> None:
    with op.batch_alter_table("ingredient") as batch_op:
        batch_op.drop_constraint("fk_ingredient_food_serving_id", type_="foreignkey")
        batch_op.drop_column("food_serving_id")
