"""Unit tests for alternate serving selection across Ingredient, Recipe, Food, and DailyLogItem."""

from collections.abc import Iterator
from datetime import datetime, timezone
from decimal import Decimal

import pytest
from flask import Flask
from sqlalchemy import text

import models
from schemas import (
    DailyLogItemRequest,
    DailyLogItemUpdateRequest,
    FoodRequest,
    IngredientRequest,
    NutritionAlternativeRequest,
    NutritionRequest,
    RecipeRequest,
)


@pytest.fixture
def serving_app() -> Iterator[Flask]:
    app = Flask(__name__)
    app.config.update(
        TESTING=True,
        SQLALCHEMY_DATABASE_URI="sqlite:///:memory:",
    )
    models.db.init_app(app)
    with app.app_context():
        models.db.session.execute(text("PRAGMA foreign_keys = ON"))
        models.db.create_all()
        user = models.User(
            username="serving_user",
            password_hash="hash",
            encrypted_email_addr=b"email",
            email_addr_hash="hash_email",
            status=models.UserStatus.confirmed,
            created_at=datetime.now(timezone.utc),
        )
        models.db.session.add(user)
        models.db.session.flush()
        app.config["TEST_USER_ID"] = user.id
        yield app


def _make_food_with_two_servings(user_id: int) -> tuple[models.Food, models.FoodServing, models.FoodServing]:
    req = FoodRequest(
        group="dairy",
        name="Milk",
        brand="Farm",
        size_description="1 gal",
        servings=16.0,
        unit_type="liquid",
        density=1.0,
        price=8.0,
        nutrition=NutritionRequest(
            serving_size_description="100 ml",
            serving_size_metric=Decimal("100"),
            calories=Decimal("50"),
            protein_g=Decimal("3"),
        ),
        nutrition_alternatives=[
            NutritionAlternativeRequest(
                serving_value=100,
                serving_unit="ml",
                serving_unit_kind="liquid",
                ordinal=0,
                is_primary=True,
                nutrition=NutritionRequest(
                    serving_size_description="100 ml",
                    serving_size_metric=Decimal("100"),
                    calories=Decimal("50"),
                    protein_g=Decimal("3"),
                ),
            ),
            NutritionAlternativeRequest(
                serving_value=240,
                serving_unit="ml",
                serving_unit_kind="liquid",
                ordinal=1,
                is_primary=False,
                nutrition=NutritionRequest(
                    serving_size_description="1 cup",
                    serving_size_metric=Decimal("240"),
                    calories=Decimal("120"),
                    protein_g=Decimal("8"),
                ),
            ),
        ],
    )
    food = models.Food.add(user_id, req)
    models.db.session.flush()
    models.db.session.refresh(food)
    primary = next(a for a in food.nutrition_alternatives if a.is_primary)
    alt = next(a for a in food.nutrition_alternatives if not a.is_primary)
    return food, primary, alt


def _make_recipe(user_id: int, name: str = "Smoothie") -> models.Recipe:
    req = RecipeRequest(
        cuisine="Other",
        name=name,
        total_yield="1 cup",
        servings=1.0,
        nutrition=NutritionRequest(serving_size_description="1 cup"),
        ingredients=[],
    )
    recipe = models.Recipe.add_from_schema(user_id, req)
    models.db.session.flush()
    return recipe


def test_ingredient_and_recalculate_use_selected_serving_and_scaled_price(serving_app: Flask) -> None:
    user_id = serving_app.config["TEST_USER_ID"]
    food, _primary, alt = _make_food_with_two_servings(user_id)
    recipe = _make_recipe(user_id)

    ing = models.Ingredient.add_from_schema(
        user_id,
        IngredientRequest(
            recipe_id=recipe.id,
            food_ingredient_id=food.id,
            food_serving_id=alt.id,
            servings=2.0,
            ordinal=0,
        ),
    )
    models.db.session.flush()
    assert ing.food_serving_id == alt.id
    assert ing.json()["food_serving_id"] == alt.id

    # Base price per primary serving (100 ml) is 8.0 / 16.0 = 0.50.
    # Alt serving (240 ml) scales by 240 / 100 = 2.4 -> 1.20 per serving; x2 = 2.40.
    recalculated = models.Recipe.recalculate(user_id, recipe.id)
    assert recalculated.nutrition is not None
    assert recalculated.nutrition.calories == Decimal("240")
    assert recalculated.nutrition.protein_g == Decimal("16")
    assert recalculated.price == pytest.approx(2.40)


def test_ingredient_rejects_foreign_food_serving_id(serving_app: Flask) -> None:
    user_id = serving_app.config["TEST_USER_ID"]
    food_a, _p_a, _alt_a = _make_food_with_two_servings(user_id)
    _food_b, _p_b, alt_b = _make_food_with_two_servings(user_id)
    recipe = _make_recipe(user_id)

    with pytest.raises(ValueError, match="does not belong to Food"):
        models.Ingredient.add_from_schema(
            user_id,
            IngredientRequest(
                recipe_id=recipe.id,
                food_ingredient_id=food_a.id,
                food_serving_id=alt_b.id,
                servings=1.0,
                ordinal=0,
            ),
        )


def test_food_update_preserves_serving_ids_and_blocks_removing_in_use_serving(serving_app: Flask) -> None:
    user_id = serving_app.config["TEST_USER_ID"]
    food, primary, alt = _make_food_with_two_servings(user_id)
    recipe = _make_recipe(user_id)
    models.Ingredient.add_from_schema(
        user_id,
        IngredientRequest(
            recipe_id=recipe.id,
            food_ingredient_id=food.id,
            food_serving_id=alt.id,
            servings=1.0,
            ordinal=0,
        ),
    )
    models.db.session.flush()

    # Updating with IDs preserves both PKs.
    update_req = FoodRequest(
        id=food.id,
        group="dairy",
        name="Whole Milk",
        brand="Farm",
        size_description="1 gal",
        servings=16.0,
        unit_type="liquid",
        density=1.0,
        price=8.0,
        nutrition=NutritionRequest(
            serving_size_description="100 ml",
            serving_size_metric=Decimal("100"),
            calories=Decimal("55"),
            protein_g=Decimal("3"),
        ),
        nutrition_alternatives=[
            NutritionAlternativeRequest(
                id=primary.id,
                serving_value=100,
                serving_unit="ml",
                serving_unit_kind="liquid",
                ordinal=0,
                is_primary=True,
                nutrition=NutritionRequest(
                    serving_size_description="100 ml",
                    serving_size_metric=Decimal("100"),
                    calories=Decimal("55"),
                    protein_g=Decimal("3"),
                ),
            ),
            NutritionAlternativeRequest(
                id=alt.id,
                serving_value=240,
                serving_unit="ml",
                serving_unit_kind="liquid",
                ordinal=1,
                is_primary=False,
                nutrition=NutritionRequest(
                    serving_size_description="1 cup",
                    serving_size_metric=Decimal("240"),
                    calories=Decimal("130"),
                    protein_g=Decimal("8"),
                ),
            ),
        ],
    )
    updated = models.Food.update(user_id, update_req)
    ids_after = {a.id for a in updated.nutrition_alternatives}
    assert ids_after == {primary.id, alt.id}

    # Trying to remove the in-use serving fails loudly.
    remove_alt_req = update_req.model_copy(
        update={"nutrition_alternatives": [update_req.nutrition_alternatives[0]]}
    )
    with pytest.raises(ValueError, match="used in a recipe and cannot be removed"):
        models.Food.update(user_id, remove_alt_req)


def test_daily_log_snapshots_selected_serving_and_scales_price(serving_app: Flask) -> None:
    user_id = serving_app.config["TEST_USER_ID"]
    food, _primary, alt = _make_food_with_two_servings(user_id)

    entry = models.DailyLogItem.add_from_schema(
        user_id,
        DailyLogItemRequest(
            date="2026-04-01",
            food_id=food.id,
            food_serving_id=alt.id,
            servings=1.5,
        ),
    )
    models.db.session.flush()
    assert entry.nutrition is not None
    assert entry.nutrition.calories == Decimal("180")
    assert entry.nutrition.serving_size_description == "1 cup"
    # 0.50 * (240 / 100) * 1.5 = 1.80
    assert entry.price == pytest.approx(1.80)

    # Adjusting servings rescales the saved nutrition and price basis.
    updated = models.DailyLogItem.update_from_schema(
        user_id,
        entry.id,
        DailyLogItemUpdateRequest(
            servings=2.0,
        ),
    )
    assert updated.nutrition is not None
    assert updated.nutrition.calories == Decimal("240")
    assert updated.price == pytest.approx(2.40)


def test_daily_log_from_recipe_snapshots_nutrition_and_scales_price(serving_app: Flask) -> None:
    user_id = serving_app.config["TEST_USER_ID"]
    recipe = models.Recipe.add_from_schema(
        user_id,
        RecipeRequest(
            cuisine="Other",
            name="Smoothie",
            total_yield="3 cups",
            servings=3.0,
            price=12.0,
            nutrition=NutritionRequest(
                serving_size_description="1 cup",
                calories=Decimal("80"),
            ),
            ingredients=[],
        ),
    )
    models.db.session.flush()

    entry = models.DailyLogItem.add_from_schema(
        user_id,
        DailyLogItemRequest(
            date="2026-04-01",
            recipe_id=recipe.id,
            servings=1.0,
        ),
    )

    assert entry.nutrition is not None
    assert entry.nutrition.calories == Decimal("26.67")
    assert entry.price == pytest.approx(4.00)

    recipe.nutrition.calories = Decimal("300")
    recipe.price = 30.0
    updated = models.DailyLogItem.update_from_schema(
        user_id,
        entry.id,
        DailyLogItemUpdateRequest(servings=2.0),
    )

    assert updated.nutrition is not None
    assert updated.nutrition.calories == Decimal("53.33")
    assert updated.price == pytest.approx(8.00)

    updated = models.DailyLogItem.update_from_schema(
        user_id,
        entry.id,
        DailyLogItemUpdateRequest(servings=3.0),
    )
    assert updated.nutrition is not None
    assert updated.nutrition.calories == Decimal("80")
    assert updated.price == pytest.approx(12.00)


def test_deleting_recipe_keeps_daily_log_name_and_nutrition_snapshot(serving_app: Flask) -> None:
    user_id = serving_app.config["TEST_USER_ID"]
    recipe = _make_recipe(user_id, name="Logged smoothie")
    recipe.servings = 2.0
    recipe.price = 8.0
    recipe.nutrition.calories = Decimal("100")
    entry = models.DailyLogItem.add_from_schema(
        user_id,
        DailyLogItemRequest(date="2026-04-01", recipe_id=recipe.id, servings=1.0),
    )
    original_nutrition_id = entry.nutrition_id

    models.Recipe.delete(user_id, recipe.id)
    models.db.session.flush()

    assert models.db.session.get(models.Recipe, recipe.id) is None
    assert entry.recipe_id == recipe.id
    assert entry.recipe_name == "Logged smoothie"
    assert entry.json()["recipe_name"] == "Logged smoothie"
    assert entry.nutrition_id == original_nutrition_id
    assert models.db.session.get(models.Nutrition, original_nutrition_id) is not None

    updated = models.DailyLogItem.update_from_schema(
        user_id,
        entry.id,
        DailyLogItemUpdateRequest(servings=1.5),
    )
    assert updated.nutrition is not None
    assert updated.nutrition.calories == Decimal("75")
    assert updated.price == pytest.approx(6.00)


def test_schema_rejects_food_serving_id_for_recipe_sources() -> None:
    with pytest.raises(ValueError, match="food_serving_id"):
        IngredientRequest(recipe_id=1, recipe_ingredient_id=2, food_serving_id=5, servings=1.0)
    with pytest.raises(ValueError, match="food_serving_id"):
        DailyLogItemRequest(date="2026-04-01", recipe_id=2, food_serving_id=5, servings=1.0)
    with pytest.raises(ValueError, match="food_serving_id"):
        DailyLogItemUpdateRequest(recipe_id=2, food_serving_id=5, servings=1.0)
