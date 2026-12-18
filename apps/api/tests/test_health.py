import os
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import app.db as db_module
from app.config import get_settings
from app.db import (
    PROTECTED_A1_DB_PATH,
    DatabaseTargetError,
    get_engine,
    is_path_within,
    is_same_path,
    resolve_sqlite_target,
)
from app.main import app

REPO_ROOT = Path(__file__).resolve().parents[3]


def test_health_returns_typed_ok_response() -> None:
    with TestClient(app) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/json")

    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"]
    assert payload["version"]


def test_health_app_uses_external_disposable_database() -> None:
    configured_url = get_settings().database_url
    assert configured_url is not None
    target = resolve_sqlite_target(configured_url)
    assert not is_path_within(target.path, REPO_ROOT)
    assert not is_same_path(target.path, PROTECTED_A1_DB_PATH)
    assert is_path_within(target.path, Path(os.environ["FINORA_TEST_DB_ROOT"]))


def test_health_shutdown_disposes_pooled_runtime_connections() -> None:
    runtime_engine = get_engine()
    with TestClient(app) as client:
        response = client.get("/api/v1/health")
        assert response.status_code == 200
        assert runtime_engine.pool.checkedin() >= 1

    assert runtime_engine.pool.checkedin() == 0


def test_application_startup_rejects_protected_a1_before_any_connection(
    monkeypatch,  # noqa: ANN001
) -> None:
    protected_url = f"sqlite:///{PROTECTED_A1_DB_PATH.as_posix()}"
    engine_factory_called = False

    def fail_if_called(*args, **kwargs):  # noqa: ANN002, ANN003
        nonlocal engine_factory_called
        engine_factory_called = True
        raise AssertionError("create_engine must not be called for protected A1")

    monkeypatch.setattr(db_module, "_engine", None)
    monkeypatch.setattr(db_module, "settings", SimpleNamespace(database_url=protected_url))
    monkeypatch.setattr(db_module, "create_engine", fail_if_called)

    with pytest.raises(DatabaseTargetError, match="protected A1 database"), TestClient(app):
        pass

    assert engine_factory_called is False
    assert db_module._engine is None
