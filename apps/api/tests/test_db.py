from __future__ import annotations

import os
import sqlite3
from pathlib import Path
from types import SimpleNamespace

import pytest
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.engine import URL

import app.db as db_module
from alembic import command
from app.config import Settings
from app.db import (
    PROTECTED_A1_DB_PATH,
    SQLITE_BUSY_TIMEOUT_MS,
    DatabaseTargetError,
    assert_not_protected_a1_database,
    check_database_connection,
    dispose_engine,
    get_engine,
    is_path_within,
    is_same_path,
    resolve_sqlite_target,
    settings,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
API_DIR = Path(__file__).resolve().parents[1]


def _sqlite_url(path: Path) -> str:
    return URL.create("sqlite", database=path.as_posix()).render_as_string(
        hide_password=False
    )


def test_settings_has_no_default_database_target() -> None:
    assert Settings.model_fields["database_url"].default is None


def test_sqlite_connection_check_passes() -> None:
    assert check_database_connection() is True


def test_no_domain_tables_are_created_by_the_connection_check() -> None:
    with get_engine().connect() as connection:
        result = connection.execute(text("SELECT name FROM sqlite_master WHERE type='table'"))
        table_names = [row[0] for row in result]

    assert table_names == []


def test_pytest_bootstrap_pins_app_engine_to_external_disposable_database() -> None:
    bootstrap_url = os.environ["FINORA_TEST_DATABASE_URL"]
    assert settings.database_url == bootstrap_url

    configured_target = resolve_sqlite_target(bootstrap_url)
    active_target = resolve_sqlite_target(str(get_engine().url))
    assert is_same_path(configured_target.path, active_target.path)
    assert not is_path_within(configured_target.path, REPO_ROOT)
    assert not is_same_path(configured_target.path, PROTECTED_A1_DB_PATH)
    assert is_path_within(
        configured_target.path, Path(os.environ["FINORA_TEST_DB_ROOT"])
    )


def test_protected_a1_target_is_rejected_before_any_connection() -> None:
    protected_url = _sqlite_url(PROTECTED_A1_DB_PATH)
    with pytest.raises(DatabaseTargetError, match="protected A1 database"):
        resolve_sqlite_target(protected_url)
    with pytest.raises(RuntimeError, match="protected A1 database"):
        assert_not_protected_a1_database(protected_url)


def test_relative_protected_a1_target_is_rejected(monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.chdir(API_DIR)
    with pytest.raises(DatabaseTargetError, match="protected A1 database"):
        resolve_sqlite_target("sqlite:///var/fishfarm.db")


def test_runtime_engine_rejects_protected_target_before_engine_creation(
    monkeypatch,  # noqa: ANN001
) -> None:
    protected_url = _sqlite_url(PROTECTED_A1_DB_PATH)
    engine_factory_called = False

    def fail_if_called(*args, **kwargs):  # noqa: ANN002, ANN003
        nonlocal engine_factory_called
        engine_factory_called = True
        raise AssertionError("create_engine must not be called for a protected target")

    monkeypatch.setattr(db_module, "_engine", None)
    monkeypatch.setattr(db_module, "settings", SimpleNamespace(database_url=protected_url))
    monkeypatch.setattr(db_module, "create_engine", fail_if_called)

    with pytest.raises(DatabaseTargetError, match="protected A1 database"):
        db_module.get_engine()

    assert engine_factory_called is False
    assert db_module._engine is None


def test_runtime_engine_requires_explicit_configured_database_url(monkeypatch) -> None:  # noqa: ANN001
    engine_factory_called = False

    def fail_if_called(*args, **kwargs):  # noqa: ANN002, ANN003
        nonlocal engine_factory_called
        engine_factory_called = True
        raise AssertionError("create_engine must not be called without a target")

    monkeypatch.setattr(db_module, "_engine", None)
    monkeypatch.setattr(db_module, "settings", SimpleNamespace(database_url=None))
    monkeypatch.setattr(db_module, "create_engine", fail_if_called)

    with pytest.raises(DatabaseTargetError, match="No runtime database URL configured"):
        db_module.get_engine()

    assert engine_factory_called is False


@pytest.mark.parametrize(
    "unsafe_url",
    [
        "postgresql://localhost/fishfarm",
        "sqlite:///:memory:",
        "sqlite:///",
        "sqlite:///C:/tmp/ambiguous.db?mode=ro",
        "sqlite:///C:/tmp/ambiguous.db#fragment",
    ],
)
def test_runtime_engine_rejects_unsupported_and_ambiguous_targets(
    monkeypatch,  # noqa: ANN001
    unsafe_url: str,
) -> None:
    engine_factory_called = False

    def fail_if_called(*args, **kwargs):  # noqa: ANN002, ANN003
        nonlocal engine_factory_called
        engine_factory_called = True
        raise AssertionError("create_engine must not be called for an unsafe target")

    monkeypatch.setattr(db_module, "_engine", None)
    monkeypatch.setattr(db_module, "settings", SimpleNamespace(database_url=unsafe_url))
    monkeypatch.setattr(db_module, "create_engine", fail_if_called)

    with pytest.raises(DatabaseTargetError):
        db_module.get_engine()

    assert engine_factory_called is False


def test_runtime_engine_accepts_disposable_target_and_applies_policy_pragmas(
    tmp_path: Path,
    monkeypatch,  # noqa: ANN001
) -> None:
    allowed = tmp_path / "allowed"
    (allowed / "sub").mkdir(parents=True)
    raw_url = _sqlite_url(allowed / "sub" / ".." / "runtime.db")
    expected_path = (allowed / "runtime.db").resolve()

    created_urls: list[str] = []
    real_create_engine = db_module.create_engine

    def capture_create_engine(url, *args, **kwargs):  # noqa: ANN001, ANN002, ANN003
        created_urls.append(str(url))
        return real_create_engine(url, *args, **kwargs)

    monkeypatch.setattr(db_module, "_engine", None)
    monkeypatch.setattr(db_module, "settings", SimpleNamespace(database_url=raw_url))
    monkeypatch.setattr(db_module, "create_engine", capture_create_engine)

    runtime_engine = db_module.get_engine()
    try:
        assert created_urls == [f"sqlite:///{expected_path.as_posix()}"]
        assert is_same_path(resolve_sqlite_target(str(runtime_engine.url)).path, expected_path)
        with runtime_engine.connect() as connection:
            assert connection.execute(text("SELECT 1")).scalar_one() == 1
            assert connection.execute(text("PRAGMA foreign_keys")).scalar_one() == 1
            assert connection.execute(text("PRAGMA busy_timeout")).scalar_one() == (
                SQLITE_BUSY_TIMEOUT_MS
            )
        assert runtime_engine.pool.checkedin() == 1
        dispose_engine()
        assert runtime_engine.pool.checkedin() == 0
    finally:
        runtime_engine.dispose()


def test_runtime_engine_revalidates_target_before_every_connection(
    tmp_path: Path,
    monkeypatch,  # noqa: ANN001
) -> None:
    disposable_url = _sqlite_url(tmp_path / "guarded.db")
    monkeypatch.setattr(db_module, "_engine", None)
    monkeypatch.setattr(db_module, "settings", SimpleNamespace(database_url=disposable_url))
    runtime_engine = db_module.get_engine()
    calls: list[str] = []

    def reject_during_connect(url: str):  # noqa: ANN202
        calls.append(url)
        raise DatabaseTargetError("blocked during connect revalidation")

    try:
        monkeypatch.setattr(db_module, "resolve_sqlite_target", reject_during_connect)
        with pytest.raises(DatabaseTargetError, match="blocked during connect revalidation"):
            runtime_engine.connect()
        with pytest.raises(DatabaseTargetError, match="blocked during connect revalidation"):
            runtime_engine.connect()
        assert len(calls) == 2
    finally:
        runtime_engine.dispose()


def test_alembic_rejects_protected_a1_target_before_connecting() -> None:
    cfg = Config(str(API_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{PROTECTED_A1_DB_PATH.as_posix()}")
    with pytest.raises(RuntimeError, match="protected A1 database"):
        command.upgrade(cfg, "head")


def test_single_writer_lock_contention_is_bounded_not_concurrent(tmp_path: Path) -> None:
    db_path = tmp_path / "single_writer.db"
    writer_one = sqlite3.connect(db_path)
    writer_two = sqlite3.connect(db_path, timeout=0)
    try:
        writer_one.execute("CREATE TABLE notes (id INTEGER PRIMARY KEY, value TEXT NOT NULL)")
        writer_one.commit()
        writer_one.execute("BEGIN IMMEDIATE")
        writer_one.execute("INSERT INTO notes (value) VALUES ('first')")

        writer_two.execute("PRAGMA busy_timeout=0")
        with pytest.raises(sqlite3.OperationalError, match="database is locked"):
            writer_two.execute("INSERT INTO notes (value) VALUES ('concurrent')")

        writer_one.commit()
        writer_two.execute("INSERT INTO notes (value) VALUES ('after-commit')")
        writer_two.commit()
        rows = writer_two.execute("SELECT value FROM notes ORDER BY id").fetchall()
        assert rows == [("first",), ("after-commit",)]
    finally:
        writer_two.close()
        writer_one.close()
