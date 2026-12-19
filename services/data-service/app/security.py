"""Service-to-service JWT authentication guard (doc 02 §4.4)."""

from typing import Any

import jwt
from fastapi import Header, HTTPException, status

from app.config import get_settings


def verify_service_jwt(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing internal service bearer token",
        )

    token = authorization[7:].strip()
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.internal_service_jwt_secret,
            algorithms=["HS256"],
            audience="anexticket-data-service",
            issuer="anexticket-api",
        )
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid internal service token",
        ) from exc

    return dict(payload)
