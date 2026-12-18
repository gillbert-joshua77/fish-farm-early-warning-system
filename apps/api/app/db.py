"""Database engine and SQLite safety helpers."""

from __future__ import annotations

import logging
import os
import re
import threading
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine, make_url

from app.config import get_settings

logger = logging.getLogger(__name__)
settings = get_settings()

PROTECTED_A1_DB_PATH = (
    Path(__file__).resolve().parents[1] / "var" / "fishfarm.db"
).resolve()

# Local single-user MVP policy: allow short SQLite lock waits, but never treat
# this timeout as support for concurrent writers. See the A2.4 operating policy.
SQLITE_BUSY_TIMEOUT_MS = 10_000
SQLITE_CONNECT_TIMEOUT_SECONDS = SQLITE_BUSY_TIMEOUT_MS / 1000.0

_SQLITE_DRIVERS = frozenset({"sqlite", "sqlite+pysqlite"})
_SQLITE_PREFIX = "sqlite:///"
_INVALID_PERCENT_ESCAPE = re.compile(r"%(?![0-9A-Fa-f]{2})")

_engine: Engine | None = None
_engine_lock = threading.Lock()


class DatabaseTargetError(ValueError):
    """Raised when a database URL cannot be resolved to a safe SQLite file target."""


@dataclass(frozen=True)
class SQLiteTarget:
    """Canonical, file-backed SQLite target used by every guarded connection."""

    path: Path
    url: str


def _same_real_path(left: Path, right: Path) -> bool:
    """Compare canonical identities with platform-aware case/slash normalisation.

    ``resolve()`` follows symlinks and junctions; ``normcase`` additionally handles
    Windows case-insensitivity and separator equivalence. No database is opened.
    """
    return os.path.normcase(os.path.realpath(str(left))) == os.path.normcase(
        os.path.realpath(str(right))
    )


def _same_file_identity(left: Path, right: Path) -> bool:
    """Detect hardlink aliases that share one file identity under different names."""
    try:
        if left.exists() and right.exists():
            return os.path.samefile(left, right)
    except OSError:
        return False
    return False


def is_same_path(left: Path, right: Path) -> bool:
    """Public helper for guard tests and callers needing canonical path equality."""
    return _same_real_path(left, right) or _same_file_identity(left, right)


def is_path_within(path: Path, root: Path) -> bool:
    """Return True only when ``path`` is strictly inside ``root``.

    Both sides are fully resolved and case-normalised first, so symlink/junction
    escapes and Windows case variants cannot satisfy containment.
    """
    try:
        if _same_real_path(path, root):
            return False
        norm_path = os.path.normcase(os.path.realpath(str(path)))
        norm_root = os.path.normcase(os.path.realpath(str(root)))
        return os.path.commonpath([norm_path, norm_root]) == norm_root
    except (OSError, ValueError):
        return False


def resolve_sqlite_target(database_url: str) -> SQLiteTarget:
    """Resolve a database URL to one canonical SQLite file target or refuse it.

    This is the single resolver used by the runtime engine, importer and migration
    guard. It rejects remote/ambiguous URLs, malformed encodings, in-memory targets,
    the protected A1 database, and any path that cannot be canonicalised safely.
    """
    if not isinstance(database_url, str) or not database_url.strip():
        raise DatabaseTargetError("Database URL must be a non-empty string")
    if _INVALID_PERCENT_ESCAPE.search(database_url):
        raise DatabaseTargetError(f"Invalid URL encoding in database URL: {database_url!r}")
    if "?" in database_url or "#" in database_url:
        raise DatabaseTargetError(
            "Ambiguous URL query/fragment components are not allowed for SQLite targets"
        )
    try:
        url = make_url(database_url)
    except Exception as exc:  # SQLAlchemy raises several URL-parsing exception types.
        raise DatabaseTargetError(f"Malformed database URL: {database_url!r}") from exc

    if url.drivername not in _SQLITE_DRIVERS:
        raise DatabaseTargetError(f"Unsupported database scheme: {url.drivername!r}")
    if (
        url.username is not None
        or url.password is not None
        or url.host is not None
        or url.port is not None
    ):
        raise DatabaseTargetError(
            "Remote hosts, credentials and ports are not supported for SQLite targets"
        )
    if url.query:
        raise DatabaseTargetError(
            f"Ambiguous URL query component is not allowed: {sorted(url.query)}"
        )

    database = url.database
    if not database:
        raise DatabaseTargetError("SQLite URL must include a database file path")
    if database.startswith(":"):
        raise DatabaseTargetError(
            "In-memory and special SQLite targets are not permitted for file-backed databases"
        )
    if "\x00" in database:
        raise DatabaseTargetError("NUL byte in SQLite database path")
    if "?" in database or "#" in database:
        raise DatabaseTargetError("Ambiguous characters in SQLite database path")
    if "%" in database:
        raise DatabaseTargetError(
            "Percent-encoded or literal '%' in SQLite database paths is ambiguous"
        )

    try:
        canonical = Path(database).expanduser().resolve(strict=False)
    except (OSError, ValueError) as exc:
        raise DatabaseTargetError(f"Invalid SQLite database path: {database!r}") from exc
    if canonical.exists() and not canonical.is_file():
        raise DatabaseTargetError(f"SQLite target is not a regular file: {canonical}")
    if is_same_path(canonical, PROTECTED_A1_DB_PATH):
        raise DatabaseTargetError(
            f"Refusing to use protected A1 database at {PROTECTED_A1_DB_PATH}"
        )

    canonical_url = f"{_SQLITE_PREFIX}{canonical.as_posix()}"
    # Verify the URL we hand to SQLAlchemy resolves back to the same canonical path.
    try:
        round_trip_url = make_url(canonical_url)
        round_trip_database = round_trip_url.database
        if not round_trip_database:
            raise DatabaseTargetError("Canonical SQLite URL lost its database path")
        round_trip = Path(round_trip_database).expanduser().resolve(strict=False)
    except DatabaseTargetError:
        raise
    except Exception as exc:
        raise DatabaseTargetError("Canonical SQLite URL could not be re-resolved") from exc
    if not is_same_path(round_trip, canonical):
        raise DatabaseTargetError("Canonical SQLite URL did not round-trip to the same file")

    return SQLiteTarget(path=canonical, url=canonical_url)


def assert_not_protected_a1_database(database_url: str) -> None:
    """Backward-compatible guard for Alembic and schema tests.

    Kept as ``RuntimeError`` for the protected target to preserve the existing
    public contract; the strict canonical checks come from ``resolve_sqlite_target``.
    """
    try:
        resolve_sqlite_target(database_url)
    except DatabaseTargetError as exc:
        raise RuntimeError(str(exc)) from exc


def _configured_database_url() -> str:
    """Return the explicit runtime database URL or raise before any connection."""
    database_url = settings.database_url
    if not database_url or not database_url.strip():
        raise DatabaseTargetError(
            "No runtime database URL configured. Set FISHFARM_DATABASE_URL to an explicit "
            "SQLite file target; no default database target is provided."
        )
    return database_url


def _build_runtime_engine(database_url: str) -> tuple[Engine, SQLiteTarget]:
    """Build the guarded runtime engine from one canonical SQLite target."""
    # Resolve and reject protected/ambiguous/unsupported targets before creating
    # directories, engines, files or connections.
    target = resolve_sqlite_target(database_url)
    target.path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        target.url,
        pool_pre_ping=True,
        connect_args={"timeout": SQLITE_CONNECT_TIMEOUT_SECONDS},
    )

    @event.listens_for(engine, "do_connect")
    def _revalidate_runtime_target(dialect, conn_rec, cargs, cparams):  # noqa: ANN001
        # Re-resolve immediately before every new DBAPI connection. This rejects
        # protected/ambiguous targets and symlink/hardlink aliases swapped in later.
        current = resolve_sqlite_target(target.url)
        if not is_same_path(current.path, target.path):
            raise DatabaseTargetError(
                "Runtime database target changed after engine creation: "
                f"expected {target.path}, got {current.path}"
            )

    return engine, target


def get_engine() -> Engine:
    """Return the lazily created, canonically guarded runtime SQLAlchemy engine."""
    global _engine
    if _engine is None:
        with _engine_lock:
            if _engine is None:
                engine, target = _build_runtime_engine(_configured_database_url())
                _engine = engine
                logger.info("Runtime SQLite target configured: %s", target.path)
    return _engine


def dispose_engine() -> None:
    """Close pooled runtime connections; safe to call during shutdown and tests.

    The guarded Engine object is retained so any later use still goes through the
    same canonical target and per-connection validation.
    """
    with _engine_lock:
        engine = _engine
    if engine is not None:
        engine.dispose()


@event.listens_for(Engine, "connect")
def _set_sqlite_pragma(dbapi_connection, connection_record) -> None:  # noqa: ANN001
    # Enforce FK constraints and an explicit busy timeout on every SQLite connection.
    # Journal mode and synchronous settings are intentionally left at SQLite defaults.
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute(f"PRAGMA busy_timeout={SQLITE_BUSY_TIMEOUT_MS}")
    finally:
        cursor.close()


def check_database_connection() -> bool:
    """Open the guarded runtime SQLite engine and run a harmless SELECT 1.

    No domain tables are created here. Schema work is managed via Alembic/migrations.
    """
    with get_engine().connect() as connection:
        connection.execute(text("SELECT 1"))
    return True
