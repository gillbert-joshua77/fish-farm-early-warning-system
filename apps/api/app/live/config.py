"""Settings for the isolated live-demo stream.

The live database is intentionally separate from the historical FWI database.
It must be configured explicitly via FINORA_LIVE_DATABASE_URL and must never
fall back to FISHFARM_DATABASE_URL or the protected A1 database.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from app.db import (
    PROTECTED_A1_DB_PATH,
    DatabaseTargetError,
    SQLiteTarget,
    is_same_path,
    resolve_sqlite_target,
)

LIVE_DB_ENV = "FINORA_LIVE_DATABASE_URL"
LIVE_STREAM_ENABLED_ENV = "FINORA_LIVE_STREAM_ENABLED"
LIVE_STREAM_INTERVAL_SECONDS_ENV = "FINORA_LIVE_STREAM_INTERVAL_SECONDS"
LIVE_POND_ID_ENV = "FINORA_LIVE_DEMO_POND_ID"
LIVE_STALE_AFTER_SECONDS_ENV = "FINORA_LIVE_STALE_AFTER_SECONDS"

DEFAULT_LIVE_POND_ID = "demo_active_pond_01"
DEFAULT_LIVE_SOURCE = "finora_demo_json_stream"
DEFAULT_LIVE_SOURCE_MODE = "simulated_demo_stream"
DEFAULT_LIVE_SOURCE_LABEL = "SIMULATED DEMO SENSOR STREAM"
DEFAULT_INTERVAL_SECONDS = 5.0
MIN_INTERVAL_SECONDS = 1.0
MAX_INTERVAL_SECONDS = 300.0
DEFAULT_MIN_STALE_AFTER_SECONDS = 15.0


class LiveDatabaseConfigError(ValueError):
    """Raised when the live demo database target is missing or unsafe."""


def default_live_db_path() -> Path:
    local_app_data = os.environ.get("LOCALAPPDATA")
    base = Path(local_app_data) if local_app_data else (Path.home() / ".finora")
    return (base / "FINORA" / "live_demo.db").resolve()


def resolve_live_sqlite_target(database_url: str | None = None) -> SQLiteTarget:
    raw = (database_url if database_url is not None else os.environ.get(LIVE_DB_ENV)) or ""
    if not raw.strip():
        raise LiveDatabaseConfigError(
            f"{LIVE_DB_ENV} is required for the live demo database. "
            "The live stream does not fall back to FISHFARM_DATABASE_URL."
        )
    try:
        target = resolve_sqlite_target(raw)
    except DatabaseTargetError as exc:
        raise LiveDatabaseConfigError(str(exc)) from exc

    historical_raw = (os.environ.get("FISHFARM_DATABASE_URL") or "").strip()
    if historical_raw:
        try:
            historical_target = resolve_sqlite_target(historical_raw)
        except DatabaseTargetError:
            historical_target = None
        if historical_target is not None and is_same_path(target.path, historical_target.path):
            raise LiveDatabaseConfigError(
                "Live demo database must not point to the historical FISHFARM_DATABASE_URL target."
            )
    if is_same_path(target.path, PROTECTED_A1_DB_PATH):
        raise LiveDatabaseConfigError(
            f"Refusing to use protected A1 database at {PROTECTED_A1_DB_PATH}"
        )
    return target


def live_stream_enabled() -> bool:
    value = (os.environ.get(LIVE_STREAM_ENABLED_ENV) or "").strip().lower()
    return value in {"1", "true", "yes", "on"}


def live_stream_interval_seconds() -> float:
    raw = (os.environ.get(LIVE_STREAM_INTERVAL_SECONDS_ENV) or "").strip()
    if not raw:
        return DEFAULT_INTERVAL_SECONDS
    try:
        value = float(raw)
    except ValueError:
        return DEFAULT_INTERVAL_SECONDS
    if value < MIN_INTERVAL_SECONDS or value > MAX_INTERVAL_SECONDS:
        return DEFAULT_INTERVAL_SECONDS
    return value


def live_demo_pond_id() -> str:
    value = (os.environ.get(LIVE_POND_ID_ENV) or "").strip()
    return value or DEFAULT_LIVE_POND_ID


def live_stale_after_seconds() -> float:
    """Return how long after the last ingestion the demo stream is stale."""
    raw = (os.environ.get(LIVE_STALE_AFTER_SECONDS_ENV) or "").strip()
    if raw:
        try:
            value = float(raw)
        except ValueError:
            value = 0.0
        if MIN_INTERVAL_SECONDS <= value <= MAX_INTERVAL_SECONDS * 10:
            return value
    return max(DEFAULT_MIN_STALE_AFTER_SECONDS, live_stream_interval_seconds() * 3.0)


@dataclass(frozen=True)
class LiveRuntimeConfig:
    enabled: bool
    pond_id: str
    interval_seconds: float
    database_url: str | None

    @property
    def source(self) -> str:
        return DEFAULT_LIVE_SOURCE

    @property
    def source_mode(self) -> str:
        return DEFAULT_LIVE_SOURCE_MODE

    @property
    def source_label(self) -> str:
        return DEFAULT_LIVE_SOURCE_LABEL


def get_live_runtime_config() -> LiveRuntimeConfig:
    return LiveRuntimeConfig(
        enabled=live_stream_enabled(),
        pond_id=live_demo_pond_id(),
        interval_seconds=live_stream_interval_seconds(),
        database_url=(os.environ.get(LIVE_DB_ENV) or "").strip() or None,
    )
