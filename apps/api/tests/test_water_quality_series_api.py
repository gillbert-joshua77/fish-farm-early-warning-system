"""Focused Task 8 tests for the read-only historical water-quality series route."""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import app.api.v1.water_quality as water_quality_routes
from app.alerts import HistoricalVerificationError
from app.alerts.completeness import CanonicalRecordSnapshot
from app.main import app

POND = "a8_fixture_pond"
ROUTE = "/api/v1/water-quality/historical-series"


def _snapshot(
    *,
    timestamp: str = "2026-01-12 00:00:00",
    do: object = "6.0",
    ph: object = "7.5",
    temp: object = "25.0",
    dt_status: str = "PASS",
    do_status: str = "PASS",
    ph_status: str = "PASS",
    dt_raw: str = "",
    do_raw: str = "",
    ph_raw: str = "",
    pond_id: str = POND,
) -> CanonicalRecordSnapshot:
    return CanonicalRecordSnapshot(
        source_pond_id=pond_id,
        source_timestamp_text=timestamp,
        dissolved_oxygen_mg_l=None if do is None else str(do),
        ph=None if ph is None else str(ph),
        temperature_c=None if temp is None else str(temp),
        qc_flag_datetime_raw=dt_raw,
        qc_flag_do_raw=do_raw,
        qc_flag_ph_raw=ph_raw,
        qc_datetime_status=dt_status,
        qc_do_status=do_status,
        qc_ph_status=ph_status,
        data_mode="historical_replay",
    )


def _bundle(records: list[CanonicalRecordSnapshot]) -> SimpleNamespace:
    return SimpleNamespace(
        records=tuple(records),
        proof=SimpleNamespace(pond_csv_count=17),
    )


def _use(monkeypatch: pytest.MonkeyPatch, bundle: object) -> None:
    monkeypatch.setattr(
        water_quality_routes,
        "get_verified_historical_pond_series",
        lambda _root, _pond: bundle,
    )


def _get(client: TestClient, query: str = f"?pond_id={POND}"):
    return client.get(ROUTE + query)


def _latest(payload: dict, parameter: str) -> dict:
    matches = [item for item in payload["latest"] if item["parameter"] == parameter]
    assert len(matches) == 1
    return matches[0]


def test_valid_pond_returns_historical_records_in_source_order(monkeypatch) -> None:
    records = [
        _snapshot(timestamp="2026-01-12 00:15:00", do="6.1", ph="7.6", temp="25.1"),
        _snapshot(timestamp="2026-01-12 00:00:00", do="6.0", ph="7.5", temp="25.0"),
        _snapshot(timestamp="2026-01-12 00:30:00", do="6.2", ph="7.7", temp="25.2"),
    ]
    _use(monkeypatch, _bundle(records))

    with TestClient(app) as client:
        response = _get(client)

    assert response.status_code == 200
    payload = response.json()
    assert payload["pond_id"] == POND
    assert payload["data_mode"] == "historical_replay"
    assert payload["is_live"] is False
    assert payload["record_count"] == 3
    assert payload["available_pond_count"] == 17
    assert [item["timestamp"] for item in payload["records"]] == [
        "2026-01-12 00:15:00",
        "2026-01-12 00:00:00",
        "2026-01-12 00:30:00",
    ]
    assert payload["timestamp_clock"] == {"label": "IST", "timezone_status": "unverified"}
    assert payload["source"]["dataset"] == "FWI Continuous Water Quality Campaign"
    assert "Fish Welfare Initiative" in payload["source"]["attribution"]
    assert "No formal licence" in payload["source"]["licence_note"]


def test_latest_uses_newest_timestamp_and_pass_only_per_parameter(monkeypatch) -> None:
    records = [
        # Older row is all PASS but must never be used as fallback.
        _snapshot(timestamp="2026-01-12 00:00:00", do="6.0", ph="7.5", temp="25.0"),
        _snapshot(
            timestamp="2026-01-12 00:15:00",
            do="6.1",
            ph="7.6",
            temp="25.1",
            dt_status="NO_FLAG_RECORDED",
            do_status="PASS",
            ph_status="WARNING",
        ),
    ]
    _use(monkeypatch, _bundle(records))

    with TestClient(app) as client:
        payload = _get(client).json()

    assert [item["parameter"] for item in payload["latest"]] == [
        "dissolved_oxygen_mg_l",
        "ph",
        "temperature_c",
    ]

    do = _latest(payload, "dissolved_oxygen_mg_l")
    assert do["status"] == "usable"
    assert do["value"] == 6.1
    # PASS measurement plus NO_FLAG_RECORDED timestamp aggregates to PASS.
    assert do["qc_status"] == "PASS"
    assert do["timestamp"] == "2026-01-12 00:15:00"

    ph = _latest(payload, "ph")
    assert ph["status"] == "unusable"
    assert ph["value"] is None
    assert ph["qc_status"] == "WARNING"
    assert "requires PASS" in ph["qc_reason"]

    temp = _latest(payload, "temperature_c")
    assert temp["status"] == "unusable"
    assert temp["value"] is None
    assert temp["qc_status"] == "NO_FLAG_RECORDED"
    assert "Only timestamp QC applies" in temp["qc_reason"]


def test_no_fallback_when_newest_value_is_missing_or_malformed(monkeypatch) -> None:
    records = [
        _snapshot(timestamp="2026-01-12 00:00:00", do="6.0", ph="7.5", temp="25.0"),
        _snapshot(timestamp="2026-01-12 00:15:00", do=None, ph="", temp="abc"),
    ]
    _use(monkeypatch, _bundle(records))

    with TestClient(app) as client:
        payload = _get(client).json()

    for parameter, expected_fragment in (
        ("dissolved_oxygen_mg_l", "no recorded"),
        ("ph", "no recorded"),
        ("temperature_c", "cannot be parsed"),
    ):
        item = _latest(payload, parameter)
        assert item["status"] == "unusable"
        assert item["value"] is None
        assert item["timestamp"] == "2026-01-12 00:15:00"
        assert expected_fragment in item["qc_reason"]


def test_latest_timestamp_ties_are_surfaced_without_selection(monkeypatch) -> None:
    records = [
        _snapshot(timestamp="2026-01-12 00:00:00", do="5.0"),
        _snapshot(timestamp="2026-01-12 00:15:00", do="6.0"),
        _snapshot(timestamp="2026-01-12 00:15:00", do="6.4"),
    ]
    _use(monkeypatch, _bundle(records))

    with TestClient(app) as client:
        payload = _get(client).json()

    do = _latest(payload, "dissolved_oxygen_mg_l")
    assert do["status"] == "tie"
    assert do["value"] is None
    assert do["qc_status"] is None
    assert do["timestamp"] == "2026-01-12 00:15:00"
    assert [item["value"] for item in do["tied_values"]] == [6.0, 6.4]
    assert "No value is selected" in do["qc_reason"]


def test_temperature_uses_only_timestamp_qc(monkeypatch) -> None:
    records = [
        _snapshot(
            timestamp="2026-01-12 00:00:00",
            temp="25.5",
            do_status="FAIL",
            ph_status="FAIL",
            dt_status="PASS",
        )
    ]
    _use(monkeypatch, _bundle(records))

    with TestClient(app) as client:
        payload = _get(client).json()

    temp = _latest(payload, "temperature_c")
    assert temp["status"] == "usable"
    assert temp["value"] == 25.5
    assert temp["qc_status"] == "PASS"
    assert "no dedicated probe QC field" in temp["qc_reason"]

    # The record keeps the original measurement QC labels untouched.
    record = payload["records"][0]
    assert record["qc_do_status"] == "FAIL"
    assert record["qc_ph_status"] == "FAIL"
    assert record["qc_datetime_status"] == "PASS"


def test_all_records_and_qc_reasons_are_retained(monkeypatch) -> None:
    records = [
        _snapshot(timestamp="2026-01-12 00:00:00", dt_raw="time_gap_>20min"),
        _snapshot(
            timestamp="2026-01-12 00:15:00",
            do_raw="DO_<0.1",
            ph_raw="pH_out_of_range; pH_jump_>1",
            dt_status="NO_FLAG_RECORDED",
            do_status="WARNING",
            ph_status="WARNING",
        ),
    ]
    _use(monkeypatch, _bundle(records))

    with TestClient(app) as client:
        payload = _get(client).json()

    assert len(payload["records"]) == 2
    assert payload["records"][0]["qc_datetime_raw"] == "time_gap_>20min"
    assert payload["records"][1]["qc_do_raw"] == "DO_<0.1"
    assert payload["records"][1]["qc_ph_raw"] == "pH_out_of_range; pH_jump_>1"
    assert payload["records"][1]["qc_do_status"] == "WARNING"
    assert payload["records"][1]["qc_ph_status"] == "WARNING"


def test_unknown_pond_returns_404(monkeypatch) -> None:
    _use(monkeypatch, None)

    with TestClient(app) as client:
        response = _get(client)

    assert response.status_code == 404
    assert response.json()["detail"] == "Pond not found."


def test_verification_failure_returns_503(monkeypatch) -> None:
    def _raise(_root: object, _pond: object) -> None:
        raise HistoricalVerificationError("evidence changed")

    monkeypatch.setattr(
        water_quality_routes, "get_verified_historical_pond_series", _raise
    )

    with TestClient(app) as client:
        response = _get(client)

    assert response.status_code == 503
    assert response.json()["detail"] == (
        "Historical evidence is unavailable or could not be verified."
    )


@pytest.mark.parametrize(
    "query",
    [
        "",
        "?pond_id=",
        "?pond_id=   ",
        f"?pond_id={POND}&pond_id=other",
        f"?pond_id={POND}&parameter=ph",
        f"?pond_id={POND}&data_mode=real_sensor",
    ],
)
def test_invalid_query_returns_422(monkeypatch, query: str) -> None:
    _use(monkeypatch, _bundle([_snapshot()]))

    with TestClient(app) as client:
        response = _get(client, query)

    assert response.status_code == 422


def test_response_exposes_no_proof_hashes_paths_or_tracebacks(monkeypatch) -> None:
    _use(monkeypatch, _bundle([_snapshot()]))

    with TestClient(app) as client:
        payload = _get(client).json()

    assert set(payload) == {
        "pond_id",
        "data_mode",
        "is_live",
        "source",
        "timestamp_clock",
        "available_pond_count",
        "record_count",
        "latest",
        "records",
    }
    dumped = json.dumps(payload).lower()
    for leaked in (
        "signature",
        "sha256",
        "hash",
        "proof",
        "traceback",
        "data/raw",
        "archive",
        ".zip",
        "c:\\\\",
    ):
        assert leaked not in dumped
