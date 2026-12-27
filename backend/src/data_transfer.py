"""Versioned snapshots of user-owned application data, not login credentials."""

from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from enum import Enum
from math import isfinite
from typing import Any, cast

from sqlalchemy import Column, Table, func, or_, types
from sqlalchemy.sql import Select

from models import (
    DailyLogItem, Food, FoodServing, Ingredient, Nutrition, Preferences,
    Recipe, RecipeInstruction, User, db,
)

FORMAT_VERSION = 4
FORMAT_NAME = "trackeats-data"


def _table(model: Any) -> Table:
    return cast(Table, model.__table__)


# Parents precede dependents for inserts; deletes use the reverse order.
TABLES = tuple(_table(model) for model in (
    Preferences, Nutrition, Food, Recipe, RecipeInstruction, FoodServing, Ingredient, DailyLogItem,
))
USER_FIELDS = ("id", "username", "created_at", "seed_requested", "seed_version", "seeded_at")
USER_TABLE = _table(User)
REFERENCED_TABLES = (
    Nutrition.__tablename__,
    Food.__tablename__,
    Recipe.__tablename__,
    FoodServing.__tablename__,
)


class TransferError(ValueError):
    """A file cannot be restored to the requested accounts."""


def _json_value(value: Any) -> Any:
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, Enum):
        return value.name
    return value


def _rows(table: Table, user_ids: Select[tuple[int]]) -> list[dict[str, Any]]:
    statement = db.select(table).where(table.c.user_id.in_(user_ids)).order_by(table.c.id)
    return [
        {key: _json_value(value) for key, value in row.items()}
        for row in db.session.execute(statement).mappings()
    ]


def export_data(user_id: int | None) -> dict[str, Any]:
    accounts = db.select(User).order_by(User.id)
    user_ids = db.select(User.id)
    if user_id is not None:
        accounts = accounts.where(User.id == user_id)
        user_ids = user_ids.where(User.id == user_id)
    return {
        "format": FORMAT_NAME,
        "version": FORMAT_VERSION,
        "user": [
            {key: _json_value(getattr(user, key)) for key in USER_FIELDS}
            for user in db.session.scalars(accounts)
        ],
        **{table.name: _rows(table, user_ids) for table in TABLES},
    }


def _column_value(column: Column[Any], value: Any) -> Any:
    """Decode snapshot values without relying on the database to coerce them."""
    if value is None and column.nullable:
        return None
    kind = column.type
    try:
        if isinstance(kind, types.Boolean) and type(value) is bool:
            return value
        if isinstance(kind, types.Integer) and type(value) is int and -(2**31) <= value < 2**31:
            return value
        if isinstance(kind, types.Float) and type(value) in (int, float) and isfinite(cast(int | float, value)):
            return value
        if isinstance(kind, types.Numeric) and not isinstance(kind, types.Float) and type(value) in (str, int, float):
            number = Decimal(str(value))
            if number.is_finite() and kind.precision is not None and kind.scale is not None \
                    and number.copy_abs() < 10 ** (kind.precision - kind.scale):
                return number
        if isinstance(kind, types.DateTime) and isinstance(value, str):
            timestamp = datetime.fromisoformat(value)
            if timestamp.tzinfo is None:
                return timestamp
        if isinstance(kind, types.Date) and isinstance(value, str):
            return date.fromisoformat(value)
        if isinstance(kind, types.Enum) and isinstance(value, str) and value in kind.enums:
            return kind.enum_class[value] if kind.enum_class else value
        if isinstance(kind, types.String) and not isinstance(kind, types.Enum):
            if isinstance(value, str) and (kind.length is None or len(value) <= kind.length):
                return value
        if isinstance(kind, types.JSON) and isinstance(value, dict):
            return cast(dict[str, Any], value)
    except (ValueError, InvalidOperation, OverflowError):
        pass
    raise TransferError(f"Invalid {column.table.name}.{column.name} value")


def _section(payload: dict[str, Any], table: Table, fields: tuple[str, ...]) -> dict[int, dict[str, Any]]:
    entries = payload.get(table.name)
    if not isinstance(entries, list):
        raise TransferError(f"Missing or invalid {table.name} section")
    rows: dict[int, dict[str, Any]] = {}
    for raw in cast(list[Any], entries):
        if not isinstance(raw, dict):
            raise TransferError(f"Invalid fields in the {table.name} section")
        raw_row = cast(dict[str, Any], raw)
        if set(raw_row) != set(fields):
            raise TransferError(f"Invalid fields in the {table.name} section")
        row = {field: _column_value(table.c[field], raw_row[field]) for field in fields}
        if row["id"] <= 0 or row["id"] in rows:
            raise TransferError(f"Invalid or duplicate ID in the {table.name} section")
        rows[row["id"]] = row
    return rows


def _normalize_legacy_daily_logs(
    logs: dict[int, dict[str, Any]],
    recipes: dict[int, dict[str, Any]],
    nutrition: dict[int, dict[str, Any]],
) -> None:
    """Add independent log-time snapshots when importing older backup formats."""
    next_nutrition_id = max(nutrition, default=0) + 1
    for row in logs.values():
        recipe = recipes.get(row["recipe_id"])
        row["recipe_name"] = recipe["name"] if recipe else None
        row["original_servings"] = row["servings"]
        row["original_price"] = row["price"] or 0
        source_nutrition_id = row["nutrition_id"]
        if source_nutrition_id is None:
            row["original_nutrition_id"] = None
            continue
        source_nutrition = nutrition.get(source_nutrition_id)
        if source_nutrition is None:
            raise TransferError("Missing or out-of-account reference in daily_log_item.nutrition_id")
        nutrition[next_nutrition_id] = {**source_nutrition, "id": next_nutrition_id}
        row["original_nutrition_id"] = next_nutrition_id
        next_nutrition_id += 1


def _references(table: Table) -> dict[str, str]:
    return {
        fk.parent.name: fk.column.table.name
        for fk in table.foreign_keys
        if fk.parent.name != "user_id"
    }


def _prepare_additive_import(
    rows: dict[str, dict[int, dict[str, Any]]],
    destinations: dict[int, int],
) -> tuple[dict[int, int], dict[int, int]]:
    """Keep existing unique records and return reused food and food_serving ID maps."""
    preferences = rows[Preferences.__tablename__]
    for row_id, row in list(preferences.items()):
        existing = db.session.scalar(db.select(Preferences.id).where(
            Preferences.user_id == destinations[row["user_id"]],
            Preferences.context == row["context"],
        ))
        if existing is not None:
            del preferences[row_id]

    # Use database comparisons so lookups follow the same collation as the unique key.
    reused_foods: dict[int, int] = {}
    for food_id, row in rows[Food.__tablename__].items():
        if row["source"] is None or row["fdc_id"] is None:
            continue
        existing = db.session.scalar(db.select(Food.id).where(
            Food.user_id == destinations[row["user_id"]],
            Food.source == row["source"],
            Food.fdc_id == row["fdc_id"],
        ))
        if existing is not None:
            reused_foods[food_id] = existing

    # A reused food keeps its existing servings and primary serving. Avoid
    # importing unused nutrition from the skipped servings, but keep snapshots
    # still referenced by the imported recipes or logs. Also map any skipped
    # serving IDs that imported ingredients reference onto a matching serving on
    # the reused food (by value/unit/kind, or primary if is_primary).
    servings = rows[FoodServing.__tablename__]
    reused_servings: dict[int, int] = {}
    existing_servings_by_food: dict[int, list[FoodServing]] = {}
    if reused_foods:
        for existing_serving in db.session.scalars(
            db.select(FoodServing).where(FoodServing.food_id.in_(list(reused_foods.values())))
        ):
            existing_servings_by_food.setdefault(existing_serving.food_id, []).append(existing_serving)

    skipped_nutrition: set[int] = set()
    skipped_servings: dict[int, dict[str, Any]] = {}
    for row_id, row in list(servings.items()):
        if row["food_id"] in reused_foods:
            skipped_nutrition.add(row["nutrition_id"])
            skipped_servings[row_id] = row
            target_food_id = reused_foods[row["food_id"]]
            candidates = existing_servings_by_food.get(target_food_id, [])
            match = next(
                (
                    s for s in candidates
                    if s.serving_value == row["serving_value"]
                    and s.serving_unit == row["serving_unit"]
                    and s.serving_unit_kind == row["serving_unit_kind"]
                ),
                None,
            )
            if match is None and row["is_primary"]:
                match = next((s for s in candidates if s.is_primary), None)
            if match is not None:
                reused_servings[row_id] = match.id
            del servings[row_id]

    for ingredient_row in rows[Ingredient.__tablename__].values():
        serving_ref = ingredient_row.get("food_serving_id")
        if serving_ref in skipped_servings and serving_ref not in reused_servings:
            ingredient_row["food_serving_id"] = None

    for table_name in (FoodServing.__tablename__, Recipe.__tablename__):
        skipped_nutrition.difference_update(row["nutrition_id"] for row in rows[table_name].values())
    for row in rows[DailyLogItem.__tablename__].values():
        skipped_nutrition.difference_update(
            (row["nutrition_id"], row["original_nutrition_id"])
        )
    for nutrition_id in skipped_nutrition:
        del rows[Nutrition.__tablename__][nutrition_id]

    # Append each day's imported entries in their original order without changing
    # the ordinals already used by the destination's entries.
    logs = rows[DailyLogItem.__tablename__]
    if logs:
        last_ordinals = db.session.execute(
            db.select(DailyLogItem.user_id, DailyLogItem.date, func.max(DailyLogItem.ordinal))
            .where(DailyLogItem.user_id.in_(list(destinations.values())))
            .group_by(DailyLogItem.user_id, DailyLogItem.date)
        )
        last_by_day = {(owner, day): ordinal for owner, day, ordinal in last_ordinals}
        for row in sorted(logs.values(), key=lambda entry: (entry["ordinal"], entry["id"])):
            day = (destinations[row["user_id"]], row["date"])
            ordinal = last_by_day.get(day, -1) + 1
            row["ordinal"] = last_by_day[day] = ordinal
    return reused_foods, reused_servings


def _delete_destination_data(targets: list[int], recipe: Table) -> None:
    # Refuse replacement if legacy data outside the scope depends on a row
    # being deleted. In particular, some installed schemas cascade food servings.
    for table in TABLES:
        for key, referenced_table in _references(table).items():
            parent = db.metadata.tables[referenced_table].alias()
            dependent = db.select(table.c.id).join(parent, table.c[key] == parent.c.id).where(
                parent.c.user_id.in_(targets),
                or_(table.c.user_id.not_in(targets), table.c.user_id.is_(None)),
            ).limit(1)
            if db.session.scalar(dependent) is not None:
                raise TransferError("Data outside the selected accounts depends on rows in this import")

    db.session.execute(recipe.update().where(recipe.c.user_id.in_(targets)).values(parent_recipe_id=None))
    for table in reversed(TABLES):
        db.session.execute(table.delete().where(table.c.user_id.in_(targets)))


def import_data(payload: Any, user_id: int | None, *, own_only: bool, additive: bool = False) -> int:
    """Import app data into existing accounts in the caller's transaction."""
    if not isinstance(payload, dict):
        raise TransferError("Not a supported TrackEats data file")
    data = cast(dict[str, Any], payload)
    if (
        data.get("format") != FORMAT_NAME
        or type(data.get("version")) is not int
        or data["version"] not in (1, 2, 3, FORMAT_VERSION)
    ):
        raise TransferError("Not a supported TrackEats data file")
    source_users = _section(data, USER_TABLE, USER_FIELDS)
    if not source_users:
        raise TransferError("This file contains no accounts")
    if own_only and (user_id is None or len(source_users) != 1):
        raise TransferError("Choose a data file containing one account")

    # A single-account file can be restored to an explicit destination. For
    # bulk backups, require the original account identities to avoid guessing
    # which source data should replace each destination's data.
    remap_owner = user_id is not None and len(source_users) == 1
    if user_id is None:
        destinations = {source_id: source_id for source_id in source_users}
    elif remap_owner:
        destinations = {next(iter(source_users)): user_id}
    elif user_id in source_users:
        destinations = {user_id: user_id}
    else:
        raise TransferError("Export the source account separately to import it into a different account")
    sources_by_target = {target: source_users[source] for source, target in destinations.items()}
    targets = sorted(sources_by_target)

    users = list(db.session.scalars(
        db.select(User).where(User.id.in_(targets)).order_by(User.id).with_for_update()
    ))
    if len(users) != len(targets):
        raise TransferError("A destination account does not exist on this server")
    if not remap_owner and any(
        (user.username, user.created_at) != (
            sources_by_target[user.id]["username"], sources_by_target[user.id]["created_at"]
        )
        for user in users
    ):
        raise TransferError("The accounts in this file do not match the selected accounts on this server")

    # Uploaded IDs identify records only within the file. No foreign key may
    # point into another account or fall back to a live row with the same ID.
    rows_by_table: dict[str, dict[int, dict[str, Any]]] = {}
    for table in TABLES:
        if table.name == RecipeInstruction.__tablename__ and data["version"] == 1:
            rows = {}
        elif table.name == Recipe.__tablename__ and data["version"] < 3:
            fields = tuple(column.name for column in table.columns if column.name != "comments")
            rows = _section(data, table, fields)
            for row in rows.values():
                row["comments"] = None
        elif table.name == DailyLogItem.__tablename__ and data["version"] < 4:
            new_fields = {
                "recipe_name",
                "original_servings",
                "original_price",
                "original_nutrition_id",
            }
            current_fields = tuple(table.c.keys())
            section = data.get(table.name)
            has_current_fields = (
                isinstance(section, list)
                and all(isinstance(row, dict) and set(row) == set(current_fields) for row in section)
            )
            if has_current_fields:
                rows = _section(data, table, current_fields)
            else:
                fields = tuple(column.name for column in table.columns if column.name not in new_fields)
                rows = _section(data, table, fields)
                _normalize_legacy_daily_logs(
                    rows,
                    rows_by_table[Recipe.__tablename__],
                    rows_by_table[Nutrition.__tablename__],
                )
        else:
            rows = _section(data, table, tuple(table.c.keys()))
        if any(row["user_id"] not in source_users for row in rows.values()):
            raise TransferError(f"Unknown account in the {table.name} section")
        rows_by_table[table.name] = {key: row for key, row in rows.items() if row["user_id"] in destinations}
    for table in TABLES:
        for key, referenced_table in _references(table).items():
            for row in rows_by_table[table.name].values():
                if row[key] is not None:
                    target = rows_by_table[referenced_table].get(row[key])
                    if target is None or target["user_id"] != row["user_id"]:
                        raise TransferError(f"Missing or out-of-account reference in {table.name}.{key}")

    recipe = _table(Recipe)
    new_ids: dict[str, dict[int, int]] = {name: {} for name in REFERENCED_TABLES}
    if additive:
        new_ids[Food.__tablename__], new_ids[FoodServing.__tablename__] = _prepare_additive_import(
            rows_by_table, destinations
        )
    else:
        _delete_destination_data(targets, recipe)

    parents: list[tuple[int, int]] = []
    for table in TABLES:
        references = _references(table)
        values: list[dict[str, Any]] = []
        for old_id, row in rows_by_table[table.name].items():
            if old_id in new_ids.get(table.name, {}):
                continue
            record = {key: value for key, value in row.items() if key != "id"}
            record["user_id"] = destinations[row["user_id"]]
            # Variations can be listed before their parents, so link them after all recipes exist.
            parent_id = record.pop("parent_recipe_id", None)
            for key, target_table in references.items():
                ref = record.get(key)
                record[key] = new_ids[target_table][ref] if ref is not None else None
            if table.name == DailyLogItem.__tablename__ and record.get("recipe_id") is not None:
                record["recipe_id"] = new_ids[Recipe.__tablename__].get(
                    record["recipe_id"],
                    record["recipe_id"],
                )
            if table.name in new_ids:
                result = db.session.execute(table.insert().values(record))
                record_id = cast(int, cast(Any, result).inserted_primary_key[0])
                new_ids[table.name][old_id] = record_id
                if parent_id is not None:
                    parents.append((record_id, parent_id))
            else:
                values.append(record)
        if values:
            db.session.execute(table.insert(), values)
    for child_id, parent_id in parents:
        db.session.execute(recipe.update().where(recipe.c.id == child_id).values(
            parent_recipe_id=new_ids[recipe.name][parent_id]
        ))

    if not additive:
        for user in users:
            source = sources_by_target[user.id]
            user.seed_requested = source["seed_requested"]
            user.seed_version = source["seed_version"]
            user.seeded_at = source["seeded_at"]
    return len(users)
