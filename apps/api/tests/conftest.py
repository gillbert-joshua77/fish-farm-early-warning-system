"""Pytest-wide disposable SQLite database isolation.

This module is imported before any test module. It establishes the test
database URL before importing application modules, then asks the runtime
engine builder to create the guarded application engine at that explicit
disposable target.
"""

from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path

from sqlalchemy import event
from sqlalchemy.engine import URL

REPO_ROOT = Path(__file__).resolve().parents[3]
TEST_DB_ROOT = Path(tempfile.mkdtemp(prefix="finora_pytest_db_"))
TEST_DB_PATH = TEST_DB_ROOT / "app.db"
TEST_DB_URL = URL.create(
    "sqlite", database=TEST_DB_PATH.as_posix()
).render_as_string(hide_password=False)

# These are set before the first application import below.
os.environ["FISHFARM_DATABASE_URL"] = TEST_DB_URL
os.environ["FINORA_TEST_DATABASE_URL"] = TEST_DB_URL
os.environ["FINORA_TEST_DB_ROOT"] = str(TEST_DB_ROOT)

from app.db import (  # noqa: E402
    PROTECTED_A1_DB_PATH,
    dispose_engine,
    get_engine,
    is_path_within,
    is_same_path,
    resolve_sqlite_target,
    settings,
)

engine = get_engine()
_bootstrap_target = resolve_sqlite_target(TEST_DB_URL)
_engine_target = resolve_sqlite_target(str(engine.url))

if settings.database_url != TEST_DB_URL:
    raise RuntimeError("pytest bootstrap did not configure app settings")
if is_same_path(_bootstrap_target.path, PROTECTED_A1_DB_PATH):
    raise RuntimeError("pytest bootstrap resolved to the protected A1 database")
if is_path_within(_bootstrap_target.path, REPO_ROOT):
    raise RuntimeError(
        f"pytest bootstrap database is inside the repository: {_bootstrap_target.path}"
    )
if not is_path_within(_bootstrap_target.path, TEST_DB_ROOT):
    raise RuntimeError(
        f"pytest bootstrap database escaped the test root: {_bootstrap_target.path}"
    )
if not is_same_path(_bootstrap_target.path, _engine_target.path):
    raise RuntimeError("application engine did not bind to the pytest test database")


@event.listens_for(engine, "do_connect")
def _reject_non_disposable_connection(dialect, conn_rec, cargs, cparams):  # noqa: ANN001
    """Reuse the canonical guard immediately before every app-engine connection."""
    current = resolve_sqlite_target(str(engine.url))
    if is_same_path(current.path, PROTECTED_A1_DB_PATH):
        raise RuntimeError("refusing protected A1 database connection during pytest")
    if is_path_within(current.path, REPO_ROOT):
        raise RuntimeError(f"refusing repository database connection during pytest: {current.path}")
    if not is_path_within(current.path, TEST_DB_ROOT):
        raise RuntimeError(
            f"refusing non-disposable database connection during pytest: {current.path}"
        )


# The app settings/engine are now pinned. Remove only the application-level
# override so Alembic's documented env precedence cannot redirect migration
# tests away from their explicit per-test ``sqlalchemy.url`` targets.
os.environ.pop("FISHFARM_DATABASE_URL", None)


def pytest_report_header(config):  # noqa: ANN001
    return f"FINORA pytest disposable database: {TEST_DB_URL}"


def pytest_sessionfinish(session, exitstatus):  # noqa: ANN001
    dispose_engine()
    shutil.rmtree(TEST_DB_ROOT, ignore_errors=True)
