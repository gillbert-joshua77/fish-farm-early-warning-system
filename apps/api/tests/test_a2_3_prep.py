"""A2.3-prep tests for repeatable FWI water-quality preparation (no DB/import)."""

from __future__ import annotations

import csv
import json
from decimal import Decimal
from pathlib import Path

import pytest

from app.data_prep.fwi_water_quality import (
    DERIVED_ZERO_REASON,
    EXPECTED_ARCHIVE_SHA256,
    EXPECTED_HEADER,
    EXPECTED_POND_CSV_COUNT,
    EXPECTED_TOTAL_DATA_ROWS,
    PreparationError,
    _decimal_text,
    default_paths,
    is_valid_timestamp_text,
    load_pond_specs_from_inventory,
    prepare_pond_csv,
    run_preparation_dry_run,
    sha256_file,
    verify_snapshot_identity,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
PATHS = default_paths(REPO_ROOT)
SOURCE_ROOT = PATHS["source_root"]
ARCHIVE_PATH = PATHS["archive_path"]
INVENTORY_CSV = PATHS["inventory_csv"]


def _write_csv(path: Path, rows: list[dict[str, str]], header: list[str] | None = None) -> None:
    header = header or EXPECTED_HEADER
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=header)
        w.writeheader()
        for row in rows:
            w.writerow(row)


def _sample_row(**overrides: str) -> dict[str, str]:
    row = {
        "Date/Time (IST)": "2025-12-14 02:15:00",
        "DO (mg/L)": "5.69",
        "pH": "8.53",
        "Temperature (°C)": "25.2",
        "QC_Flag_DateTime": "",
        "QC_Flag_DO": "",
        "QC_Flag_pH": "",
    }
    row.update(overrides)
    return row


def _make_mini_snapshot(tmp_path: Path, *, file_rows: dict[str, list[dict[str, str]]], mutate_archive: bool = False) -> dict[str, Path]:
    root = tmp_path / "src"
    csv_dir = root / "csv"
    csv_dir.mkdir(parents=True)
    inv_rows = []
    for name, rows in file_rows.items():
        _write_csv(csv_dir / name, rows)
        p = csv_dir / name
        inv_rows.append({
            "relative_path": f"csv/{name}",
            "category": "pond_timeseries",
            "bytes": str(p.stat().st_size),
            "sha256": sha256_file(p),
            "last_write_time_utc": "",
            "csv_header": " | ".join(EXPECTED_HEADER),
            "data_rows": str(len(rows)),
        })
    inv = tmp_path / "file_inventory.csv"
    with inv.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["relative_path","category","bytes","sha256","last_write_time_utc","csv_header","data_rows"])
        w.writeheader()
        w.writerows(inv_rows)
    archive = tmp_path / "archive.zip"
    archive.write_bytes(b"fake-archive" + (b"-mutated" if mutate_archive else b""))
    return {"source_root": root, "inventory_csv": inv, "archive_path": archive, "archive_sha256": sha256_file(archive)}


def test_load_specs_and_real_inventory_counts() -> None:
    specs = load_pond_specs_from_inventory(INVENTORY_CSV)
    assert len(specs) == EXPECTED_POND_CSV_COUNT
    assert sum(s.data_rows for s in specs) == EXPECTED_TOTAL_DATA_ROWS
    assert all(s.relative_path.startswith("csv/ara2_") for s in specs)


def test_real_snapshot_identity_and_hash_verification() -> None:
    verification = verify_snapshot_identity(
        source_root=SOURCE_ROOT,
        archive_path=ARCHIVE_PATH,
        inventory_csv=INVENTORY_CSV,
    )
    assert verification["archive_sha256"] == EXPECTED_ARCHIVE_SHA256
    assert verification["archive_sha256_match"] is True
    assert verification["pond_csv_count"] == 17
    assert verification["inventory_total_data_rows"] == 72750
    assert len(verification["files"]) == 17
    assert "16 continuous monitoring devices" in verification["device_vs_csv_discrepancy"]


def test_hash_mismatch_rejected(tmp_path: Path) -> None:
    paths = _make_mini_snapshot(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    # corrupt file after inventory
    (paths["source_root"] / "csv" / "ara2_a.csv").write_text("broken", encoding="utf-8")
    with pytest.raises(PreparationError, match="hash mismatch"):
        verify_snapshot_identity(
            source_root=paths["source_root"],
            archive_path=paths["archive_path"],
            inventory_csv=paths["inventory_csv"],
            expected_archive_sha256=paths["archive_sha256"],
            expected_pond_count=1,
            expected_total_rows=1,
        )


def test_prepare_preserves_identity_timestamp_decimal_zero_null_and_raw_qc(tmp_path: Path) -> None:
    rows = [
        _sample_row(),
        _sample_row(**{"Date/Time (IST)": "2026-01-09 08:15:00", "DO (mg/L)": "0", "pH": "0", "Temperature (°C)": "0",
                       "QC_Flag_DO": "DO_<0.1", "QC_Flag_pH": "pH_out_of_range; pH_jump_>1"}),
        _sample_row(**{"Date/Time (IST)": "2026-01-04 20:59:59", "DO (mg/L)": "", "pH": "7.10", "Temperature (°C)": ""}),
    ]
    paths = _make_mini_snapshot(tmp_path, file_rows={"ara2_0677080b.csv": rows})
    records, counts = prepare_pond_csv(
        csv_path=paths["source_root"] / "csv" / "ara2_0677080b.csv",
        source_file_sha256=sha256_file(paths["source_root"] / "csv" / "ara2_0677080b.csv"),
        dataset_snapshot_sha256=paths["archive_sha256"],
        imported_at_utc="2026-12-15T00:00:00Z",
    )
    assert [r.source_row_number for r in records] == [1, 2, 3]
    assert all(r.source_file_name == "ara2_0677080b.csv" for r in records)
    assert all(r.source_pond_id == "ara2_0677080b" for r in records)
    assert records[0].source_timestamp_text == "2025-12-14 02:15:00"
    assert records[2].source_timestamp_text == "2026-01-04 20:59:59"  # exact, non-zero seconds

    # Decimal parsing / preservation
    assert records[0].dissolved_oxygen_mg_l == "5.69"
    assert records[0].ph == "8.53"
    assert records[0].temperature_c == "25.2"
    assert Decimal(records[0].dissolved_oxygen_mg_l) == Decimal("5.69")

    # zero preserved as numeric zero, not NULL
    assert records[1].dissolved_oxygen_mg_l == "0"
    assert records[1].ph == "0"
    assert records[1].temperature_c == "0"
    assert Decimal(records[1].dissolved_oxygen_mg_l) == Decimal("0")

    # missing preserved as NULL
    assert records[2].dissolved_oxygen_mg_l is None
    assert records[2].temperature_c is None
    assert records[2].ph == "7.10"

    # raw QC preserved exactly and independently
    assert records[1].qc_flag_do_raw == "DO_<0.1"
    assert records[1].qc_flag_ph_raw == "pH_out_of_range; pH_jump_>1"
    assert records[1].qc_flag_datetime_raw == ""

    # derived zero flags separate from source QC raw
    derived = json.loads(records[1].derived_quality_flags_json)
    assert {d["field"] for d in derived} == {"dissolved_oxygen_mg_l", "ph", "temperature_c"}
    assert all("ZERO_VALUE" in d["code"] for d in derived)
    assert DERIVED_ZERO_REASON[:20] in derived[0]["reason"]
    assert records[0].derived_quality_flags_json is None
    assert counts["missing_do"] == 1 and counts["missing_temperature"] == 1
    assert counts["zero_do"] == 1 and counts["zero_ph"] == 1 and counts["zero_temperature"] == 1


def test_qc_mapping_all_six_warnings_unknown_and_flyover(tmp_path: Path) -> None:
    rows = [
        _sample_row(**{"QC_Flag_DateTime": "time_gap_>20min"}),
        _sample_row(**{"DO (mg/L)": "0.05", "QC_Flag_DO": "DO_<0.1"}),
        _sample_row(**{"QC_Flag_DO": "DO_jump_>2"}),
        _sample_row(**{"QC_Flag_DO": "DO_>10_before_noon"}),
        _sample_row(**{"QC_Flag_pH": "pH_out_of_range"}),
        _sample_row(**{"QC_Flag_pH": "pH_jump_>1"}),
        _sample_row(**{"QC_Flag_DO": "mystery_flag"}),
        _sample_row(**{"QC_Flag_DateTime": "flyover_window"}),
    ]
    paths = _make_mini_snapshot(tmp_path, file_rows={"ara2_x.csv": rows})
    records, _ = prepare_pond_csv(
        csv_path=paths["source_root"] / "csv" / "ara2_x.csv",
        source_file_sha256="f" * 64,
        dataset_snapshot_sha256="a" * 64,
        imported_at_utc="2026-12-15T00:00:00Z",
    )
    by_row = {r.source_row_number: r for r in records}
    assert by_row[1].qc_datetime_status == "WARNING"
    assert by_row[2].qc_do_status == "WARNING"
    assert by_row[3].qc_do_status == "WARNING"
    assert by_row[4].qc_do_status == "WARNING"
    assert by_row[5].qc_ph_status == "WARNING"
    assert by_row[6].qc_ph_status == "WARNING"
    assert by_row[7].qc_do_status == "WARNING" and "Unmapped source QC flag" in by_row[7].qc_do_reason
    # conservative flyover
    assert by_row[8].qc_flag_datetime_raw == "flyover_window"
    assert by_row[8].qc_datetime_status == "WARNING"
    assert "flyover_window" in by_row[8].qc_datetime_reason
    assert "Unmapped source QC flag" in by_row[8].qc_datetime_reason
    assert by_row[8].qc_datetime_status != "PASS"


def test_measurement_level_qc_not_assigned_to_temperature(tmp_path: Path) -> None:
    rows = [_sample_row(**{"QC_Flag_DO": "DO_jump_>2", "QC_Flag_pH": "pH_out_of_range", "QC_Flag_DateTime": "time_gap_>20min"})]
    paths = _make_mini_snapshot(tmp_path, file_rows={"ara2_x.csv": rows})
    records, _ = prepare_pond_csv(
        csv_path=paths["source_root"] / "csv" / "ara2_x.csv",
        source_file_sha256="f" * 64,
        dataset_snapshot_sha256="a" * 64,
        imported_at_utc="2026-12-15T00:00:00Z",
    )
    r = records[0]
    assert r.qc_do_status == "WARNING"
    assert r.qc_ph_status == "WARNING"
    assert r.qc_datetime_status == "WARNING"
    # No temperature QC fields exist in schema/record; ensure not smuggled into derived/source statuses.
    assert not hasattr(r, "qc_temperature_status")
    assert "temperature" not in (r.source_qc_reason or "").lower()
    assert r.temperature_c == "25.2"


def test_duplicate_timestamps_preserved_as_separate_rows(tmp_path: Path) -> None:
    rows = [
        _sample_row(**{"Date/Time (IST)": "2025-12-23 09:30:00", "DO (mg/L)": "1.0"}),
        _sample_row(**{"Date/Time (IST)": "2025-12-23 09:30:00", "DO (mg/L)": "2.0"}),
    ]
    paths = _make_mini_snapshot(tmp_path, file_rows={"ara2_3ed4df8e.csv": rows})
    records, counts = prepare_pond_csv(
        csv_path=paths["source_root"] / "csv" / "ara2_3ed4df8e.csv",
        source_file_sha256="f" * 64,
        dataset_snapshot_sha256="a" * 64,
        imported_at_utc="2026-12-15T00:00:00Z",
    )
    assert len(records) == 2
    assert [r.source_row_number for r in records] == [1, 2]
    assert records[0].source_timestamp_text == records[1].source_timestamp_text == "2025-12-23 09:30:00"
    assert records[0].dissolved_oxygen_mg_l == "1.0"
    assert records[1].dissolved_oxygen_mg_l == "2.0"
    assert counts["duplicate_timestamp_values"] == 1


def test_malformed_input_fails_without_silent_row_loss(tmp_path: Path) -> None:
    # malformed decimal
    bad = [_sample_row(**{"DO (mg/L)": "not-a-number"})]
    paths = _make_mini_snapshot(tmp_path, file_rows={"ara2_x.csv": bad})
    with pytest.raises(PreparationError, match="Malformed numeric value"):
        prepare_pond_csv(
            csv_path=paths["source_root"] / "csv" / "ara2_x.csv",
            source_file_sha256="f" * 64,
            dataset_snapshot_sha256="a" * 64,
            imported_at_utc="2026-12-15T00:00:00Z",
        )

    # malformed header
    p = tmp_path / "bad.csv"
    bad_header = ["Date/Time (IST)", "DO (mg/L)", "pH", "Temperature (°C)", "QC_Flag_DateTime", "QC_Flag_DO"]
    bad_row = {k: v for k, v in _sample_row().items() if k in bad_header}
    _write_csv(p, [bad_row], header=bad_header)
    with pytest.raises(PreparationError, match="Header mismatch"):
        prepare_pond_csv(csv_path=p, source_file_sha256="f" * 64, dataset_snapshot_sha256="a" * 64, imported_at_utc="2026-12-15T00:00:00Z")


def test_deterministic_output_and_corrected_snapshot_separation(tmp_path: Path) -> None:
    base = {
        "ara2_b.csv": [_sample_row(**{"Date/Time (IST)": "2025-12-14 02:15:00"})],
        "ara2_a.csv": [_sample_row(**{"Date/Time (IST)": "2025-12-14 02:15:00"})],
    }
    snap1 = _make_mini_snapshot(tmp_path / "snap1", file_rows=base)
    out1 = tmp_path / "out1"
    out2 = tmp_path / "out2"
    summary1 = run_preparation_dry_run(
        source_root=snap1["source_root"], archive_path=snap1["archive_path"], inventory_csv=snap1["inventory_csv"],
        output_dir=out1, expected_archive_sha256=snap1["archive_sha256"], expected_pond_count=2, expected_total_rows=2,
        imported_at_utc="2026-12-15T00:00:00Z",
    )
    summary2 = run_preparation_dry_run(
        source_root=snap1["source_root"], archive_path=snap1["archive_path"], inventory_csv=snap1["inventory_csv"],
        output_dir=out2, expected_archive_sha256=snap1["archive_sha256"], expected_pond_count=2, expected_total_rows=2,
        imported_at_utc="2026-12-15T00:00:00Z",
    )
    b1 = (out1 / "prepared_water_quality_readings.jsonl").read_bytes()
    b2 = (out2 / "prepared_water_quality_readings.jsonl").read_bytes()
    assert b1 == b2
    assert summary1["records_file_sha256"] == summary2["records_file_sha256"]
    # deterministic ordering by filename then row
    lines = [json.loads(l) for l in (out1 / "prepared_water_quality_readings.jsonl").read_text(encoding="utf-8").splitlines()]
    assert [(l["source_file_name"], l["source_row_number"]) for l in lines] == [("ara2_a.csv", 1), ("ara2_b.csv", 1)]

    # corrected snapshot version separation (different source file hash + different archive/snapshot hash)
    corrected = {
        "ara2_b.csv": [_sample_row(**{"Date/Time (IST)": "2025-12-14 02:15:00"})],
        "ara2_a.csv": [_sample_row(**{"Date/Time (IST)": "2025-12-14 02:15:00", "DO (mg/L)": "6.00"})],  # corrected value
    }
    snap2 = _make_mini_snapshot(tmp_path / "snap2", file_rows=corrected, mutate_archive=True)
    out3 = tmp_path / "out3"
    summary3 = run_preparation_dry_run(
        source_root=snap2["source_root"], archive_path=snap2["archive_path"], inventory_csv=snap2["inventory_csv"],
        output_dir=out3, expected_archive_sha256=snap2["archive_sha256"], expected_pond_count=2, expected_total_rows=2,
        imported_at_utc="2026-12-15T00:00:00Z",
    )
    b3 = (out3 / "prepared_water_quality_readings.jsonl").read_bytes()
    assert b3 != b1
    assert summary3["dataset_snapshot_sha256"] != summary1["dataset_snapshot_sha256"]


def test_decimal_helper_and_timestamp_validation() -> None:
    assert _decimal_text("0", field_name="DO (mg/L)", file_name="f", row_number=1) == "0"
    assert _decimal_text("10.34", field_name="pH", file_name="f", row_number=1) == "10.34"
    assert _decimal_text("", field_name="pH", file_name="f", row_number=1) is None
    with pytest.raises(PreparationError):
        _decimal_text("NaN", field_name="pH", file_name="f", row_number=1)
    assert is_valid_timestamp_text("2025-12-14 02:15:00") is True
    assert is_valid_timestamp_text("2026-01-04 20:59:59") is True
    assert is_valid_timestamp_text("2025-12-14 2:15:00") is False
    assert is_valid_timestamp_text("not-a-timestamp") is False
