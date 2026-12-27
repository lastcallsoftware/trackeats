"""Verify that renaming the serving table preserves records and foreign keys."""

import importlib.util
from datetime import date
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
import sqlalchemy as sa
import pytest


def test_food_serving_table_rename_preserves_data_and_links() -> None:
    path = Path(__file__).resolve().parents[2] / "migrations" / "versions" / "d6e8f0a2b4c6_rename_nutrition_alternative_to_food_serving.py"
    spec = importlib.util.spec_from_file_location("serving_migration", path)
    assert spec is not None and spec.loader is not None
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    metadata = sa.MetaData()
    food = sa.Table("food", metadata, sa.Column("id", sa.Integer, primary_key=True))
    nutrition = sa.Table("nutrition", metadata, sa.Column("id", sa.Integer, primary_key=True))
    # Freeze the historical schema so later model changes do not alter this test.
    old_serving = sa.Table(
        "nutrition_alternative", metadata,
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("food_id", sa.Integer, sa.ForeignKey("food.id"), nullable=False),
        sa.Column("nutrition_id", sa.Integer, sa.ForeignKey("nutrition.id"), nullable=False),
        sa.Column("serving_value", sa.Float, nullable=False),
        sa.Column("serving_unit", sa.String(50), nullable=False),
        sa.Column("serving_unit_kind", sa.String(6), nullable=False),
        sa.Column("ordinal", sa.Integer, nullable=False),
        sa.Column("is_primary", sa.Boolean, nullable=False),
    )
    engine = sa.create_engine("sqlite:///:memory:")
    with engine.begin() as connection:
        connection.execute(sa.text("PRAGMA foreign_keys=ON"))
        metadata.create_all(connection)
        connection.execute(food.insert().values(id=7))
        connection.execute(nutrition.insert().values(id=11))
        connection.execute(old_serving.insert().values(
            id=3, food_id=7, nutrition_id=11, serving_value=1.5,
            serving_unit="cup", serving_unit_kind="liquid", ordinal=0, is_primary=True,
        ))
        original = connection.execute(sa.select(old_serving)).one()

        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
            assert "nutrition_alternative" not in sa.inspect(connection).get_table_names()
            serving = sa.Table("food_serving", sa.MetaData(), autoload_with=connection)
            assert connection.execute(sa.select(serving)).one() == original
            assert {fk["referred_table"] for fk in sa.inspect(connection).get_foreign_keys("food_serving")} == {"food", "nutrition"}

            migration.downgrade()
            assert "food_serving" not in sa.inspect(connection).get_table_names()
            assert connection.execute(sa.select(old_serving)).one() == original


def test_food_serving_ownership_migration_backfills_and_enforces_owner() -> None:
    path = Path(__file__).resolve().parents[2] / "migrations" / "versions" / "f8a0b2c4d6e8_add_user_id_to_food_serving.py"
    spec = importlib.util.spec_from_file_location("serving_owner_migration", path)
    assert spec is not None and spec.loader is not None
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    engine = sa.create_engine("sqlite:///:memory:")
    with engine.begin() as connection:
        connection.execute(sa.text("PRAGMA foreign_keys=ON"))
        connection.execute(sa.text('CREATE TABLE user (id INTEGER PRIMARY KEY)'))
        connection.execute(sa.text('CREATE TABLE food (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES user(id))'))
        connection.execute(sa.text('CREATE TABLE food_serving (id INTEGER PRIMARY KEY, food_id INTEGER NOT NULL REFERENCES food(id))'))
        connection.execute(sa.text('INSERT INTO user (id) VALUES (5), (42)'))
        connection.execute(sa.text('INSERT INTO food (id, user_id) VALUES (7, 5), (8, 42)'))
        connection.execute(sa.text('INSERT INTO food_serving (id, food_id) VALUES (3, 7), (4, 8)'))

        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
            assert connection.execute(sa.text('SELECT id, food_id, user_id FROM food_serving ORDER BY id')).all() == [(3, 7, 5), (4, 8, 42)]
            columns = {column["name"]: column for column in sa.inspect(connection).get_columns("food_serving")}
            assert columns["user_id"]["nullable"] is False
            foreign_keys = sa.inspect(connection).get_foreign_keys("food_serving")
            assert any(fk["constrained_columns"] == ["user_id"] and fk["referred_table"] == "user" for fk in foreign_keys)

            for owner in (None, 999):
                with pytest.raises(sa.exc.IntegrityError):
                    with connection.begin_nested():
                        connection.execute(sa.text('INSERT INTO food_serving (id, food_id, user_id) VALUES (9, 7, :owner)'), {"owner": owner})

            migration.downgrade()
            assert "user_id" not in {column["name"] for column in sa.inspect(connection).get_columns("food_serving")}
            assert connection.execute(sa.text('SELECT id, food_id FROM food_serving ORDER BY id')).all() == [(3, 7), (4, 8)]


def test_daily_log_history_migration_detaches_recipe_and_backfills_snapshots() -> None:
    path = Path(__file__).resolve().parents[2] / "migrations" / "versions" / "9b7d2c4e6f80_snapshot_daily_log_source.py"
    spec = importlib.util.spec_from_file_location("daily_log_history_migration", path)
    assert spec is not None and spec.loader is not None
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    metadata = sa.MetaData()
    user = sa.Table("user", metadata, sa.Column("id", sa.Integer, primary_key=True))
    nutrition = sa.Table(
        "nutrition", metadata,
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("serving_size_description", sa.String(50), nullable=False),
        sa.Column("calories", sa.Numeric(7, 2), nullable=False),
    )
    recipe = sa.Table(
        "recipe", metadata,
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("name", sa.String(50), nullable=False),
    )
    daily_log_item = sa.Table(
        "daily_log_item", metadata,
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("date", sa.Date, nullable=False),
        sa.Column("recipe_id", sa.Integer, sa.ForeignKey("recipe.id")),
        sa.Column("nutrition_id", sa.Integer, sa.ForeignKey("nutrition.id")),
        sa.Column("servings", sa.Float, nullable=False),
        sa.Column("ordinal", sa.Integer, nullable=False),
        sa.Column("price", sa.Float),
    )
    engine = sa.create_engine("sqlite:///:memory:")
    with engine.begin() as connection:
        connection.execute(sa.text("PRAGMA foreign_keys=ON"))
        metadata.create_all(connection)
        connection.execute(user.insert().values(id=1))
        connection.execute(nutrition.insert().values(
            id=10, user_id=1, serving_size_description="1 cup", calories=40,
        ))
        connection.execute(recipe.insert().values(id=20, name="Old smoothie"))
        connection.execute(daily_log_item.insert().values(
            id=30, user_id=1, date=date(2026, 1, 1), recipe_id=20, nutrition_id=10,
            servings=1.5, ordinal=0, price=6.0,
        ))

        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()

        migrated = sa.Table("daily_log_item", sa.MetaData(), autoload_with=connection)
        entry = connection.execute(sa.select(migrated)).mappings().one()
        assert entry["recipe_name"] == "Old smoothie"
        assert entry["original_servings"] == 1.5
        assert entry["original_price"] == 6.0
        assert entry["original_nutrition_id"] != entry["nutrition_id"]
        foreign_keys = sa.inspect(connection).get_foreign_keys("daily_log_item")
        assert all(fk["referred_table"] != "recipe" for fk in foreign_keys)
        assert any(
            fk["constrained_columns"] == ["original_nutrition_id"]
            and fk["referred_table"] == "nutrition"
            for fk in foreign_keys
        )

        connection.execute(recipe.delete().where(recipe.c.id == 20))
        assert connection.execute(
            sa.select(migrated.c.recipe_id, migrated.c.recipe_name).where(migrated.c.id == 30)
        ).one() == (20, "Old smoothie")

        with Operations.context(MigrationContext.configure(connection)):
            migration.downgrade()
        legacy = sa.Table("daily_log_item", sa.MetaData(), autoload_with=connection)
        assert "recipe_name" not in legacy.c
        assert connection.execute(sa.select(legacy.c.recipe_id)).scalar_one() is None
