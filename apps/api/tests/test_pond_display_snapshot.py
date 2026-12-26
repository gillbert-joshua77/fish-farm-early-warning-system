"""Focused tests for the v1.0.0 pond_display_snapshot adapter + fixtures."""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.main import app
from app.schemas.pond_display_snapshot import PondDisplaySnapshot, Reading
from app.snapshot.adapter import build_pond_display_snapshot

client = TestClient(app)

VALID_POND = "ara2_0677080b"
ISO_Z_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
ISO_OFFSET_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$")
ORIGINAL_TS_RE = re.compile(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$")

SENSITIVE_TERMS = (
    "proof",
    "signature",
    "sha256",
    "archive_path",
    "traceback",
    "fishfarm.db",
    ".zip",
    "completeness",
    "4cfa138e",  # pinned commit fragment
    "c:/",
    "c:\\",
    "/users/",
)

FIXTURES = Path(__file__).resolve().parent / "fixtures"
CONTRACT_EXAMPLE = FIXTURES / "pond_display_snapshot_contract_example.json"
HISTORICAL_SANITIZED = FIXTURES / "pond_display_snapshot_historical_sanitized.json"


def _snapshot(pond_id: str = VALID_POND) -> PondDisplaySnapshot:
    return build_pond_display_snapshot(pond_id)


def _load_fixture(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    # The contract-example fixture includes a human-only note; the contract itself
    # forbids unknown top-level fields, so we strip the note before validation.
    data.pop("_fixture_note", None)
    return data


def test_contract_example_fixture_validates() -> None:
    data = _load_fixture(CONTRACT_EXAMPLE)
    snap = PondDisplaySnapshot.model_validate(data)
    assert snap.contract_version == "1.0.0"
    assert snap.message_type == "pond_display_snapshot"
    assert snap.data_context.mode == "historical_replay"
    assert snap.weather_context.status == "not_requested"
    assert snap.weather_context.mode == "not_available"
    assert snap.alert_preview is not None
    assert snap.forecast_preview is not None
    assert snap.scenario_visual is not None


def test_historical_sanitized_fixture_validates() -> None:
    data = _load_fixture(HISTORICAL_SANITIZED)
    snap = PondDisplaySnapshot.model_validate(data)
    assert snap.contract_version == "1.0.0"
    assert snap.message_type == "pond_display_snapshot"
    assert snap.pond.pond_id == "ara2_0677080b"
    assert snap.data_context.mode == "historical_replay"
    assert snap.data_context.is_confirmed is False
    assert snap.data_context.is_simulated is False
    # real historical example has no fabricated species metadata
    assert snap.pond.species is None
    assert snap.pond.life_stage is None
    assert snap.pond.production_system is None


def test_contract_example_fixture_has_documented_optional_sections() -> None:
    data = _load_fixture(CONTRACT_EXAMPLE)
    # documented unavailable/inactive structures (not null)
    assert data["alert_preview"]["status"] == "not_available"
    assert data["alert_preview"]["overall_preview_state"] == "THRESHOLD_NOT_CONFIGURED"
    assert data["alert_preview"]["summary_only"] is True
    assert data["forecast_preview"]["status"] == "not_available"
    assert data["forecast_preview"]["mode"] == "experimental_forecast"
    assert data["scenario_visual"]["status"] == "inactive"
    assert data["scenario_visual"]["label"] == "SIMULATED"


def test_fixtures_have_no_sensitive_terms() -> None:
    for path in (CONTRACT_EXAMPLE, HISTORICAL_SANITIZED):
        text = path.read_text(encoding="utf-8").lower()
        for term in SENSITIVE_TERMS:
            assert term not in text, f"{path.name} leaked sensitive term: {term}"


def test_fixtures_reject_when_tampered_invalid_enum() -> None:
    data = _load_fixture(CONTRACT_EXAMPLE)
    data["readings"]["ph"]["status"] = "tie"
    with pytest.raises(ValidationError):
        PondDisplaySnapshot.model_validate(data)


def test_fixtures_reject_when_tampered_extra_field() -> None:
    data = _load_fixture(CONTRACT_EXAMPLE)
    data["data_context"]["is_live"] = False
    with pytest.raises(ValidationError):
        PondDisplaySnapshot.model_validate(data)


def test_contract_version_and_message_type_exact() -> None:
    snap = _snapshot()
    assert snap.contract_version == "1.0.0"
    assert snap.message_type == "pond_display_snapshot"


def test_required_top_level_fields_present() -> None:
    data = _snapshot().model_dump()
    for field in (
        "contract_version",
        "message_type",
        "message_id",
        "created_at",
        "pond",
        "data_context",
        "readings",
        "weather_context",
    ):
        assert field in data


def test_no_is_live_field_in_data_context() -> None:
    data = _snapshot().model_dump()
    assert "is_live" not in data["data_context"]


def test_created_at_is_iso8601_with_utc_z() -> None:
    snap = _snapshot()
    assert ISO_Z_RE.match(snap.created_at), snap.created_at


def test_data_context_mode_and_flags() -> None:
    dc = _snapshot().data_context
    assert dc.mode == "historical_replay"
    assert dc.is_confirmed is False
    assert dc.is_simulated is False


def test_data_context_has_required_fields() -> None:
    dc = _snapshot().data_context
    assert dc.source_type == "approved_historical_dataset"
    assert dc.source_label
    assert dc.source_reference == "pinned-approved-historical-source"
    assert dc.timezone_status == "unverified"
    assert dc.replay_clock != "IST"
    assert dc.recorded_at == dc.replay_clock
    if dc.replay_clock is not None:
        assert ORIGINAL_TS_RE.match(dc.replay_clock), dc.replay_clock


def test_pond_identity_fields() -> None:
    pond = _snapshot().pond
    assert pond.pond_id == VALID_POND
    assert pond.display_name is not None
    assert pond.species is None
    assert pond.life_stage is None
    assert pond.production_system is None


def test_reading_ids_and_units() -> None:
    readings = _snapshot().readings
    assert readings.dissolved_oxygen_mg_l.unit == "mg/L"
    assert readings.ph.unit == "pH"
    assert readings.temperature_c.unit == "°C"


def test_reading_structure_has_contract_fields() -> None:
    data = _snapshot().model_dump()
    for key in ("dissolved_oxygen_mg_l", "ph", "temperature_c"):
        reading = data["readings"][key]
        assert set(reading.keys()) == {
            "value",
            "unit",
            "status",
            "observed_at",
            "depth_m",
            "qc_status",
        }
        assert "parameter_id" not in reading
        assert "depth" not in reading
        assert "location" not in reading


def test_observed_at_is_original_timestamp_format() -> None:
    snap = _snapshot()
    for reading in (
        snap.readings.dissolved_oxygen_mg_l,
        snap.readings.ph,
        snap.readings.temperature_c,
    ):
        if reading.observed_at is not None:
            assert ORIGINAL_TS_RE.match(reading.observed_at), reading.observed_at


def test_no_flag_recorded_not_pass() -> None:
    snap = _snapshot()
    for reading in (
        snap.readings.dissolved_oxygen_mg_l,
        snap.readings.ph,
        snap.readings.temperature_c,
    ):
        assert reading.qc_status != "PASS"
        assert reading.qc_status == "NO_FLAG_RECORDED"
        assert reading.status != "available"
        assert reading.value is None


def test_missing_and_unreliable_distinct_in_model() -> None:
    missing = Reading(
        value=None, unit="mg/L", status="missing", observed_at=None, qc_status="MISSING"
    )
    unreliable = Reading(
        value=None,
        unit="mg/L",
        status="unreliable",
        observed_at="2026-01-01 00:00:00",
        qc_status="FAIL",
    )
    assert missing.status == "missing"
    assert unreliable.status == "unreliable"
    assert missing.status != unreliable.status


def test_invalid_reading_status_rejected() -> None:
    for bad in ("tie", "ok", "usable", "unusable", "no_reading", ""):
        with pytest.raises(ValidationError):
            Reading(value=None, unit="mg/L", status=bad, observed_at=None, qc_status="MISSING")  # type: ignore[arg-type]


def test_weather_context_structure_and_values() -> None:
    wc = _snapshot().weather_context
    data = wc.model_dump()
    assert set(data.keys()) == {
        "status",
        "mode",
        "provider",
        "location_label",
        "observed_at",
        "forecast_for",
        "air_temperature_c",
        "rainfall_mm",
        "condition_text",
        "is_separate_from_pond_readings",
    }
    assert wc.status == "not_requested"
    assert wc.mode == "not_available"
    assert wc.is_separate_from_pond_readings is True
    assert wc.air_temperature_c is None
    assert wc.rainfall_mm is None
    assert wc.condition_text is None


def test_no_fabricated_weather_values() -> None:
    wc = _snapshot().weather_context
    for k, v in wc.model_dump().items():
        if k in ("is_separate_from_pond_readings", "status", "mode"):
            continue
        assert v is None, f"weather field {k} should be None"


def test_optional_sections_use_documented_unavailable_structures() -> None:
    snap = _snapshot()
    assert snap.alert_preview is not None
    assert snap.alert_preview.status == "not_available"
    assert snap.alert_preview.overall_preview_state == "THRESHOLD_NOT_CONFIGURED"
    assert snap.alert_preview.summary_only is True
    assert snap.alert_preview.is_confirmed is False
    assert snap.alert_preview.data_mode == "historical_replay"
    assert snap.forecast_preview is not None
    assert snap.forecast_preview.status == "not_available"
    assert snap.forecast_preview.mode == "experimental_forecast"
    assert snap.forecast_preview.is_confirmed is False
    assert snap.scenario_visual is not None
    assert snap.scenario_visual.status == "inactive"
    assert snap.scenario_visual.label == "SIMULATED"
    assert snap.scenario_visual.is_simulated is True
    assert snap.scenario_visual.not_a_measurement is True


def test_no_sensitive_terms_in_serialized_json() -> None:
    text = json.dumps(_snapshot().model_dump(), ensure_ascii=False).lower()
    for term in SENSITIVE_TERMS:
        assert term not in text, f"sensitive term leaked: {term}"


def test_source_reference_is_safe() -> None:
    snap = _snapshot()
    ref = snap.data_context.source_reference
    assert "4cfa138e" not in ref.lower()
    assert "sha" not in ref.lower()
    assert "/" not in ref and "\\" not in ref
    assert ref == "pinned-approved-historical-source"


def test_replay_clock_is_timestamp_not_timezone_label() -> None:
    dc = _snapshot().data_context
    assert dc.replay_clock != "IST"
    assert dc.replay_clock != "UTC"
    assert ORIGINAL_TS_RE.match(dc.replay_clock or "")


def test_invalid_pond_id_rejected() -> None:
    with pytest.raises(HTTPException) as exc:
        build_pond_display_snapshot("")
    assert exc.value.status_code == 422
    with pytest.raises(HTTPException) as exc:
        build_pond_display_snapshot("   ")
    assert exc.value.status_code == 422


def test_unknown_pond_id_rejected() -> None:
    with pytest.raises(HTTPException) as exc:
        build_pond_display_snapshot("nonexistent_pond_xyz")
    assert exc.value.status_code == 404


def test_invalid_contract_version_rejected() -> None:
    data = _load_fixture(CONTRACT_EXAMPLE)
    data["contract_version"] = "2.0.0"
    with pytest.raises(ValidationError):
        PondDisplaySnapshot.model_validate(data)


def test_invalid_message_type_rejected() -> None:
    data = _load_fixture(CONTRACT_EXAMPLE)
    data["message_type"] = "wrong_type"
    with pytest.raises(ValidationError):
        PondDisplaySnapshot.model_validate(data)


def test_invalid_mode_rejected() -> None:
    data = _load_fixture(CONTRACT_EXAMPLE)
    data["data_context"]["mode"] = "live"
    with pytest.raises(ValidationError):
        PondDisplaySnapshot.model_validate(data)


def test_extra_top_level_field_rejected() -> None:
    data = _load_fixture(CONTRACT_EXAMPLE)
    data["unexpected"] = "boom"
    with pytest.raises(ValidationError):
        PondDisplaySnapshot.model_validate(data)


def test_extra_reading_field_rejected() -> None:
    data = _load_fixture(CONTRACT_EXAMPLE)
    data["readings"]["ph"]["parameter_id"] = "ph"
    with pytest.raises(ValidationError):
        PondDisplaySnapshot.model_validate(data)


def test_serialized_output_validates_as_contract() -> None:
    snap = _snapshot()
    payload = json.loads(snap.model_dump_json())
    validated = PondDisplaySnapshot.model_validate(payload)
    assert validated.contract_version == "1.0.0"


def test_api_endpoint_returns_200_and_valid_envelope() -> None:
    resp = client.get(f"/api/v1/snapshot/pond-display/{VALID_POND}")
    assert resp.status_code == 200
    data = resp.json()
    assert data["contract_version"] == "1.0.0"
    assert data["message_type"] == "pond_display_snapshot"
    assert data["pond"]["pond_id"] == VALID_POND
    assert "is_live" not in data["data_context"]
    # optional sections present with documented unavailable/inactive structures
    assert data["alert_preview"]["status"] == "not_available"
    assert data["forecast_preview"]["status"] == "not_available"
    assert data["scenario_visual"]["status"] == "inactive"
    PondDisplaySnapshot.model_validate(data)


def test_api_endpoint_invalid_pond_returns_404() -> None:
    resp = client.get("/api/v1/snapshot/pond-display/nonexistent_pond")
    assert resp.status_code == 404


def test_api_endpoint_empty_pond_returns_422() -> None:
    resp = client.get("/api/v1/snapshot/pond-display/%20")
    assert resp.status_code in (404, 422)
