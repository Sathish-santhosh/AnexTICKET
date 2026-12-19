"""Runtime configuration for AnexTicket internal data service."""

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = Field(default="development", alias="APP_ENV")
    data_service_port: int = Field(default=8000, alias="DATA_SERVICE_PORT")
    internal_service_jwt_secret: str = Field(
        default="dev-only-replace-with-64-hex-chars-service-secret-0123456789",
        alias="INTERNAL_SERVICE_JWT_SECRET",
    )
    database_ro_url: str | None = Field(default=None, alias="DATABASE_RO_URL")


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if settings.app_env == "production" and settings.internal_service_jwt_secret.startswith(
        ("dev-only", "ci-only")
    ):
        raise RuntimeError(
            "Production startup refused: INTERNAL_SERVICE_JWT_SECRET uses a placeholder"
        )
    return settings
