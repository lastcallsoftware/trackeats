"""Preserve daily-log snapshots independently of their source recipes.

Revision ID: 9b7d2c4e6f80
Revises: f4a8c39d2e71
"""
from alembic import op
import sqlalchemy as sa


revision = "9b7d2c4e6f80"
down_revision = "f4a8c39d2e71"
branch_labels = None
depends_on = None


_FK_NAMING_CONVENTION = {
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
}


def _foreign_key_name(table_name: str, column_name: str, referred_table: str) -> str:
    foreign_keys = sa.inspect(op.get_bind()).get_foreign_keys(table_name)
    foreign_key = next(
        foreign_key
        for foreign_key in foreign_keys
        if foreign_key["constrained_columns"] == [column_name]
        and foreign_key["referred_table"] == referred_table
    )
    return foreign_key["name"] or f"fk_{table_name}_{column_name}_{referred_table}"


def upgrade() -> None:
    op.add_column("daily_log_item", sa.Column("recipe_name", sa.String(length=50), nullable=True))
    op.add_column("daily_log_item", sa.Column("original_servings", sa.Float(), nullable=True))
    op.add_column("daily_log_item", sa.Column("original_price", sa.Float(), nullable=True))
    op.add_column("daily_log_item", sa.Column("original_nutrition_id", sa.Integer(), nullable=True))

    bind = op.get_bind()
    metadata = sa.MetaData()
    daily_log_item = sa.Table("daily_log_item", metadata, autoload_with=bind)
    nutrition = sa.Table("nutrition", metadata, autoload_with=bind)
    recipe = sa.Table("recipe", metadata, autoload_with=bind)

    bind.execute(
        daily_log_item.update().values(
            original_servings=daily_log_item.c.servings,
            original_price=sa.func.coalesce(daily_log_item.c.price, 0),
        )
    )
    bind.execute(
        daily_log_item.update()
        .where(daily_log_item.c.recipe_id.is_not(None))
        .values(
            recipe_name=sa.select(recipe.c.name)
            .where(recipe.c.id == daily_log_item.c.recipe_id)
            .scalar_subquery()
        )
    )

    for entry in bind.execute(
        sa.select(daily_log_item.c.id, daily_log_item.c.nutrition_id)
    ).mappings():
        if entry["nutrition_id"] is None:
            continue
        source_snapshot = bind.execute(
            sa.select(nutrition).where(nutrition.c.id == entry["nutrition_id"])
        ).mappings().one_or_none()
        if source_snapshot is None:
            continue
        copied_values = {
            column.name: source_snapshot[column.name]
            for column in nutrition.columns
            if column.name != "id"
        }
        copied_snapshot = bind.execute(nutrition.insert().values(**copied_values))
        bind.execute(
            daily_log_item.update()
            .where(daily_log_item.c.id == entry["id"])
            .values(original_nutrition_id=copied_snapshot.inserted_primary_key[0])
        )

    recipe_fk_name = _foreign_key_name("daily_log_item", "recipe_id", "recipe")
    with op.batch_alter_table(
        "daily_log_item",
        naming_convention=_FK_NAMING_CONVENTION,
    ) as batch_op:
        batch_op.drop_constraint(recipe_fk_name, type_="foreignkey")
        batch_op.alter_column("original_servings", existing_type=sa.Float(), nullable=False)
        batch_op.alter_column("original_price", existing_type=sa.Float(), nullable=False)
        batch_op.create_foreign_key(
            "fk_daily_log_item_original_nutrition_id",
            "nutrition",
            ["original_nutrition_id"],
            ["id"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    metadata = sa.MetaData()
    daily_log_item = sa.Table("daily_log_item", metadata, autoload_with=bind)
    nutrition = sa.Table("nutrition", metadata, autoload_with=bind)
    recipe = sa.Table("recipe", metadata, autoload_with=bind)
    original_nutrition_ids = [
        row[0]
        for row in bind.execute(
            sa.select(daily_log_item.c.original_nutrition_id)
            .where(daily_log_item.c.original_nutrition_id.is_not(None))
        )
    ]

    bind.execute(
        daily_log_item.update()
        .where(daily_log_item.c.recipe_id.is_not(None))
        .where(
            ~sa.select(recipe.c.id)
            .where(recipe.c.id == daily_log_item.c.recipe_id)
            .exists()
        )
        .values(recipe_id=None)
    )

    with op.batch_alter_table(
        "daily_log_item",
        naming_convention=_FK_NAMING_CONVENTION,
    ) as batch_op:
        batch_op.drop_constraint(
            "fk_daily_log_item_original_nutrition_id",
            type_="foreignkey",
        )
        batch_op.drop_column("original_nutrition_id")
        batch_op.drop_column("original_price")
        batch_op.drop_column("original_servings")
        batch_op.drop_column("recipe_name")
        batch_op.create_foreign_key(
            "fk_daily_log_item_recipe_id_recipe",
            "recipe",
            ["recipe_id"],
            ["id"],
        )

    if original_nutrition_ids:
        bind.execute(
            nutrition.delete().where(nutrition.c.id.in_(original_nutrition_ids))
        )
