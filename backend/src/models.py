from __future__ import annotations
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Literal
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import func, inspect, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, mapped_column, relationship
from email_validator import validate_email
from crypto import Crypto
from schemas import FoodRequest, RecipeRequest, IngredientRequest, DailyLogItemRequest, DailyLogItemUpdateRequest, NutritionRequest, NutritionAlternativeRequest
import enum
import datetime
import re
import unicodedata
import logging

# We're using a library (flask-sqlalchemy) that handles database interactions
# for us.  This file contains the classes that represent the various records in 
# the database.  I've beefed up these classes to be more than just thin shells
# around the database tables, though.  They contain things like validation, too.

##############################
# A NOTE ABOUT HOW SQLALCHEMY HANDLES RELATIONSHIPS BETWEEN TABLES.
##############################
# The exact mechanisms and syntax for this depend on whether you're doing a 
# one-to-one, one-to-many, many-to-one, or many-to-many relationship, and in the
# latter cases, whether the association table contains additional fields or just
# the foreign keys.  Not to mention whether you're using SQLAlchemy 1.x or 2.x, 
# SQLAlchemy's declarative or imperative syntax, and/or the Flask-SQLAlchemy 
# add-on.  Yes, it's kind of a nightmare!
#
# But I'm mot going to get into those details here.  Here I just want to talk 
# about how SQLAlchemy 2.x's relationship() method works.
#   https://docs.sqlalchemy.org/en/20/orm/relationship_api.html
#
# To create a relationship between tables, you first you have to set up foriegn
# key(s) between them.  This is done by defining a "ForiegnKey" field in one or
# both tables, typically referencing the other table's primary key.
#
# That tells you WHICH records are related, but it doesn't actually allow you to
# ACCESS one table from the other.  To do that, you have to define a field in 
# one or both tables using the "relationship()" method.  Then you can access the
# records in the other table through this field.  The field does not actually 
# STORE the child records, it's just a way to access them.  The relationship() 
# exists only at the ORM level, not at the database level.
#
# It follows that adding the child record to a parent record's relationship() 
# field doesn't actually create a child record in the database -- it creates
# the association record between them.  The child record must already exist.
# An exception is the (very common) case where the association record has 
# additional fields besides the foreign keys of the two associated tables.
# For example, the a Recipe's Ingredients links a Recipe record with a
# Food or Recipe, so it has foreign keys on those tables, but it also has
# a "servings" field to indicate the quantity of the ingredient.  In this
# case you must create the association record manually.
#
# Furthermore, the relationship() method also allows you to define *in the 
# parent record* a field in the child record for accessing the parent record.
# Yes, it's as confusing as it sounds.  This is called a "back reference".
# The legacy way of doing this was to use the "backref" attribute, which 
# automatically created a field in the child record that pointed back to the
# parent record.  It basically creates a new field in the child record that 
# is defined using the "relationship()" method, which then points back to 
# the parent record.  This is convenient, but as you can surely tell, 
# EXTREMELY confusing.
#
# Therefore the new, preferred way of doing this is to just explicitly create
# a relationship() field in the child record that points back to the parent, 
# and to reference it in the parent using the "back_populates" attribute.
# For more information, see:
#   https://docs.sqlalchemy.org/en/20/orm/backref.html
# 
# Note that you don't HAVE TO define a back reference at all.  It's just a
# convenience for accessing the parent record from the child record.  I started
# out defining back references for all the relationships in this app simply 
# because all the examples I saw for how to define a relationship() used them,
# but I've since decided that they're not necessary, and not worth the extra 
# code and confusion.
#
# In fact I've mostly ditched using relationship() at all.  It's very limited
# in what it can do, and FAR more complicated than just handling the 
# relationships manually.  The only place I used it is between the Nutrition
# table and the Food/Recipe/DailyLogItem tables.  See the comments for the Nutrition
# record for more about that.
##############################

# Instantiate the Flask-SQLAlchemny database connector.
# Disable "expire on commit".  By default SQLAlchemy does lazy reads on DAO objects
# when you access their fields outside of a trandaction to ensure they're "up to date".
# This is exactly the kind of behavior I *don't* want in a DAO layer.  No thanks.
db = SQLAlchemy(session_options={ "expire_on_commit": False })


##############################
# USER
##############################
class UserStatus(enum.Enum):
    pending = 1
    confirmed = 2
    cancelled = 3
    banned = 4

class User(db.Model):
    """
    A user of this app.  This record contains their password hash and other
    authentication data.  Any personal data (such as email address) is encrypted.
    Each user owns their own app data.
    """
    __tablename__ = "user"

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(db.String(100), index=True, nullable=True)
    status: Mapped[UserStatus] = mapped_column(db.Enum(UserStatus), nullable=False)
    encrypted_email_addr: Mapped[bytes | None] = mapped_column(db.LargeBinary, nullable=True)
    email_addr_hash: Mapped[str | None] = mapped_column(db.String(64), nullable=True, unique=True)
    created_at: Mapped[datetime.datetime] = mapped_column(db.DateTime, nullable=False)
    password_hash: Mapped[str | None] = mapped_column(db.String(64), nullable=True)
    confirmation_email_sent_at: Mapped[datetime.datetime | None] = mapped_column(db.DateTime, nullable=True)
    confirmation_token: Mapped[str | None] = mapped_column(db.String(64), nullable=True)
    reset_email_sent_at: Mapped[datetime.datetime | None] = mapped_column(db.DateTime, nullable=True)
    reset_token: Mapped[str | None] = mapped_column(db.String(64), nullable=True)
    seed_requested: Mapped[bool] = mapped_column(db.Boolean, nullable=False, default=False)
    seed_version: Mapped[int | None] = mapped_column(db.Integer, nullable=True)
    seeded_at: Mapped[datetime.datetime | None] = mapped_column(db.DateTime, nullable=True)
    oauth_provider: Mapped[str | None] = mapped_column(db.String(20), nullable=True)
    oauth_id: Mapped[str | None] = mapped_column(db.String(128), nullable=True)

    def __init__(
        self,
        username: str,
        status: UserStatus,
        encrypted_email_addr: bytes | None,
        email_addr_hash: str | None,
        created_at: datetime.datetime,
        password_hash: str | None = None,
        confirmation_email_sent_at: datetime.datetime | None = None,
        confirmation_token: str | None = None,
        reset_email_sent_at: datetime.datetime | None = None,
        reset_token: str | None = None,
        seed_requested: bool = False,
        seed_version: int | None = None,
        seeded_at: datetime.datetime | None = None,
        oauth_provider: str | None = None,
        oauth_id: str | None = None,
    ):
        self.username = username
        self.status = status
        self.encrypted_email_addr = encrypted_email_addr
        self.email_addr_hash = email_addr_hash
        self.created_at = created_at
        self.password_hash = password_hash
        self.confirmation_email_sent_at = confirmation_email_sent_at
        self.confirmation_token = confirmation_token
        self.reset_email_sent_at = reset_email_sent_at
        self.reset_token = reset_token
        self.seed_requested = seed_requested
        self.seed_version = seed_version
        self.seeded_at = seeded_at
        self.oauth_provider = oauth_provider
        self.oauth_id = oauth_id

    def __str__(self):
        return (f"<User {self.id} "
                f"username: {self.username}, "
                f"status: {self.status}, "
                f"created_at: {self.created_at}, "
                f"confirmation_email_sent_at: {self.confirmation_email_sent_at}>"
                f"reset_email_sent_at: {self.reset_email_sent_at}>"
                f"seed_requested: {self.seed_requested}, "
                f"seed_version: {self.seed_version}, "
                f"seeded_at: {self.seeded_at}>")

    def __repr__(self):
        return (f"User(id={self.id}, "
                f"username={self.username!r}, "
                f"status={self.status!r}, "
                f"created_at={self.created_at!r}, "
                f"confirmation_email_sent_at={self.confirmation_email_sent_at!r}, "
                f"reset_email_sent_at={self.reset_email_sent_at!r}, "
                f"seed_requested={self.seed_requested!r}, "
                f"seed_version={self.seed_version!r}, "
                f"seeded_at={self.seeded_at!r}")

    def json(self) -> dict[str,Any]:
        return {
            "id": self.id,
            "username": self.username,
            "status": self.status.name,
            "created_at": self.created_at,
            "confirmation_email_sent_at": self.confirmation_email_sent_at,
            "reset_email_sent_at": self.reset_email_sent_at,
            "seed_requested": self.seed_requested,
            "seed_version": self.seed_version,
            "seeded_at": self.seeded_at,
            "oauth_provider": self.oauth_provider,
        }
    

    @staticmethod
    def get_all() -> list[User]:
        users = db.session.scalars(db.select(User)).all()
        return list(users)


    @staticmethod
    def get(username: str) -> User | None:
        user = db.session.scalar(db.select(User).where(User.username == username))
        return user


    @staticmethod
    def get_by_confirmation_token(token: str) -> User:
        user = db.session.scalar(db.select(User).where(User.confirmation_token == token))
        return user
    

    @staticmethod
    def get_by_reset_token(token: str) -> User:
        user = db.session.scalar(db.select(User).where(User.reset_token == token))
        return user


    @staticmethod
    def get_by_email(email_addr: str) -> User:
        email_addr_hash = Crypto.hash(email_addr)
        user = db.session.scalar(db.select(User).where(User.email_addr_hash == email_addr_hash))
        return user


    @staticmethod
    def get_id_by_email(email_addr: str) -> int | None:
        """
        Get the user_id for the given email address (used for JWT identity lookup)
        """
        user = User.get_by_email(email_addr)
        return user.id if user else None


    @staticmethod
    def get_id(username: str) -> int | None:
        """
        Get the user_id for the given username
        """
        user = db.session.scalar(db.select(User).where(User.username == username))
        return user.id if user else None


    @staticmethod
    def add(data: dict[str,Any]) -> User:
        """
        Add a new User to the database.
        """
        # Pull fields from dictionary
        username: str = data["username"]
        password: str | None = data.get("password")
        email_addr: str = data["email"]
        status: UserStatus = data.get("status", UserStatus.pending)
        confirmation_email_sent_at: datetime.datetime|None = data.get("confirmation_email_sent_at")
        confirmation_token: str|None = data.get("token")
        reset_email_sent_at: datetime.datetime|None = data.get("reset_email_sent_at")
        reset_token: str|None = data.get("reset_token")
        seed_requested: bool = data.get("seed_requested", False)
        seed_version: int|None = data.get("seed_version")
        seeded_at: datetime.datetime|None = data.get("seeded_at")

        if not username:
            raise ValueError("Username is required.")
        username = username.strip()
        if len(username) < 3:
            raise ValueError("Username must be at least 3 characters")
        elif len(username) > 100:
            raise ValueError("Username must be at most 100 characters")

        password_hash_str: str | None = None
        if password is not None:
            password = password.strip()
            if not password:
                raise ValueError("Password is required.")
            errors: list[str] = []
            if len(password) < 8:
                errors.append("Password must be at least 8 characters")
            elif len(password) > 100:
                errors.append("Password must be at most 100 characters")
            if not re.search(r"[a-z]", password):
                errors.append("Password must contain at least one lowercase letter")
            if not re.search(r"[A-Z]", password):
                errors.append("Password must contain at least one uppercase letter")
            if not re.search(r"\d", password):
                errors.append("Password must contain at least one digit")
            if not re.search(r"[!@#$%^&*()_+\-=\[\]{};':\"\\|,.<>\/?]", password):
                errors.append("Password must contain at least one special character")
            if len(errors) > 0:
                raise ValueError(errors)
            password_hash_str = Crypto.hash_password(password)

        if not email_addr:
            raise ValueError("Email address is required")
        email_info = validate_email(email_addr, check_deliverability=True)
        email_addr = email_info.normalized

        # Check whether this username is already in the database
        email_addr_hash = Crypto.hash(email_addr)
        existing_user = db.session.scalar(db.select(User).where(User.email_addr_hash == email_addr_hash))
        if existing_user:
            raise ValueError(f"A user with the given email address already exists")

        # Encrypt the email address
        encrypted_email_addr = Crypto.encrypt(email_addr)

        # Store the user record in the database
        now = datetime.datetime.now()
        confirmation_email_sent_at = None
        new_user_dao = User(
            username=username,
            status=status,
            encrypted_email_addr=encrypted_email_addr,
            email_addr_hash=email_addr_hash,
            created_at=now,
            password_hash=password_hash_str,
            confirmation_email_sent_at=confirmation_email_sent_at,
            confirmation_token=confirmation_token,
            reset_email_sent_at=reset_email_sent_at,
            reset_token=reset_token,
            seed_requested=seed_requested,
            seed_version=seed_version,
            seeded_at=seeded_at,
        )
        db.session.add(new_user_dao)

        return new_user_dao
    

    @staticmethod
    def verify(email: str, password: str) -> User:
        """
        Verify that the given user credentials (email and password) are valid.
        """
        if not email:
            raise ValueError("Email is required")

        password = password.strip() if password else ""

        # Validate the credentials
        # Retrieve user record from database by email
        user = User.get_by_email(email)
        if not user:
            raise ValueError("Invalid email or password")

        # Make sure the user has been confirmed
        if user.status != UserStatus.confirmed:
            raise ValueError(f"Email '{email}' has not been confirmed")

        if user.username == "guest":
            if not password:
                return user
            raise ValueError("Password is not required for guest")

        if not password:
            raise ValueError("Password is required")
        if not user.password_hash:
            raise ValueError("Missing required value password_hash")        

        # Validate the password.
        # Note that the salt is stored as part of the hash, rather than as a 
        # separarte value.  The bcrypt API knows how to separate them.
        password_hash_bytes = bytes(user.password_hash, "utf-8")
        password_bytes = bytes(password, "utf-8")
        if not Crypto.check_password(password_bytes, password_hash_bytes):
            raise ValueError(f"Invalid email or password")

        return user


    @staticmethod
    def get_by_oauth(provider: str, oauth_id: str) -> "User | None":
        """
        Look up a User by OAuth provider + subject ID.
        """
        return db.session.scalar(
            db.select(User)
            .where(User.oauth_provider == provider)
            .where(User.oauth_id == oauth_id)
        )


    @staticmethod
    def get_or_create_oauth_user(
        provider: str,
        oauth_id: str,
        email: str | None,
        display_name: str | None,
        seed_requested: bool = False,
    ) -> "User":
        """
        Find or create a User for a verified OAuth identity.

        Resolution order:
        1. Existing user with matching (provider, oauth_id) — return immediately.
        2. Existing user with matching email — link the OAuth identity and return.
        3. No existing user — create a new confirmed account with no password.

        Caller must have already verified the provider token before calling this.
        """
        # 1. Look up by OAuth identity
        user = User.get_by_oauth(provider, oauth_id)
        if user:
            return user

        # 2. Try to link to an existing email account
        if email:
            user = User.get_by_email(email)
            if user:
                user.oauth_provider = provider
                user.oauth_id = oauth_id
                return user

        # 3. Create a new account
        # Derive a username from the first token of the display name, email, or provider+id
        if display_name:
            first_token = display_name.strip().split()[0] if display_name.strip() else ""
            normalized = unicodedata.normalize("NFKD", first_token)
            ascii_name = normalized.encode("ascii", "ignore").decode("ascii")
            base = re.sub(r"[^a-zA-Z0-9_]", "", ascii_name)[:30]
        elif email:
            base = email.split("@")[0][:30]
        else:
            base = f"{provider}user"

        username = base if len(base) >= 3 else f"{base}_{provider}"

        now = datetime.datetime.now()
        encrypted_email_addr: bytes | None = None
        email_addr_hash: str | None = None
        if email:
            try:
                email_info = validate_email(email, check_deliverability=False)
                email = email_info.normalized
                encrypted_email_addr = Crypto.encrypt(email)
                email_addr_hash = Crypto.hash(email)
            except Exception:
                pass  # Non-critical: proceed without email if validation fails

        new_user = User(
            username=username,
            status=UserStatus.confirmed,  # Social login users are pre-verified
            encrypted_email_addr=encrypted_email_addr,
            email_addr_hash=email_addr_hash,
            created_at=now,
            password_hash=None,  # No password for social-only accounts
            oauth_provider=provider,
            oauth_id=oauth_id,
            seed_requested=seed_requested,
        )
        db.session.add(new_user)

        # We need to flush so the new User record has an ID when we try to seed the database
        db.session.flush()

        return new_user


    def set_password(self, password: str) -> None:
        """
        Hashes the password and stores that instead of the given string.
        """
        self.password_hash = Crypto.hash_password(password)


    def set_email_addr(self, email_addr: str) -> None:
        """
        Encrypts and hashes the email address and stores those values.
        """
        self.encrypted_email_addr = Crypto.encrypt(email_addr)
        self.email_addr_hash = Crypto.hash(email_addr)


##############################
# PREFERENCES
##############################
class Preferences(db.Model):
    """
    This stores user preferences like which table columns are visible.
    The context column indicates the thing to which the preferences apply.
    Example: "foods.columns"
    """
    __tablename__ = "preferences"
    __table_args__ = (db.UniqueConstraint("user_id", "context", name="uq_user_table_pref"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    context: Mapped[str] = mapped_column(db.String(50), nullable=False)
    preferences: Mapped[dict[str,Any]] = mapped_column(db.JSON, nullable=False)


    @staticmethod
    def get(user_id: int, context: str) -> dict[str,Any] | None:
        prefs_dao = db.session.scalar(select(Preferences).where(Preferences.user_id == user_id).where(Preferences.context == context))
        if not prefs_dao:
            return None;
        return prefs_dao.preferences;


    @staticmethod
    def save(user_id: int, context: str, prefs: dict[str,Any]) -> None:
        prefs_dao = db.session.scalar(select(Preferences).where(Preferences.user_id == user_id).where(Preferences.context == context))
        if prefs_dao:
            prefs_dao.preferences = prefs
        else:
            prefs_dao = Preferences()
            prefs_dao.user_id = user_id
            prefs_dao.context = context
            prefs_dao.preferences = prefs
        db.session.add(prefs_dao)


##############################
# NURITION
##############################
class Nutrition(db.Model):
    """
    This is the nutrition data that this app is intended to track.  It's basically
    the same data you see on a USDA nutrition label.

    Nutrition is a separate record because the same data fields are reused for 
    the Food, Recipe, and DailyLogItem tables.

    When used with the Food record, it represents the nutrition for one 
    serving of one food item.  It is then combined in the proper proportions to 
    calculate the nutrition for Recipes and DailyLogs.

    The Nutrition data is technically denormalized for the Recipe and DailyLogItem
    tables.  That is, we store it even though it's calculated from other records
    that are already stored in the database.  We do this for efficiency.
    It's more efficient to store it rather than load all the ingredient child
    records and recalculate the totals every time a Recipe or DailyLogItem record is
    viewed.  We just have to remember to recalculate and re-store the Nutrition
    data when necessary, such as when a Recipe's ingredients change.

    Food and Recipe point to Nutrition records containing their current values.
    DailyLogItem points to both its current scaled snapshot and an independent
    original snapshot used to adjust servings without looking up the source.
    """
    __tablename__ = "nutrition"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    serving_size_description: Mapped[str] = mapped_column(db.String(50), nullable=False)
    serving_size_metric: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    serving_size_imperial: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    calories: Mapped[Decimal] = mapped_column(db.Numeric(7, 2), nullable=False)
    total_fat_g: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    saturated_fat_g: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    trans_fat_g: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    cholesterol_mg: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    sodium_mg: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    total_carbs_g: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    fiber_g: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    total_sugar_g: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    added_sugar_g: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    protein_g: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    vitamin_d_mcg: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    calcium_mg: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    iron_mg: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)
    potassium_mg: Mapped[Decimal | None] = mapped_column(db.Numeric(7, 2), nullable=True)

    def __init__(self, user_id: int, data: NutritionRequest | None = None):
        if data is not None:
            self.from_schema(user_id, data)

    def from_schema(self, user_id: int, data: NutritionRequest) -> None:
        self.user_id = user_id
        self.serving_size_description = data.serving_size_description
        self.serving_size_imperial = data.serving_size_imperial
        self.serving_size_metric = data.serving_size_metric
        self.calories = data.calories
        self.total_fat_g = data.total_fat_g
        self.saturated_fat_g = data.saturated_fat_g
        self.trans_fat_g = data.trans_fat_g
        self.cholesterol_mg = data.cholesterol_mg
        self.sodium_mg = data.sodium_mg
        self.total_carbs_g = data.total_carbs_g
        self.fiber_g = data.fiber_g
        self.total_sugar_g = data.total_sugar_g
        self.added_sugar_g = data.added_sugar_g
        self.protein_g = data.protein_g
        self.vitamin_d_mcg = data.vitamin_d_mcg
        self.calcium_mg = data.calcium_mg
        self.iron_mg = data.iron_mg
        self.potassium_mg = data.potassium_mg

    def __str__(self):
        return str(vars(self))

    def json(self) -> dict[str,Any]:
        def json_number(value: Decimal | None) -> float | None:
            return float(value) if value is not None else None

        return {
            "id": self.id,
            "user_id": self.user_id,
            "serving_size_description": self.serving_size_description,
            "serving_size_imperial": json_number(self.serving_size_imperial),
            "serving_size_metric": json_number(self.serving_size_metric),
            "calories": json_number(self.calories),
            "total_fat_g": json_number(self.total_fat_g),
            "saturated_fat_g": json_number(self.saturated_fat_g),
            "trans_fat_g": json_number(self.trans_fat_g),
            "cholesterol_mg": json_number(self.cholesterol_mg),
            "sodium_mg": json_number(self.sodium_mg),
            "total_carbs_g": json_number(self.total_carbs_g),
            "fiber_g": json_number(self.fiber_g),
            "total_sugar_g": json_number(self.total_sugar_g),
            "added_sugar_g": json_number(self.added_sugar_g),
            "protein_g": json_number(self.protein_g),
            "vitamin_d_mcg": json_number(self.vitamin_d_mcg),
            "calcium_mg": json_number(self.calcium_mg),
            "iron_mg": json_number(self.iron_mg),
            "potassium_mg": json_number(self.potassium_mg)
        }
    

    @staticmethod
    def get(user_id: int, nutrition_id: int) -> Nutrition | None:
        _ = user_id
        nutrition = db.session.get(Nutrition, nutrition_id)
        return nutrition


    def sum(self, nutrition2: Nutrition, servings: float, modifier: float = 1) -> Nutrition:
        """
        Add one Nutrition record to another.
        """
        def add_scaled(current: Decimal | float | int | None, incoming: Decimal | float | int | None) -> Decimal:
            scale = Decimal(str(servings)) * Decimal(str(modifier))
            total = Decimal(str(current or 0)) + Decimal(str(incoming or 0)) * scale
            return total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        self.calories = add_scaled(self.calories, nutrition2.calories)
        self.total_fat_g = add_scaled(self.total_fat_g, nutrition2.total_fat_g)
        self.saturated_fat_g = add_scaled(self.saturated_fat_g, nutrition2.saturated_fat_g)
        self.trans_fat_g = add_scaled(self.trans_fat_g, nutrition2.trans_fat_g)
        self.cholesterol_mg = add_scaled(self.cholesterol_mg, nutrition2.cholesterol_mg)
        self.sodium_mg = add_scaled(self.sodium_mg, nutrition2.sodium_mg)
        self.total_carbs_g = add_scaled(self.total_carbs_g, nutrition2.total_carbs_g)
        self.fiber_g = add_scaled(self.fiber_g, nutrition2.fiber_g)
        self.total_sugar_g = add_scaled(self.total_sugar_g, nutrition2.total_sugar_g)
        self.added_sugar_g = add_scaled(self.added_sugar_g, nutrition2.added_sugar_g)
        self.protein_g = add_scaled(self.protein_g, nutrition2.protein_g)
        self.vitamin_d_mcg = add_scaled(self.vitamin_d_mcg, nutrition2.vitamin_d_mcg)
        self.calcium_mg = add_scaled(self.calcium_mg, nutrition2.calcium_mg)
        self.iron_mg = add_scaled(self.iron_mg, nutrition2.iron_mg)
        self.potassium_mg = add_scaled(self.potassium_mg, nutrition2.potassium_mg)
        self.serving_size_imperial = add_scaled(self.serving_size_imperial, nutrition2.serving_size_imperial)
        self.serving_size_metric = add_scaled(self.serving_size_metric, nutrition2.serving_size_metric)
        return self

    
    def subtract(self, nutrition2: Nutrition, servings: float, modifier: float = 1) -> Nutrition:
        """
        Subtract one Nutrition record from another.
        """
        return self.sum(nutrition2, servings, modifier * -1)


    def reset(self) -> Nutrition:
        """
        Reset the Nutrition totals to zero (leave the ID and serving info intact).
        """
        zero = Decimal("0.00")
        self.calories = zero
        self.total_fat_g = zero
        self.saturated_fat_g = zero
        self.trans_fat_g = zero
        self.cholesterol_mg = zero
        self.sodium_mg = zero
        self.total_carbs_g = zero
        self.fiber_g = zero
        self.total_sugar_g = zero
        self.added_sugar_g = zero
        self.protein_g = zero
        self.vitamin_d_mcg = zero
        self.calcium_mg = zero
        self.iron_mg = zero
        self.potassium_mg = zero
        self.serving_size_imperial = zero
        self.serving_size_metric = zero
        return self


    def copy_snapshot(self, user_id: int) -> Nutrition:
        """Create an independent copy so later edits to the source cannot alter this snapshot."""
        snapshot = Nutrition(
            user_id,
            NutritionRequest(serving_size_description=self.serving_size_description),
        )
        for column in inspect(Nutrition).columns:
            if column.name not in {"id", "user_id"}:
                setattr(snapshot, column.name, getattr(self, column.name))
        return snapshot


##############################
# INGREDIENT
##############################
class Ingredient(db.Model):
    """
    This is a many-to-many association table that links Recipes to their
    constituent Food and Recipe items.  It also stores the number of servings of 
    each Ingredient used in the Recipe.

    Note that SQLAlchemy relationships CANNOT be used with this table since
    SQLAlchemy relationships are by definition between two tables, and this table
    associates THREE tables (though only two in any given record).

    That is, either the recipe_id AND either the food_ingredient_id or the 
    recipe_ingredient_id is set in any given record, but never both.
    """
    __tablename__ = "ingredient"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    recipe_id: Mapped[int] = mapped_column(db.Integer, db.ForeignKey("recipe.id"), nullable=True)
    food_ingredient_id: Mapped[int | None] = mapped_column(db.Integer, db.ForeignKey("food.id"), nullable=True)
    food_serving_id: Mapped[int | None] = mapped_column(db.Integer, db.ForeignKey("food_serving.id"), nullable=True)
    recipe_ingredient_id: Mapped[int | None] = mapped_column(db.Integer, db.ForeignKey("recipe.id"), nullable=True)
    ordinal: Mapped[int] = mapped_column(db.Integer, nullable=False)
    servings: Mapped[float] = mapped_column(db.Float, nullable=False, default=0)
    summary: Mapped[str | None] = mapped_column(db.String(100), nullable=True)

    def __init__(self, user_id: int, data: IngredientRequest):
        self.from_schema(user_id, data)

    def from_schema(self, user_id: int, ingredient_request: IngredientRequest) -> None:
        """Load Ingredient attributes from an IngredientRequest Pydantic schema."""
        if ingredient_request.id is not None:
            self.id = ingredient_request.id
        if ingredient_request.recipe_id is None:
            raise ValueError("recipe_id is required for Ingredient")
        if ingredient_request.ordinal is None:
            raise ValueError("ordinal is required for Ingredient")

        self.user_id = user_id
        self.recipe_id = ingredient_request.recipe_id
        self.food_ingredient_id = ingredient_request.food_ingredient_id
        self.food_serving_id = ingredient_request.food_serving_id
        self.recipe_ingredient_id = ingredient_request.recipe_ingredient_id
        self.ordinal = ingredient_request.ordinal
        self.servings = ingredient_request.servings

    def json(self) -> dict[str,Any]:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "recipe_id": self.recipe_id,
            "food_ingredient_id": self.food_ingredient_id,
            "food_serving_id": self.food_serving_id,
            "recipe_ingredient_id": self.recipe_ingredient_id,
            "ordinal": self.ordinal,
            "servings": self.servings,
        }
    

    @staticmethod
    def get_all() -> list[Ingredient]:
        """
        Get all Ingredients
        """
        ingredients = db.session.scalars(db.select(Ingredient)).all()
        return list(ingredients)


    @staticmethod
    def get_all_for_user(user_id: int) -> list[Ingredient]:
        """
        Get all Ingredients for a particular User
        """
        ingredients = db.session.scalars(db.select(Ingredient).where(Ingredient.user_id == user_id)).all()
        return list(ingredients)


    @staticmethod
    def get_all_for_recipe(user_id: int, recipe_id: int) -> list[Ingredient]:
        """
        Get all Ingredients for a Recipe
        """
        ingredients = db.session.scalars(db.select(Ingredient).where(Ingredient.user_id == user_id).where(Ingredient.recipe_id == recipe_id)).all()
        return list(ingredients)


    @staticmethod
    def get(user_id: int, ingredient_id: int) -> Ingredient:
        """
        Get one specififc Ingredient
        """
        ingredient = db.session.scalar(db.select(Ingredient).where(Ingredient.user_id == user_id).where(Ingredient.id == ingredient_id))
        if not ingredient:
            raise ValueError(f"Ingredient record not found for ID {ingredient_id}")
        return ingredient


    @staticmethod
    def add_from_schema(
        user_id: int,
        ingredient_request: IngredientRequest,
        keylists: dict[str,dict[int,int]] | None = None,
        recipe_id_override: int | None = None,
    ) -> Ingredient:
        """Create a new Ingredient record from a validated IngredientRequest schema."""
        recipe_id = recipe_id_override if recipe_id_override is not None else ingredient_request.recipe_id
        food_ingredient_id = ingredient_request.food_ingredient_id
        food_serving_id = ingredient_request.food_serving_id
        recipe_ingredient_id = ingredient_request.recipe_ingredient_id
        servings = ingredient_request.servings
        ordinal = ingredient_request.ordinal

        if recipe_id is None:
            raise ValueError("recipe_id is required")

        try:
            # If we have keylists, remap the keys
            if keylists:
                food_keys = keylists["foods"]
                recipe_keys = keylists["recipes"]
                recipe_id = recipe_keys[recipe_id]
                if food_ingredient_id:
                    food_ingredient_id = food_keys[food_ingredient_id]
                if food_serving_id and "food_servings" in keylists:
                    food_serving_id = keylists["food_servings"][food_serving_id]
                if recipe_ingredient_id:
                    recipe_ingredient_id = recipe_keys[recipe_ingredient_id]

            # Check whether a matching Ingredient record already exists
            ingredient_dao = db.session.scalar(
                db.select(Ingredient)
                .where(Ingredient.recipe_id == recipe_id)
                .where(Ingredient.food_ingredient_id == food_ingredient_id)
                .where(Ingredient.recipe_ingredient_id == recipe_ingredient_id)
            )
            if ingredient_dao:
                raise ValueError(f"Ingredient record {recipe_id}/{food_ingredient_id}/{recipe_ingredient_id} already exists")

            # Get the Recipe record
            recipe_dao = Recipe.get(user_id, recipe_id)

            # Get its Nutrition child record
            recipe_nutrition_dao = db.session.get(Nutrition, recipe_dao.nutrition_id)
            if not recipe_nutrition_dao:
                raise ValueError(f"Nutrition record {recipe_id}/{recipe_dao.nutrition_id} not found")

            # Sum ingredient nutrition into recipe nutrition
            if food_ingredient_id:
                food_ingredient_dao = Food.get(user_id, food_ingredient_id)

                selected_serving = food_ingredient_dao.resolve_serving(food_serving_id)
                ingredient_nutrition_dao = (
                    selected_serving.nutrition if selected_serving else food_ingredient_dao.primary_nutrition
                )
                if not ingredient_nutrition_dao:
                    raise ValueError(f"Ingredient record {food_ingredient_id} has no primary Nutrition record")

                recipe_nutrition_dao.sum(ingredient_nutrition_dao, servings)
                price_per_serving = food_ingredient_dao.price_per_serving_for(selected_serving)
                recipe_dao.price = (recipe_dao.price or 0) + round(price_per_serving * servings, 2)

            elif recipe_ingredient_id:
                if food_serving_id is not None:
                    raise ValueError("food_serving_id can only be provided for food ingredients")
                recipe_ingredient_dao = Recipe.get(user_id, recipe_ingredient_id)

                ingredient_nutrition_dao = db.session.get(Nutrition, recipe_ingredient_dao.nutrition_id)
                if not ingredient_nutrition_dao:
                    raise ValueError(f"Ingredient record {recipe_ingredient_id}/{recipe_ingredient_dao.nutrition_id} not found")

                recipe_nutrition_dao.sum(
                    ingredient_nutrition_dao,
                    servings,
                    1 / recipe_ingredient_dao.servings if recipe_ingredient_dao.servings else 0,
                )

                price_per_serving = (recipe_ingredient_dao.price or 0) / recipe_ingredient_dao.servings if recipe_ingredient_dao.servings else 0
                total_price = round(price_per_serving * servings, 2)
                recipe_dao.price = recipe_dao.price + total_price if recipe_dao.price else total_price

            else:
                raise ValueError("Either food_ingredient_id or recipe_ingredient_id must be provided")

            if ordinal is None:
                ordinal = db.session.scalar(select(func.count(Ingredient.id)).where(Ingredient.recipe_id == recipe_id))

            ingredient_payload = ingredient_request.model_copy(
                update={
                    "id": None,
                    "recipe_id": recipe_id,
                    "food_ingredient_id": food_ingredient_id,
                    "food_serving_id": food_serving_id,
                    "recipe_ingredient_id": recipe_ingredient_id,
                    "ordinal": ordinal,
                    "servings": servings,
                }
            )
            ingredient_dao = Ingredient(user_id, ingredient_payload)
            db.session.add(ingredient_dao)

            return ingredient_dao

        except Exception as e:
            raise ValueError(
                f"Ingredient record {recipe_id}/{food_ingredient_id}/{recipe_ingredient_id} could not be added: {str(e)}"
            )


##############################
# FOOD
##############################
class FoodGroup(enum.Enum):
    beverages = 1,
    condiments = 2,
    dairy = 3,
    fatsAndSugars = 4,
    fruits = 5,
    grains = 6,
    herbsAndSpices = 7,
    nutsAndSeeds = 8,
    preparedFoods = 9,
    proteins = 10,
    vegetables = 11,
    other = 12

class Food(db.Model):
    """
    This represents one "atomic" food item that you'd buy at the grocery store:
    a loaf of bread, a box of cereal, an orange, a head of lettuce, etc.
    This is the app's basic building-block record.
    """
    __tablename__ = "food"
    __table_args__ = (db.UniqueConstraint("user_id", "source", "fdc_id", name="uq_food_user_source_fdc"),)
    __allow_unmapped__ = True

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    group: Mapped[FoodGroup] = mapped_column(db.Enum(FoodGroup), nullable=False)
    name: Mapped[str] = mapped_column(db.String(50), nullable=False)
    subtype: Mapped[str | None] = mapped_column(db.String(50), nullable=True)
    description: Mapped[str | None] = mapped_column(db.String(100), nullable=True)
    brand: Mapped[str] = mapped_column(db.String(50), nullable=False)
    size_description: Mapped[str | None] = mapped_column(db.String(50), nullable=True)
    size_description_2: Mapped[str | None] = mapped_column(db.String(50), nullable=True)
    size_imperial: Mapped[float | None] = mapped_column(db.Float, nullable=True)
    size_metric: Mapped[int | None] = mapped_column(db.Integer, nullable=True)
    unit_type: Mapped[str] = mapped_column(db.Enum("solid", "liquid", name="unit_type_enum"), nullable=False, default="solid")
    density: Mapped[float | None] = mapped_column(db.Float, nullable=True, default=1.0)
    servings: Mapped[float] = mapped_column(db.Float, nullable=False)
    nutrition_alternatives: Mapped[list["FoodServing"]] = relationship("FoodServing", back_populates="food", cascade="all, delete-orphan")
    price: Mapped[float | None] = mapped_column(db.Float, nullable=True)
    price_date: Mapped[datetime.date | None] = mapped_column(db.Date, nullable=True)
    shelf_life: Mapped[str | None] = mapped_column(db.String(150), nullable=True)
    source: Mapped[str | None] = mapped_column(db.String(20), nullable=True)
    fdc_id: Mapped[int | None] = mapped_column(db.Integer, nullable=True)
    fdc_data_type: Mapped[str | None] = mapped_column(db.String(30), nullable=True)
    starter_food: Mapped[bool] = mapped_column(db.Boolean, nullable=False, default=False)
    last_synced_at: Mapped[datetime.datetime | None] = mapped_column(db.DateTime, nullable=True)

    # Transient placeholder for the primary Nutrition while a Food is being built
    # in-memory.  It is flushed and linked via the primary FoodServing
    # (which owns the foreign key) in add()/update().  Not a mapped column.
    _primary_nutrition: Nutrition | None = None

    def __init__(self, user_id: int, data: FoodRequest | None = None):
        if data is not None:
            self.from_schema(user_id, data)
        else:
            self.group = FoodGroup.other
            self._primary_nutrition = Nutrition(user_id)

    @property
    def primary_nutrition(self) -> Nutrition | None:
        """
        Return the primary Nutrition record for this Food.

        The food_serving table is the single source of truth.  The
        primary serving size is the alternative with is_primary=1.  While a
        Food is being built/edited in-memory, the transient _primary_nutrition
        may hold the not-yet-persisted primary record; otherwise we resolve it
        from the alternatives list.
        """
        if self._primary_nutrition is not None:
            return self._primary_nutrition
        primary_alt = next(
            (alt for alt in (self.nutrition_alternatives or []) if alt.is_primary), None
        )
        return primary_alt.nutrition if primary_alt else None

    @property
    def primary_serving(self) -> FoodServing | None:
        """Return the primary FoodServing record for this Food, if one exists."""
        return next(
            (alt for alt in (self.nutrition_alternatives or []) if alt.is_primary), None
        )

    def resolve_serving(self, food_serving_id: int | None) -> FoodServing | None:
        """
        Look up the requested FoodServing on this Food.

        When food_serving_id is None, fall back to the food's primary serving
        so legacy callers and older ingredients keep working unchanged. When an
        explicit ID is provided, require that it actually belongs to this Food
        (and owner) rather than silently falling back to primary.
        """
        if food_serving_id is None:
            return self.primary_serving
        serving = next(
            (alt for alt in (self.nutrition_alternatives or []) if alt.id == food_serving_id),
            None,
        )
        if serving is None or serving.user_id != self.user_id:
            raise ValueError(
                f"Serving size {food_serving_id} does not belong to Food {self.id}"
            )
        return serving

    def serving_price_scale(self, serving: FoodServing | None) -> float:
        """
        Compute how much a selected serving's price should be scaled relative to
        the food's primary serving.

        When the selected serving is primary (or missing), the scale is 1.0.
        For alternate servings, scale by selected_weight_g / primary_weight_g
        when both weights are known and positive; otherwise leave price unscaled.
        """
        if serving is None or serving.is_primary:
            return 1.0
        primary = self.primary_serving
        if primary is None:
            return 1.0
        selected_g = serving.compute_serving_weight_g(self.density)
        primary_g = primary.compute_serving_weight_g(self.density)
        if selected_g is None or primary_g is None or selected_g <= 0 or primary_g <= 0:
            return 1.0
        return selected_g / primary_g

    def price_per_serving_for(self, serving: FoodServing | None) -> float:
        """Return the price of one unit of the given serving for this Food."""
        if not self.price or not self.servings:
            return 0.0
        return (self.price / self.servings) * self.serving_price_scale(serving)

    def from_schema(self, user_id: int, food_request: FoodRequest) -> None:
        """Load Food attributes from a FoodRequest Pydantic schema."""
        if food_request.id:
            self.id = food_request.id
        self.user_id = user_id
        self.group = FoodGroup[food_request.group]
        self.name = food_request.name
        self.subtype = food_request.subtype
        self.description = food_request.description
        self.brand = food_request.brand
        self.size_description = food_request.size_description
        self.size_description_2 = food_request.size_description_2
        self.size_imperial = food_request.size_imperial
        self.size_metric = food_request.size_metric
        self.unit_type = food_request.unit_type
        self.density = food_request.density
        self.servings = food_request.servings
        self.price = food_request.price
        self.price_date = datetime.date.fromisoformat(food_request.price_date) if food_request.price_date else None
        self.shelf_life = food_request.shelf_life
        self.source = food_request.source
        self.fdc_id = food_request.fdc_id
        self.fdc_data_type = food_request.fdc_data_type
        self.starter_food = food_request.starter_food
        # Create the primary Nutrition record from the nested schema.  It is
        # held transiently (on _primary_nutrition) until add()/update() flush
        # and link it via the primary FoodServing.
        if self._primary_nutrition is None:
            self._primary_nutrition = Nutrition(user_id)
        self._primary_nutrition.from_schema(user_id, food_request.nutrition)

    def __str__(self):
        return str(vars(self))
    
    def json(self) -> dict[str,Any]:
        # Compute derived weight fields for backward compatibility
        if self.unit_type == "liquid" and self.size_metric is not None and self.density is not None:
            computed_weight_g = round(self.size_metric * self.density)
            computed_weight_oz = round(computed_weight_g / 28.3495, 2)
        else:
            computed_weight_g = self.size_metric
            computed_weight_oz = self.size_imperial

        return {
            "id": self.id,
            "user_id": self.user_id,
            "group": self.group.name,
            "name": self.name,
            "subtype": self.subtype,
            "description": self.description,
            "brand": self.brand,
            "size_description": self.size_description,
            "size_description_2": self.size_description_2,
            "size_imperial": self.size_imperial,
            "size_metric": self.size_metric,
            "unit_type": self.unit_type,
            "density": self.density,
            "size_oz": computed_weight_oz,
            "size_g": computed_weight_g,
            "servings": self.servings,
            # Backward-compatible convenience field: the primary serving's nutrition.
            "nutrition": self.primary_nutrition.json() if self.primary_nutrition else None,
            "nutrition_alternatives": [alt.json() for alt in (self.nutrition_alternatives or [])],
            "price": self.price,
            "price_date": self.price_date.strftime("%Y-%m-%d") if self.price_date else None,
            "shelf_life": self.shelf_life,
            "source": self.source,
            "fdc_id": self.fdc_id,
            "fdc_data_type": self.fdc_data_type,
            "starter_food": self.starter_food,
            "last_synced_at": self.last_synced_at.isoformat() if self.last_synced_at else None,
            }

    

    @staticmethod
    def get_all() -> list[Food]:
        food_daos = db.session.scalars(db.select(Food)).all()
        return list(food_daos)


    @staticmethod
    def get_all_for_user(user_id: int) -> list[Food]:
        return Food.get_all_for_users([user_id])


    @staticmethod
    def get_all_for_users(user_ids: list[int]) -> list[Food]:
        food_daos = db.session.scalars(
            db.select(Food)
            .where(Food.user_id.in_(user_ids))
            .order_by(Food.group, Food.name, Food.subtype)
        ).all()
        return list(food_daos)


    @staticmethod
    def get_starter_for_user(user_id: int) -> list[Food]:
        food_daos = db.session.scalars(
            db.select(Food)
            .where(Food.user_id == user_id)
            .where(Food.starter_food == True)
            .order_by(Food.group, Food.name, Food.subtype)
        ).all()
        return list(food_daos)


    @staticmethod
    def get(user_id: int, food_id: int) -> Food:
        return Food.get_for_users([user_id], food_id)


    @staticmethod
    def get_for_users(user_ids: list[int], food_id: int) -> Food:
        food_dao = db.session.scalar(db.select(Food).where(Food.user_id.in_(user_ids)).where(Food.id == food_id).order_by("group", "name", "subtype"))
        if not food_dao:
            raise ValueError(f"Food record not found for ID {food_id}")
        return food_dao


    @staticmethod
    def get_by_source_fdc_id(source: str, fdc_id: int) -> Food | None:
        return db.session.scalar(
            db.select(Food)
            .where(Food.source == source)
            .where(Food.fdc_id == fdc_id)
        )


    @staticmethod
    def get_by_user_source_fdc_id(user_id: int, source: str, fdc_id: int) -> Food | None:
        return db.session.scalar(
            db.select(Food)
            .where(Food.user_id == user_id)
            .where(Food.source == source)
            .where(Food.fdc_id == fdc_id)
        )


    @staticmethod
    def get_imported_fdc_ids(user_id: int, fdc_ids: list[int]) -> set[int]:
        if not fdc_ids:
            return set()
        values = db.session.scalars(
            db.select(Food.fdc_id)
            .where(Food.user_id == user_id, Food.source == "usda_fdc", Food.fdc_id.in_(fdc_ids))
        ).all()
        return {value for value in values if value is not None}


    @staticmethod
    def add(user_id: int, food: FoodRequest, keylists: dict[str,dict[int,int]] | None = None) -> Food:
        """
        Add a new Food record to the database.
        """
        try: 
            # Create a fresh Food DAO
            new_food_dao = Food(user_id)

            old_food_id = food.id
            # For import paths, keep old IDs only for mapping and let DB assign PKs.
            food_payload = food.model_copy(update={"id": None}) if keylists is not None else food
            new_food_dao.from_schema(user_id, food_payload)

            # Add the new record to the database
            db.session.add(new_food_dao)

            # Flush without committing to get the new IDs
            db.session.flush()

            # Persist the primary Nutrition record.  It is held transiently on the
            # Food (via _primary_nutrition) rather than as a relationship, so we
            # must add and flush it explicitly before the primary alternative can
            # reference its id.
            primary_nutrition = new_food_dao.primary_nutrition
            if not primary_nutrition:
                raise ValueError("Primary Nutrition record for Food is required")
            db.session.add(primary_nutrition)
            db.session.flush()

            alts_to_persist: list[NutritionAlternativeRequest | None] = []
            if food.nutrition_alternatives:
                alternatives: list[NutritionAlternativeRequest] = list(food.nutrition_alternatives)
                # Ensure exactly one alternative is marked primary; if none is, default
                # the first one to primary so the invariant is preserved.
                if not any(a.is_primary for a in alternatives):
                    alternatives[0] = alternatives[0].model_copy(update={"is_primary": True})
                alts_to_persist = list(alternatives)
            else:
                # No alternatives provided: create a single primary alternative from
                # the Food's primary Nutrition record.
                alts_to_persist = [None]

            for alt_request in alts_to_persist:
                if alt_request is None:
                    # Back-compat: synthesize a primary alternative from the primary nutrition.
                    alt_nutrition = primary_nutrition
                    serving_value = 1.0
                    serving_unit = primary_nutrition.serving_size_description or "serving"
                    serving_unit_kind = "solid"
                    ordinal = 0
                    is_primary = True
                elif alt_request.is_primary:
                    # Primary serving size uses the Food's primary Nutrition record
                    alt_nutrition = primary_nutrition
                    serving_value = alt_request.serving_value
                    serving_unit = alt_request.serving_unit
                    serving_unit_kind = alt_request.serving_unit_kind
                    ordinal = alt_request.ordinal
                    is_primary = True
                else:
                    alt_nutrition = Nutrition(user_id)
                    alt_nutrition.from_schema(user_id, alt_request.nutrition)
                    db.session.add(alt_nutrition)
                    db.session.flush()
                    serving_value = alt_request.serving_value
                    serving_unit = alt_request.serving_unit
                    serving_unit_kind = alt_request.serving_unit_kind
                    ordinal = alt_request.ordinal
                    is_primary = False

                alt_dao = FoodServing(user_id=user_id)
                alt_dao.food_id = new_food_dao.id
                alt_dao.nutrition_id = alt_nutrition.id
                alt_dao.serving_value = serving_value
                alt_dao.serving_unit = serving_unit
                alt_dao.serving_unit_kind = serving_unit_kind
                alt_dao.ordinal = ordinal
                alt_dao.is_primary = is_primary
                db.session.add(alt_dao)

            # Save the old ID to new ID mapping (only if old_food_id is not None)
            if keylists is not None and old_food_id is not None:
                if not keylists.get("foods"):
                    keylists["foods"] = {}
                keylists["foods"][old_food_id] = new_food_dao.id

            return new_food_dao

        except IntegrityError:
            # Let callers distinguish a duplicate identity from validation errors.
            raise
        except Exception as e:
            raise ValueError("Food record could not be added: " + str(e))


    @staticmethod
    def update(user_id: int, food: FoodRequest) -> Food:
        """
        Update an existing Food record.
        """
        try:
            if food.id is None:
                raise ValueError("Food ID is required for update")

            food_id = food.id

            food_dao = db.session.get(Food, food_id)
            if not food_dao:
                raise ValueError(f"Food record {food_id} not found.")
            if food_dao.user_id != user_id:
                raise ValueError(f"Food record {food_id} does not belong to this user")

            primary_nutrition = food_dao.primary_nutrition
            if not primary_nutrition:
                raise ValueError(f"Primary Nutrition record for Food {food_id} not found")

            # Edit forms omit import metadata; retain stored identity for fields
            # absent from the request so manual edits preserve duplicate protection.
            food = food.model_copy(update={
                field: getattr(food_dao, field)
                for field in ("source", "fdc_id", "fdc_data_type")
                if field not in food.model_fields_set
            })

            # Update the data fields from schema
            food_dao.from_schema(user_id, food)

            # Reconcile nutrition alternatives (serving sizes) IN PLACE so existing
            # food_serving IDs remain stable for recipes/ingredients that reference
            # them.  Remember: food_dao.from_schema() populated a transient
            # _primary_nutrition holding the submitted primary Nutrition values,
            # so we read those values out into each kept Nutrition row instead of
            # deleting and recreating everything.
            existing_by_id: dict[int, FoodServing] = {
                alt.id: alt for alt in (food_dao.nutrition_alternatives or [])
            }
            existing_primary = next(
                (alt for alt in (food_dao.nutrition_alternatives or []) if alt.is_primary), None
            )

            submitted_alts = list(food.nutrition_alternatives) if food.nutrition_alternatives else []
            if submitted_alts:
                # Ensure exactly one alternative is marked primary; if none is, default
                # the first one to primary so the invariant is preserved.
                if not any(a.is_primary for a in submitted_alts):
                    submitted_alts[0] = submitted_alts[0].model_copy(update={"is_primary": True})
            else:
                # Back-compat: no alternatives provided, preserve the existing primary
                # serving row (or create one below) with the submitted primary Nutrition.
                existing_serving_value = (
                    getattr(existing_primary, "serving_value", None) if existing_primary else None
                )
                existing_serving_unit = (
                    getattr(existing_primary, "serving_unit", None) if existing_primary else None
                )
                existing_serving_unit_kind = (
                    getattr(existing_primary, "serving_unit_kind", None) if existing_primary else None
                )
                serving_unit_kind: Literal["solid", "liquid"] = (
                    existing_serving_unit_kind
                    if existing_serving_unit_kind in ("solid", "liquid")
                    else ("solid" if food.unit_type == "solid" else "liquid")
                )
                submitted_alts = [
                    NutritionAlternativeRequest(
                        id=existing_primary.id if existing_primary else None,
                        serving_value=existing_serving_value if existing_serving_value is not None else 1.0,
                        serving_unit=(
                            existing_serving_unit
                            if existing_serving_unit is not None
                            else (food.nutrition.serving_size_description or "serving")
                        ),
                        serving_unit_kind=serving_unit_kind,
                        ordinal=0,
                        is_primary=True,
                        nutrition=food.nutrition,
                    )
                ]

            # Validate any submitted serving IDs belong to this Food before mutating.
            seen_ids: set[int] = set()
            for alt_request in submitted_alts:
                if alt_request.id is not None:
                    if alt_request.id not in existing_by_id:
                        raise ValueError(
                            f"Serving size {alt_request.id} does not belong to Food {food_id}"
                        )
                    if alt_request.id in seen_ids:
                        raise ValueError(
                            f"Duplicate serving size id {alt_request.id} in update request"
                        )
                    seen_ids.add(alt_request.id)

            # Block removal of any serving still referenced by a recipe Ingredient.
            removed_alts = [alt for alt_id, alt in existing_by_id.items() if alt_id not in seen_ids]
            if removed_alts:
                removed_ids = [alt.id for alt in removed_alts]
                in_use_id = db.session.scalar(
                    db.select(Ingredient.food_serving_id)
                    .where(Ingredient.food_serving_id.in_(removed_ids))
                    .limit(1)
                )
                if in_use_id is not None:
                    in_use_alt = existing_by_id[in_use_id]
                    raise ValueError(
                        f"Serving size '{in_use_alt.serving_value:g} {in_use_alt.serving_unit}' "
                        "is used in a recipe and cannot be removed"
                    )

            # Remove servings that are no longer present and not in use.
            for old_alt in removed_alts:
                old_nutrition_id = old_alt.nutrition_id
                db.session.delete(old_alt)
                if old_nutrition_id:
                    old_nutrition = db.session.get(Nutrition, old_nutrition_id)
                    if old_nutrition:
                        db.session.delete(old_nutrition)

            # Update kept servings in place (preserving PKs and reusing their
            # Nutrition rows) and insert newly added servings.
            for alt_request in submitted_alts:
                nutrition_payload = food.nutrition if alt_request.is_primary else alt_request.nutrition
                if alt_request.id is not None:
                    alt_dao = existing_by_id[alt_request.id]
                    alt_nutrition = (
                        db.session.get(Nutrition, alt_dao.nutrition_id) if alt_dao.nutrition_id else None
                    )
                    if alt_nutrition is None:
                        alt_nutrition = Nutrition(user_id)
                        db.session.add(alt_nutrition)
                    alt_nutrition.from_schema(user_id, nutrition_payload)
                    db.session.flush()
                    alt_dao.nutrition_id = alt_nutrition.id
                    alt_dao.serving_value = alt_request.serving_value
                    alt_dao.serving_unit = alt_request.serving_unit
                    alt_dao.serving_unit_kind = alt_request.serving_unit_kind
                    alt_dao.ordinal = alt_request.ordinal
                    alt_dao.is_primary = alt_request.is_primary
                else:
                    alt_nutrition = Nutrition(user_id)
                    alt_nutrition.from_schema(user_id, nutrition_payload)
                    db.session.add(alt_nutrition)
                    db.session.flush()

                    alt_dao = FoodServing(user_id=user_id)
                    alt_dao.food_id = food_id
                    alt_dao.nutrition_id = alt_nutrition.id
                    alt_dao.serving_value = alt_request.serving_value
                    alt_dao.serving_unit = alt_request.serving_unit
                    alt_dao.serving_unit_kind = alt_request.serving_unit_kind
                    alt_dao.ordinal = alt_request.ordinal
                    alt_dao.is_primary = alt_request.is_primary
                    db.session.add(alt_dao)

            # Clear the transient _primary_nutrition so json() resolves the primary
            # from the persisted nutrition_alternatives relationship.
            food_dao._primary_nutrition = None

            # Refresh so the caller's json() serialization reflects the saved state.
            db.session.flush()
            db.session.refresh(food_dao)

            return food_dao

        except Exception as e:
            raise ValueError("Food record could not be updated: " + str(e))


    @staticmethod
    def delete(user_id: int, food_id: int) -> None:
        """
        Delete a particular Food record

        The Food's food_serving rows (and, via the DB-level ON DELETE
        CASCADE, their Nutrition records) are removed automatically when the
        Food is deleted.  The food_serving table is the single source
        of truth for a Food's nutrition, so no manual Nutrition cleanup is
        required here.
        """
        _ = user_id
        try:
            # Get the Food record
            food_dao = db.session.get(Food, food_id)
            if not food_dao:
                raise ValueError(f"Food record {food_id} not found")

            db.session.delete(food_dao)

        except Exception as e:
            raise ValueError("Food record could not be deleted: " + str(e))


    @staticmethod
    def delete_all_for_user(user_id: int) -> None:
        """
        Delete all Food records for a particular User
        """
        logging.info(f"Deleting Food records for user {user_id}")
        try:
            food_daos = db.session.scalars(db.select(Food).where(Food.user_id == user_id)).all()
            for food_dao in food_daos:
                # The Food's nutrition_alternatives and their Nutrition records
                # cascade-delete automatically (see Food.delete).
                db.session.delete(food_dao)

        except Exception as e:
            raise ValueError(f"Food records could not be deleted for user {user_id}: {str(e)}")
        logging.info("Food records deleted")


##############################
# RECIPE
##############################
class RecipeInstruction(db.Model):
    """One ordered preparation step belonging to a user-owned recipe."""
    __tablename__ = "recipe_instruction"
    __table_args__ = (
        db.UniqueConstraint("recipe_id", "ordinal", name="uq_recipe_instruction_ordinal"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    recipe_id: Mapped[int] = mapped_column(db.Integer, db.ForeignKey("recipe.id"), nullable=False)
    ordinal: Mapped[int] = mapped_column(db.Integer, nullable=False)
    text: Mapped[str] = mapped_column(db.String(2000), nullable=False)

    recipe: Mapped["Recipe"] = relationship("Recipe", back_populates="instructions")

    def __init__(
        self,
        user_id: int,
        recipe_id: int,
        ordinal: int,
        text: str,
    ) -> None:
        self.user_id = user_id
        self.recipe_id = recipe_id
        self.ordinal = ordinal
        self.text = text


class Recipe(db.Model):
    """
    Recipe represents a collection of Food and Recipe items that are combined to 
    make a single "dish" or "meal".
    
    It includes a denormalized copy of the Nutrition data for the Recipe.
    ("Denormalized" because it could be calculated from its ingredients.)
    
    This is the app"s second-level building-block record.
    """
    __tablename__ = "recipe"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int | None] = mapped_column(db.Integer, db.ForeignKey("user.id"), nullable=True)
    comments: Mapped[str | None] = mapped_column(db.Text, nullable=True)
    instructions: Mapped[list[RecipeInstruction]] = relationship(
        "RecipeInstruction",
        back_populates="recipe",
        cascade="all, delete-orphan",
        order_by="RecipeInstruction.ordinal",
        lazy="selectin",
    )
    cuisine: Mapped[str | None] = mapped_column(db.String(20), nullable=True)
    name: Mapped[str] = mapped_column(db.String(50), nullable=False)
    total_yield: Mapped[str] = mapped_column(db.String(50), nullable=False)
    size_oz: Mapped[float | None] = mapped_column(db.Float, nullable=True)
    size_g: Mapped[int | None] = mapped_column(db.Integer, nullable=True)
    servings: Mapped[float] = mapped_column(db.Float, nullable=False, default=0)
    nutrition_id: Mapped[int | None] = mapped_column(db.Integer, db.ForeignKey("nutrition.id"), nullable=True)
    nutrition: Mapped[Nutrition] = relationship("Nutrition")
    price: Mapped[float | None] = mapped_column(db.Float, default=0, nullable=True)
    # A "variation" of a recipe (e.g. a meatless version of a stew) is just another
    # full Recipe record that points back at the recipe it was copied from.  This is a
    # self-referential FK: nullable because most recipes aren't variations of anything.
    parent_recipe_id: Mapped[int | None] = mapped_column(db.Integer, db.ForeignKey("recipe.id"), nullable=True)

    def __init__(self, user_id: int, data: RecipeRequest | None):
        if data:
            self.from_schema(user_id, data)
        else:
            self.nutrition = Nutrition(user_id)

    def from_schema(self, user_id: int, recipe_request: RecipeRequest) -> None:
        """Load Recipe attributes from a RecipeRequest Pydantic schema."""
        if recipe_request.id is not None:
            self.id = recipe_request.id
        self.user_id = user_id
        self.cuisine = recipe_request.cuisine
        self.name = recipe_request.name
        self.total_yield = recipe_request.total_yield
        self.servings = recipe_request.servings
        self.size_oz = recipe_request.size_oz
        self.size_g = recipe_request.size_g
        self.price = recipe_request.price
        self.parent_recipe_id = recipe_request.parent_recipe_id
        if "comments" in recipe_request.model_fields_set:
            self.comments = recipe_request.comments

        # Create nutrition record from nested schema
        if not self.nutrition:
            self.nutrition = Nutrition(user_id)
        self.nutrition.from_schema(user_id, recipe_request.nutrition)

    def set_instructions(self, user_id: int, instructions: list[str]) -> None:
        if self.user_id != user_id:
            raise ValueError("Recipe instructions must belong to the recipe owner")
        if self.instructions:
            self.instructions.clear()
            db.session.flush()
        self.instructions = [
            RecipeInstruction(
                user_id=user_id,
                recipe_id=self.id,
                ordinal=ordinal,
                text=text,
            )
            for ordinal, text in enumerate(instructions)
        ]

    def __str__(self):
        return str(vars(self))

    # Return a JSON representation of this Recipe object
    def json(self) -> dict[str,Any]:
        return {
            "id": self.id,
            "cuisine": self.cuisine,
            "name": self.name,
            "total_yield": self.total_yield,
            "servings": self.servings,
            "size_oz": self.size_oz,
            "size_g": self.size_g,
            "nutrition_id": self.nutrition_id,
            "nutrition": self.nutrition.json(),
            "price": self.price,
            "parent_recipe_id": self.parent_recipe_id,
            "comments": self.comments,
            "instructions": [instruction.text for instruction in self.instructions],
            }
    

    @staticmethod
    def get_all() -> list[Recipe]:
        """
        Get all Recipe records
        """
        recipe_daos = db.session.scalars(db.select(Recipe)).all()
        return list(recipe_daos)


    @staticmethod
    def get_all_for_user(user_id: int) -> list[Recipe]:
        recipe_daos = db.session.scalars(
            db.select(Recipe)
            .where(Recipe.user_id == user_id)
            .order_by(Recipe.cuisine, Recipe.name)
        ).all()
        return list(recipe_daos)


    @staticmethod
    def get(user_id: int, recipe_id: int) -> Recipe:
        recipe_dao = db.session.scalar(db.select(Recipe).where(Recipe.user_id == user_id).where(Recipe.id == recipe_id))
        if not recipe_dao:
            raise ValueError(f"Recipe record not found for ID {recipe_id}")
        return recipe_dao


    @staticmethod
    def get_using_recipe(user_id: int, recipe_id: int) -> list[str]:
        recipe_names = db.session.scalars(
            db.select(Recipe.name)
            .join(Ingredient, Ingredient.recipe_id == Recipe.id)
            .where(Recipe.user_id == user_id)
            .where(Ingredient.user_id == user_id)
            .where(Ingredient.recipe_ingredient_id == recipe_id)
            .distinct()
            .order_by(Recipe.name)
        ).all()
        return list(recipe_names)


    @staticmethod
    def get_using_food(user_id: int, food_id: int) -> list[str]:
        recipe_names = db.session.scalars(
            db.select(Recipe.name)
            .join(Ingredient, Ingredient.recipe_id == Recipe.id)
            .where(Recipe.user_id == user_id)
            .where(Ingredient.user_id == user_id)
            .where(Ingredient.food_ingredient_id == food_id)
            .distinct()
            .order_by(Recipe.name)
        ).all()
        return list(recipe_names)


    @staticmethod
    def add_from_schema(user_id: int, recipe_request: RecipeRequest, keylists: dict[str,dict[int,int]] | None = None) -> Recipe:
        """Add a Recipe from a validated RecipeRequest schema."""
        try:
            # Create a fresh Recipe DAO and populate directly from schema.
            new_recipe_dao = Recipe(user_id, None)
            # For import paths, keep old IDs only for mapping and let DB assign PKs.
            recipe_payload = recipe_request.model_copy(update={"id": None}) if keylists is not None else recipe_request
            new_recipe_dao.from_schema(user_id, recipe_payload)

            db.session.add(new_recipe_dao)
            db.session.flush()
            new_recipe_dao.set_instructions(user_id, recipe_request.instructions or [])

            # Persist child Ingredient records whenever they are provided.
            if recipe_request.ingredients:
                if not new_recipe_dao.nutrition:
                    raise ValueError("Nutrition record for new Recipe not found")

                new_recipe_dao.nutrition.reset()
                for ingredient_request in recipe_request.ingredients:
                    if keylists is not None and ingredient_request.recipe_id is not None:
                        Ingredient.add_from_schema(user_id, ingredient_request, keylists=keylists)
                    else:
                        Ingredient.add_from_schema(user_id, ingredient_request, recipe_id_override=new_recipe_dao.id)

                db.session.flush()
                new_recipe_dao = Recipe.recalculate(user_id, new_recipe_dao.id, new_recipe_dao, new_recipe_dao.nutrition)

            # Save the old ID to new ID mapping when available.
            if keylists is not None and recipe_request.id is not None:
                if not keylists.get("recipes"):
                    keylists["recipes"] = {}
                keylists["recipes"][recipe_request.id] = new_recipe_dao.id

            return new_recipe_dao
        except Exception as e:
            raise ValueError("Recipe record could not be added: " + str(e))


    @staticmethod
    def update_from_schema(user_id: int, recipe_request: RecipeRequest) -> Recipe:
        """Update a Recipe from a validated RecipeRequest schema."""
        try:
            if recipe_request.id is None:
                raise ValueError("Recipe ID is required for update")

            recipe_id = recipe_request.id

            # Get the existing Recipe record
            recipe_dao = Recipe.get(user_id, recipe_id)
            if not recipe_dao:
                raise ValueError(f"Recipe record {recipe_id} not found")

            if not recipe_dao.nutrition:
                raise ValueError(f"Nutrition record for Recipe {recipe_id} not found")

            # Update the Recipe fields from the validated schema.
            recipe_dao.from_schema(user_id, recipe_request)
            if recipe_request.instructions is not None:
                recipe_dao.set_instructions(user_id, recipe_request.instructions)

            # Flush without committing to get any generated IDs
            db.session.flush()

            # Remove existing Ingredient records for this Recipe
            ingredient_daos = Ingredient.get_all_for_recipe(user_id, recipe_id)
            for ingredient_dao in ingredient_daos:
                db.session.delete(ingredient_dao)

            # Reset and rebuild nutrition from ingredients
            recipe_dao.nutrition.reset()

            for ingredient_request in recipe_request.ingredients:
                Ingredient.add_from_schema(user_id, ingredient_request, recipe_id_override=recipe_id)

            db.session.flush()

            recipe_dao = Recipe.recalculate(user_id, recipe_id, recipe_dao, recipe_dao.nutrition)
            #recipe_dao.nutrition.serving_size_description = recipe_request.nutrition.serving_size_description

            return recipe_dao
        except Exception as e:
            raise ValueError("Recipe record could not be updated: " + str(e))


    @staticmethod
    def update_recipe_ingredient(user_id: int, recipe_id: int, ingredient_id: int, servings: float) -> Recipe:
        """
        Update a Recipe's existing Ingredient record.
        """
        try:
            # Get the Ingredient record
            ingredient_dao = Ingredient.get(user_id, ingredient_id)

            # Update it
            ingredient_dao.servings = servings

            # Recompute the Recipe's Nutrition and price data
            recipe_dao = Recipe.recalculate(user_id, recipe_id)

            return recipe_dao
        except Exception as e:
            raise ValueError(f"Ingredient record {ingredient_id} could not be updated: {str(e)}")


    @staticmethod
    def delete_recipe_ingredient(user_id: int, recipe_id: int, ingredient_id: int) -> Recipe:
        """
        Update a Recipe's existing Ingredient record.
        """
        try:
            # Get the Ingredient record
            ingredient_dao: Ingredient|None = Ingredient.get(user_id, ingredient_id)

            # Delete it
            db.session.delete(ingredient_dao)

            # Recompute the Recipe's Nutrition and price data
            recipe_dao = Recipe.recalculate(user_id, recipe_id)

            return recipe_dao
        except Exception as e:
            raise ValueError(f"Ingredient record {ingredient_id} could not be deleted: {str(e)}")


    @staticmethod
    def clear_parent_for_children(user_id: int, recipe_id: int) -> None:
        """
        Any recipe that is a "variation" of the given recipe points back at it via
        parent_recipe_id.  Before we delete a recipe we need to sever that link so its
        self-referential FK isn't left dangling -- the variations themselves are full,
        independent recipes and should survive as standalone recipes.
        """
        db.session.execute(
            db.update(Recipe)
            .where(Recipe.user_id == user_id)
            .where(Recipe.parent_recipe_id == recipe_id)
            .values(parent_recipe_id=None)
        )


    @staticmethod
    def delete(user_id: int, recipe_id: int) -> None:
        """
        Delete a particular Recipe record
        """
        try:
            # Get the Recipe record
            recipe_dao = Recipe.get(user_id, recipe_id)

            # Sever any variations that point back at this recipe so its self-referential
            # FK isn't left dangling; the variations survive as standalone recipes.
            Recipe.clear_parent_for_children(user_id, recipe_id)

            # Get its child Ingredient records
            ingredient_daos: list[Ingredient] = Ingredient.get_all_for_recipe(user_id, recipe_id)
            for ingredient_dao in ingredient_daos:
                # Delete each one
                db.session.delete(ingredient_dao)

            # Delete the Recipe record
            nutrition_id = recipe_dao.nutrition_id
            db.session.delete(recipe_dao)

            # Delete the associated Nutrition record
            if nutrition_id:
                nutrition_dao = db.session.get(Nutrition, nutrition_id)
                if nutrition_dao:
                    db.session.delete(nutrition_dao)

        except Exception as e:
            raise ValueError(f"Recipe record {recipe_id} could not be deleted: {str(e)}")


    @staticmethod
    def delete_all_for_user(user_id: int) -> None:
        """
        Delete all Recipes for a partiular user

        This is a little tricky because an Ingredient in one Recipe can reference
        another Recipe, so we can't necessarily delete a Recipe even when all its 
        own Ingredients have been removed.  So first we loop through all a User's
        Recipes and delete their Ingredients, and THEN we loop through the Recipes
        and delete them in a second pass.
        """
        logging.info(f"Deleting Recipe records for User {user_id}")
        try:
            # Clear variation links before deleting recipes in arbitrary ID order.
            db.session.execute(
                db.update(Recipe).where(Recipe.user_id == user_id).values(parent_recipe_id=None)
            )
            # Get all the Recipe records
            recipe_daos = db.session.scalars(db.select(Recipe).where(Recipe.user_id == user_id)).all()
            for recipe_dao in recipe_daos:
                # Delete its child Ingredient records
                ingredient_daos: list[Ingredient] = Ingredient.get_all_for_recipe(user_id, recipe_dao.id)
                for ingredient_dao in ingredient_daos:
                    db.session.delete(ingredient_dao)

            # Flush so referential integrity won't be violated
            db.session.flush()

            # Now loop through the Recipes again and delete THEM this time, along 
            # with their associated Nutrition record
            for recipe_dao in recipe_daos:
                # Recipe has a foreign key on Nutrition so it must be deleted first
                nutrition_id = recipe_dao.nutrition_id
                db.session.delete(recipe_dao)

                # Delete its associated Nutrition record if it exists
                if nutrition_id:
                    nutrition_dao = db.session.get(Nutrition, nutrition_id)
                    if nutrition_dao:
                        db.session.delete(nutrition_dao)

        except Exception as e:
            raise ValueError(f"Recipe records could not be deleted for user {user_id}: {str(e)}")
        logging.info("Recipe records deleted")


    @staticmethod
    def recalculate(user_id: int, recipe_id: int, recipe_dao: Recipe | None = None, recipe_nutrition_dao: Nutrition | None = None) -> Recipe:
        """
        Recompute a Recipe's Nutrition data.  Intended to be called after one or more
        of the Recipe's Ingredients has been added, updated or deleted.
        """
        try:
            if not recipe_dao:
                # Get the Recipe record
                recipe_dao = db.session.get(Recipe, recipe_id)
                if not recipe_dao:
                    raise ValueError(f"Recipe record {recipe_id} not found")

            if not recipe_nutrition_dao:
                # Get the Recipe's Nutrition child record
                recipe_nutrition_dao = db.session.get(Nutrition, recipe_dao.nutrition_id)
                if not recipe_nutrition_dao:
                    raise ValueError(f"Nutrition record {recipe_id}/{recipe_dao.nutrition_id} not found")

            # Reset the nutrition and price otals
            recipe_nutrition_dao.reset()
            recipe_dao.price = 0
            recipe_size_oz = 0.0
            recipe_size_g = 0
            modifier = 1

            # Get the Recipe's Ingredients
            ingredient_daos: list[Ingredient] = Ingredient.get_all_for_recipe(user_id, recipe_id)
            for ingredient_dao in ingredient_daos:
                # Get the corresponding Food or Recipe record
                food_ingredient_dao = None
                recipe_ingredient_dao = None
                ingredient_nutrition_dao = None
                if ingredient_dao.food_ingredient_id and not ingredient_dao.recipe_ingredient_id:
                    food_ingredient_dao = Food.get(user_id, ingredient_dao.food_ingredient_id)
                    if not food_ingredient_dao:
                        raise ValueError(f"Food Ingedient record {ingredient_dao.food_ingredient_id} not found")
                    selected_serving = food_ingredient_dao.resolve_serving(ingredient_dao.food_serving_id)
                    ingredient_nutrition_dao = (
                        selected_serving.nutrition if selected_serving else food_ingredient_dao.primary_nutrition
                    )
                    if not ingredient_nutrition_dao:
                        raise ValueError(
                            f"Nutrition record for Food ingredient {ingredient_dao.food_ingredient_id} not found"
                        )
                elif ingredient_dao.recipe_ingredient_id and not ingredient_dao.food_ingredient_id:
                    recipe_ingredient_dao = Recipe.get(user_id, ingredient_dao.recipe_ingredient_id)
                    if not recipe_ingredient_dao:
                        raise ValueError(f"Recipe Ingedient record {ingredient_dao.recipe_ingredient_id} not found")
                    recipe_nutrition_id = recipe_ingredient_dao.nutrition_id
                    ingredient_nutrition_dao = (
                        Nutrition.get(user_id, recipe_nutrition_id) if recipe_nutrition_id is not None else None
                    )
                    if not ingredient_nutrition_dao:
                        raise ValueError(
                            f"Nutrition record for Recipe ingredient {ingredient_dao.recipe_ingredient_id} not found"
                        )
                    selected_serving = None
                else:
                    raise ValueError("Either food ID or recipe ID must be proviided for an ingredient, but not both")

                # Add its nutrition data to the total. Recipe ingredients store
                # whole-recipe nutrition, so scale by 1 / child servings first.
                if recipe_ingredient_dao:
                    modifier = 1 / recipe_ingredient_dao.servings if recipe_ingredient_dao.servings else 0
                    recipe_nutrition_dao.sum(ingredient_nutrition_dao, ingredient_dao.servings, modifier)
                else:
                    modifier = 1
                    recipe_nutrition_dao.sum(ingredient_nutrition_dao, ingredient_dao.servings)

                # serving_size_imperial/metric are Decimal columns; cast to float since these
                # accumulators mix with float servings/modifier values.
                recipe_size_oz += float(getattr(ingredient_nutrition_dao, "serving_size_imperial", 0) or 0) * ingredient_dao.servings * modifier
                recipe_size_g += float(getattr(ingredient_nutrition_dao, "serving_size_metric", 0) or 0) * ingredient_dao.servings * modifier

                # Add its price total
                if food_ingredient_dao and food_ingredient_dao.price:
                    recipe_dao.price = round(
                        recipe_dao.price + (food_ingredient_dao.price_per_serving_for(selected_serving) * ingredient_dao.servings),
                        2,
                    )
                elif recipe_ingredient_dao and recipe_ingredient_dao.price:
                    recipe_dao.price = round(
                        recipe_dao.price + (recipe_ingredient_dao.price/recipe_ingredient_dao.servings * ingredient_dao.servings),
                        2,
                    )

            recipe_dao.price = round(recipe_dao.price, 2)

            # Store the calculated totals as-is (not per-serving). The frontend calculates
            # and sends totals when manually editing recipes, and RecipesTable displays
            # per-serving values by dividing by servings. So the database should store totals.
            def rounded_decimal(value: Decimal | None, decimal_places: int = 0) -> Decimal:
                quantum = Decimal("1") if decimal_places == 0 else Decimal("0." + "0" * (decimal_places - 1) + "1")
                return Decimal(str(value or 0)).quantize(quantum, rounding=ROUND_HALF_UP)

            recipe_nutrition_dao.calories = rounded_decimal(getattr(recipe_nutrition_dao, "calories", None))
            recipe_nutrition_dao.total_fat_g = rounded_decimal(getattr(recipe_nutrition_dao, "total_fat_g", None), 1)
            recipe_nutrition_dao.saturated_fat_g = rounded_decimal(getattr(recipe_nutrition_dao, "saturated_fat_g", None), 1)
            recipe_nutrition_dao.trans_fat_g = rounded_decimal(getattr(recipe_nutrition_dao, "trans_fat_g", None), 1)
            recipe_nutrition_dao.cholesterol_mg = rounded_decimal(getattr(recipe_nutrition_dao, "cholesterol_mg", None))
            recipe_nutrition_dao.sodium_mg = rounded_decimal(getattr(recipe_nutrition_dao, "sodium_mg", None))
            recipe_nutrition_dao.total_carbs_g = rounded_decimal(getattr(recipe_nutrition_dao, "total_carbs_g", None))
            recipe_nutrition_dao.fiber_g = rounded_decimal(getattr(recipe_nutrition_dao, "fiber_g", None))
            recipe_nutrition_dao.total_sugar_g = rounded_decimal(getattr(recipe_nutrition_dao, "total_sugar_g", None))
            recipe_nutrition_dao.added_sugar_g = rounded_decimal(getattr(recipe_nutrition_dao, "added_sugar_g", None))
            recipe_nutrition_dao.protein_g = rounded_decimal(getattr(recipe_nutrition_dao, "protein_g", None))
            recipe_nutrition_dao.vitamin_d_mcg = rounded_decimal(getattr(recipe_nutrition_dao, "vitamin_d_mcg", None))
            recipe_nutrition_dao.calcium_mg = rounded_decimal(getattr(recipe_nutrition_dao, "calcium_mg", None))
            recipe_nutrition_dao.iron_mg = rounded_decimal(getattr(recipe_nutrition_dao, "iron_mg", None), 1)
            recipe_nutrition_dao.potassium_mg = rounded_decimal(getattr(recipe_nutrition_dao, "potassium_mg", None))
            recipe_nutrition_dao.serving_size_imperial = rounded_decimal(getattr(recipe_nutrition_dao, "serving_size_imperial", None), 2)
            recipe_nutrition_dao.serving_size_metric = rounded_decimal(getattr(recipe_nutrition_dao, "serving_size_metric", None))

            recipe_dao.size_oz = round(recipe_size_oz, 2)
            recipe_dao.size_g = round(recipe_size_g)

            return recipe_dao
        
        except Exception as e:
            raise ValueError(f"Unable to recalculate Nutrition for recipe {recipe_id}: {str(e)}")



##############################
# DAILY LOG
##############################
class DailyLogItem(db.Model):
    """
    A DailyLogItem record represents one item consumed on one day.
    There are multiple DailyLogItem records per user per date -- one per
    food or recipe consumed.

    Either recipe_id OR food_id is set on any given row -- never both.
    recipe_id is a historical identifier, not a foreign key, so deleting a
    recipe cannot invalidate its daily log entries.

    Fields:
      date         - the calendar date the item was consumed
      recipe_id    - historical ID of the consumed recipe (mutually exclusive with food_id)
      recipe_name  - recipe name captured at log time
      food_id      - the Food that was consumed (mutually exclusive with recipe_id)
      servings     - how many servings were consumed
      price        - denormalized total price for this consumed quantity,
                     captured at log time to preserve historical values
      ordinal      - display order within the day
      notes        - optional free-text note on this specific item
                     (e.g. "late night snack", "skipped half of it")
      nutrition_id - a Nutrition snapshot taken at log time, scaled by
                     servings consumed.  Stored so that later edits to the
                     Recipe or Food do not alter the historical record.
      original_*   - the source nutrition/price snapshot and its serving basis
                     at log time, used for later serving adjustments.

    The nutrition snapshot is the recipe's (or food's) per-serving nutrition
    multiplied by servings consumed.  Summing snapshots across all rows for a
    date range gives the totals for that period -- no joins into recipes or
    ingredients required at query time.

    Deletion of a DailyLogItem record also deletes its Nutrition snapshot,
    following the same FK pattern as Food and Recipe.
    """
    __tablename__ = "daily_log_item"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    date: Mapped[datetime.date] = mapped_column(db.Date, nullable=False, index=True)
    recipe_id: Mapped[int | None] = mapped_column(db.Integer, nullable=True)
    recipe_name: Mapped[str | None] = mapped_column(db.String(50), nullable=True)
    food_id: Mapped[int | None] = mapped_column(db.Integer, db.ForeignKey("food.id"), nullable=True)
    servings: Mapped[float] = mapped_column(db.Float, nullable=False)
    ordinal: Mapped[int] = mapped_column(db.Integer, nullable=False)
    notes: Mapped[str | None] = mapped_column(db.String(200), nullable=True)
    nutrition_id: Mapped[int | None] = mapped_column(db.Integer, db.ForeignKey("nutrition.id"), nullable=True)
    nutrition: Mapped["Nutrition | None"] = relationship("Nutrition", foreign_keys=[nutrition_id])
    original_nutrition_id: Mapped[int | None] = mapped_column(
        db.Integer,
        db.ForeignKey("nutrition.id"),
        nullable=True,
    )
    original_nutrition: Mapped["Nutrition | None"] = relationship(
        "Nutrition",
        foreign_keys=[original_nutrition_id],
    )
    original_servings: Mapped[float] = mapped_column(db.Float, nullable=False)
    original_price: Mapped[float] = mapped_column(db.Float, nullable=False)
    price: Mapped[float | None] = mapped_column(db.Float, default=0, nullable=True)

    def __init__(
        self,
        user_id: int,
        log_request: DailyLogItemRequest,
        ordinal: int,
        nutrition_id: int | None,
        dao_id: int | None = None,
    ):
        if dao_id is not None:
            self.id = dao_id
        self.user_id = user_id
        self.date = datetime.date.fromisoformat(log_request.date.strip())
        self.recipe_id = log_request.recipe_id
        self.food_id = log_request.food_id
        self.servings = log_request.servings
        self.ordinal = ordinal
        self.notes = log_request.notes
        self.nutrition_id = nutrition_id

    def __str__(self) -> str:
        return str(vars(self))

    @staticmethod
    def calculate_price(source_price: float | None, source_servings: float, consumed_servings: float) -> float:
        if not source_price or source_servings <= 0:
            return 0.0
        return round((source_price / source_servings) * consumed_servings, 2)

    def json(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "date": self.date.isoformat(),
            "recipe_id": self.recipe_id,
            "recipe_name": self.recipe_name,
            "food_id": self.food_id,
            "servings": self.servings,
            "ordinal": self.ordinal,
            "notes": self.notes,
            "nutrition_id": self.nutrition_id,
            "nutrition": self.nutrition.json() if self.nutrition else None,
            "price": self.price,
        }


    # ------------------------------------------------------------------
    # Queries
    # ------------------------------------------------------------------

    @staticmethod
    def get_all() -> list[DailyLogItem]:
        """
        Get one specific DailyLogItem entry.
        """
        log_daos = db.session.scalars(db.select(DailyLogItem)).all()
        return list(log_daos)
        
    
    @staticmethod
    def get_all_for_user(user_id: int) -> list[DailyLogItem]:
        """
        Get one specific DailyLogItem entry.
        """
        log_daos = db.session.scalars(
            db.select(DailyLogItem)
            .where(DailyLogItem.user_id == user_id)
        ).all()
        return list(log_daos)
    

    @staticmethod
    def get(user_id: int, log_id: int) -> DailyLogItem:
        """
        Get one specific DailyLogItem entry.
        """
        log_dao = db.session.scalar(
            db.select(DailyLogItem)
            .where(DailyLogItem.user_id == user_id)
            .where(DailyLogItem.id == log_id)
        )
        if not log_dao:
            raise ValueError(f"DailyLogItem record not found for ID {log_id}")
        return log_dao


    @staticmethod
    def get_by_date(user_id: int, date: datetime.date) -> list[DailyLogItem]:
        """
        Return all DailyLogItem entries for a specific date, ordered by ordinal.
        """
        entries = db.session.scalars(
            db.select(DailyLogItem)
            .where(DailyLogItem.user_id == user_id)
            .where(DailyLogItem.date == date)
            .order_by(DailyLogItem.ordinal)
        ).all()
        return list(entries)


    @staticmethod
    def get_by_range(user_id: int, start: datetime.date, end: datetime.date) -> list[DailyLogItem]:
        """
        Return all DailyLogItem entries within an inclusive date range, ordered
        by date then ordinal.  Used for weekly and monthly summary views.
        """
        entries = db.session.scalars(
            db.select(DailyLogItem)
            .where(DailyLogItem.user_id == user_id)
            .where(DailyLogItem.date >= start)
            .where(DailyLogItem.date <= end)
            .order_by(DailyLogItem.date, DailyLogItem.ordinal)
        ).all()
        return list(entries)


    # ------------------------------------------------------------------
    # Mutations
    # ------------------------------------------------------------------

    @staticmethod
    def add_from_schema(user_id: int, log_request: DailyLogItemRequest) -> DailyLogItem:
        """Add a DailyLogItem from a validated DailyLogItemRequest schema."""
        date = datetime.date.fromisoformat(log_request.date.strip())
        recipe_name: str | None = None

        if log_request.recipe_id is not None:
            # Recipe path: look up the Recipe and get its nutrition
            source_dao = Recipe.get(user_id, log_request.recipe_id)
            recipe_name = source_dao.name
            source_nutrition_dao = db.session.get(Nutrition, source_dao.nutrition_id)
            if not source_nutrition_dao:
                raise ValueError(f"Nutrition record for Recipe {log_request.recipe_id} not found")
            source_servings = source_dao.servings
            if source_servings <= 0:
                raise ValueError(f"Recipe {log_request.recipe_id} must have servings greater than 0")
            source_price = source_dao.price
            source_modifier = (1.0 / source_servings) if source_servings else 0
            entry_price = DailyLogItem.calculate_price(source_price, source_servings, log_request.servings)
        else:
            # Food path: look up the Food and resolve the selected (or primary) serving
            assert log_request.food_id is not None
            source_dao = Food.get(user_id, log_request.food_id)
            selected_serving = source_dao.resolve_serving(log_request.food_serving_id)
            source_nutrition_dao = (
                selected_serving.nutrition if selected_serving else source_dao.primary_nutrition
            )
            if not source_nutrition_dao:
                raise ValueError(f"Nutrition record for Food {log_request.food_id} not found")
            # Food nutrition is already per serving; do not divide by food.servings.
            source_modifier = 1.0
            source_servings = 1.0
            source_price = source_dao.price_per_serving_for(selected_serving)
            entry_price = round(
                source_price * log_request.servings,
                2,
            )

        # Build nutrition snapshot
        snapshot = Nutrition(
            user_id,
            NutritionRequest(serving_size_description=source_nutrition_dao.serving_size_description),
        )
        snapshot.sum(source_nutrition_dao, log_request.servings, source_modifier)
        original_snapshot = source_nutrition_dao.copy_snapshot(user_id)
        db.session.add(snapshot)
        db.session.add(original_snapshot)
        db.session.flush()

        ordinal = db.session.scalar(
            select(func.count(DailyLogItem.id))
            .where(DailyLogItem.user_id == user_id)
            .where(DailyLogItem.date == date)
        ) or 0

        log_dao = DailyLogItem(user_id, log_request, ordinal=ordinal, nutrition_id=snapshot.id)
        log_dao.recipe_name = recipe_name
        log_dao.original_nutrition_id = original_snapshot.id
        log_dao.original_servings = source_servings
        log_dao.original_price = source_price or 0
        log_dao.price = entry_price
        db.session.add(log_dao)
        db.session.flush()

        return log_dao


    @staticmethod
    def update_from_schema(user_id: int, log_id: int, update_request: DailyLogItemUpdateRequest) -> DailyLogItem:
        """Update a DailyLogItem from a validated DailyLogItemUpdateRequest schema."""
        return DailyLogItem.update(
            user_id,
            log_id,
            update_request.servings,
            update_request.notes,
            update_request.date,
        )

    @staticmethod
    def update(user_id: int, log_id: int, servings: float,
               notes: str | None = None,
               date: str | None = None) -> DailyLogItem:
        """
        Update an entry without looking up its source. Serving changes use the
        nutrition and price snapshots captured when the entry was created.
        """
        try:
            if servings <= 0:
                raise ValueError("servings must be greater than 0")
            log_dao = DailyLogItem.get(user_id, log_id)
            old_date = log_dao.date

            new_date = old_date
            if date and date.strip():
                new_date = datetime.date.fromisoformat(date.strip())

            if new_date != old_date:
                # Close the ordinal gap on the old date.
                siblings_on_old_date = DailyLogItem.get_by_date(user_id, old_date)
                for sibling in siblings_on_old_date:
                    if sibling.id != log_id and sibling.ordinal > log_dao.ordinal:
                        sibling.ordinal -= 1

                # Place this item at the end of the new date list.
                new_ordinal = db.session.scalar(
                    select(func.count(DailyLogItem.id))
                    .where(DailyLogItem.user_id == user_id)
                    .where(DailyLogItem.date == new_date)
                ) or 0
                log_dao.date = new_date
                log_dao.ordinal = new_ordinal

            snapshot = db.session.get(Nutrition, log_dao.nutrition_id)
            if not snapshot:
                raise ValueError(f"Nutrition snapshot for DailyLogItem {log_id} not found")
            original_snapshot = db.session.get(Nutrition, log_dao.original_nutrition_id)
            if not original_snapshot:
                raise ValueError(f"Original nutrition snapshot for DailyLogItem {log_id} not found")
            if log_dao.original_servings <= 0:
                raise ValueError(f"Original serving count for DailyLogItem {log_id} is invalid")

            snapshot.reset()
            snapshot.sum(original_snapshot, servings, 1.0 / log_dao.original_servings)

            log_dao.servings = servings
            if notes is not None:
                log_dao.notes = notes
            log_dao.price = DailyLogItem.calculate_price(
                log_dao.original_price,
                log_dao.original_servings,
                servings,
            )

            return log_dao

        except Exception as e:
            raise ValueError(f"DailyLogItem entry {log_id} could not be updated: {str(e)}")


    @staticmethod
    def delete(user_id: int, daily_log_id: int) -> None:
        """
        Delete a DailyLogItem entry and its Nutrition snapshot.
        Re-ordinals the remaining entries for that date so there are no gaps.
        """
        try:
            log_dao = DailyLogItem.get(user_id, daily_log_id)

            # Close the ordinal gap left by this deletion
            siblings = DailyLogItem.get_by_date(user_id, log_dao.date)
            for sibling in siblings:
                if sibling.id != daily_log_id and sibling.ordinal > log_dao.ordinal:
                    sibling.ordinal -= 1

            db.session.delete(log_dao)
            DailyLogItem._delete_unreferenced_snapshots(
                {log_dao.nutrition_id, log_dao.original_nutrition_id},
                daily_log_id,
            )

        except Exception as e:
            raise ValueError(f"DailyLogItem entry {daily_log_id} could not be deleted: {str(e)}")


    @staticmethod
    def delete_all_for_user(user_id: int) -> None:
        """
        Delete all DailyLogItem entries for a user, including their Nutrition
        snapshots.  Called during account deletion.
        """
        try:
            daily_log_daos = db.session.scalars(
                db.select(DailyLogItem).where(DailyLogItem.user_id == user_id)
            ).all()
            for daily_log_dao in daily_log_daos:
                snapshot_ids = {daily_log_dao.nutrition_id, daily_log_dao.original_nutrition_id}
                daily_log_id = daily_log_dao.id
                db.session.delete(daily_log_dao)
                DailyLogItem._delete_unreferenced_snapshots(snapshot_ids, daily_log_id)

        except Exception as e:
            raise ValueError(f"DailyLogItem records could not be deleted for user {user_id}: {str(e)}")

    @staticmethod
    def _delete_unreferenced_snapshots(snapshot_ids: set[int | None], deleted_log_id: int) -> None:
        db.session.flush()
        for snapshot_id in snapshot_ids:
            if snapshot_id is None:
                continue
            still_referenced = db.session.scalar(
                db.select(DailyLogItem.id)
                .where(DailyLogItem.id != deleted_log_id)
                .where(
                    (DailyLogItem.nutrition_id == snapshot_id)
                    | (DailyLogItem.original_nutrition_id == snapshot_id)
                )
                .limit(1)
            )
            if still_referenced is None:
                nutrition_dao = db.session.get(Nutrition, snapshot_id)
                if nutrition_dao:
                    db.session.delete(nutrition_dao)


##############################
# FOOD SERVING
##############################
class FoodServing(db.Model):
    """
    Each serving stores its owner in user_id, matching the owning Food.
    A Food can have multiple serving size "views", each backed by its own
    complete Nutrition record.  This table is the sole source of truth for a
    Food's Nutrition: the serving with is_primary=1 is the default serving
    view, and any additional rows are alternate serving sizes.

    Two unit kinds:
      - solid:  weight-based; weight IS the size (oz, g, kg, lb, mg, or a
                custom name like "1 breast" with a directly-entered weight)
      - liquid: volume-based; weight = volume × density (fl oz, ml, cup,
                tbsp, tsp, or a custom name with a directly-entered volume)

    The `is_primary` flag marks the default serving size.  Exactly one serving
    size per Food should be primary.  This table is the sole source of truth
    for a Food's Nutrition; there is no separate Food.nutrition_id.

    Recipe and DailyLogItem reference Nutrition records directly via their
    nutrition_id columns; daily logs also keep a separate original snapshot.
    """
    __tablename__ = "food_serving"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(db.Integer, db.ForeignKey("user.id"), nullable=False)
    food_id: Mapped[int] = mapped_column(db.Integer, db.ForeignKey("food.id"), nullable=False)
    nutrition_id: Mapped[int] = mapped_column(db.Integer, db.ForeignKey("nutrition.id"), nullable=False)
    serving_value: Mapped[float] = mapped_column(db.Float, nullable=False)
    serving_unit: Mapped[str] = mapped_column(db.String(50), nullable=False)
    serving_unit_kind: Mapped[Literal["solid", "liquid"]] = mapped_column(
        db.Enum("solid", "liquid", name="serving_unit_kind_enum"),
        nullable=False,
    )
    ordinal: Mapped[int] = mapped_column(db.Integer, nullable=False, default=0)
    is_primary: Mapped[bool] = mapped_column(db.Boolean, nullable=False, default=False)

    food: Mapped[Food] = relationship("Food", back_populates="nutrition_alternatives")
    nutrition: Mapped[Nutrition] = relationship("Nutrition")

    def __init__(
        self,
        user_id: int | None = None,
        food_id: int | None = None,
        nutrition_id: int | None = None,
        serving_value: float | None = None,
        serving_unit: str | None = None,
        serving_unit_kind: Literal["solid", "liquid"] | None = None,
        ordinal: int = 0,
        is_primary: bool = False,
    ) -> None:
        if user_id is not None:
            self.user_id = user_id
        if food_id is not None:
            self.food_id = food_id
        if nutrition_id is not None:
            self.nutrition_id = nutrition_id
        if serving_value is not None:
            self.serving_value = serving_value
        if serving_unit is not None:
            self.serving_unit = serving_unit
        if serving_unit_kind is not None:
            self.serving_unit_kind = serving_unit_kind
        self.ordinal = ordinal
        self.is_primary = is_primary

    # Conversion factors to grams (for solid units) or milliliters (for liquid units)
    _SOLID_TO_G = {
        "g": 1.0,
        "gram": 1.0,
        "grams": 1.0,
        "oz": 28.3495,
        "ounce": 28.3495,
        "ounces": 28.3495,
        "kg": 1000.0,
        "kilogram": 1000.0,
        "kilograms": 1000.0,
        "lb": 453.592,
        "pound": 453.592,
        "pounds": 453.592,
        "mg": 0.001,
        "milligram": 0.001,
        "milligrams": 0.001,
    }

    _LIQUID_TO_ML = {
        "ml": 1.0,
        "milliliter": 1.0,
        "milliliters": 1.0,
        "l": 1000.0,
        "liter": 1000.0,
        "liters": 1000.0,
        "fl oz": 29.5735,
        "fluid ounce": 29.5735,
        "fluid ounces": 29.5735,
        "cup": 236.588,
        "cups": 236.588,
        "tbsp": 14.7868,
        "tablespoon": 14.7868,
        "tablespoons": 14.7868,
        "tsp": 4.92892,
        "teaspoon": 4.92892,
        "teaspoons": 4.92892,
        "pint": 473.176,
        "pints": 473.176,
        "quart": 946.353,
        "quarts": 946.353,
        "gallon": 3785.41,
        "gallons": 3785.41,
    }

    def compute_serving_weight_g(self, density: float | None = None) -> float | None:
        """
        Compute the weight of one serving in grams based on the serving unit kind.

        - solid:  serving_value × unit_to_g
        - liquid: serving_value × unit_to_ml × density

        For custom unit names not in the conversion tables (e.g. "slice", or a
        household name), the UI/importer records the weight/volume directly on
        the linked Nutrition record's serving_size_metric instead of a named
        unit. Fall back to that value so such alternatives still have a
        computable weight (liquids still need density to convert ml to g).
        """
        if self.serving_unit_kind == "solid":
            factor = self._SOLID_TO_G.get(self.serving_unit.lower())
            if factor is not None:
                return round(self.serving_value * factor, 2)
            if self.nutrition and self.nutrition.serving_size_metric is not None:
                return round(float(self.nutrition.serving_size_metric), 2)
            return None

        if self.serving_unit_kind == "liquid":
            factor = self._LIQUID_TO_ML.get(self.serving_unit.lower())
            if factor is not None:
                if density is None:
                    return None
                return round(self.serving_value * factor * density, 2)
            if self.nutrition and self.nutrition.serving_size_metric is not None and density is not None:
                return round(float(self.nutrition.serving_size_metric) * density, 2)
            return None

        return None

    def compute_serving_weight_oz(self, density: float | None = None) -> float | None:
        """
        Compute the weight of one serving in ounces.
        """
        weight_g = self.compute_serving_weight_g(density)
        if weight_g is None:
            return None
        return round(weight_g / 28.3495, 2)

    def json(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "food_id": self.food_id,
            "nutrition_id": self.nutrition_id,
            "serving_value": self.serving_value,
            "serving_unit": self.serving_unit,
            "serving_unit_kind": self.serving_unit_kind,
            "ordinal": self.ordinal,
            "is_primary": self.is_primary,
            "nutrition": self.nutrition.json() if self.nutrition else None,
        }
