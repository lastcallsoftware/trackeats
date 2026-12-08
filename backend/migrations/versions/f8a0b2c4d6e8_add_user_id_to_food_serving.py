"""Add required user ownership to food servings.

Revision ID: f8a0b2c4d6e8
Revises: e7f9a1b3c5d7
"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "f8a0b2c4d6e8"
down_revision = "e7f9a1b3c5d7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("food_serving", sa.Column("user_id", sa.Integer(), nullable=True))

    # Existing servings inherit ownership from their food before it is required.
    op.execute(sa.text(
        "UPDATE food_serving SET user_id = "
        "(SELECT food.user_id FROM food WHERE food.id = food_serving.food_id)"
    ))

    with op.batch_alter_table("food_serving") as batch_op:
        batch_op.alter_column("user_id", existing_type=sa.Integer(), nullable=False)
        batch_op.create_foreign_key("fk_food_serving_user_id", "user", ["user_id"], ["id"])


def downgrade() -> None:
    with op.batch_alter_table("food_serving") as batch_op:
        batch_op.drop_constraint("fk_food_serving_user_id", type_="foreignkey")
        batch_op.drop_column("user_id")
