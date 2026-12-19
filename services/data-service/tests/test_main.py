"""Unit tests for AnexTicket internal FastAPI data service."""

from datetime import UTC, datetime, timedelta

import jwt
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app

client = TestClient(app)


def test_health_live() -> None:
    response = client.get("/health/live")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "anexticket-data-service"


def test_internal_capabilities_requires_service_jwt() -> None:
    response = client.get("/internal/capabilities")
    assert response.status_code == 401


def test_internal_capabilities_accepts_valid_service_jwt() -> None:
    settings = get_settings()
    token = jwt.encode(
        {
            "sub": "anexticket-api",
            "iss": "anexticket-api",
            "aud": "anexticket-data-service",
            "exp": datetime.now(UTC) + timedelta(minutes=5),
        },
        settings.internal_service_jwt_secret,
        algorithm="HS256",
    )
    response = client.get(
        "/internal/capabilities",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["caller"] == "anexticket-api"
    assert len(body["modules"]) == 5
