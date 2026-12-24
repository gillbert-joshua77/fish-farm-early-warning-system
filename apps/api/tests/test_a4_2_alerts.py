"""Focused A4.2 alert and trusted completeness tests (disposable fixtures)."""

from __future__ import annotations

import copy
import csv
import hashlib
import importlib
import inspect
import io
import json
import tempfile
import zipfile
from collections.abc import Mapping
from contextlib import contextmanager
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

import pytest

import app.alerts.completeness as completeness_module
import app.alerts.evaluator as evaluator_module
from app.alerts import (
    ALERT_STATE_LABELS,
    ALERT_STATES,
    CRITICAL,
    DATA_MODE_LABELS,
    DATA_MODES,
    EVIDENCE_LABELS,
    EVIDENCE_TYPES,
    FWI_REFERENCE_RANGES,
    MISSING_DATA,
    NORMAL,
    THRESHOLD_NOT_CONFIGURED,
    UNRELIABLE_DATA,
    WARNING,
    AlertResult,
    CompletenessProof,
    HistoricalVerificationError,
    ParameterThresholds,
    ThresholdConfigError,
    classify_threshold,
    combine_alerts,
    duplicate_timestamp_keys,
    evaluate_data_quality,
    evaluate_forecast_alert,
    evaluate_measured_alert,
    evaluate_simulation_alert,
    is_valid_completeness_proof,
    load_threshold_config,
    validate_threshold_config,
)
from app.alerts import evaluate_measured_records as _evaluate_measured_records_real
from app.alerts import verify_historical_completeness as _verify_historical_completeness_real
from app.alerts import verify_pinned_archive as _verify_pinned_archive_real
from app.alerts.completeness import (
    APPROVED_ARCHIVE_RELATIVE_PATH,
    APPROVED_INVENTORY_RELATIVE_PATH,
    APPROVED_MANIFEST_RELATIVE_PATH,
    EXPECTED_ARCHIVE_SHA256,
    EXPECTED_CSV_HEADER,
    EXPECTED_INVENTORY_SHA256,
    EXPECTED_MANIFEST_SHA256,
    canonical_records_sha256,
    proof_matches_canonical_snapshots,
    proof_matches_historical_series,
    snapshot_records,
)
from app.alerts.models import (
    MODE_EXPERIMENTAL_FORECAST,
    MODE_SCENARIO_SIMULATION,
    MODE_UNKNOWN,
)


def _record(
    *,
    pond_id: str = "ara2_a",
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


def _config() -> object:
    return validate_threshold_config(
        {
            "version": "test-1",
            "parameters": {
                "dissolved_oxygen_mg_l": {
                    "source": "test source",
                    "approval_reference": "test approval",
                    "bands": {
                        "warning_low": 3.0,
                        "critical_low": 2.0,
                        "warning_high": 9.0,
                        "critical_high": 10.0,
                    },
                },
                "ph": {
                    "source": "test source",
                    "approval_reference": "test approval",
                    "bands": {"warning_low": 6.5, "warning_high": 8.5},
                },
            },
        }
    )


def _csv_cell(value: object) -> str:
    return "" if value is None else str(value)


def _csv_bytes(rows: list[list[str]]) -> bytes:
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(EXPECTED_CSV_HEADER)
    writer.writerows(rows)
    return output.getvalue().encode("utf-8")


def _row_from_record(record: dict[str, object]) -> list[str]:
    return [
        _csv_cell(record.get("source_timestamp_text")),
        _csv_cell(record.get("dissolved_oxygen_mg_l")),
        _csv_cell(record.get("ph")),
        _csv_cell(record.get("temperature_c")),
        _csv_cell(record.get("qc_flag_datetime_raw")),
        _csv_cell(record.get("qc_flag_do_raw")),
        _csv_cell(record.get("qc_flag_ph_raw")),
    ]


def _write_historical_fixture(
    base: Path,
    records: list[dict[str, object]],
    *,
    wrong_manifest_sha: bool = False,
    corrupt_member: str | None = None,
    omit_member: str | None = None,
    extra_member: bool = False,
    wrong_inventory_sha: tuple[str, str] | None = None,
    wrong_inventory_rows: tuple[str, str] | None = None,
    duplicate_member: bool = False,
    unsafe_member_name: str | None = None,
    duplicate_inventory_path: bool = False,
    malformed_inventory_sha: bool = False,
    malformed_inventory_row: bool = False,
    corrupt_zip: bool = False,
    marker: str = "",
    duplicate_directory: bool = False,
) -> dict[str, object]:
    archive_dir = base / APPROVED_ARCHIVE_RELATIVE_PATH.parent
    raw_dir = base / APPROVED_MANIFEST_RELATIVE_PATH.parent
    inventory_dir = base / APPROVED_INVENTORY_RELATIVE_PATH.parent
    for directory in (archive_dir, raw_dir, inventory_dir):
        directory.mkdir(parents=True, exist_ok=True)

    by_pond: dict[str, list[dict[str, object]]] = {}
    for record in records:
        pond_id = record.get("source_pond_id")
        if not isinstance(pond_id, str) or not pond_id.strip():
            pond_id = "ara2_unknown"
        by_pond.setdefault(pond_id, []).append(record)
    filler = 0
    while len(by_pond) < 17:
        fake_id = f"ara2_fill_{filler:02d}"
        filler += 1
        by_pond.setdefault(fake_id, [])

    files: dict[str, bytes] = {}
    pond_row_counts: dict[str, int] = {}
    for pond_id, pond_records in sorted(by_pond.items()):
        rows = [_row_from_record(record) for record in pond_records]
        if not rows:
            rows = [["2026-01-01 00:00:00", "6.0", "7.5", "25.0", "", "", ""]]
        rel = f"csv/{pond_id}.csv"
        files[rel] = _csv_bytes(rows)
        pond_row_counts[rel] = len(rows)

    for rel in (
        "csv/Continuous_Monitor_vs_ProDSS_Comparison.csv",
        "csv/Key_Events.csv",
        "csv/ProDSS_and_Photometer.csv",
        "csv/ProDSS_vs_Continuous_Monitors_Comparison.csv",
        "csv/QC_Flags.csv",
    ):
        files[rel] = b"column\nvalue\n"
    for index in range(3):
        files[f"workbook_{index}.xlsx"] = f"xlsx-{index}".encode()
    files["README.md"] = f"# Test fixture{marker}\n".encode()
    files[".gitignore"] = b"data/raw/\n"

    inventory_rows: list[list[str]] = []
    for rel in sorted(files):
        data = files[rel]
        if rel == ".gitignore":
            category, data_rows = "gitignore", ""
        elif rel.endswith(".xlsx"):
            category, data_rows = "excel", ""
        elif rel == "README.md":
            category, data_rows = "readme", ""
        elif rel in pond_row_counts:
            category, data_rows = "pond_timeseries", str(pond_row_counts[rel])
        else:
            category, data_rows = "metadata_or_reference", "1" if rel.startswith("csv/") else ""
        digest = hashlib.sha256(data).hexdigest().upper()
        if wrong_inventory_sha is not None and rel == wrong_inventory_sha[0]:
            digest = wrong_inventory_sha[1]
        if wrong_inventory_rows is not None and rel == wrong_inventory_rows[0]:
            data_rows = wrong_inventory_rows[1]
        inventory_rows.append([rel, category, str(len(data)), digest, "", "", data_rows])
    if duplicate_inventory_path:
        inventory_rows.append(list(inventory_rows[0]))
    if malformed_inventory_sha:
        inventory_rows[0][3] = "NOT-A-SHA"
    if malformed_inventory_row:
        inventory_rows[0][2] = "not-an-int"

    inventory_path = base / APPROVED_INVENTORY_RELATIVE_PATH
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

    archive_members = dict(files)
    if corrupt_member is not None and corrupt_member in archive_members:
        original = archive_members[corrupt_member]
        archive_members[corrupt_member] = (
            bytes([original[0] ^ 0x01]) + original[1:] if original else b"x"
        )
    if omit_member is not None:
        archive_members.pop(omit_member, None)
    if extra_member:
        archive_members["csv/extra_unexpected.csv"] = b"a\n1\n"

    archive_path = base / APPROVED_ARCHIVE_RELATIVE_PATH
    prefix = APPROVED_ARCHIVE_RELATIVE_PATH.stem + "/"
    zip_items = [(prefix + rel, archive_members[rel]) for rel in sorted(archive_members)]
    if duplicate_member:
        zip_items.append(zip_items[0])
    if duplicate_directory:
        zip_items.append((prefix + "csv/", b""))
        zip_items.append((prefix + "csv/", b""))
    if unsafe_member_name is not None:
        zip_items.append((prefix + unsafe_member_name, b"unsafe"))
    with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED) as archive_zip:
        for name, data in zip_items:
            archive_zip.writestr(name, data)
    if corrupt_zip:
        archive_path.write_bytes(b"not a zip file")

    archive_bytes = archive_path.read_bytes()
    archive_sha = hashlib.sha256(archive_bytes).hexdigest().upper()
    manifest_pin = "0" * 64 if wrong_manifest_sha else archive_sha
    manifest_path = base / APPROVED_MANIFEST_RELATIVE_PATH
    manifest_path.write_text(
        "# FWI Dataset Acquisition Manifest\n\n"
        "## 1. Continuous Water Quality Campaign\n\n"
        "| Field | Value |\n| --- | --- |\n"
        f"| Archive size | {len(archive_bytes):,} bytes |\n"
        f"| Archive SHA-256 | `{manifest_pin}` |\n\n"
        "## 2. FWI Farm Data — India (ARA)\n",
        encoding="utf-8",
    )
    return {
        "repo_root": base,
        "archive_path": archive_path,
        "manifest_path": manifest_path,
        "inventory_csv": inventory_path,
        "archive_sha256": archive_sha,
        "archive_size_bytes": len(archive_bytes),
    }


@contextmanager
def _fixture_pins(repo_root: Path):
    archive_bytes = (repo_root / APPROVED_ARCHIVE_RELATIVE_PATH).read_bytes()
    manifest_bytes = (repo_root / APPROVED_MANIFEST_RELATIVE_PATH).read_bytes()
    inventory_bytes = (repo_root / APPROVED_INVENTORY_RELATIVE_PATH).read_bytes()
    with patch.multiple(
        completeness_module,
        EXPECTED_ARCHIVE_SIZE_BYTES=len(archive_bytes),
        EXPECTED_ARCHIVE_SHA256=hashlib.sha256(archive_bytes).hexdigest().upper(),
        EXPECTED_MANIFEST_SHA256=hashlib.sha256(manifest_bytes).hexdigest().upper(),
        EXPECTED_INVENTORY_SHA256=hashlib.sha256(inventory_bytes).hexdigest().upper(),
    ):
        yield


def _fixture_root(manifest_path: object) -> Path:
    return Path(str(manifest_path)).parents[2]


def verify_pinned_archive(archive_path, manifest_path, inventory_csv):
    _ = archive_path, inventory_csv
    root = _fixture_root(manifest_path)
    with _fixture_pins(root):
        return _verify_pinned_archive_real(root)


def verify_historical_completeness(archive_path, manifest_path, inventory_csv):
    _ = archive_path, inventory_csv
    root = _fixture_root(manifest_path)
    with _fixture_pins(root):
        return _verify_historical_completeness_real(root)


@contextmanager
def _fixture_verified(fixture: dict[str, object]):
    root = fixture["repo_root"]
    assert isinstance(root, Path)
    with _fixture_pins(root):
        yield _verify_historical_completeness_real(root)


def evaluate_measured_records(
    records: list[dict[str, object]],
    parameter: str,
    thresholds: object = None,
    **kwargs: object,
) -> tuple[object, ...]:
    with tempfile.TemporaryDirectory() as temp_dir:
        fixture = _write_historical_fixture(Path(temp_dir), records)
        with _fixture_verified(fixture) as verification:
            return _evaluate_measured_records_real(
                records,
                parameter,
                thresholds,  # type: ignore[arg-type]
                completeness_proof=verification.proof,
                **kwargs,  # type: ignore[arg-type]
            )


def _base_proof() -> CompletenessProof:
    return CompletenessProof(
        evidence_domain="historical_archive",
        archive_sha256="0" * 64,
        manifest_sha256="0" * 64,
        inventory_sha256="0" * 64,
        canonical_record_set_sha256="0" * 64,
        record_count=1,
        pond_csv_count=1,
        pond_ids=("ara2_a",),
        per_pond_record_counts=(("ara2_a", 1),),
        per_pond_series_sha256=(("ara2_a", "0" * 64),),
        has_independent_external_pin=False,
        limitations=(),
    )


class _DriftingMapping(Mapping[str, object]):
    """A record that answers the first read of each field differently."""

    def __init__(
        self,
        base: Mapping[str, object],
        field: str,
        first: object,
        later: object,
    ) -> None:
        self._base = dict(base)
        self._field = field
        self._first = first
        self._later = later
        self.reads: dict[str, int] = {}

    def __getitem__(self, key: str) -> object:
        self.reads[key] = self.reads.get(key, 0) + 1
        if key == self._field:
            return self._first if self.reads[key] == 1 else self._later
        return self._base[key]

    def __iter__(self):
        return iter(self._base)

    def __len__(self) -> int:
        return len(self._base)


class _ChangingValue:
    """A mutable measurement value whose text changes after the first read."""

    def __init__(self, first: str, later: str) -> None:
        self._values = (first, later)
        self.reads = 0

    def __str__(self) -> str:
        self.reads += 1
        return self._values[0] if self.reads == 1 else self._values[-1]


class _RaisingMapping(Mapping[str, object]):
    """A record whose first read of each field works and whose second read raises."""

    def __init__(self, base: Mapping[str, object]) -> None:
        self._base = dict(base)
        self.reads: dict[str, int] = {}

    def __getitem__(self, key: str) -> object:
        self.reads[key] = self.reads.get(key, 0) + 1
        if self.reads[key] > 1:
            raise RuntimeError(f"second read of {key}")
        return self._base[key]

    def __iter__(self):
        return iter(self._base)

    def __len__(self) -> int:
        return len(self._base)


def _structurally_valid_unsigned_proof() -> CompletenessProof:
    """Fabricate a proof with correct pinned identities but no valid signature."""
    return CompletenessProof(
        evidence_domain="historical_archive",
        archive_sha256=EXPECTED_ARCHIVE_SHA256,
        manifest_sha256=EXPECTED_MANIFEST_SHA256,
        inventory_sha256=EXPECTED_INVENTORY_SHA256,
        canonical_record_set_sha256="A" * 64,
        record_count=1,
        pond_csv_count=1,
        pond_ids=("ara2_a",),
        per_pond_record_counts=(("ara2_a", 1),),
        per_pond_series_sha256=(("ara2_a", "B" * 64),),
        has_independent_external_pin=False,
        limitations=("fabricated",),
        signature="C" * 64,
    )


# --- Core alert states and fail-safe behaviour -----------------------------


def test_basic_measured_states_via_batch() -> None:
    records = [
        _record(do="6.0", timestamp="2026-01-12 00:00:00"),
        _record(do="3.0", timestamp="2026-01-12 00:15:00"),
        _record(do="10.5", timestamp="2026-01-12 00:30:00"),
        _record(do=None, timestamp="2026-01-12 00:45:00"),
    ]
    results = evaluate_measured_records(records, "dissolved_oxygen_mg_l", _config())
    assert [result.state for result in results] == [
        NORMAL,
        WARNING,
        CRITICAL,
        MISSING_DATA,
    ]
    assert all(result.is_confirmed is False for result in results)


def test_single_record_is_always_unreliable() -> None:
    result = evaluate_measured_alert(_record(do="6.0"), "dissolved_oxygen_mg_l", _config())
    assert result.state == UNRELIABLE_DATA
    assert result.is_confirmed is False


def test_real_sensor_single_record_stays_unreliable() -> None:
    result = evaluate_measured_alert(
        _record(do="6.0", data_mode="real_sensor"),
        "dissolved_oxygen_mg_l",
        _config(),
        data_mode="real_sensor",
    )
    assert result.state == UNRELIABLE_DATA
    assert result.data_mode == "real_sensor"


def test_invalid_modes_return_unreliable_not_exceptions() -> None:
    parameter = "dissolved_oxygen_mg_l"
    for bad_mode in ("", "mystery"):
        assert (
            evaluate_measured_alert(_record(data_mode=bad_mode), parameter, _config()).state
            == UNRELIABLE_DATA
        )
        assert (
            evaluate_measured_alert(
                _record(), parameter, _config(), data_mode=bad_mode
            ).state
            == UNRELIABLE_DATA
        )
    missing = _record()
    missing.pop("data_mode")
    result = evaluate_measured_alert(missing, parameter, _config())
    assert result.state == UNRELIABLE_DATA
    assert result.data_mode == MODE_UNKNOWN
    assert evaluate_measured_alert(None, parameter, _config()).state == UNRELIABLE_DATA


def test_quality_precedence_and_invalid_values() -> None:
    result = evaluate_measured_records(
        [_record(do="not-a-number", timestamp="bad-time")],
        "dissolved_oxygen_mg_l",
        _config(),
    )[0]
    assert result.state == UNRELIABLE_DATA
    record = _record(do=None, timestamp="2026-01-12 00:00:00")
    dq = evaluate_data_quality(
        record, "dissolved_oxygen_mg_l", {("ara2_a", "2026-01-12 00:00:00")}
    )
    assert dq.state == UNRELIABLE_DATA
    assert "duplicate_timestamp" in dq.reasons
    assert "missing_measurement" in dq.reasons
    for bad in (float("nan"), float("inf"), "not-a-number", True):
        with pytest.raises(ValueError):
            evaluate_forecast_alert(bad, "dissolved_oxygen_mg_l", _config())
        with pytest.raises(ValueError):
            evaluate_simulation_alert(bad, "dissolved_oxygen_mg_l", _config())
        with pytest.raises(ValueError):
            classify_threshold(bad, _config().for_parameter("dissolved_oxygen_mg_l"))


def test_duplicate_timestamps_are_preserved_and_unreliable() -> None:
    records = [
        _record(do="6.0", timestamp="2026-01-12 00:00:00"),
        _record(do="7.0", timestamp="2026-01-12 00:00:00"),
        _record(do="6.0", timestamp="2026-01-12 00:15:00"),
    ]
    original = copy.deepcopy(records)
    assert duplicate_timestamp_keys(records) == {("ara2_a", "2026-01-12 00:00:00")}
    results = evaluate_measured_records(records, "dissolved_oxygen_mg_l", _config())
    assert [r.state for r in results] == [UNRELIABLE_DATA, UNRELIABLE_DATA, NORMAL]
    assert all(r.is_confirmed is False for r in results)
    assert records == original


def test_missing_or_mixed_pond_identity_is_unreliable() -> None:
    parameter = "dissolved_oxygen_mg_l"
    for pond_id in (None, "", "   "):
        assert (
            evaluate_measured_alert(_record(pond_id=pond_id), parameter, _config()).state
            == UNRELIABLE_DATA
        )
    no_pond = _record()
    no_pond.pop("source_pond_id")
    dq = evaluate_data_quality(no_pond, parameter)
    assert "missing_pond_id" in dq.reasons
    mixed = [
        _record(pond_id="ara2_a", timestamp="2026-01-12 00:00:00"),
        _record(pond_id="ara2_b", timestamp="2026-01-12 00:15:00"),
    ]
    with tempfile.TemporaryDirectory() as temp_dir:
        fixture = _write_historical_fixture(Path(temp_dir), mixed)
        with _fixture_verified(fixture) as verification:
            results = _evaluate_measured_records_real(
                mixed,
                parameter,
                _config(),
                completeness_proof=verification.proof,
            )
    assert all(r.state == UNRELIABLE_DATA for r in results)
    assert all(r.is_confirmed is False for r in results)


def test_no_flag_caution_and_warning_qc() -> None:
    result = evaluate_measured_records(
        [_record(do="6.0")], "dissolved_oxygen_mg_l", _config()
    )[0]
    assert result.state == NORMAL
    assert result.qc_caution is True
    assert result.is_confirmed is False
    warning = evaluate_measured_records(
        [
            _record(
                do="6.0",
                do_status="WARNING",
                do_raw="DO_jump_>2",
            )
        ],
        "dissolved_oxygen_mg_l",
        _config(),
    )[0]
    assert warning.state == UNRELIABLE_DATA
    temp = evaluate_measured_records(
        [_record(temp="25.0")], "temperature_c", _config()
    )[0]
    assert temp.state == THRESHOLD_NOT_CONFIGURED
    temp_warning = evaluate_measured_records(
        [
            _record(
                temp="25.0",
                dt_status="WARNING",
                dt_raw="time_gap_>20min",
            )
        ],
        "temperature_c",
        _config(),
    )[0]
    assert temp_warning.state == UNRELIABLE_DATA


def test_threshold_validation_and_forecast_simulation_rules() -> None:
    with pytest.raises(ThresholdConfigError):
        validate_threshold_config(
            {
                "version": "v1",
                "parameters": {
                    "dissolved_oxygen_mg_l": {
                        "source": "s",
                        "approval_reference": "a",
                        "bands": {"critical_low": 8.0, "warning_high": 5.0},
                    }
                },
            }
        )
    config = _config()
    forecast = evaluate_forecast_alert(
        10.5, "dissolved_oxygen_mg_l", config, method="simple_trend"
    )
    assert forecast.state == WARNING
    assert forecast.experimental is True
    assert forecast.is_confirmed is False
    simulation = evaluate_simulation_alert(10.5, "dissolved_oxygen_mg_l", config)
    assert simulation.evidence_type == "simulated"
    assert simulation.is_confirmed is False


# --- Trusted evidence and archive verification -----------------------------


def test_archive_verification_records_all_members(tmp_path) -> None:
    fixture = _write_historical_fixture(tmp_path, [_record()])
    result = verify_pinned_archive(
        fixture["archive_path"], fixture["manifest_path"], fixture["inventory_csv"]
    )
    assert result.archive_size_match is True
    assert result.archive_sha256_match is True
    assert result.member_count == 27
    assert result.csv_member_count == 22
    assert result.pond_csv_member_count == 17
    assert all(member.size_match and member.sha256_match for member in result.members)


def test_unapproved_fake_evidence_root_is_rejected(tmp_path) -> None:
    fixture = _write_historical_fixture(tmp_path, [_record()])
    root = fixture["repo_root"]
    assert isinstance(root, Path)
    with pytest.raises(HistoricalVerificationError):
        _verify_pinned_archive_real(root)
    with pytest.raises(HistoricalVerificationError):
        _verify_historical_completeness_real(root)


def test_archive_verification_rejects_pin_and_member_mismatches(tmp_path) -> None:
    cases = [
        ({"wrong_manifest_sha": True}, "approved FINORA pin"),
        ({"corrupt_member": "csv/ara2_a.csv"}, "member mismatch"),
        ({"omit_member": "csv/Key_Events.csv"}, "member set mismatch"),
        ({"extra_member": True}, "member set mismatch"),
        ({"wrong_inventory_sha": ("csv/ara2_a.csv", "A" * 64)}, "member mismatch"),
    ]
    for index, (options, message) in enumerate(cases):
        base = tmp_path / f"case_{index}"
        fixture = _write_historical_fixture(base, [_record()], **options)
        with pytest.raises(HistoricalVerificationError, match=message):
            verify_pinned_archive(
                fixture["archive_path"], fixture["manifest_path"], fixture["inventory_csv"]
            )


def test_archive_rejects_duplicate_and_unsafe_members(tmp_path) -> None:
    duplicate = _write_historical_fixture(
        tmp_path / "dup", [_record()], duplicate_member=True
    )
    with pytest.raises(HistoricalVerificationError, match="duplicate member"):
        verify_pinned_archive(
            duplicate["archive_path"],
            duplicate["manifest_path"],
            duplicate["inventory_csv"],
        )
    unsafe = _write_historical_fixture(
        tmp_path / "unsafe", [_record()], unsafe_member_name="../evil.txt"
    )
    with pytest.raises(HistoricalVerificationError, match="Invalid archive member"):
        verify_pinned_archive(
            unsafe["archive_path"], unsafe["manifest_path"], unsafe["inventory_csv"]
        )


def test_inventory_and_zip_safety_failures(tmp_path) -> None:
    cases = [
        ({"duplicate_inventory_path": True}, "duplicate paths"),
        ({"malformed_inventory_sha": True}, "invalid SHA-256"),
        ({"malformed_inventory_row": True}, "non-integer size or row count"),
        ({"wrong_inventory_rows": ("csv/ara2_a.csv", "99")}, "row count mismatch"),
        ({"corrupt_zip": True}, "not a readable ZIP"),
    ]
    for index, (options, message) in enumerate(cases):
        base = tmp_path / f"inventory_case_{index}"
        fixture = _write_historical_fixture(base, [_record()], **options)
        with pytest.raises(HistoricalVerificationError, match=message):
            verify_historical_completeness(
                fixture["archive_path"], fixture["manifest_path"], fixture["inventory_csv"]
            )


def test_duplicate_timestamps_and_hash_repeatability(tmp_path) -> None:
    records = [
        _record(do="6.0", timestamp="2026-01-12 00:00:00"),
        _record(do="7.0", timestamp="2026-01-12 00:00:00"),
    ]
    fixture = _write_historical_fixture(tmp_path, records)
    first = verify_historical_completeness(
        fixture["archive_path"], fixture["manifest_path"], fixture["inventory_csv"]
    )
    second = verify_historical_completeness(
        fixture["archive_path"], fixture["manifest_path"], fixture["inventory_csv"]
    )
    assert first.canonical_record_set_sha256 == second.canonical_record_set_sha256
    assert first.proof.has_independent_external_pin is False
    assert dict(first.per_pond_record_counts)["ara2_a"] == 2
    assert first.duplicate_timestamp_keys == 1
    assert first.canonical_record_set_sha256 != first.archive.actual_archive_sha256


def test_incomplete_fabricated_and_tampered_proofs_are_unreliable(tmp_path) -> None:
    records = [
        _record(do="6.0", timestamp="2026-01-12 00:00:00"),
        _record(do="7.0", timestamp="2026-01-12 00:15:00"),
    ]
    without_proof = _evaluate_measured_records_real(
        records, "dissolved_oxygen_mg_l", _config()
    )
    assert all(r.state == UNRELIABLE_DATA for r in without_proof)
    assert all(r.is_confirmed is False for r in without_proof)
    fixture = _write_historical_fixture(tmp_path, records)
    with _fixture_verified(fixture) as verification:
        short = _evaluate_measured_records_real(
            records[:1],
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=verification.proof,
        )
        assert all(r.state == UNRELIABLE_DATA for r in short)
        tampered = replace(verification.proof, canonical_record_set_sha256="F" * 64)
        assert is_valid_completeness_proof(tampered) is False
        tampered_results = _evaluate_measured_records_real(
            records,
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=tampered,
        )
        assert all(r.state == UNRELIABLE_DATA for r in tampered_results)
    fabricated = _base_proof()
    assert is_valid_completeness_proof(fabricated) is False
    forged = _evaluate_measured_records_real(
        records,
        "dissolved_oxygen_mg_l",
        _config(),
        completeness_proof=fabricated,
    )
    assert all(r.state == UNRELIABLE_DATA for r in forged)


def test_historical_proof_does_not_confirm_real_sensor_or_simulation(tmp_path) -> None:
    records = [_record(data_mode="real_sensor")]
    fixture = _write_historical_fixture(tmp_path, records)
    with _fixture_verified(fixture) as verification:
        results = _evaluate_measured_records_real(
            records,
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=verification.proof,
        )
    assert results[0].state == UNRELIABLE_DATA
    for mode in (MODE_SCENARIO_SIMULATION, MODE_EXPERIMENTAL_FORECAST):
        with tempfile.TemporaryDirectory() as temp_dir:
            fixture = _write_historical_fixture(Path(temp_dir), [_record()])
            with _fixture_verified(fixture) as verification:
                result = _evaluate_measured_records_real(
                    [_record(data_mode=mode)],
                    "dissolved_oxygen_mg_l",
                    _config(),
                    completeness_proof=verification.proof,
                )
        assert result[0].state == UNRELIABLE_DATA
        assert result[0].is_confirmed is False


# --- Adversarial proof and evaluator regression tests ----------------------


def test_no_direct_measured_alert_bypass_helper_exists() -> None:
    assert not hasattr(evaluator_module, "_evaluate_measured_alert_impl")
    assert all(
        r.state == UNRELIABLE_DATA and r.is_confirmed is False
        for r in _evaluate_measured_records_real(
            [_record()], "dissolved_oxygen_mg_l", _config()
        )
    )


def test_modified_qc_statuses_with_unchanged_proof_fail(tmp_path) -> None:
    base = _record()
    fixture = _write_historical_fixture(tmp_path, [base])
    with _fixture_verified(fixture) as verification:
        assert proof_matches_historical_series(
            verification.proof, "ara2_a", [base]
        )
        for field in ("qc_datetime_status", "qc_do_status", "qc_ph_status"):
            changed = copy.deepcopy(base)
            changed[field] = "PASS"
            assert proof_matches_historical_series(
                verification.proof, "ara2_a", [changed]
            ) is False
            results = _evaluate_measured_records_real(
                [changed],
                "dissolved_oxygen_mg_l",
                _config(),
                completeness_proof=verification.proof,
            )
            assert results[0].state == UNRELIABLE_DATA
            assert results[0].is_confirmed is False


def test_every_evaluator_critical_field_is_bound(tmp_path) -> None:
    base = _record()
    fixture = _write_historical_fixture(tmp_path, [base])
    mutations = {
        "source_pond_id": "ara2_b",
        "source_timestamp_text": "2026-01-12 00:15:00",
        "dissolved_oxygen_mg_l": "7.0",
        "ph": "7.6",
        "temperature_c": "26.0",
        "qc_flag_datetime_raw": "time_gap_>20min",
        "qc_flag_do_raw": "DO_jump_>2",
        "qc_flag_ph_raw": "pH_jump_>1",
        "qc_datetime_status": "WARNING",
        "qc_do_status": "WARNING",
        "qc_ph_status": "WARNING",
        "data_mode": "real_sensor",
        "pond_id": "ara2_a",
        "timestamp": "2026-01-12 00:00:00",
    }
    with _fixture_verified(fixture) as verification:
        assert proof_matches_historical_series(verification.proof, "ara2_a", [base])
        for field, value in mutations.items():
            changed = copy.deepcopy(base)
            changed[field] = value
            assert proof_matches_historical_series(
                verification.proof, "ara2_a", [changed]
            ) is False, field


def test_cross_pond_and_cross_dataset_proof_reuse_fail(tmp_path) -> None:
    records_a = [_record(do="6.0", timestamp="2026-01-12 00:00:00")]
    fixture_a = _write_historical_fixture(tmp_path / "a", records_a)
    fixture_b = _write_historical_fixture(
        tmp_path / "b", [_record(do="7.0", timestamp="2026-01-12 00:00:00")]
    )
    with _fixture_verified(fixture_a) as verification:
        other_pond = _evaluate_measured_records_real(
            [_record(pond_id="ara2_b")],
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=verification.proof,
        )
        assert other_pond[0].state == UNRELIABLE_DATA
        other_values = _evaluate_measured_records_real(
            [_record(do="7.0")],
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=verification.proof,
        )
        assert other_values[0].state == UNRELIABLE_DATA
    with _fixture_verified(fixture_b) as verification_b:
        reuse = _evaluate_measured_records_real(
            records_a,
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=verification_b.proof,
        )
        assert reuse[0].state == UNRELIABLE_DATA


def test_modified_extra_missing_and_reordered_records_fail(tmp_path) -> None:
    records = [
        _record(do="6.0", timestamp="2026-01-12 00:00:00"),
        _record(do="7.0", timestamp="2026-01-12 00:15:00"),
    ]
    fixture = _write_historical_fixture(tmp_path, records)
    changed = copy.deepcopy(records)
    changed[0]["dissolved_oxygen_mg_l"] = "8.0"
    with _fixture_verified(fixture) as verification:
        for candidate in (
            changed,
            records + [_record(do="6.0", timestamp="2026-01-12 00:30:00")],
            records[:1],
            list(reversed(records)),
        ):
            results = _evaluate_measured_records_real(
                candidate,
                "dissolved_oxygen_mg_l",
                _config(),
                completeness_proof=verification.proof,
            )
            assert all(r.state == UNRELIABLE_DATA for r in results)
            assert all(r.is_confirmed is False for r in results)


def test_malformed_proof_and_record_objects_return_unreliable(tmp_path) -> None:
    for bad in (None, "proof", 123, object()):
        assert is_valid_completeness_proof(bad) is False
        results = _evaluate_measured_records_real(
            [_record()],
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=bad,  # type: ignore[arg-type]
        )
        assert results[0].state == UNRELIABLE_DATA
    malformed = CompletenessProof(
        evidence_domain="historical_archive",
        archive_sha256="0" * 64,
        manifest_sha256="0" * 64,
        inventory_sha256="0" * 64,
        canonical_record_set_sha256="0" * 64,
        record_count=1,
        pond_csv_count=1,
        pond_ids="ara2_a",  # type: ignore[arg-type]
        per_pond_record_counts=[["ara2_a", 1]],  # type: ignore[arg-type]
        per_pond_series_sha256="bad",  # type: ignore[arg-type]
        has_independent_external_pin=False,
        limitations=(),
        signature=12345,  # type: ignore[arg-type]
    )
    assert is_valid_completeness_proof(malformed) is False
    malformed_results = _evaluate_measured_records_real(
        [_record()],
        "dissolved_oxygen_mg_l",
        _config(),
        completeness_proof=malformed,
    )
    assert malformed_results[0].state == UNRELIABLE_DATA
    fixture = _write_historical_fixture(tmp_path, [_record()])
    with _fixture_verified(fixture) as verification:
        bad_signature = replace(verification.proof, signature=123)  # type: ignore[arg-type]
        assert is_valid_completeness_proof(bad_signature) is False
        mixed = _evaluate_measured_records_real(
            [_record(), None, object()],  # type: ignore[list-item]
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=verification.proof,
        )
        assert all(r.state == UNRELIABLE_DATA for r in mixed)
        assert all(r.is_confirmed is False for r in mixed)


# --- Final measured-evidence bypass remediation tests ----------------------


def test_evaluate_numeric_state_cannot_produce_measured_evidence() -> None:
    classification = evaluator_module._evaluate_numeric_state(
        value=6.0,
        parameter="dissolved_oxygen_mg_l",
        thresholds=_config(),
    )
    assert not isinstance(classification, AlertResult)
    assert classification.state == NORMAL
    assert not hasattr(classification, "evidence_type")
    assert not hasattr(classification, "is_confirmed")
    with pytest.raises(TypeError):
        evaluator_module._evaluate_numeric_state(
            value=6.0,
            parameter="dissolved_oxygen_mg_l",
            thresholds=_config(),
            evidence_type="measured",
            data_mode="historical_replay",
        )


def test_base_result_cannot_produce_confirmed_measured_evidence() -> None:
    for state in (
        NORMAL,
        WARNING,
        CRITICAL,
        THRESHOLD_NOT_CONFIGURED,
        MISSING_DATA,
        UNRELIABLE_DATA,
    ):
        with pytest.raises(ValueError, match="cannot create measured evidence"):
            evaluator_module._base_result(
                parameter="dissolved_oxygen_mg_l",
                state=state,
                data_mode="historical_replay",
                evidence_type="measured",
                reason_code="within_configured_thresholds",
                action_code="continue_monitoring",
            )
    with pytest.raises(ValueError, match="Unsupported non-measured evidence type"):
        evaluator_module._base_result(
            parameter="dissolved_oxygen_mg_l",
            state=NORMAL,
            data_mode="historical_replay",
            evidence_type="other",
            reason_code="within_configured_thresholds",
            action_code="continue_monitoring",
        )


def test_only_validated_batch_constructs_confirmed_measured_evidence() -> None:
    builders = {
        name
        for name, obj in vars(evaluator_module).items()
        if inspect.isfunction(obj)
        and obj.__module__ == evaluator_module.__name__
        and "AlertResult(" in inspect.getsource(obj)
    }
    assert builders == {
        "_base_result",
        "_unreliable_measured_result",
        "evaluate_measured_records",
    }
    fail_safe = evaluator_module._unreliable_measured_result(
        "dissolved_oxygen_mg_l", "historical_replay"
    )
    assert fail_safe.state == UNRELIABLE_DATA
    assert fail_safe.is_confirmed is False
    assert evaluate_measured_alert(
        _record(), "dissolved_oxygen_mg_l", _config()
    ).is_confirmed is False
    assert (
        evaluate_forecast_alert(
            6.0, "dissolved_oxygen_mg_l", _config()
        ).is_confirmed
        is False
    )
    assert (
        evaluate_simulation_alert(
            6.0, "dissolved_oxygen_mg_l", _config()
        ).is_confirmed
        is False
    )


def test_archive_specific_proof_binding_rejects_identical_records_from_other_archive(
    tmp_path,
) -> None:
    records = [_record(do="6.0", timestamp="2026-01-12 00:00:00")]
    fixture_a = _write_historical_fixture(tmp_path / "a", records, marker=" A")
    fixture_b = _write_historical_fixture(tmp_path / "b", records, marker=" B")
    assert fixture_a["archive_sha256"] != fixture_b["archive_sha256"]
    with _fixture_verified(fixture_a) as verification_a:
        proof_a = verification_a.proof
        assert is_valid_completeness_proof(proof_a) is True
    with _fixture_verified(fixture_b) as verification_b:
        proof_b = verification_b.proof
        assert proof_a.archive_sha256 != proof_b.archive_sha256
        assert (
            verification_a.canonical_record_set_sha256
            == verification_b.canonical_record_set_sha256
        )
        assert (
            verification_a.per_pond_series_sha256
            == verification_b.per_pond_series_sha256
        )
        assert is_valid_completeness_proof(proof_a) is False
        results = _evaluate_measured_records_real(
            records,
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=proof_a,
        )
        assert all(result.state == UNRELIABLE_DATA for result in results)
        assert all(result.is_confirmed is False for result in results)


def test_invalid_complete_records_argument_raises_type_error() -> None:
    for invalid in (
        None,
        "abc",
        b"abc",
        {"source_pond_id": "ara2_a"},
        123,
        object(),
    ):
        with pytest.raises(TypeError, match="records must be a sequence"):
            _evaluate_measured_records_real(
                invalid,  # type: ignore[arg-type]
                "dissolved_oxygen_mg_l",
                _config(),
            )
    assert (
        _evaluate_measured_records_real(
            [], "dissolved_oxygen_mg_l", _config()
        )
        == ()
    )


def test_duplicate_zip_directory_entries_are_rejected(tmp_path) -> None:
    fixture = _write_historical_fixture(
        tmp_path, [_record()], duplicate_directory=True
    )
    with pytest.raises(HistoricalVerificationError, match="duplicate member path"):
        verify_pinned_archive(
            fixture["archive_path"],
            fixture["manifest_path"],
            fixture["inventory_csv"],
        )


# --- Restored earlier A4.2 regression coverage -----------------------------


def test_zero_value_preserved_and_pass_qc_is_eligible() -> None:
    record = _record(
        do="0.0",
        ph="7.5",
        dt_status="PASS",
        do_status="PASS",
        ph_status="PASS",
    )
    do_dq = evaluate_data_quality(record, "dissolved_oxygen_mg_l")
    assert do_dq.state == "OK"
    assert do_dq.usable is True
    assert do_dq.value == 0.0
    assert do_dq.zero_value is True
    assert do_dq.qc_caution is False
    assert do_dq.reasons == ()
    ph_dq = evaluate_data_quality(record, "ph")
    assert ph_dq.state == "OK"
    assert ph_dq.qc_caution is False


def test_missing_measurement_combinations_fail_safe() -> None:
    missing = _record(do="", dt_status="PASS", do_status="PASS")
    assert evaluate_data_quality(missing, "dissolved_oxygen_mg_l").state == MISSING_DATA
    duplicate_key = {("ara2_a", "2026-01-12 00:00:00")}
    assert (
        evaluate_data_quality(
            missing, "dissolved_oxygen_mg_l", duplicate_key
        ).state
        == UNRELIABLE_DATA
    )
    invalid_ts = _record(
        do="", timestamp="bad-time", dt_status="PASS", do_status="PASS"
    )
    assert (
        evaluate_data_quality(invalid_ts, "dissolved_oxygen_mg_l").state
        == UNRELIABLE_DATA
    )
    for status in ("WARNING", "FAIL", "BOGUS"):
        bad_qc = _record(
            do="", dt_status="PASS", do_status=status
        )
        assert (
            evaluate_data_quality(bad_qc, "dissolved_oxygen_mg_l").state
            == UNRELIABLE_DATA
        )


def test_threshold_json_loading_and_direct_construction_validation(tmp_path) -> None:
    payload = {
        "version": "json-1",
        "parameters": {
            "dissolved_oxygen_mg_l": {
                "source": "test source",
                "approval_reference": "test approval",
                "bands": {"warning_low": 3.0, "critical_low": 2.0},
            }
        },
    }
    config_path = tmp_path / "thresholds.json"
    config_path.write_text(json.dumps(payload), encoding="utf-8")
    loaded = load_threshold_config(config_path)
    assert loaded.version == "json-1"
    assert loaded.for_parameter("dissolved_oxygen_mg_l") is not None
    with pytest.raises(ThresholdConfigError):
        load_threshold_config(tmp_path / "missing.json")
    with pytest.raises(ThresholdConfigError):
        ParameterThresholds(
            parameter="dissolved_oxygen_mg_l",
            source="test source",
            approval_reference="test approval",
        )
    with pytest.raises(ThresholdConfigError):
        ParameterThresholds(
            parameter="dissolved_oxygen_mg_l",
            source="test source",
            approval_reference="test approval",
            warning_low=5.0,
            critical_low=6.0,
        )
    with pytest.raises(ThresholdConfigError):
        ParameterThresholds(
            parameter="unknown",
            source="test source",
            approval_reference="test approval",
            warning_low=5.0,
        )


def test_unknown_parameter_is_rejected() -> None:
    with pytest.raises(ValueError, match="Unknown parameter"):
        evaluate_measured_alert(_record(), "unknown", _config())
    with pytest.raises(ValueError, match="Unknown parameter"):
        _evaluate_measured_records_real([], "unknown", _config())
    with pytest.raises(ValueError, match="Unknown parameter"):
        evaluate_forecast_alert(6.0, "unknown", _config())
    with pytest.raises(ValueError, match="Unknown parameter"):
        evaluate_simulation_alert(6.0, "unknown", _config())


def test_fwi_reference_ranges_are_reference_only() -> None:
    assert all(item["reference_only"] is True for item in FWI_REFERENCE_RANGES)
    morning = next(
        item
        for item in FWI_REFERENCE_RANGES
        if item["parameter"] == "dissolved_oxygen_mg_l"
        and item["period"] == "morning"
    )
    assert (morning["required_low"], morning["required_high"]) == (3.0, 5.0)
    assert (morning["ideal_low"], morning["ideal_high"]) == (4.0, 5.0)
    ph_range = next(
        item for item in FWI_REFERENCE_RANGES if item["parameter"] == "ph"
    )
    assert (ph_range["required_low"], ph_range["required_high"]) == (6.5, 8.5)
    assert (ph_range["ideal_low"], ph_range["ideal_high"]) == (7.0, 8.0)
    result = evaluate_forecast_alert(
        4.0, "dissolved_oxygen_mg_l", None, horizon_hours=6
    )
    assert result.state == THRESHOLD_NOT_CONFIGURED
    assert result.reference_info
    assert all(
        item["reference_only"] is True for item in result.reference_info
    )


def test_combine_alerts_precedence_and_unknown_state() -> None:
    config = _config()
    warning_alert = evaluate_forecast_alert(9.5, "dissolved_oxygen_mg_l", config)
    missing_alert = evaluate_forecast_alert(None, "dissolved_oxygen_mg_l", config)
    unreliable_alert = evaluate_measured_alert(
        _record(), "dissolved_oxygen_mg_l", config
    )
    summary = combine_alerts(
        [warning_alert, missing_alert, unreliable_alert], pond_id="ara2_a"
    )
    assert summary.pond_id == "ara2_a"
    assert summary.overall_state == UNRELIABLE_DATA
    assert summary.state_counts[UNRELIABLE_DATA] == 1
    assert summary.confirmed_alerts == ()
    assert combine_alerts([]).overall_state == MISSING_DATA
    bad = replace(warning_alert, state="BOGUS")
    with pytest.raises(ValueError, match="Unknown alert state"):
        combine_alerts([bad])


def test_label_maps_cover_all_models() -> None:
    assert set(DATA_MODE_LABELS) == set(DATA_MODES)
    assert set(EVIDENCE_LABELS) == set(EVIDENCE_TYPES)
    assert set(ALERT_STATE_LABELS) == set(ALERT_STATES)


# --- Final proof-integrity remediation tests (M1: signing, M2: snapshots) --


def test_generic_proof_signing_interfaces_are_removed() -> None:
    """No module helper signs caller-supplied proof contents."""
    assert not hasattr(completeness_module, "_issue_proof")
    assert not hasattr(completeness_module, "_sign_proof")
    # The only signature helper answers a boolean and never returns a signature.
    assert hasattr(completeness_module, "_proof_signature_matches")


def test_fabricated_hashes_and_counts_cannot_be_signed() -> None:
    fabricated = _structurally_valid_unsigned_proof()
    assert is_valid_completeness_proof(fabricated) is False
    matches = completeness_module._proof_signature_matches(fabricated)
    assert matches is False
    assert isinstance(matches, bool)
    starter = _base_proof()
    assert is_valid_completeness_proof(starter) is False


def test_fabricated_proof_is_rejected_by_measured_evaluation() -> None:
    records = [_record(do="5.69")]
    fabricated = _structurally_valid_unsigned_proof()
    results = _evaluate_measured_records_real(
        records,
        "dissolved_oxygen_mg_l",
        _config(),
        completeness_proof=fabricated,
    )
    assert all(result.state == UNRELIABLE_DATA for result in results)
    assert all(result.is_confirmed is False for result in results)
    assert all(result.value is None for result in results)


def test_fabricated_per_pond_records_cannot_borrow_a_real_proof(tmp_path) -> None:
    records = [_record(do="5.69")]
    fixture = _write_historical_fixture(tmp_path, records)
    with _fixture_verified(fixture) as verification:
        # A fabricated signature for the same per-pond digests is still refused.
        fabricated = replace(verification.proof, signature="D" * 64)
        assert is_valid_completeness_proof(fabricated) is False
        drifted = replace(verification.proof, per_pond_series_sha256=(("ara2_a", "E" * 64),))
        assert is_valid_completeness_proof(drifted) is False
        results = _evaluate_measured_records_real(
            records,
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=fabricated,
        )
        assert all(result.state == UNRELIABLE_DATA for result in results)
        assert all(result.is_confirmed is False for result in results)


def test_valid_proof_from_pinned_fixture_still_works(tmp_path) -> None:
    records = [
        _record(do="6.0", timestamp="2026-01-12 00:00:00"),
        _record(do="2.5", timestamp="2026-01-12 00:15:00"),
    ]
    fixture = _write_historical_fixture(tmp_path, records)
    with _fixture_verified(fixture) as verification:
        assert is_valid_completeness_proof(verification.proof) is True
        results = _evaluate_measured_records_real(
            records,
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=verification.proof,
        )
    assert [result.state for result in results] == [NORMAL, WARNING]
    assert [result.value for result in results] == [6.0, 2.5]


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[3]


@pytest.mark.skipif(
    not all(
        path.is_file()
        for path in completeness_module.default_historical_paths(_repo_root()).values()
    ),
    reason="pinned historical archive is not present",
)
def test_valid_proof_from_real_pinned_archive_still_works() -> None:
    root = _repo_root()
    verification = _verify_historical_completeness_real(root)
    assert is_valid_completeness_proof(verification.proof) is True
    assert verification.record_count == 72_750
    assert verification.pond_csv_count == 17
    entries = completeness_module.load_source_inventory(root)
    paths = completeness_module.default_historical_paths(root)
    series = completeness_module._read_archive_pond_series(
        paths["archive_path"], entries
    )
    pond_id = next(iter(verification.pond_ids))
    records = series[pond_id]
    assert canonical_records_sha256(records) == dict(
        verification.proof.per_pond_series_sha256
    )[pond_id]
    results = _evaluate_measured_records_real(
        records,
        "dissolved_oxygen_mg_l",
        _config(),
        completeness_proof=verification.proof,
    )
    assert len(results) == len(records)
    assert any(result.state != UNRELIABLE_DATA for result in results)


def test_stateful_mapping_cannot_change_evaluated_value(tmp_path) -> None:
    base = _record(do="5.69", timestamp="2026-01-12 00:00:00")
    fixture = _write_historical_fixture(tmp_path, [base])
    drifting = _DriftingMapping(base, "dissolved_oxygen_mg_l", "5.69", "0.05")
    with _fixture_verified(fixture) as verification:
        results = _evaluate_measured_records_real(
            [drifting],
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=verification.proof,
        )
    assert drifting.reads["dissolved_oxygen_mg_l"] == 1
    assert results[0].value == 5.69
    assert results[0].state == NORMAL


def test_stateful_qc_status_and_data_mode_are_read_once(tmp_path) -> None:
    base = _record(
        do="5.69",
        timestamp="2026-01-12 00:00:00",
        do_status="NO_FLAG_RECORDED",
        data_mode="historical_replay",
    )
    fixture = _write_historical_fixture(tmp_path, [base])
    drifting_qc = _DriftingMapping(base, "qc_do_status", "NO_FLAG_RECORDED", "PASS")
    drifting_mode = _DriftingMapping(
        base, "data_mode", "historical_replay", "real_sensor"
    )
    with _fixture_verified(fixture) as verification:
        qc_results = _evaluate_measured_records_real(
            [drifting_qc],
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=verification.proof,
        )
        mode_results = _evaluate_measured_records_real(
            [drifting_mode],
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=verification.proof,
        )
    assert drifting_qc.reads["qc_do_status"] == 1
    assert qc_results[0].qc_caution is True
    assert qc_results[0].qc_statuses == (
        ("do", "NO_FLAG_RECORDED", ""),
        ("datetime", "NO_FLAG_RECORDED", ""),
    )
    assert qc_results[0].is_confirmed is False
    assert drifting_mode.reads["data_mode"] == 1
    assert mode_results[0].data_mode == "historical_replay"
    assert mode_results[0].value == 5.69


def test_mutable_nested_measurement_value_is_frozen_in_snapshot(tmp_path) -> None:
    base = _record(do="5.69", timestamp="2026-01-12 00:00:00")
    fixture = _write_historical_fixture(tmp_path, [base])
    changing = _ChangingValue("5.69", "0.05")
    evaluator_record = dict(base)
    evaluator_record["dissolved_oxygen_mg_l"] = changing
    with _fixture_verified(fixture) as verification:
        results = _evaluate_measured_records_real(
            [evaluator_record],
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=verification.proof,
        )
        snapshots = snapshot_records([base])
        assert snapshots[0].dissolved_oxygen_mg_l == "5.69"
        assert proof_matches_canonical_snapshots(
            verification.proof, "ara2_a", snapshots
        )
    assert changing.reads == 1
    assert results[0].value == 5.69
    assert results[0].state == NORMAL


def test_proof_and_evaluation_use_identical_snapshots(tmp_path) -> None:
    base = _record(do="5.69", timestamp="2026-01-12 00:00:00")
    fixture = _write_historical_fixture(tmp_path, [base])
    with _fixture_verified(fixture) as verification:
        snapshots = snapshot_records([base])
        expected_hash = dict(verification.proof.per_pond_series_sha256)["ara2_a"]
        assert canonical_records_sha256(snapshots) == expected_hash
        assert proof_matches_canonical_snapshots(
            verification.proof, "ara2_a", snapshots
        )
        with pytest.raises(AttributeError):
            snapshots[0].dissolved_oxygen_mg_l = "0.05"  # type: ignore[misc]
        drifting = _DriftingMapping(base, "dissolved_oxygen_mg_l", "5.69", "0.05")
        results = _evaluate_measured_records_real(
            [drifting],
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=verification.proof,
        )
    assert results[0].value == float(snapshots[0].dissolved_oxygen_mg_l)
    assert drifting.reads["dissolved_oxygen_mg_l"] == 1


def test_duplicate_timestamps_survive_snapshotting(tmp_path) -> None:
    records = [
        _record(do="6.0", timestamp="2026-01-12 00:00:00"),
        _record(do="7.0", timestamp="2026-01-12 00:00:00"),
        _record(do="6.0", timestamp="2026-01-12 00:15:00"),
    ]
    fixture = _write_historical_fixture(tmp_path, records)
    with _fixture_verified(fixture) as verification:
        snapshots = snapshot_records(records)
        assert len(snapshots) == 3
        assert [item.source_timestamp_text for item in snapshots] == [
            item["source_timestamp_text"] for item in records
        ]
        results = _evaluate_measured_records_real(
            records,
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=verification.proof,
        )
    assert [result.state for result in results] == [
        UNRELIABLE_DATA,
        UNRELIABLE_DATA,
        NORMAL,
    ]


@pytest.mark.parametrize("proof_kind", ["missing", "invalid"])
def test_stateful_data_mode_without_valid_proof_keeps_snapshot_mode(
    proof_kind: str,
) -> None:
    """M3: the fail-safe branch must use the snapshot, not the caller record."""
    base = _record(do="5.69", data_mode="historical_replay")
    drifting = _DriftingMapping(
        base, "data_mode", "historical_replay", "real_sensor"
    )
    proof = None if proof_kind == "missing" else _structurally_valid_unsigned_proof()
    results = _evaluate_measured_records_real(
        [drifting],
        "dissolved_oxygen_mg_l",
        _config(),
        completeness_proof=proof,
    )
    assert drifting.reads["data_mode"] == 1
    assert len(results) == 1
    assert results[0].state == UNRELIABLE_DATA
    assert results[0].data_mode == "historical_replay"
    assert results[0].is_confirmed is False
    assert results[0].value is None


@pytest.mark.parametrize("proof_kind", ["missing", "invalid"])
def test_raising_mapping_without_valid_proof_does_not_raise(proof_kind: str) -> None:
    """M3: a second read of a caller record must never escape evaluation."""
    base = _record(do="5.69", data_mode="historical_replay")
    raising = _RaisingMapping(base)
    proof = None if proof_kind == "missing" else _structurally_valid_unsigned_proof()
    results = _evaluate_measured_records_real(
        [raising],
        "dissolved_oxygen_mg_l",
        _config(),
        completeness_proof=proof,
    )
    assert all(count == 1 for count in raising.reads.values())
    assert len(results) == 1
    assert results[0].state == UNRELIABLE_DATA
    assert results[0].data_mode == "historical_replay"
    assert results[0].is_confirmed is False
    assert results[0].value is None


# This test reloads completeness.py, so it must stay last in the file.
def test_old_proof_is_rejected_after_module_reload(tmp_path) -> None:
    fixture = _write_historical_fixture(tmp_path, [_record()])
    with _fixture_pins(fixture["repo_root"]):
        proof = _verify_historical_completeness_real(fixture["repo_root"]).proof
        assert completeness_module.is_valid_completeness_proof(proof) is True
        old_key = completeness_module._PROOF_SIGNING_KEY
    importlib.reload(completeness_module)
    assert old_key != completeness_module._PROOF_SIGNING_KEY
    assert is_valid_completeness_proof(proof) is False
    assert all(
        result.state == UNRELIABLE_DATA
        for result in _evaluate_measured_records_real(
            [_record()],
            "dissolved_oxygen_mg_l",
            _config(),
            completeness_proof=proof,
        )
    )
