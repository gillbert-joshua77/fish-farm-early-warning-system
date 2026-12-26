"""Focused tests for A7-MVP-06 demo-mode historical analytics and replay data.

The history route in explicit demo mode must return only readings that the
simulated demo stream already stored in the isolated live database. It must
never read the protected/default database and must never write.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import app.db as db_module
from app.config import DEMO_MODE_ENV
from app.evidence.config import EVIDENCE_DIR_ENV
from app.live.config import LIVE_DB_ENV
from app.live.db import dispose_live_engine, init_live_db
from app.live.service import ingest_event_dict
from app.live.status import get_stream_status
from app.main import app

POND = "demo_active_pond_01"
SERIES_URL = "/api/v1/water-quality/historical-series"
PONDS_URL = "/api/v1/live/demo-history/ponds"


def make_event(
    event_id: str,
    observed_at: str,
    *,
    do: float | None = 6.25,
    ph: float | None = 7.42,
    temperature: float | None = 27.6,
    do_status: str = "ok",
    ph_status: str = "ok",
    temperature_status: str = "ok",
) -> dict:
    return {
        "event_id": event_id,
        "pond_id": POND,
        "source": "finora_demo_json_stream",
        "mode": "simulated_demo_stream",
        "source_label": "SIMULATED DEMO SENSOR STREAM",
        "is_simulated": True,
        "observed_at": observed_at,
        "readings": {
            "dissolved_oxygen_mg_l": {"value": do, "unit": "mg/L", "status": do_status},
            "ph": {"value": ph, "unit": "pH", "status": ph_status},
            "temperature_c": {
                "value": temperature,
                "unit": "°C",
                "status": temperature_status,
            },
        },
    }


def count_rows(path: Path) -> int:
    connection = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        return int(
            connection.execute("SELECT COUNT(*) FROM live_pond_reading").fetchone()[0]
        )
    finally:
        connection.close()


@pytest.fixture()
def demo_store(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Iterator[tuple[Path, list[dict]]]:
    path = tmp_path / "demo_history_test.db"
    monkeypatch.setenv(LIVE_DB_ENV, f"sqlite:///{path.as_posix()}")
    monkeypatch.delenv("FINORA_LIVE_STREAM_ENABLED", raising=False)
    monkeypatch.delenv("FINORA_LIVE_DEMO_POND_ID", raising=False)
    monkeypatch.setenv(DEMO_MODE_ENV, "1")
    monkeypatch.setenv(EVIDENCE_DIR_ENV, str(tmp_path / "evidence"))
    monkeypatch.setattr(db_module, "_engine", None)
    dispose_live_engine()
    get_stream_status().reset()
    init_live_db()

    events = [
        make_event("demo-evt-1", "2026-12-25T07:52:38Z", do=6.16, ph=7.51, temperature=27.99),
        make_event("demo-evt-2", "2026-12-25T07:52:43Z", do=6.3, ph=7.52, temperature=28.07),
        make_event("demo-evt-3", "2026-12-25T07:52:48Z", do=6.42, ph=7.52, temperature=28.13),
    ]
    for event in events:
        outcome = ingest_event_dict(event)
        assert outcome.outcome == "accepted"

    yield path, events

    dispose_live_engine()
    get_stream_status().reset()


def test_series_returns_only_stored_readings(demo_store: tuple[Path, list[dict]]) -> None:
    path, events = demo_store

    with TestClient(app) as client:
        response = client.get(SERIES_URL, params={"pond_id": POND})

    assert response.status_code == 200
    payload = response.json()
    assert payload["pond_id"] == POND
    assert payload["data_mode"] == "historical_replay"
    assert payload["is_live"] is False
    assert payload["record_count"] == len(events)
    assert payload["available_pond_count"] == 1
    assert payload["timestamp_clock"] == {"label": "UTC", "timezone_status": "verified_utc"}
    assert "SIMULATED DEMO HISTORY" in payload["source"]["dataset"]
    assert "simulated demo sensor stream" in payload["source"]["attribution"]

    assert [record["timestamp"] for record in payload["records"]] == [
        "2026-12-25 07:52:38",
        "2026-12-25 07:52:43",
        "2026-12-25 07:52:48",
    ]
    assert [record["dissolved_oxygen_mg_l"] for record in payload["records"]] == [
        6.16,
        6.3,
        6.42,
    ]
    assert [record["ph"] for record in payload["records"]] == [7.51, 7.52, 7.52]
    assert [record["temperature_c"] for record in payload["records"]] == [27.99, 28.07, 28.13]
    assert payload["records"][0]["qc_do_status"] == "PASS"
    assert payload["records"][0]["qc_do_raw"] == "ok"

    latest = {item["parameter"]: item for item in payload["latest"]}
    assert latest["dissolved_oxygen_mg_l"]["status"] == "usable"
    assert latest["dissolved_oxygen_mg_l"]["value"] == 6.42
    assert latest["dissolved_oxygen_mg_l"]["timestamp"] == "2026-12-25 07:52:48"
    assert latest["temperature_c"]["value"] == 28.13
    assert latest["ph"]["unit"] == "pH"


def test_history_request_is_read_only(demo_store: tuple[Path, list[dict]]) -> None:
    path, events = demo_store
    before = count_rows(path)

    with TestClient(app) as client:
        first = client.get(SERIES_URL, params={"pond_id": POND})
        second = client.get(SERIES_URL, params={"pond_id": POND})
        ponds = client.get(PONDS_URL)

    assert first.status_code == 200
    assert second.status_code == 200
    assert ponds.status_code == 200
    assert count_rows(path) == before == len(events)
    # Repeated navigation never duplicates records.
    assert first.json()["records"] == second.json()["records"]
    assert ponds.json()["ponds"] == [
        {
            "pond_id": POND,
            "record_count": len(events),
            "first_observed_at": "2026-12-25 07:52:38",
            "last_observed_at": "2026-12-25 07:52:48",
        }
    ]


def test_demo_history_never_touches_primary_database(
    demo_store: tuple[Path, list[dict]], monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse() -> None:
        raise AssertionError("primary database must not be opened in demo mode")

    monkeypatch.setattr(db_module, "get_engine", refuse)
    monkeypatch.setattr(db_module, "check_database_connection", refuse)

    with TestClient(app) as client:
        response = client.get(SERIES_URL, params={"pond_id": POND})

    assert response.status_code == 200
    assert db_module._engine is None


def test_unknown_pond_is_not_found(demo_store: tuple[Path, list[dict]]) -> None:
    with TestClient(app) as client:
        response = client.get(SERIES_URL, params={"pond_id": "ara2_0677080b"})

    assert response.status_code == 404
    assert response.json() == {"detail": "Pond not found."}


def test_empty_store_returns_honest_empty_series(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "empty_demo_store.db"
    monkeypatch.setenv(LIVE_DB_ENV, f"sqlite:///{path.as_posix()}")
    monkeypatch.setenv(DEMO_MODE_ENV, "1")
    monkeypatch.delenv("FINORA_LIVE_STREAM_ENABLED", raising=False)
    monkeypatch.setenv(EVIDENCE_DIR_ENV, str(tmp_path / "evidence"))
    dispose_live_engine()
    get_stream_status().reset()
    init_live_db()
    try:
        with TestClient(app) as client:
            series = client.get(SERIES_URL, params={"pond_id": POND})
            ponds = client.get(PONDS_URL)
    finally:
        dispose_live_engine()
        get_stream_status().reset()

    assert series.status_code == 200
    payload = series.json()
    assert payload["record_count"] == 0
    assert payload["records"] == []
    assert all(item["status"] == "no_reading" for item in payload["latest"])
    assert all(item["timestamp"] is None for item in payload["latest"])

    assert ponds.status_code == 200
    assert ponds.json()["ponds"] == []
    assert ponds.json()["configured_pond_has_readings"] is False


def test_missing_values_and_non_ok_quality_are_not_presented_as_usable(
    demo_store: tuple[Path, list[dict]],
) -> None:
    ingest_event_dict(
        make_event(
            "demo-evt-4",
            "2026-12-25T07:52:53Z",
            do=None,
            ph=0.0,
            temperature=28.2,
            do_status="missing",
            ph_status="unreliable",
            temperature_status="ok",
        )
    )

    with TestClient(app) as client:
        response = client.get(SERIES_URL, params={"pond_id": POND})

    payload = response.json()
    latest = {item["parameter"]: item for item in payload["latest"]}
    assert latest["dissolved_oxygen_mg_l"]["status"] == "unusable"
    assert latest["dissolved_oxygen_mg_l"]["value"] is None
    assert latest["dissolved_oxygen_mg_l"]["qc_status"] == "MISSING"
    assert latest["ph"]["status"] == "unusable"
    assert latest["ph"]["value"] is None
    assert latest["ph"]["qc_status"] == "WARNING"
    # A valid stored zero is kept as 0.0, never as null.
    assert payload["records"][-1]["ph"] == 0.0
    assert latest["temperature_c"]["status"] == "usable"


def test_normal_mode_does_not_serve_demo_store(
    demo_store: tuple[Path, list[dict]], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv(DEMO_MODE_ENV, raising=False)

    with TestClient(app) as client:
        ponds = client.get(PONDS_URL)
        series = client.get(SERIES_URL, params={"pond_id": POND})

    assert ponds.status_code == 404
    assert series.status_code == 404
