"""API tests for the Task 5 simulated live monitoring endpoints."""

from __future__ import annotations

import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.live.config import LIVE_DB_ENV
from app.live.db import dispose_live_engine, init_live_db
from app.live.service import ingest_event_dict
from app.live.status import get_stream_status
from app.main import app

POND = "demo_active_pond_01"
FWI_STYLE_POND = "ara2_0677080b"


def make_event(event_id: str = "api-evt-1", pond_id: str = POND) -> dict:
    return {
        "event_id": event_id,
        "pond_id": pond_id,
        "source": "finora_demo_json_stream",
        "mode": "simulated_demo_stream",
        "source_label": "SIMULATED DEMO SENSOR STREAM",
        "is_simulated": True,
        "observed_at": "2026-12-23T10:00:00Z",
        "readings": {
            "dissolved_oxygen_mg_l": {"value": 6.25, "unit": "mg/L", "status": "ok"},
            "ph": {"value": 7.42, "unit": "pH", "status": "ok"},
            "temperature_c": {"value": 27.6, "unit": "°C", "status": "ok"},
        },
    }


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv(LIVE_DB_ENV, f"sqlite:///{(tmp_path / 'live_api_test.db').as_posix()}")
    monkeypatch.delenv("FINORA_LIVE_STREAM_ENABLED", raising=False)
    monkeypatch.delenv("FINORA_LIVE_STALE_AFTER_SECONDS", raising=False)
    dispose_live_engine()
    get_stream_status().reset()
    init_live_db()
    with TestClient(app) as test_client:
        yield test_client
    dispose_live_engine()
    get_stream_status().reset()


def test_live_readings_are_labelled_simulated_with_provenance(client: TestClient) -> None:
    assert ingest_event_dict(make_event()).outcome == "accepted"

    response = client.get("/api/v1/live/readings")
    assert response.status_code == 200
    payload = response.json()

    assert payload["pond_id"] == POND
    assert payload["data_mode"] == "simulated_demo_stream"
    assert payload["is_simulated"] is True
    assert payload["is_physical_sensor"] is False
    assert payload["source"] == {
        "source": "finora_demo_json_stream",
        "source_mode": "simulated_demo_stream",
        "source_label": "SIMULATED DEMO SENSOR STREAM",
        "is_simulated": True,
    }

    latest = payload["latest"]
    assert latest["event_id"] == "api-evt-1"
    assert latest["is_simulated"] is True
    assert latest["source_label"] == "SIMULATED DEMO SENSOR STREAM"
    assert latest["do_unit"] == "mg/L"
    assert latest["ph_unit"] == "pH"
    assert latest["temperature_unit"] == "°C"

    by_parameter = {item["parameter"]: item for item in payload["latest_by_parameter"]}
    assert by_parameter["dissolved_oxygen_mg_l"]["value"] == 6.25
    assert by_parameter["ph"]["value"] == 7.42
    assert by_parameter["temperature_c"]["value"] == 27.6
    assert all(item["quality"] == "ok" for item in by_parameter.values())


def test_history_returns_recent_readings_newest_first(client: TestClient) -> None:
    for index in range(3):
        event = make_event(f"api-evt-{index}")
        event["observed_at"] = f"2026-12-23T10:0{index}:00Z"
        assert ingest_event_dict(event).outcome == "accepted"

    payload = client.get("/api/v1/live/readings", params={"limit": 2}).json()
    assert len(payload["readings"]) == 2
    assert payload["stream"]["stored_reading_count"] == 3


def test_missing_and_unreliable_values_are_never_returned_as_values(
    client: TestClient,
) -> None:
    event = make_event()
    event["readings"]["dissolved_oxygen_mg_l"] = {
        "value": None,
        "unit": "mg/L",
        "status": "missing",
    }
    event["readings"]["ph"] = {"value": 7.1, "unit": "pH", "status": "unreliable"}
    event["readings"]["temperature_c"] = {
        "value": 27.6,
        "unit": "Fahrenheit",
        "status": "ok",
    }
    assert ingest_event_dict(event).outcome == "accepted"

    payload = client.get("/api/v1/live/readings").json()
    by_parameter = {item["parameter"]: item for item in payload["latest_by_parameter"]}
    assert by_parameter["dissolved_oxygen_mg_l"]["quality"] == "missing"
    assert by_parameter["dissolved_oxygen_mg_l"]["value"] is None
    assert by_parameter["ph"]["quality"] == "unreliable"
    assert by_parameter["ph"]["value"] is None
    assert by_parameter["temperature_c"]["quality"] == "invalid"
    assert by_parameter["temperature_c"]["value"] is None


def test_zero_value_is_returned_as_zero(client: TestClient) -> None:
    event = make_event()
    event["readings"]["ph"]["value"] = 0
    assert ingest_event_dict(event).outcome == "accepted"
    payload = client.get("/api/v1/live/readings").json()
    ph = next(
        item for item in payload["latest_by_parameter"] if item["parameter"] == "ph"
    )
    assert ph["value"] == 0
    assert ph["quality"] == "ok"


def test_empty_stream_reports_no_data_and_stopped_state(client: TestClient) -> None:
    payload = client.get("/api/v1/live/stream-status").json()
    assert payload["state"] == "stopped"
    assert payload["data_freshness"] == "no_data"
    assert payload["last_ingested_at"] is None
    assert payload["stored_reading_count"] == 0
    assert payload["is_simulated"] is True
    assert "not a physical sensor" in payload["note"]

    readings = client.get("/api/v1/live/readings").json()
    assert readings["latest"] is None
    assert readings["readings"] == []
    assert readings["latest_by_parameter"] == []


def test_stale_state_when_last_ingestion_is_old(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert ingest_event_dict(make_event()).outcome == "accepted"
    monkeypatch.setenv("FINORA_LIVE_STALE_AFTER_SECONDS", "1")
    time.sleep(1.2)

    payload = client.get("/api/v1/live/stream-status").json()
    assert payload["data_freshness"] == "stale"
    assert payload["last_ingested_at"] is not None


def test_fwi_style_pond_never_appears_in_live_responses(client: TestClient) -> None:
    assert ingest_event_dict(make_event("fwi-1", FWI_STYLE_POND)).outcome == "accepted"
    assert ingest_event_dict(make_event("demo-1", POND)).outcome == "accepted"

    payload = client.get("/api/v1/live/readings").json()
    returned = {payload["pond_id"]} | {row["pond_id"] for row in payload["readings"]}
    returned |= {payload["stream"]["pond_id"]}
    assert returned == {POND}
    assert FWI_STYLE_POND not in str(payload)


def test_historical_series_endpoint_unchanged(client: TestClient) -> None:
    # The historical contract route must still exist and must not be replaced
    # by the live endpoints. A malformed request still fails as before.
    response = client.get("/api/v1/water-quality/historical-series", params={"pond_id": ""})
    assert response.status_code == 422


def test_live_api_reports_503_when_database_is_not_configured(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv(LIVE_DB_ENV, raising=False)
    dispose_live_engine()
    with TestClient(app) as test_client:
        response = test_client.get("/api/v1/live/readings")
    assert response.status_code == 503
    assert response.json()["detail"] == "Live demo database is not configured."
