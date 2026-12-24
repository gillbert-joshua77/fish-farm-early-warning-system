"""Focused A4.3 route tests using disposable pinned-evidence fixtures."""

from __future__ import annotations

import csv
import hashlib
import inspect
import io
import json
import tempfile
import zipfile
from contextlib import contextmanager
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

import app.alerts.completeness as completeness_module
import app.api.v1.alerts as alerts_routes
from app.alerts import (
    ALERT_STATES,
    THRESHOLD_NOT_CONFIGURED,
    UNRELIABLE_DATA,
    HistoricalVerificationError,
    get_verified_historical_pond_series,
    proof_matches_canonical_snapshots,
)
from app.alerts.completeness import (
    APPROVED_ARCHIVE_RELATIVE_PATH,
    APPROVED_INVENTORY_RELATIVE_PATH,
    APPROVED_MANIFEST_RELATIVE_PATH,
    EXPECTED_CSV_HEADER,
)
from app.main import app
from app.schemas.alerts import HistoricalPreviewResponse

POND = "a3_fixture_pond"
PARAMETER = "ph"
OTHER_POND = "a3_missing_pond"


def _record(
    *,
    pond_id: str = POND,
    timestamp: str = "2026-01-12 00:00:00",
    do: object = "6.0",
    ph: object = "7.5",
    temp: object = "25.0",
    dt_status: object = "NO_FLAG_RECORDED",
    do_status: object = "NO_FLAG_RECORDED",
    ph_status: object = "NO_FLAG_RECORDED",
    dt_raw: object = "",
    do_raw: object = "",
    ph_raw: object = "",
    data_mode: str = "historical_replay",
) -> dict[str, object]:
    return {
        "source_pond_id": pond_id,
        "source_timestamp_text": timestamp,
        "dissolved_oxygen_mg_l": do,
        "ph": ph,
        "temperature_c": temp,
        "qc_flag_datetime_raw": dt_raw,
        "qc_flag_do_raw": do_raw,
        "qc_flag_ph_raw": ph_raw,
        "qc_datetime_status": dt_status,
        "qc_do_status": do_status,
        "qc_ph_status": ph_status,
        "data_mode": data_mode,
    }


def _csv_bytes(rows: list[list[str]]) -> bytes:
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(EXPECTED_CSV_HEADER)
    writer.writerows(rows)
    return output.getvalue().encode("utf-8")


def _row(record: dict[str, object]) -> list[str]:
    return [
        "" if record.get("source_timestamp_text") is None else str(record["source_timestamp_text"]),
        "" if record.get("dissolved_oxygen_mg_l") is None else str(record["dissolved_oxygen_mg_l"]),
        "" if record.get("ph") is None else str(record["ph"]),
        "" if record.get("temperature_c") is None else str(record["temperature_c"]),
        "" if record.get("qc_flag_datetime_raw") is None else str(record["qc_flag_datetime_raw"]),
        "" if record.get("qc_flag_do_raw") is None else str(record["qc_flag_do_raw"]),
        "" if record.get("qc_flag_ph_raw") is None else str(record["qc_flag_ph_raw"]),
    ]


def _write_fixture(base: Path, records: list[dict[str, object]]) -> Path:
    base.mkdir(parents=True, exist_ok=True)
    by_pond: dict[str, list[dict[str, object]]] = {}
    for record in records:
        pond = str(record["source_pond_id"])
        by_pond.setdefault(pond, []).append(record)
    filler = 0
    while len(by_pond) < 17:
        fake = f"a3_fill_{filler:02d}"
        filler += 1
        by_pond.setdefault(fake, [])

    files: dict[str, bytes] = {}
    for pond, pond_records in sorted(by_pond.items()):
        rows = [_row(record) for record in pond_records]
        if not rows:
            rows = [["2026-01-01 00:00:00", "6.0", "7.5", "25.0", "", "", ""]]
        files[f"csv/{pond}.csv"] = _csv_bytes(rows)
    for name in (
        "csv/Continuous_Monitor_vs_ProDSS_Comparison.csv",
        "csv/Key_Events.csv",
        "csv/ProDSS_and_Photometer.csv",
        "csv/ProDSS_vs_Continuous_Monitors_Comparison.csv",
        "csv/QC_Flags.csv",
    ):
        files[name] = b"column\nvalue\n"
    for index in range(3):
        files[f"workbook_{index}.xlsx"] = f"xlsx-{index}".encode()
    files["README.md"] = b"# A4.3 fixture\n"
    files[".gitignore"] = b"data/raw/\n"

    inventory_rows: list[list[str]] = []
    for rel, data in sorted(files.items()):
        if rel == ".gitignore":
            category, data_rows = "gitignore", ""
        elif rel.endswith(".xlsx"):
            category, data_rows = "excel", ""
        elif rel == "README.md":
            category, data_rows = "readme", ""
        elif rel.startswith("csv/"):
            pond_name = rel[4:-4]
            is_pond = pond_name in by_pond
            category = "pond_timeseries" if is_pond else "metadata_or_reference"
            data_rows = str(len(data.splitlines()) - 1) if is_pond else "1"
        else:
            category, data_rows = "metadata_or_reference", ""
        digest = hashlib.sha256(data).hexdigest().upper()
        inventory_rows.append([rel, category, str(len(data)), digest, "", "", data_rows])

    inventory_path = base / APPROVED_INVENTORY_RELATIVE_PATH
    inventory_path.parent.mkdir(parents=True, exist_ok=True)
    with inventory_path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(
            [
                "relative_path",
                "category",
                "bytes",
                "sha256",
                "last_write_time_utc",
                "csv_header",
                "data_rows",
            ]
        )
        writer.writerows(inventory_rows)

    prefix = APPROVED_ARCHIVE_RELATIVE_PATH.stem + "/"
    archive_path = base / APPROVED_ARCHIVE_RELATIVE_PATH
    archive_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED) as archive_zip:
        for rel, data in sorted(files.items()):
            archive_zip.writestr(prefix + rel, data)
    archive_bytes = archive_path.read_bytes()

    manifest_path = base / APPROVED_MANIFEST_RELATIVE_PATH
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(
        "# FWI Dataset Acquisition Manifest\n\n"
        "## 1. Continuous Water Quality Campaign\n\n"
        "| Field | Value |\n| --- | --- |\n"
        f"| Archive size | {len(archive_bytes):,} bytes |\n"
        f"| Archive SHA-256 | `{hashlib.sha256(archive_bytes).hexdigest().upper()}` |\n\n"
        "## 2. FWI Farm Data — India (ARA)\n",
        encoding="utf-8",
    )
    return base


@contextmanager
def _pins(root: Path):
    archive = (root / APPROVED_ARCHIVE_RELATIVE_PATH).read_bytes()
    manifest = (root / APPROVED_MANIFEST_RELATIVE_PATH).read_bytes()
    inventory = (root / APPROVED_INVENTORY_RELATIVE_PATH).read_bytes()
    with patch.multiple(
        completeness_module,
        EXPECTED_ARCHIVE_SIZE_BYTES=len(archive),
        EXPECTED_ARCHIVE_SHA256=hashlib.sha256(archive).hexdigest().upper(),
        EXPECTED_MANIFEST_SHA256=hashlib.sha256(manifest).hexdigest().upper(),
        EXPECTED_INVENTORY_SHA256=hashlib.sha256(inventory).hexdigest().upper(),
    ):
        yield


@contextmanager
def _bundle(records: list[dict[str, object]], pond: str = POND):
    with tempfile.TemporaryDirectory() as temp_dir:
        root = _write_fixture(Path(temp_dir), records)
        with _pins(root):
            result = get_verified_historical_pond_series(root, pond)
            assert result is not None
            yield result


def _get(client: TestClient, query: str):
    return client.get("/api/v1/alerts/historical-preview" + query)


# 1, 5, 8 — valid summary-only response with boundary-enforced identity.
def test_valid_request_returns_summary_only(monkeypatch) -> None:  # noqa: ANN001
    records = [
        _record(timestamp="2026-01-12 00:00:00"),
        _record(timestamp="2026-01-12 00:15:00"),
    ]
    with _bundle(records) as bundle:
        monkeypatch.setattr(
            alerts_routes,
            "get_verified_historical_pond_series",
            lambda _root, _pond: bundle,
        )
        with TestClient(app) as client:
            response = _get(client, f"?pond_id={POND}&parameter={PARAMETER}")

    assert response.status_code == 200
    payload = response.json()
    assert payload["pond_id"] == POND
    assert payload["parameter"] == PARAMETER
    assert payload["data_mode"] == "historical_replay"
    assert payload["is_confirmed"] is False
    assert payload["total_records_analysed"] == 2
    assert set(payload["state_counts"]) == set(ALERT_STATES)
    assert payload["overall_preview_state"] == THRESHOLD_NOT_CONFIGURED
    assert "Historical preview only" in payload["warning"]
    assert set(payload) == {
        "pond_id",
        "parameter",
        "data_mode",
        "is_confirmed",
        "total_records_analysed",
        "state_counts",
        "overall_preview_state",
        "qc_data_quality",
        "thresholds_status",
        "warning",
    }
    dumped = json.dumps(payload).lower()
    for leaked in ("signature", "sha256", "hash", "proof", "traceback", "fishfarm", "secret"):
        assert leaked not in dumped


# 2 — only pond_id and parameter are accepted as client inputs.
def test_client_cannot_supply_trusted_inputs(monkeypatch) -> None:  # noqa: ANN001
    with _bundle([_record()]) as bundle:
        monkeypatch.setattr(
            alerts_routes,
            "get_verified_historical_pond_series",
            lambda _root, _pond: bundle,
        )
        with TestClient(app) as client:
            for extra in (
                "data_mode=real_sensor",
                "is_confirmed=true",
                "qc_status=PASS",
                "evidence_type=measured",
                "completeness_proof=forged",
                "records=fabricated",
                "signature=forged",
                "hash=forged",
                "archive_path=secret.zip",
                "threshold=1",
                "timestamp_range=today",
            ):
                response = _get(
                    client,
                    f"?pond_id={POND}&parameter={PARAMETER}&{extra}",
                )
                assert response.status_code == 422
                assert "Unsupported query parameter" in response.json()["detail"]


def test_unsupported_parameter_is_422() -> None:
    with TestClient(app) as client:
        response = _get(client, f"?pond_id={POND}&parameter=not_a_parameter")
    assert response.status_code == 422
    assert response.json()["detail"] == "Unsupported parameter."


@pytest.mark.parametrize(
    "query",
    [
        f"?pond_id={POND}&pond_id={OTHER_POND}&parameter={PARAMETER}",
        f"?pond_id={POND}&parameter={PARAMETER}&parameter=dissolved_oxygen_mg_l",
    ],
)
def test_duplicate_query_parameters_are_422(query: str) -> None:
    with TestClient(app) as client:
        response = _get(client, query)
    assert response.status_code == 422
    assert response.json()["detail"] == "Unsupported query parameter."


# 3, 4 — same-pass accessor binding with exactly one archive read.
def test_accessor_returns_same_pass_snapshots_and_proof() -> None:
    with tempfile.TemporaryDirectory() as temp_dir:
        root = _write_fixture(Path(temp_dir), [_record(), _record(timestamp="2026-01-12 00:15:00")])
        with _pins(root), patch.object(
            completeness_module,
            "_read_archive_pond_series",
            wraps=completeness_module._read_archive_pond_series,
        ) as reader:
            bundle = get_verified_historical_pond_series(root, POND)
            assert reader.call_count == 1
            assert bundle is not None
            assert bundle.proof is bundle.verification.proof
            assert all(
                isinstance(item, completeness_module.CanonicalRecordSnapshot)
                for item in bundle.records
            )
            assert proof_matches_canonical_snapshots(bundle.proof, POND, bundle.records)
            assert get_verified_historical_pond_series(root, OTHER_POND) is None
        with pytest.raises(AttributeError):
            bundle.records[0].ph = "9.9"  # type: ignore[misc]


# H-01 — real route-to-accessor integration with proof-backed evidence.
def test_route_integration_uses_real_accessor_and_repo_root(monkeypatch) -> None:  # noqa: ANN001
    expected_root = Path(__file__).resolve().parents[3]
    assert expected_root == alerts_routes.REPO_ROOT
    assert (
        alerts_routes.get_verified_historical_pond_series
        is get_verified_historical_pond_series
    )

    records = [
        _record(timestamp="2026-01-12 00:00:00"),
        _record(
            timestamp="2026-01-12 00:15:00",
            ph_status="WARNING",
            ph_raw="pH_jump_>1",
        ),
    ]
    with tempfile.TemporaryDirectory() as temp_dir:
        root = _write_fixture(Path(temp_dir), records)
        monkeypatch.setattr(alerts_routes, "REPO_ROOT", root)
        with _pins(root), TestClient(app) as client:
            response = _get(client, f"?pond_id={POND}&parameter={PARAMETER}")

        assert response.status_code == 200
        payload = response.json()
        assert payload["total_records_analysed"] == 2
        assert set(payload["state_counts"]) == set(ALERT_STATES)
        assert payload["state_counts"][UNRELIABLE_DATA] >= 1
        assert payload["overall_preview_state"] == UNRELIABLE_DATA
        assert payload["data_mode"] == "historical_replay"
        assert payload["is_confirmed"] is False

        # A wrong evidence pin must make the real accessor fail verification.
        with patch.object(
            completeness_module, "EXPECTED_ARCHIVE_SHA256", "0" * 64
        ), TestClient(app) as client:
            bad_response = _get(client, f"?pond_id={POND}&parameter={PARAMETER}")
        assert bad_response.status_code == 503
        assert "unavailable" in bad_response.json()["detail"]


def test_route_does_not_call_private_archive_reader(monkeypatch) -> None:  # noqa: ANN001
    with _bundle([_record()]) as bundle:
        monkeypatch.setattr(
            alerts_routes,
            "get_verified_historical_pond_series",
            lambda _root, _pond: bundle,
        )
        with patch.object(
            completeness_module,
            "_read_archive_pond_series",
            side_effect=AssertionError("private archive reader must not be called"),
        ), TestClient(app) as client:
            response = _get(client, f"?pond_id={POND}&parameter={PARAMETER}")
    assert response.status_code == 200
    source = inspect.getsource(alerts_routes)
    assert "_read_archive_pond_series" not in source
    assert "zipfile" not in source
    assert "csv." not in source
    assert "app.db" not in source


# 5 — response boundary hard-enforces historical_replay and false confirmation.
def test_response_model_rejects_live_or_confirmed_overrides() -> None:
    with pytest.raises(ValidationError):
        HistoricalPreviewResponse(
            pond_id=POND,
            parameter=PARAMETER,
            data_mode="real_sensor",  # type: ignore[arg-type]
            is_confirmed=True,  # type: ignore[arg-type]
            total_records_analysed=1,
            state_counts={},
            overall_preview_state=THRESHOLD_NOT_CONFIGURED,
            qc_data_quality={
                "qc_status_counts": {},
                "no_flag_recorded_count": 0,
                "warning_count": 0,
                "fail_count": 0,
                "pass_count": 0,
                "missing_status_count": 0,
                "qc_caution_records": 0,
                "data_quality_notes": [],
            },
        )


def test_response_model_rejects_unknown_state_identifiers() -> None:
    with pytest.raises(ValidationError):
        HistoricalPreviewResponse(
            pond_id=POND,
            parameter=PARAMETER,
            total_records_analysed=1,
            state_counts={"NOT_A_STATE": 1},
            overall_preview_state="NOT_A_STATE",  # type: ignore[arg-type]
            qc_data_quality={
                "qc_status_counts": {},
                "no_flag_recorded_count": 0,
                "warning_count": 0,
                "fail_count": 0,
                "pass_count": 0,
                "missing_status_count": 0,
                "qc_caution_records": 0,
                "data_quality_notes": [],
            },
        )


# 6 — NO_FLAG_RECORDED and WARNING cautions are preserved, never PASS.
def test_no_flag_and_warning_cautions_are_preserved(monkeypatch) -> None:  # noqa: ANN001
    records = [
        _record(timestamp="2026-01-12 00:00:00"),
        _record(
            timestamp="2026-01-12 00:15:00",
            ph_status="WARNING",
            ph_raw="pH_jump_>1",
        ),
    ]
    with _bundle(records) as bundle:
        monkeypatch.setattr(
            alerts_routes,
            "get_verified_historical_pond_series",
            lambda _root, _pond: bundle,
        )
        with TestClient(app) as client:
            response = _get(client, f"?pond_id={POND}&parameter=ph")

    assert response.status_code == 200
    qc = response.json()["qc_data_quality"]
    assert qc["qc_status_counts"]["NO_FLAG_RECORDED"] > 0
    assert qc["qc_status_counts"]["WARNING"] > 0
    assert qc["no_flag_recorded_count"] > 0
    assert qc["warning_count"] > 0
    assert qc["pass_count"] == 0
    assert qc["qc_caution_records"] >= 1
    assert any("no QC flag" in note for note in qc["data_quality_notes"])
    assert response.json()["state_counts"][UNRELIABLE_DATA] >= 1
    assert response.json()["overall_preview_state"] == UNRELIABLE_DATA


# 7 — no invented thresholds; THRESHOLD_NOT_CONFIGURED is represented.
def test_no_thresholds_are_invented(monkeypatch) -> None:  # noqa: ANN001
    with _bundle([_record()]) as bundle:
        monkeypatch.setattr(
            alerts_routes,
            "get_verified_historical_pond_series",
            lambda _root, _pond: bundle,
        )
        with TestClient(app) as client:
            response = _get(client, f"?pond_id={POND}&parameter=temperature_c")
    payload = response.json()
    assert response.status_code == 200
    assert payload["thresholds_status"] == THRESHOLD_NOT_CONFIGURED
    assert payload["state_counts"][THRESHOLD_NOT_CONFIGURED] == 1
    assert payload["state_counts"]["NORMAL"] == 0
    assert payload["state_counts"]["WARNING"] == 0
    assert payload["state_counts"]["CRITICAL"] == 0


# 9 — safe handling of unknown pond, missing evidence, failed verification and errors.
def test_unknown_pond_returns_404(monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(
        alerts_routes,
        "get_verified_historical_pond_series",
        lambda _root, _pond: None,
    )
    with TestClient(app) as client:
        response = _get(client, f"?pond_id={OTHER_POND}&parameter={PARAMETER}")
    assert response.status_code == 404
    assert response.json()["detail"] == "Pond not found."


@pytest.mark.parametrize(
    "raised",
    [
        HistoricalVerificationError("archive path leaked: C:\\secret\\archive.zip"),
        RuntimeError("internal secret stack detail"),
    ],
)
def test_verification_and_unexpected_failures_are_generic(monkeypatch, raised) -> None:  # noqa: ANN001
    def _fail(_root, _pond):  # noqa: ANN001
        raise raised

    monkeypatch.setattr(
        alerts_routes,
        "get_verified_historical_pond_series",
        _fail,
    )
    with TestClient(app) as client:
        response = _get(client, f"?pond_id={POND}&parameter={PARAMETER}")
    assert response.status_code == 503
    assert "unavailable or could not be verified" in response.json()["detail"]
    dumped = json.dumps(response.json()).lower()
    for leaked in ("secret", "traceback", "archive.zip", "c:\\"):
        assert leaked not in dumped


def test_unreliable_data_returns_safe_summary(monkeypatch) -> None:  # noqa: ANN001
    records = [
        _record(do_status="FAIL", do_raw="DO_jump_>2", timestamp="2026-01-12 00:00:00")
    ]
    with _bundle(records) as bundle:
        monkeypatch.setattr(
            alerts_routes,
            "get_verified_historical_pond_series",
            lambda _root, _pond: bundle,
        )
        with TestClient(app) as client:
            response = _get(client, f"?pond_id={POND}&parameter=dissolved_oxygen_mg_l")
    assert response.status_code == 200
    payload = response.json()
    assert payload["state_counts"][UNRELIABLE_DATA] == 1
    assert payload["overall_preview_state"] == UNRELIABLE_DATA
    assert payload["is_confirmed"] is False


# 10 — no persistence imports or write paths in the route module.
def test_route_module_has_no_persistence_behaviour() -> None:
    source = inspect.getsource(alerts_routes)
    forbidden = (
        "commit(",
        "insert",
        "update(",
        "delete(",
        "open(",
        "write_text",
        "mkdir",
        "cache",
    )
    for token in forbidden:
        assert token not in source
    assert "EMPTY_THRESHOLD_CONFIG" in source
    assert "combine_alerts" in source
    assert "evaluate_measured_records" in source


def test_accessor_preserves_existing_verification_behaviour() -> None:
    """The additive seam must not alter the accepted A4.2 proof identity."""
    with tempfile.TemporaryDirectory() as temp_dir:
        root = _write_fixture(Path(temp_dir), [_record()])
        with _pins(root):
            verification = completeness_module.verify_historical_completeness(root)
            bundle = get_verified_historical_pond_series(root, POND)
            assert bundle is not None
            assert completeness_module.is_valid_completeness_proof(bundle.proof) is True
            assert completeness_module.is_valid_completeness_proof(
                replace(bundle.proof, signature="0" * 64)
            ) is False
        assert bundle.proof == verification.proof
        assert bundle.verification == verification
