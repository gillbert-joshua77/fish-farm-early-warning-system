import os
from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

API_DIR = Path(__file__).resolve().parent.parent


DEMO_MODE_ENV = "FINORA_DEMO_MODE"


def demo_mode_enabled() -> bool:
    """Return True only when the explicit demo runtime profile is opted in.

    Demo mode is read from the process environment so it can be set per start
    without changing the normal database settings path.
    """
    raw = (os.environ.get(DEMO_MODE_ENV) or "").strip().lower()
    return raw in {"1", "true", "yes", "on"}


class Settings(BaseSettings):
    """Local development settings. No secrets belong in this file."""

    app_name: str = "Fish Farm Early-Warning API"
    app_version: str = "0.1.0"
    api_host: str = "127.0.0.1"
    api_port: int = 8000
    log_level: str = "INFO"
    # There is intentionally no default database target. Operators and tests
    # must provide an explicit non-protected SQLite URL via FISHFARM_DATABASE_URL.
    database_url: str | None = None
    cors_origins: list[str] = [
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "null",
    ]

    # Task 7 live weather context. The API key is backend-only and optional:
    # without it the weather dashboard shows a clearly labelled demo fallback.
    # These names have no FISHFARM_ prefix, so each field sets a validation alias.
    weatherapi_api_key: str | None = Field(
        default=None,
        validation_alias=AliasChoices("WEATHERAPI_API_KEY"),
    )
    weather_location: str | None = Field(
        default=None,
        validation_alias=AliasChoices("FINORA_WEATHER_LOCATION"),
    )
    weather_cache_ttl_seconds: float | None = Field(
        default=None,
        validation_alias=AliasChoices("FINORA_WEATHER_CACHE_TTL_SECONDS"),
    )
    weather_timeout_seconds: float | None = Field(
        default=None,
        validation_alias=AliasChoices("FINORA_WEATHER_TIMEOUT_SECONDS"),
    )
    weather_forecast_days: int | None = Field(
        default=None,
        validation_alias=AliasChoices("FINORA_WEATHER_FORECAST_DAYS"),
    )

    model_config = SettingsConfigDict(
        env_prefix="FISHFARM_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
