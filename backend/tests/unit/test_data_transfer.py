"""Data transfer through the HTTP API with signed tokens and real foreign keys."""

from collections.abc import Iterator
from datetime import date, datetime
from decimal import Decimal
from typing import Any

import pytest
from flask import Flask
from flask_jwt_extended import JWTManager, create_access_token
from sqlalchemy import text

import models
import routes

STAMP = datetime(2026, 1, 2, 13, 14, 15)
MEMBER, OTHER, ADMIN, GUEST = 10, 20, 30, 40


@pytest.fixture
def transfer_app(monkeypatch: pytest.MonkeyPatch) -> Iterator[Flask]:
    app = Flask(__name__)
    app.config.update(
        TESTING=True,
        SQLALCHEMY_DATABASE_URI="sqlite:///:memory:",
        JWT_SECRET_KEY="trackeats-data-transfer-test-signing-key",
    )
    models.db.init_app(app)
    JWTManager(app)
    app.register_blueprint(routes.bp)
    monkeypatch.setattr(
        models.User, "get_id_by_email",
        staticmethod(lambda identity: int(identity) if identity.isdecimal() else None),
    )

    with app.app_context():
        db = models.db
        db.session.execute(text("PRAGMA foreign_keys = ON"))
        db.create_all()
        for user_id, username in [(MEMBER, "member"), (OTHER, "other"), (ADMIN, "admin"), (GUEST, "guest")]:
            db.session.execute(db.insert(models.User).values(
                id=user_id, username=username, status=models.UserStatus.confirmed, created_at=STAMP,
                password_hash="private-hash", confirmation_token="private-confirmation",
                reset_token="private-reset", encrypted_email_addr=b"private-email",
                seed_requested=False, seed_version=2, seeded_at=STAMP,
                oauth_provider="apple" if user_id == MEMBER else None,
                oauth_id="private-subject" if user_id == MEMBER else None,
            ))
        for user_id in (MEMBER, OTHER, GUEST):
            db.session.execute(db.insert(models.Food).values(
                id=user_id, user_id=user_id, name=f"Food {user_id}", brand="Store",
                group=models.FoodGroup.other, servings=2, unit_type="liquid",
                density=None, price=8.50, price_date=date(2026, 1, 2), last_synced_at=STAMP,
                source="USDA", fdc_id=999, fdc_data_type="Foundation",
            ))
        for offset, calories in enumerate(("14.25", "28.50", "82.00", "36.25", "900.00")):
            db.session.execute(db.insert(models.Nutrition).values(
                id=100 + offset, user_id=MEMBER, serving_size_description="Serving",
                calories=Decimal(calories), calcium_mg=None,
            ))
        for offset in range(2):
            db.session.execute(db.insert(models.FoodServing).values(
                user_id=MEMBER, food_id=MEMBER, nutrition_id=100 + offset,
                serving_value=offset + 1, serving_unit="cup", serving_unit_kind="liquid",
                ordinal=offset, is_primary=(offset == 0),
            ))
        for recipe_id, nutrition_id, name, parent_id in (
            (55, 102, "Base recipe", None), (54, None, "Variation", 55),
        ):
            db.session.execute(db.insert(models.Recipe).values(
                user_id=MEMBER, id=recipe_id, name=name, total_yield="2 bowls",
                nutrition_id=nutrition_id, parent_recipe_id=parent_id, servings=2,
                comments="Best chilled overnight." if recipe_id == 55 else None,
            ))
        db.session.execute(db.insert(models.Ingredient).values(
            user_id=MEMBER, recipe_id=55, food_ingredient_id=MEMBER,
            ordinal=3, servings=2, summary="From the pantry",
        ))
        db.session.execute(db.insert(models.Ingredient).values(
            user_id=MEMBER, recipe_id=54, recipe_ingredient_id=55, ordinal=7, servings=1,
        ))
        db.session.execute(db.insert(models.RecipeInstruction).values(
            user_id=MEMBER, recipe_id=55, ordinal=0, text="Bring to a boil.",
        ))
        db.session.execute(db.insert(models.RecipeInstruction).values(
            user_id=MEMBER, recipe_id=55, ordinal=1, text="Simmer until tender.",
        ))
        db.session.execute(db.insert(models.DailyLogItem).values(
            user_id=MEMBER, date=date(2026, 1, 2), food_id=MEMBER,
            nutrition_id=103, original_nutrition_id=103, original_servings=4,
            original_price=1.25, notes="Historical snapshot", ordinal=8, servings=4, price=1.25,
        ))
        db.session.execute(db.insert(models.Preferences).values(
            user_id=MEMBER, context="foods.columns", preferences={"visible": ["name", "brand"]},
        ))
        db.session.commit()
        yield app


def _headers(user_id: int | str = MEMBER, role: str = "user") -> dict[str, str]:
    jwt = create_access_token(identity=str(user_id), additional_claims={"roles": [role]})
    return {"Authorization": f"Bearer {jwt}"}


def _export(app: Flask, path: str = "/api/data/export", **kwargs: Any) -> dict[str, Any]:
    response = app.test_client().get(path, headers=_headers(**kwargs))
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    assert response.headers["Content-Disposition"].endswith('.json"')
    return response.get_json()


def _prepare_catalog(monkeypatch: pytest.MonkeyPatch) -> None:
    catalog_user_id = 50
    monkeypatch.setattr(routes, "_get_catalog_user_id", lambda: catalog_user_id)
    db = models.db
    db.session.execute(db.insert(models.User).values(
        id=catalog_user_id, username="catalog", status=models.UserStatus.confirmed, created_at=STAMP,
        seed_requested=False, seed_version=1,
    ))
    db.session.execute(db.insert(models.Nutrition).values(
        id=900, user_id=catalog_user_id, serving_size_description="Serving", calories=Decimal("50.00"),
    ))
    db.session.execute(db.insert(models.Food).values(
        id=500, user_id=catalog_user_id, group=models.FoodGroup.dairy, name="Catalog food",
        brand="Catalog", servings=1, starter_food=False, source="USDA", fdc_id=123,
    ))
    db.session.execute(db.insert(models.FoodServing).values(
        user_id=catalog_user_id, food_id=500, nutrition_id=900, serving_value=1,
        serving_unit="serving", serving_unit_kind="solid", ordinal=0, is_primary=True,
    ))
    db.session.commit()


def test_admin_can_export_and_import_catalog_snapshot(transfer_app: Flask, monkeypatch: pytest.MonkeyPatch) -> None:
    _prepare_catalog(monkeypatch)
    client = transfer_app.test_client()
    headers = _headers(ADMIN, "admin")

    backup = _export(transfer_app, "/api/catalog/food/export", user_id=ADMIN, role="admin")
    assert backup["scope"] == "catalog"
    assert backup["format"] == "trackeats-data"
    assert {user["id"] for user in backup["user"]} == {50}
    assert {food["id"] for food in backup["food"]} == {500}

    backup["food"][0]["name"] = "Updated catalog food"
    additive = client.post("/api/catalog/food/import?mode=add", headers=headers, json=backup)
    assert additive.status_code == 200, additive.get_json()
    food = models.db.session.scalar(models.db.select(models.Food).where(models.Food.user_id == 50))
    assert food is not None
    assert food.name == "Catalog food"
    models.db.session.rollback()

    replacement = client.post("/api/catalog/food/import?mode=replace", headers=headers, json=backup)
    assert replacement.status_code == 200, replacement.get_json()
    food = models.db.session.scalar(models.db.select(models.Food).where(models.Food.user_id == 50))
    assert food is not None
    assert food.name == "Updated catalog food"


def test_catalog_transfer_requires_admin_and_catalog_snapshot_scope(
    transfer_app: Flask, monkeypatch: pytest.MonkeyPatch,
) -> None:
    _prepare_catalog(monkeypatch)
    client = transfer_app.test_client()
    assert client.get("/api/catalog/food/export", headers=_headers()).status_code == 403
    assert client.post("/api/catalog/food/import", headers=_headers(), json={}).status_code == 403

    backup = _export(transfer_app, user_id=ADMIN, role="admin")
    response = client.post(
        "/api/catalog/food/import", headers=_headers(ADMIN, "admin"), json=backup,
    )
    assert response.status_code == 422

    catalog_backup = _export(
        transfer_app, "/api/catalog/food/export", user_id=ADMIN, role="admin",
    )
    response = client.post(
        "/api/db/import", headers=_headers(ADMIN, "admin"), json=catalog_backup,
    )
    assert response.status_code == 422


def test_personal_round_trip_preserves_all_tables_and_links(transfer_app: Flask) -> None:
    client = transfer_app.test_client()
    backup = _export(transfer_app)
    assert set(backup) == {"format", "version", *models.db.metadata.tables}
    assert {entry["id"] for entry in backup["user"]} == {MEMBER}
    assert all(
        row["user_id"] == MEMBER
        for table in set(models.db.metadata.tables) - {"user"}
        for row in backup[table]
    )
    assert "private-" not in str(backup)
    assert len(backup["nutrition"]) == 5  # includes an unreferenced record

    other_before = _export(transfer_app, user_id=OTHER)
    db = models.db
    db.session.execute(db.update(models.DailyLogItem).values(notes="Changed after export"))
    db.session.execute(db.update(models.User).where(models.User.id == MEMBER).values(
        seed_version=3, password_hash="new-login-hash", status=models.UserStatus.banned,
    ))
    db.session.commit()

    for _ in range(2):  # Reimporting is a replacement, not a duplicate insert.
        response = client.post("/api/data/import", headers=_headers(), json=backup)
        assert response.status_code == 200, response.get_json()
        assert response.get_json()["users_restored"] == 1
    restored = _export(transfer_app)
    food, = restored["food"]
    assert food["id"] != backup["food"][0]["id"]
    assert food == {**backup["food"][0], "id": food["id"]}
    assert restored["user"] == backup["user"]
    prefs, = restored["preferences"]
    assert prefs["preferences"] == {"visible": ["name", "brand"]}
    nutrition = {row["id"]: row["calories"] for row in restored["nutrition"]}
    assert sorted(nutrition.values()) == ["14.25", "28.50", "36.25", "82.00", "900.00"]
    primary, alternate = restored["food_serving"]
    assert primary["is_primary"] and not alternate["is_primary"]
    assert [row["food_id"] for row in (primary, alternate)] == [food["id"], food["id"]]
    assert [nutrition[row["nutrition_id"]] for row in (primary, alternate)] == ["14.25", "28.50"]
    variation, base = restored["recipe"]
    assert variation["parent_recipe_id"] == base["id"]
    assert base["comments"] == "Best chilled overnight."
    instructions = sorted(restored["recipe_instruction"], key=lambda row: row["ordinal"])
    assert [(row["user_id"], row["recipe_id"], row["text"]) for row in instructions] == [
        (MEMBER, base["id"], "Bring to a boil."),
        (MEMBER, base["id"], "Simmer until tender."),
    ]
    assert nutrition[base["nutrition_id"]] == "82.00"
    food_ingredient, recipe_ingredient = restored["ingredient"]
    assert (food_ingredient["recipe_id"], food_ingredient["food_ingredient_id"]) == (base["id"], food["id"])
    assert food_ingredient["summary"] == "From the pantry"
    assert (recipe_ingredient["recipe_id"], recipe_ingredient["recipe_ingredient_id"]) == (variation["id"], base["id"])
    item, = restored["daily_log_item"]
    assert (item["notes"], item["ordinal"], item["price"]) == ("Historical snapshot", 8, 1.25)
    assert item["food_id"] == food["id"]
    assert nutrition[item["nutrition_id"]] == "36.25"
    assert _export(transfer_app, user_id=OTHER) == other_before
    account = db.session.get(models.User, MEMBER)
    assert account is not None
    assert account.password_hash == "new-login-hash"
    assert account.status == models.UserStatus.banned
    assert account.oauth_id == "private-subject"


def test_recipe_instruction_update_and_api_response_preserve_order(transfer_app: Flask) -> None:
    with transfer_app.app_context():
        recipe = models.Recipe.get(MEMBER, 55)
        recipe.set_instructions(MEMBER, ["Updated first step.", "Updated second step."])
        models.db.session.commit()

        stored_steps = models.db.session.scalars(
            models.db.select(models.RecipeInstruction)
            .where(models.RecipeInstruction.user_id == MEMBER)
            .where(models.RecipeInstruction.recipe_id == 55)
            .order_by(models.RecipeInstruction.ordinal)
        ).all()
        assert [(step.user_id, step.ordinal, step.text) for step in stored_steps] == [
            (MEMBER, 0, "Updated first step."),
            (MEMBER, 1, "Updated second step."),
        ]

    response = transfer_app.test_client().get("/api/recipe/55", headers=_headers())

    assert response.status_code == 200
    assert response.get_json()["instructions"] == ["Updated first step.", "Updated second step."]
    assert response.get_json()["comments"] == "Best chilled overnight."


def test_admin_can_export_and_restore_one_or_all_accounts(transfer_app: Flask) -> None:
    client = transfer_app.test_client()
    admin = {"user_id": ADMIN, "role": "admin"}
    headers = _headers(**admin)
    single = _export(transfer_app, f"/api/db/export?user_id={OTHER}", **admin)
    assert single == _export(transfer_app, user_id=OTHER)
    backup = _export(transfer_app, "/api/db/export", **admin)
    assert {user["id"] for user in backup["user"]} == {MEMBER, OTHER, ADMIN, GUEST}

    db = models.db
    db.session.execute(db.update(models.Food).values(name="changed"))
    db.session.commit()
    # It is also possible to restore only one account from an all-account export.
    response = client.post(f"/api/db/import?user_id={OTHER}", headers=headers, json=backup)
    assert response.status_code == 200, response.get_json()
    assert response.get_json()["users_restored"] == 1
    assert _export(transfer_app, user_id=OTHER)["food"][0]["name"] == f"Food {OTHER}"
    assert _export(transfer_app)["food"][0]["name"] == "changed"

    response = client.post("/api/db/import", headers=headers, json=backup)
    assert response.status_code == 200, response.get_json()
    assert response.get_json()["users_restored"] == 4
    assert _export(transfer_app, "/api/db/export", **admin)["food"][0]["name"] == f"Food {MEMBER}"


@pytest.mark.parametrize("admin", [False, True])
def test_single_account_backup_can_be_imported_into_a_different_account(
    transfer_app: Flask, admin: bool,
) -> None:
    client = transfer_app.test_client()
    source_before = _export(transfer_app)
    destination_before = _export(transfer_app, user_id=OTHER)
    backup = _export(transfer_app)
    if admin:
        # A different instance can have different account IDs, names, and dates.
        backup["user"][0].update(id=456, username="local member", created_at="2026-05-01T12:00:00")
        for table in set(models.db.metadata.tables) - {"user"}:
            for row in backup[table]:
                row["user_id"] = 456
        response = client.post(f"/api/db/import?user_id={OTHER}", headers=_headers(ADMIN, "admin"), json=backup)
    else:
        response = client.post("/api/data/import", headers=_headers(OTHER), json=backup)

    assert response.status_code == 200, response.get_json()
    assert response.get_json()["users_restored"] == 1
    assert _export(transfer_app) == source_before
    imported = _export(transfer_app, user_id=OTHER)
    assert imported["user"] == destination_before["user"]
    for table in set(models.db.metadata.tables) - {"user"}:
        assert len(imported[table]) == len(backup[table])
        assert all(row["user_id"] == OTHER for row in imported[table])
    food, = imported["food"]
    assert food["name"] == source_before["food"][0]["name"]
    assert food["id"] != source_before["food"][0]["id"]
    assert imported["daily_log_item"][0]["food_id"] == food["id"]
    assert all(serving["food_id"] == food["id"] for serving in imported["food_serving"])
    destination = models.db.session.get(models.User, OTHER)
    assert destination is not None
    assert destination.oauth_id is None
    assert destination.password_hash == "private-hash"


def test_personal_transfers_cannot_target_other_accounts_or_use_admin_routes(transfer_app: Flask) -> None:
    client = transfer_app.test_client()
    headers = _headers()
    other = _export(transfer_app, user_id=OTHER)
    all_users = _export(transfer_app, "/api/db/export", user_id=ADMIN, role="admin")
    assert client.get(f"/api/data/export?user_id={OTHER}", headers=headers).status_code == 400
    assert client.get("/api/db/export", headers=headers).status_code == 403
    assert client.post("/api/db/import", headers=headers, json=other).status_code == 403
    assert client.post(f"/api/data/import?user_id={OTHER}", headers=headers, json=other).status_code == 422
    assert client.post("/api/data/import", headers=headers, json=all_users).status_code == 422
    assert client.post("/api/data/import", headers=_headers(GUEST, "readonly"), json=other).status_code == 403
    assert client.get("/api/data/export").status_code == 401
    assert client.post("/api/data/import", json=other).status_code == 401
    assert _export(transfer_app, user_id=OTHER) == other


def test_oauth_only_identity_resolves_the_signed_in_account(transfer_app: Flask) -> None:
    oauth_export = _export(transfer_app, user_id="apple:private-subject")
    assert oauth_export == _export(transfer_app)


@pytest.mark.parametrize("reuse_food", [False, True])
def test_additive_import_preserves_existing_data_and_remaps_links(
    transfer_app: Flask, reuse_food: bool,
) -> None:
    before = _export(transfer_app)
    backup = _export(transfer_app)
    backup["user"][0]["seed_version"] = 99
    backup["food"][0]["name"] = "Imported food"
    if not reuse_food:
        backup["food"][0]["fdc_id"] += 1
    pref = backup["preferences"][0]
    pref["preferences"] = {"visible": ["price"]}
    backup["preferences"].append({**pref, "id": pref["id"] + 1, "context": "recipes.columns"})
    log = backup["daily_log_item"][0]
    log.update(ordinal=20, notes="Imported second")
    backup["daily_log_item"].append({**log, "id": log["id"] + 1, "ordinal": 2, "notes": "Imported first"})

    response = transfer_app.test_client().post("/api/data/import?mode=add", headers=_headers(), json=backup)
    assert response.status_code == 200, response.get_json()
    after = _export(transfer_app)
    assert after["user"] == before["user"]
    for table in set(models.db.metadata.tables) - {"user"}:
        after_by_id = {entry["id"]: entry for entry in after[table]}
        assert all(after_by_id[entry["id"]] == entry for entry in before[table])

    assert len(after["preferences"]) == 2
    assert len(after["food"]) == (1 if reuse_food else 2)
    assert len(after["food_serving"]) == (2 if reuse_food else 4)
    assert len(after["nutrition"]) == (8 if reuse_food else 10)
    food_id = after["food"][-1]["id"]
    variation, base = after["recipe"][-2:]
    assert variation["parent_recipe_id"] == base["id"]
    food_ingredient, recipe_ingredient = after["ingredient"][-2:]
    assert food_ingredient["recipe_id"] == base["id"]
    assert food_ingredient["food_ingredient_id"] == food_id
    assert recipe_ingredient["recipe_id"] == variation["id"]
    assert recipe_ingredient["recipe_ingredient_id"] == base["id"]
    new_logs = sorted(after["daily_log_item"][-2:], key=lambda entry: entry["ordinal"])
    assert [(entry["notes"], entry["ordinal"]) for entry in new_logs] == [
        ("Imported first", 9), ("Imported second", 10),
    ]
    assert all(entry["food_id"] == food_id and entry["price"] == 1.25 for entry in new_logs)
    snapshots = {entry["id"]: entry["calories"] for entry in after["nutrition"]}
    assert all(snapshots[entry["nutrition_id"]] == "36.25" for entry in new_logs)


def test_additive_conflict_rolls_back_the_entire_import(transfer_app: Flask) -> None:
    before = _export(transfer_app)
    backup = _export(transfer_app)
    food = backup["food"][0]
    food["fdc_id"] += 1
    backup["food"].append({**food, "id": food["id"] + 1})

    response = transfer_app.test_client().post("/api/data/import?mode=add", headers=_headers(), json=backup)
    assert response.status_code == 409
    assert _export(transfer_app) == before


def test_admin_can_add_data_to_a_selected_destination(transfer_app: Flask) -> None:
    backup = _export(transfer_app)
    before = _export(transfer_app, user_id=OTHER)
    response = transfer_app.test_client().post(
        f"/api/db/import?user_id={OTHER}&mode=add", headers=_headers(ADMIN, "admin"), json=backup,
    )
    assert response.status_code == 200, response.get_json()
    after = _export(transfer_app, user_id=OTHER)
    assert after["food"] == before["food"]
    assert after["daily_log_item"][0]["food_id"] == before["food"][0]["id"]
    assert _export(transfer_app) == backup


def test_import_supports_legacy_version_one_without_recipe_instructions(transfer_app: Flask) -> None:
    backup = _export(transfer_app)
    backup["version"] = 1
    del backup["recipe_instruction"]
    for recipe in backup["recipe"]:
        del recipe["comments"]

    response = transfer_app.test_client().post("/api/data/import", headers=_headers(), json=backup)

    assert response.status_code == 200, response.get_json()
    assert _export(transfer_app)["recipe_instruction"] == []
    assert all(recipe["comments"] is None for recipe in _export(transfer_app)["recipe"])


def test_import_supports_legacy_version_two_without_recipe_comments(transfer_app: Flask) -> None:
    backup = _export(transfer_app)
    backup["version"] = 2
    for recipe in backup["recipe"]:
        del recipe["comments"]

    response = transfer_app.test_client().post("/api/data/import", headers=_headers(), json=backup)

    assert response.status_code == 200, response.get_json()
    restored = _export(transfer_app)
    assert restored["recipe_instruction"]
    assert all(recipe["comments"] is None for recipe in restored["recipe"])


def test_import_supports_legacy_version_three_without_log_snapshots(transfer_app: Flask) -> None:
    models.db.session.execute(models.db.insert(models.DailyLogItem).values(
        user_id=MEMBER, date=date(2026, 1, 3), recipe_id=55, recipe_name="Base recipe",
        nutrition_id=102, original_nutrition_id=102, original_servings=1,
        original_price=0, servings=1, ordinal=9, price=0,
    ))
    models.db.session.commit()
    backup = _export(transfer_app)
    backup["version"] = 3
    for item in backup["daily_log_item"]:
        item.pop("recipe_name")
        item.pop("original_servings")
        item.pop("original_price")
        item.pop("original_nutrition_id")

    response = transfer_app.test_client().post("/api/data/import", headers=_headers(), json=backup)

    assert response.status_code == 200, response.get_json()
    restored = _export(transfer_app)
    recipe_log = next(item for item in restored["daily_log_item"] if item["recipe_id"] is not None)
    assert recipe_log["recipe_name"] == "Base recipe"
    assert recipe_log["original_nutrition_id"] != recipe_log["nutrition_id"]


@pytest.mark.parametrize("problem,status", [
    ("version", 422),
    ("missing section", 422),
    ("cross-account row", 422),
    ("foreign reference", 422),
    ("account security field", 422),
    ("duplicate preferences", 409),
    ("external dependency", 422),
])
def test_failed_import_leaves_every_row_intact(transfer_app: Flask, problem: str, status: int) -> None:
    client = transfer_app.test_client()
    admin = {"user_id": ADMIN, "role": "admin"}
    admin_url = "/api/db/export"
    backup = _export(transfer_app)
    if problem == "external dependency":
        models.db.session.execute(models.db.insert(models.DailyLogItem).values(
            user_id=OTHER, date=date(2026, 1, 2), food_id=MEMBER, servings=1,
            nutrition_id=103, original_nutrition_id=103,
            original_servings=1, original_price=0, price=0, ordinal=0,
        ))
        models.db.session.commit()

    before = _export(transfer_app, admin_url, **admin)
    # A visibly different payload catches accidental partial commits.
    backup["food"][0]["name"] = "Replacement"
    match problem:
        case "version":
            backup["version"] += 1
        case "missing section":
            del backup["food_serving"]
        case "cross-account row":
            backup["food"][0]["user_id"] = OTHER
        case "foreign reference":
            backup["daily_log_item"][0]["food_id"] = OTHER
        case "account security field":
            backup["user"][0]["password_hash"] = "overwrite"
        case "duplicate preferences":
            prefs = backup["preferences"][0]
            backup["preferences"].append({**prefs, "id": prefs["id"] + 1})
    response = client.post("/api/data/import", headers=_headers(), json=backup)
    assert response.status_code == status, response.get_json()
    assert _export(transfer_app, admin_url, **admin) == before


def test_admin_bulk_import_rejects_mismatched_accounts(transfer_app: Flask) -> None:
    admin = {"user_id": ADMIN, "role": "admin"}
    before = _export(transfer_app, "/api/db/export", **admin)
    backup = _export(transfer_app, "/api/db/export", **admin)
    backup["user"][0]["created_at"] = "2026-04-05T00:00:00"
    response = transfer_app.test_client().post("/api/db/import", headers=_headers(**admin), json=backup)
    assert response.status_code == 422
    assert _export(transfer_app, "/api/db/export", **admin) == before


def test_invalid_request_and_unknown_admin_scope(transfer_app: Flask) -> None:
    client = transfer_app.test_client()
    headers = _headers(ADMIN, "admin")
    assert client.get("/api/db/export?user_id=999", headers=headers).status_code == 404
    assert client.get("/api/db/export?username=member", headers=headers).status_code == 400
    assert client.post("/api/db/import", headers=headers, data="test").status_code == 415
    assert client.post("/api/db/import", headers=headers, data="{", content_type="application/json").status_code == 400
    backup = _export(transfer_app)
    assert client.post("/api/data/import?mode=merge", headers=_headers(), json=backup).status_code == 422
    assert client.post("/api/data/import?mode=add&mode=replace", headers=_headers(), json=backup).status_code == 422
    assert client.post(
        "/api/db/import?user_id=999", headers=headers, json=backup,
    ).status_code == 422
