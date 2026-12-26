"""Isolated SQLite engine for the live demo database.

This engine is completely separate from the historical FISHFARM_DATABASE_URL
engine. It never falls back to the historical DB and never touches the protected
A1 database.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.db import (
    PROTECTED_A1_DB_PATH,
    SQLITE_BUSY_TIMEOUT_MS,
    SQLITE_CONNECT_TIMEOUT_SECONDS,
    is_same_path,
)
from app.live.config import (
    LiveDatabaseConfigError,
    get_live_runtime_config,
    resolve_live_sqlite_target,
)

_engine: Engine | None = None
_engine_lock = threading.Lock()
_session_factory: sessionmaker[Session] | None = None


@dataclass(frozen=True)
class LiveDbStatus:
    configured: bool
    database_path: str | None
    error: str | None = None


def _build_engine(database_url: str) -> tuple[Engine, str]:
    target = resolve_live_sqlite_target(database_url)
    # Reuse canonical resolver guardrails (protected DB, malformed/ambiguous URLs).
    target = resolve_live_sqlite_target(target.url)
    if is_same_path(target.path, PROTECTED_A1_DB_PATH):
        raise LiveDatabaseConfigError("Live DB cannot use the protected A1 database.")
    target.path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        target.url,
        pool_pre_ping=True,
        connect_args={"timeout": SQLITE_CONNECT_TIMEOUT_SECONDS},
    )

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record):  # noqa: ANN001
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute(f"PRAGMA busy_timeout={SQLITE_BUSY_TIMEOUT_MS}")
        finally:
            cursor.close()

    @event.listens_for(engine, "do_connect")
    def _revalidate_target(_dialect, _conn_rec, _cargs, _cparams):  # noqa: ANN001
        current = resolve_live_sqlite_target(target.url)
        if not is_same_path(current.path, target.path):
            raise LiveDatabaseConfigError(
                "Live database target changed after engine creation: "
                f"{target.path} -> {current.path}"
            )

    return engine, str(target.path)


def get_live_db_status() -> LiveDbStatus:
    cfg = get_live_runtime_config()
    if not cfg.database_url:
        return LiveDbStatus(configured=False, database_path=None, error=f"{cfg.enabled=}")
    try:
        target = resolve_live_sqlite_target(cfg.database_url)
        return LiveDbStatus(configured=True, database_path=str(target.path), error=None)
    except LiveDatabaseConfigError as exc:
        return LiveDbStatus(configured=False, database_path=None, error=str(exc))


def get_live_engine() -> Engine:
    global _engine, _session_factory
    if _engine is None:
        with _engine_lock:
            if _engine is None:
                cfg = get_live_runtime_config()
                if not cfg.database_url:
                    raise LiveDatabaseConfigError(
                        "FINORA_LIVE_DATABASE_URL is required. "
                        "No fallback to FISHFARM_DATABASE_URL."
                    )
                engine, _path = _build_engine(cfg.database_url)
                _engine = engine
                _session_factory = sessionmaker(
                    bind=engine, autoflush=False, autocommit=False, future=True
                )
    return _engine


def get_live_session_factory() -> sessionmaker[Session]:
    get_live_engine()
    assert _session_factory is not None
    return _session_factory


def init_live_db() -> str:
    """Create live schema in the isolated live DB only."""
    engine = get_live_engine()
    from app.live.models import LiveBase

    LiveBase.metadata.create_all(bind=engine)
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    target = resolve_live_sqlite_target(get_live_runtime_config().database_url)
    return str(target.path)


def dispose_live_engine() -> None:
    global _engine, _session_factory
    with _engine_lock:
        engine = _engine
        _engine = None
        _session_factory = None
    if engine is not None:
        engine.dispose()
