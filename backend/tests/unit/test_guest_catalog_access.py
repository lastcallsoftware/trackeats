"""Exercise guest catalog visibility and access boundaries with signed JWTs."""

import datetime
from collections.abc import Iterator

import pytest
from flask import Flask
from flask_jwt_extended import JWTManager, create_access_token

import models
import routes


@pytest.fixture
def catalog_app(monkeypatch: pytest.MonkeyPatch) -> Iterator[Flask]:
    app = Flask(__name__)
    app.config.update(
        TESTING=True,
        SQLALCHEMY_DATABASE_URI="sqlite:///:memory:",
        JWT_SECRET_KEY="guest-catalog-test-secret-key-long-enough",
    )
    models.db.init_app(app)
    JWTManager(app)
    app.register_blueprint(routes.bp)
    monkeypatch.setattr(models.User, "get_id_by_email", staticmethod(lambda identity: int(identity)))
    with app.app_context():
        models.db.create_all()
        for user_id, username in [(1, "admin"), (3, "guest"), (5, "catalog"), (42, "member"), (43, "other")]:
            models.db.session.execute(models.db.insert(models.User).values(
                id=user_id, username=username, status=models.UserStatus.confirmed,
                created_at=datetime.datetime(2026, 1, 1),
            ))
        for food_id, user_id, name in [(10, 5, "Apple"), (11, 3, "Demo food"), (12, 42, "Member food"), (13, 43, "Private food")]:
            models.db.session.execute(models.db.insert(models.Food).values(
                id=food_id, user_id=user_id, name=name, vendor="Store",
                group=models.FoodGroup.other, servings=1, starter_food=False,
                fdc_data_type="Foundation" if user_id == 5 else None,
            ))
        models.db.session.commit()
        yield app
        models.db.session.remove()
        models.db.drop_all()


def _headers(user_id: int, role: str) -> dict[str, str]:
    token = create_access_token(identity=str(user_id), additional_claims={"roles": [role]})
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.parametrize("user_id,role,expected_ids", [
    (3, "readonly", [10, 11]),
    (42, "user", [12]),
    (1, "admin", [10]),
])
def test_food_lists_and_details_respect_ownership(
    catalog_app: Flask, user_id: int, role: str, expected_ids: list[int],
) -> None:
    client = catalog_app.test_client()
    headers = _headers(user_id, role)
    response = client.get("/api/food", headers=headers)
    assert response.status_code == 200
    assert [food["id"] for food in response.get_json()] == expected_ids

    for food_id in [10, 11, 12, 13]:
        response = client.get(f"/api/food/{food_id}", headers=headers)
        if food_id in expected_ids:
            assert response.status_code == 200
            assert response.get_json()["id"] == food_id
        else:
            assert response.status_code == 400
            assert "Food record not found" in response.get_json()["msg"]


def test_guest_sees_new_catalog_foods_without_copying(catalog_app: Flask) -> None:
    client = catalog_app.test_client()
    headers = _headers(3, "readonly")
    assert len(client.get("/api/food", headers=headers).get_json()) == 2

    models.db.session.execute(models.db.insert(models.Food).values(
        id=14, user_id=5, name="Banana", vendor="Store", group=models.FoodGroup.other,
        servings=1, starter_food=False, fdc_data_type="Foundation",
    ))
    models.db.session.commit()

    response = client.get("/api/food", headers=headers)
    assert response.status_code == 200
    assert [food["id"] for food in response.get_json()] == [10, 14, 11]
    assert client.get("/api/food/14", headers=headers).status_code == 200
    assert len(models.Food.get_all_for_user(3)) == 1


@pytest.mark.parametrize("method,path", [
    ("POST", "/api/food"),
    ("PUT", "/api/food"),
    ("DELETE", "/api/food/10"),
    ("DELETE", "/api/food/11"),
    ("POST", "/api/catalog/food/copy"),
    ("PATCH", "/api/catalog/food/starter"),
    ("PATCH", "/api/catalog/food/10/starter"),
    ("POST", "/api/import/fdc/import"),
])
def test_guest_writes_remain_forbidden(catalog_app: Flask, method: str, path: str) -> None:
    response = catalog_app.test_client().open(path, method=method, json={}, headers=_headers(3, "readonly"))
    assert response.status_code == 403
    assert len(models.Food.get_all()) == 4


@pytest.mark.parametrize("path", ["/api/food", "/api/food/10"])
def test_food_reads_still_require_authentication(catalog_app: Flask, path: str) -> None:
    assert catalog_app.test_client().get(path).status_code == 401
