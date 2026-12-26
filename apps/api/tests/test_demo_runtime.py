"""Focused tests for A7-MVP-02 safe demo-mode startup and health readiness."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import app.db as db_module
import app.main as main_module
from app.config import DEMO_MODE_ENV
from app.db import DatabaseTargetError, get_engine
from app.evidence.config import EVIDENCE_DIR_ENV
from app.live.config import LIVE_DB_ENV
from app.main import DATABASE_UNAVAILABLE_DETAIL, app


@pytest.fixture(autouse=True)
def clean_runtime_env(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.delenv(DEMO_MODE_ENV, raising=False)
    monkeypatch.delenv(LIVE_DB_ENV, raising=False)
    monkeypatch.delenv("FINORA_LIVE_STREAM_ENABLED", raising=False)
    monkeypatch.delenv("FINORA_LIVE_STALE_AFTER_SECONDS", raising=False)
    monkeypatch.setenv(EVIDENCE_DIR_ENV, str(tmp_path / "evidence"))


def test_demo_mode_startup_skips_primary_database_check(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv(DEMO_MODE_ENV, "1")
    called = {"check": False}

    def fail_check() -> None:
        called["check"] = True
        raise AssertionError("primary database check must not run in demo mode")

    monkeypatch.setattr(main_module, "check_database_connection", fail_check)
    monkeypatch.setattr(db_module, "_engine", None)
    monkeypatch.setattr(db_module, "settings", SimpleNamespace(database_url=None))

    with TestClient(app) as client:
        response = client.get("/api/v1/health")

    assert called["check"] is False
    assert db_module._engine is None
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["mode"] == "demo"
    components = {item["name"]: item for item in payload["components"]}
    assert components["database"]["status"] == "unavailable"
    assert components["database"]["detail"] == "primary_database_not_used_in_demo_mode"
    assert components["live_stream"]["status"] == "unavailable"
    assert components["evidence_store"]["status"] == "ready"
    assert str(Path(__file__).resolve().parents[3]) not in response.text


def test_normal_mode_still_requires_primary_database(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail_check() -> None:
        raise DatabaseTargetError(
            "No runtime database URL configured. Set FISHFARM_DATABASE_URL."
        )

    monkeypatch.setattr(main_module, "check_database_connection", fail_check)

    with pytest.raises(DatabaseTargetError), TestClient(app):
        pass


def test_normal_mode_health_components_are_truthful() -> None:
    with TestClient(app) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["mode"] == "normal"
    components = {item["name"]: item for item in payload["components"]}
    assert components["database"]["status"] == "ready"
    assert components["live_stream"]["status"] == "unavailable"
    assert components["live_stream"]["detail"] == "live_database_not_configured"
    assert components["evidence_store"]["status"] == "ready"


def test_demo_health_is_degraded_when_a_requested_component_is_unavailable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv(DEMO_MODE_ENV, "1")
    api_dir = Path(__file__).resolve().parents[1]
    inside_repo = api_dir / "var" / "health-should-not-exist"
    monkeypatch.setenv(EVIDENCE_DIR_ENV, str(inside_repo))

    with TestClient(app) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "degraded"
    assert payload["mode"] == "demo"
    components = {item["name"]: item for item in payload["components"]}
    assert components["evidence_store"]["status"] == "unavailable"
    assert components["evidence_store"]["detail"] == "evidence_store_config_invalid"
    assert not inside_repo.exists()
    assert str(inside_repo) not in response.text


def test_database_dependent_route_returns_stable_503_without_safe_database(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv(DEMO_MODE_ENV, "1")
    monkeypatch.setattr(db_module, "_engine", None)
    monkeypatch.setattr(db_module, "settings", SimpleNamespace(database_url=None))

    async def needs_database() -> dict[str, bool]:
        get_engine()
        return {"ok": True}

    route_path = "/api/v1/_test/db-required"
    app.add_api_route(route_path, needs_database, methods=["GET"])
    try:
        with TestClient(app) as client:
            response = client.get(route_path)
    finally:
        app.router.routes[:] = [
            route
            for route in app.router.routes
            if getattr(route, "path", None) != route_path
        ]

    assert response.status_code == 503
    assert response.json() == {"detail": DATABASE_UNAVAILABLE_DETAIL}
    assert "fishfarm.db" not in response.text
    assert db_module._engine is None
