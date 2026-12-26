"""
Request/response schemas using Pydantic for input validation.

These schemas provide:
- Type validation (strings, integers, floats, dates)
- Required vs optional field checks
- Custom validation logic (e.g., enum validation, email validation)
- Clear error messages on validation failures

Each schema is used to validate request.json before passing to the model layer.
"""

from datetime import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Literal, TypeVar
from pydantic import BaseModel, field_serializer, field_validator, model_validator, EmailStr, Field


SchemaModel = TypeVar("SchemaModel", bound=BaseModel)


##############################
# REGISTRATION & LOGIN
##############################
class RegistrationRequest(BaseModel):
    """Validate a new user registration request."""
    username: str
    password: str
    email: EmailStr
    seed_requested: bool = False
    source: Literal["web", "mobile"] = "web"

    @field_validator("username")
    @classmethod
    def validate_username(cls, v: str) -> str:
        if not v or len(v.strip()) == 0:
            raise ValueError("username cannot be empty")
        if len(v) > 100:
            raise ValueError("username must be 100 characters or fewer")
        return v

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        if not v or len(v.strip()) == 0:
            raise ValueError("password cannot be empty")
        if len(v) < 8:
            raise ValueError("password must be at least 8 characters")
        return v


class ResendConfirmationRequest(BaseModel):
    """Validate a resend confirmation email request."""
    token: str

    @field_validator("token")
    @classmethod
    def validate_token(cls, v: str) -> str:
        if not v or len(v.strip()) == 0:
            raise ValueError("token cannot be empty")
        return v


class LoginRequest(BaseModel):
    """Validate a login request."""
    email: str
    password: str


class SocialLoginRequest(BaseModel):
    """Validate a social login request payload."""
    provider: Literal["google", "facebook", "apple"]
    token: str
    platform: Literal["web", "android", "ios", "expo"] | None = None
    name: str | None = None
    seed_requested: bool = False

    @field_validator("token")
    @classmethod
    def validate_token(cls, v: str) -> str:
        normalized = v.strip()
        if not normalized:
            raise ValueError("token cannot be empty")
        return normalized

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        normalized = v.strip()
        return normalized or None

    @model_validator(mode="after")
    def validate_google_platform(self) -> "SocialLoginRequest":
        if self.provider == "google" and self.platform is None:
            raise ValueError("platform is required for provider 'google'")
        return self


class SocialIdentityClaims(BaseModel):
    """Normalized identity claims extracted from provider token verification."""
    sub: str
    email: str | None = None
    name: str | None = None

    @field_validator("sub")
    @classmethod
    def validate_sub(cls, v: str) -> str:
        normalized = v.strip()
        if not normalized:
            raise ValueError("sub cannot be empty")
        return normalized

    @field_validator("email", "name")
    @classmethod
    def normalize_optional_string(cls, v: str | None) -> str | None:
        if v is None:
            return None
        normalized = v.strip()
        return normalized or None


class ContactRequest(BaseModel):
    """Validate portfolio contact form requests."""
    name: str
    email: EmailStr
    subject: str
    message: str
    turnstile_token: str = Field(alias="turnstileToken")

    @field_validator("name", "subject", "message", "turnstile_token")
    @classmethod
    def validate_required_text(cls, v: str) -> str:
        normalized = v.strip()
        if not normalized:
            raise ValueError("value cannot be empty")
        return normalized


##############################
# NUTRITION
##############################
class NutritionRequest(BaseModel):
    """Validated nutrition payload used by ORM model constructors and updates."""
    serving_size_description: str
    serving_size_imperial: Decimal | None = Decimal("0.00")
    serving_size_metric: Decimal | None = Decimal("0.00")
    calories: Decimal = Decimal("0.00")
    total_fat_g: Decimal | None = Decimal("0.00")
    saturated_fat_g: Decimal | None = Decimal("0.00")
    trans_fat_g: Decimal | None = Decimal("0.00")
    cholesterol_mg: Decimal | None = Decimal("0.00")
    sodium_mg: Decimal | None = Decimal("0.00")
    total_carbs_g: Decimal | None = Decimal("0.00")
    fiber_g: Decimal | None = Decimal("0.00")
    total_sugar_g: Decimal | None = Decimal("0.00")
    added_sugar_g: Decimal | None = Decimal("0.00")
    protein_g: Decimal | None = Decimal("0.00")
    vitamin_d_mcg: Decimal | None = Decimal("0.00")
    calcium_mg: Decimal | None = Decimal("0.00")
    iron_mg: Decimal | None = Decimal("0.00")
    potassium_mg: Decimal | None = Decimal("0.00")

    @field_serializer("*", when_used="json")
    def serialize_json_value(self, value: Any) -> Any:
        # Match saved nutrition responses while retaining Decimal for calculations.
        return float(value) if isinstance(value, Decimal) else value

    @field_validator(
        "serving_size_imperial", "serving_size_metric", "calories", "total_fat_g",
        "saturated_fat_g", "trans_fat_g", "cholesterol_mg", "sodium_mg",
        "total_carbs_g", "fiber_g", "total_sugar_g", "added_sugar_g",
        "protein_g", "vitamin_d_mcg", "calcium_mg", "iron_mg", "potassium_mg",
        mode="before",
    )
    @classmethod
    def normalize_decimal(cls, value: Decimal | int | float | None) -> Decimal | None:
        if value is None:
            return None
        # str(float("nan"|"inf")) produces "nan"/"inf" strings that Decimal() rejects with
        # InvalidOperation rather than a friendly error, so catch it and surface a clean message.
        try:
            normalized = Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        except InvalidOperation:
            raise ValueError("value must be a valid finite number")
        if not normalized.is_finite():
            raise ValueError("value must be a valid finite number")
        if abs(normalized) > Decimal("99999.99"):
            raise ValueError("value must fit DECIMAL(7,2)")
        return normalized


##############################
# FOOD
##############################
class NutritionAlternativeRequest(BaseModel):
    """Validate a nutrition alternative (additional serving size view)."""
    id: int | None = None
    nutrition_id: int | None = None
    serving_value: float
    serving_unit: str
    serving_unit_kind: Literal["solid", "liquid"]
    ordinal: int = 0
    is_primary: bool = False
    nutrition: NutritionRequest

    @field_validator("serving_value")
    @classmethod
    def validate_serving_value(cls, v: float) -> float:
        if v <= 0:
            raise ValueError("serving_value must be greater than 0")
        return v

    @field_validator("serving_unit")
    @classmethod
    def validate_serving_unit(cls, v: str) -> str:
        if not v or len(v.strip()) == 0:
            raise ValueError("serving_unit cannot be empty")
        if len(v) > 50:
            raise ValueError("serving_unit must be 50 characters or fewer")
        return v

    @field_validator("ordinal")
    @classmethod
    def validate_ordinal(cls, v: int) -> int:
        if v < 0:
            raise ValueError("ordinal must be non-negative")
        return v


def _empty_nutrition_alternatives() -> list[NutritionAlternativeRequest]:
    return []


class FoodRequest(BaseModel):
    """Validate a food creation or update request."""
    id: int | None = None  # None for POST, set for PUT
    group: str
    name: str
    brand: str
    servings: float
    subtype: str | None = None
    description: str | None = None
    size_description: str | None = None
    size_description_2: str | None = None
    size_imperial: float | None = None
    size_metric: int | None = None
    unit_type: Literal["solid", "liquid"] = "solid"
    density: float | None = 1.0
    source: str | None = None
    fdc_id: int | None = None
    fdc_data_type: str | None = None
    starter_food: bool = False
    price: float | None = None
    price_date: str | None = None
    shelf_life: str | None = None
    nutrition: NutritionRequest
    nutrition_alternatives: list[NutritionAlternativeRequest] = Field(default_factory=_empty_nutrition_alternatives)

    @field_validator("group")
    @classmethod
    def validate_group(cls, v: str) -> str:
        valid_groups = {
            "beverages", "condiments", "dairy", "fatsAndSugars",
            "fruits", "grains", "herbsAndSpices", "nutsAndSeeds",
            "preparedFoods", "proteins", "vegetables", "other"
        }
        if v not in valid_groups:
            raise ValueError(f"Invalid food group: {v}. Must be one of {valid_groups}")
        return v

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        if not v or len(v.strip()) == 0:
            raise ValueError("name cannot be empty")
        if len(v) > 50:
            raise ValueError("name must be 50 characters or fewer")
        return v

    @field_validator("brand")
    @classmethod
    def validate_brand(cls, v: str) -> str:
        if not v or len(v.strip()) == 0:
            raise ValueError("Brand cannot be empty")
        if len(v) > 50:
            raise ValueError("Brand must be 50 characters or fewer")
        return v

    @field_validator("servings")
    @classmethod
    def validate_servings(cls, v: float) -> float:
        if v <= 0:
            raise ValueError("servings must be greater than 0")
        return v

    @field_validator("price_date")
    @classmethod
    def validate_price_date(cls, v: str | None) -> str | None:
        if v and v.strip():
            # Try to parse to ensure it's valid ISO format
            try:
                datetime.strptime(v.strip(), "%Y-%m-%d")
            except ValueError:
                raise ValueError("price_date must be in YYYY-MM-DD format")
        return v

    @model_validator(mode="after")
    def validate_primary_serving_size(self) -> "FoodRequest":
        """
        Ensure the food has exactly one primary serving size.
        If no alternative is marked is_primary, the top-level `nutrition`
        field is treated as the primary serving size.
        """
        alternatives = self.nutrition_alternatives or []
        primary_count = sum(1 for alt in alternatives if alt.is_primary)
        if primary_count > 1:
            raise ValueError("Only one serving size may be marked as primary")
        return self


class IngredientRequest(BaseModel):
    """Validate an ingredient within a recipe."""
    id: int | None = None
    recipe_id: int | None = None
    food_ingredient_id: int | None = None
    food_serving_id: int | None = None
    recipe_ingredient_id: int | None = None
    ordinal: int | None = None
    servings: float
    summary: str | None = None

    @field_validator("food_serving_id")
    @classmethod
    def validate_food_serving_id(cls, v: int | None) -> int | None:
        if v is not None and v <= 0:
            raise ValueError("food_serving_id must be greater than 0")
        return v

    @field_validator("ordinal")
    @classmethod
    def validate_ordinal(cls, v: int | None) -> int | None:
        if v is not None and v < 0:
            raise ValueError("ordinal must be non-negative")
        return v

    @field_validator("servings")
    @classmethod
    def validate_servings(cls, v: float) -> float:
        if v <= 0:
            raise ValueError("servings must be greater than 0")
        return v

    @model_validator(mode="after")
    def validate_food_serving_source(self) -> "IngredientRequest":
        if self.food_serving_id is not None and self.food_ingredient_id is None:
            raise ValueError("food_serving_id can only be provided for food ingredients")
        return self


def _empty_ingredient_requests() -> list[IngredientRequest]:
    return []


##############################
# RECIPE
##############################
class RecipeRequest(BaseModel):
    """Validate a recipe creation or update request."""
    id: int | None = None  # None for POST, set for PUT
    cuisine: str | None = None
    name: str
    total_yield: str
    servings: float
    size_oz: float | None = None
    size_g: int | None = None
    nutrition: NutritionRequest
    price: float | None = None
    parent_recipe_id: int | None = None  # set when this recipe is a variation of another
    instructions: list[str] | None = None
    comments: str | None = None
    # Ingredients (passed through to model layer as typed objects)
    ingredients: list[IngredientRequest] = Field(default_factory=_empty_ingredient_requests)

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        if not v or len(v.strip()) == 0:
            raise ValueError("name cannot be empty")
        if len(v) > 50:
            raise ValueError("name must be 50 characters or fewer")
        return v

    @field_validator("total_yield")
    @classmethod
    def validate_total_yield(cls, v: str) -> str:
        if not v or len(v.strip()) == 0:
            raise ValueError("total_yield cannot be empty")
        if len(v) > 50:
            raise ValueError("total_yield must be 50 characters or fewer")
        return v

    @field_validator("instructions")
    @classmethod
    def validate_instructions(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return None
        if len(v) > 100:
            raise ValueError("instructions must contain 100 steps or fewer")
        instructions = [step.strip() for step in v]
        if any(not step for step in instructions):
            raise ValueError("instruction steps cannot be empty")
        if any(len(step) > 2000 for step in instructions):
            raise ValueError("instruction steps must be 2000 characters or fewer")
        return instructions

    @field_validator("comments")
    @classmethod
    def validate_comments(cls, v: str | None) -> str | None:
        if v is None:
            return None
        comments = v.strip()
        if len(comments) > 5000:
            raise ValueError("comments must be 5000 characters or fewer")
        return comments or None

    @field_validator("servings")
    @classmethod
    def validate_servings(cls, v: float) -> float:
        if v <= 0:
            raise ValueError("servings must be greater than 0")
        return v


##############################
# DAILY LOG ITEM
##############################
class DailyLogItemRequest(BaseModel):
    """Validate a daily log item request."""
    date: str  # YYYY-MM-DD format
    recipe_id: int | None = None
    food_id: int | None = None
    food_serving_id: int | None = None
    servings: float
    notes: str | None = None

    @field_validator("date")
    @classmethod
    def validate_date(cls, v: str) -> str:
        try:
            datetime.strptime(v, "%Y-%m-%d")
        except ValueError:
            raise ValueError("date must be in YYYY-MM-DD format")
        return v

    @field_validator("recipe_id")
    @classmethod
    def validate_recipe_id(cls, v: int | None) -> int | None:
        if v is None:
            return v
        if v <= 0:
            raise ValueError("recipe_id must be greater than 0")
        return v

    @field_validator("food_id")
    @classmethod
    def validate_food_id(cls, v: int | None) -> int | None:
        if v is None:
            return v
        if v <= 0:
            raise ValueError("food_id must be greater than 0")
        return v

    @field_validator("food_serving_id")
    @classmethod
    def validate_food_serving_id(cls, v: int | None) -> int | None:
        if v is None:
            return v
        if v <= 0:
            raise ValueError("food_serving_id must be greater than 0")
        return v

    @field_validator("servings")
    @classmethod
    def validate_servings(cls, v: float) -> float:
        if v <= 0:
            raise ValueError("servings must be greater than 0")
        return v

    @model_validator(mode="after")
    def validate_exactly_one_source(self) -> "DailyLogItemRequest":
        if self.recipe_id is not None and self.food_id is not None:
            raise ValueError("Exactly one of recipe_id or food_id must be provided, not both")
        if self.recipe_id is None and self.food_id is None:
            raise ValueError("Exactly one of recipe_id or food_id must be provided")
        if self.food_serving_id is not None and self.recipe_id is not None:
            raise ValueError("food_serving_id cannot be provided with recipe_id")
        return self


class DailyLogItemUpdateRequest(BaseModel):
    """Validate a daily log item update request."""
    recipe_id: int | None = None
    food_id: int | None = None
    food_serving_id: int | None = None
    servings: float
    date: str | None = None
    notes: str | None = None

    @field_validator("recipe_id")
    @classmethod
    def validate_recipe_id(cls, v: int | None) -> int | None:
        if v is None:
            return v
        if v <= 0:
            raise ValueError("recipe_id must be greater than 0")
        return v

    @field_validator("food_id")
    @classmethod
    def validate_food_id(cls, v: int | None) -> int | None:
        if v is None:
            return v
        if v <= 0:
            raise ValueError("food_id must be greater than 0")
        return v

    @field_validator("food_serving_id")
    @classmethod
    def validate_food_serving_id(cls, v: int | None) -> int | None:
        if v is None:
            return v
        if v <= 0:
            raise ValueError("food_serving_id must be greater than 0")
        return v

    @field_validator("date")
    @classmethod
    def validate_date(cls, v: str | None) -> str | None:
        if v is None:
            return v
        try:
            datetime.strptime(v, "%Y-%m-%d")
        except ValueError:
            raise ValueError("date must be in YYYY-MM-DD format")
        return v

    @field_validator("servings")
    @classmethod
    def validate_servings(cls, v: float) -> float:
        if v <= 0:
            raise ValueError("servings must be greater than 0")
        return v

    @model_validator(mode="after")
    def validate_at_most_one_source(self) -> "DailyLogItemUpdateRequest":
        if self.recipe_id is not None and self.food_id is not None:
            raise ValueError("recipe_id and food_id cannot both be provided")
        if self.food_serving_id is not None and self.recipe_id is not None:
            raise ValueError("food_serving_id cannot be provided with recipe_id")
        return self


##############################
# PREFERENCES
##############################
class PreferencesRequest(BaseModel):
    """
    Preferences is just a JSON blob, so we accept any dict.
    Pydantic will validate it's proper JSON, but we don't enforce structure.
    """
    model_config = {"extra": "allow"}  # Allow extra fields (everything is part of preferences)


##############################
# HELPERS
##############################
def parse_request_json(model_class: type[SchemaModel], json_data: dict[str, Any]) -> SchemaModel:
    """
    Parse and validate a request JSON object using the given Pydantic model.
    
    Raises ValidationError if validation fails.
    """
    return model_class.model_validate(json_data)
