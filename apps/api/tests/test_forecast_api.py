"""API tests for the experimental active-pond forecast endpoint (Task 6)."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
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


def iso(minutes_ago: float) -> str:
    moment = datetime.now(UTC) - timedelta(minutes=minutes_ago)
    return moment.replace(microsecond=0).isoformat().replace("+00:00", "Z")


def make_event(
    event_id: str,
    observed_at: str,
    pond_id: str = POND,
    do_value: float | None = 6.25,
    do_status: str = "ok",
    ph_value: float | None = 7.42,
    ph_status: str = "ok",
) -> dict:
    return {
        "event_id": event_id,
        "pond_id": pond_id,
        "source": "finora_demo_json_stream",
        "mode": "simulated_demo_stream",
        "source_label": "SIMULATED DEMO SENSOR STREAM",
        "is_simulated": True,
        "observed_at": observed_at,
        "readings": {
            "dissolved_oxygen_mg_l": {
                "value": do_value,
                "unit": "mg/L",
                "status": do_status,
            },
            "ph": {"value": ph_value, "unit": "pH", "status": ph_status},
            "temperature_c": {"value": 27.6, "unit": "°C", "status": "ok"},
        },
    }


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv(LIVE_DB_ENV, f"sqlite:///{(tmp_path / 'forecast_api.db').as_posix()}")
    monkeypatch.delenv("FINORA_LIVE_STREAM_ENABLED", raising=False)
    dispose_live_engine()
    get_stream_status().reset()
    init_live_db()
    with TestClient(app) as test_client:
        yield test_client
    dispose_live_engine()
    get_stream_status().reset()


def test_forecast_returns_three_experimental_parameter_forecasts(
    client: TestClient,
) -> None:
    assert ingest_event_dict(make_event("fc-1", iso(10))).outcome == "accepted"
    assert ingest_event_dict(make_event("fc-2", iso(5), do_value=6.5)).outcome == "accepted"

    response = client.get("/api/v1/forecast/live", params={"horizon_hours": 12})
    assert response.status_code == 200
    payload = response.json()

    assert payload["pond_id"] == POND
    assert payload["data_mode"] == "simulated_demo_stream"
    assert payload["is_simulated"] is True
    assert payload["is_physical_sensor"] is False
    assert payload["source_label"] == "SIMULATED DEMO SENSOR STREAM"
    assert payload["method"] == "persistence"
    assert payload["horizon_hours"] == 12
    assert payload["is_experimental"] is True
    assert payload["selected_on_split"] == "validation"
    assert payload["limitations"]

    forecasts = {item["parameter"]: item for item in payload["forecasts"]}
    assert list(forecasts) == ["dissolved_oxygen_mg_l", "ph", "temperature_c"]
    do = forecasts["dissolved_oxygen_mg_l"]
    assert do["status"] == "ok"
    assert do["value"] == pytest.approx(6.5)
    assert do["unit"] == "mg/L"
    assert do["target_time"] is not None
    assert do["target_time"].endswith("Z")
    assert do["is_experimental"] is True
    assert do["input_observation_count"] == 2
    assert forecasts["ph"]["value"] == pytest.approx(7.42)
    assert forecasts["temperature_c"]["value"] == pytest.approx(27.6)


def test_stale_input_returns_unavailable_without_a_number(client: TestClient) -> None:
    assert ingest_event_dict(make_event("fc-old", iso(90))).outcome == "accepted"

    payload = client.get("/api/v1/forecast/live").json()
    for item in payload["forecasts"]:
        assert item["status"] == "unavailable"
        assert item["value"] is None
        assert item["unavailable_reason"] == "input_stale"
        assert item["target_time"] is None


def test_unreliable_or_missing_readings_never_become_forecast_input(
    client: TestClient,
) -> None:
    assert ingest_event_dict(
        make_event("fc-bad", iso(10), do_value=None, do_status="missing")
    ).outcome == "accepted"
    assert ingest_event_dict(
        make_event(
            "fc-unrel",
            iso(5),
            do_value=9.9,
            do_status="unreliable",
            ph_value=9.9,
            ph_status="unreliable",
        )
    ).outcome == "accepted"

    payload = client.get("/api/v1/forecast/live").json()
    forecasts = {item["parameter"]: item for item in payload["forecasts"]}
    assert forecasts["dissolved_oxygen_mg_l"]["status"] == "unavailable"
    assert forecasts["dissolved_oxygen_mg_l"]["excluded_missing"] == 1
    assert forecasts["ph"]["excluded_unreliable"] == 1


def test_empty_live_database_returns_unavailable_forecasts(client: TestClient) -> None:
    payload = client.get("/api/v1/forecast/live").json()
    assert payload["stored_reading_count"] == 0
    for item in payload["forecasts"]:
        assert item["status"] == "unavailable"
        assert item["unavailable_reason"] == "no_input_observations"
        assert item["value"] is None


def test_unapproved_horizon_and_method_are_rejected(client: TestClient) -> None:
    bad_horizon = client.get("/api/v1/forecast/live", params={"horizon_hours": 6})
    assert bad_horizon.status_code == 400

    bad_method = client.get("/api/v1/forecast/live", params={"method": "simple_trend"})
    assert bad_method.status_code == 400


def test_forecast_never_returns_another_pond_series(client: TestClient) -> None:
    assert ingest_event_dict(make_event("fwi-1", iso(5), pond_id=FWI_STYLE_POND)).outcome == (
        "accepted"
    )
    payload = client.get("/api/v1/forecast/live").json()
    assert payload["pond_id"] == POND
    assert FWI_STYLE_POND not in str(payload)


def test_forecast_reports_503_when_live_database_is_not_configured(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv(LIVE_DB_ENV, raising=False)
    dispose_live_engine()
    with TestClient(app) as test_client:
        response = test_client.get("/api/v1/forecast/live")
    assert response.status_code == 503
