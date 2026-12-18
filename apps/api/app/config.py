from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

API_DIR = Path(__file__).resolve().parent.parent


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

    model_config = SettingsConfigDict(
        env_prefix="FISHFARM_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
