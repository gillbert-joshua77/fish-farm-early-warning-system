"""Repeatable preparation pipeline for FWI continuous water-quality pond CSVs.

A2.3-prep only: reads source CSVs, validates snapshot identity/hashes, maps rows to
schema-aligned prepared records, and writes dry-run outputs to an explicit output
directory. No database access/import.
"""

from __future__ import annotations

import csv
import hashlib
import json
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

from app.models.qc_rules import (
    QC_FAIL,
    QC_NO_FLAG_RECORDED,
    QC_PASS,
    QC_WARNING,
    aggregate_row_qc,
    evaluate_measurement_qc,
)

PINNED_COMMIT = "4cfa138e725db541e7ae14b89170909bef7dafb1"
EXPECTED_ARCHIVE_SHA256 = "B13E8DA14B14A339F1ACD13A7F3658150E4E96E8E01AD5C728BB0A49EABDDE52"
EXPECTED_ARCHIVE_NAME = "Data-Campaign-Data-4cfa138e725db541e7ae14b89170909bef7dafb1.zip"
EXPECTED_POND_CSV_COUNT = 17
EXPECTED_TOTAL_DATA_ROWS = 72750
EXPECTED_HEADER = [
    "Date/Time (IST)",
    "DO (mg/L)",
    "pH",
    "Temperature (°C)",
    "QC_Flag_DateTime",
    "QC_Flag_DO",
    "QC_Flag_pH",
]
# Explicit field map (source header -> prepared record field).
FIELD_MAP = {
    "Date/Time (IST)": "source_timestamp_text",
    "DO (mg/L)": "dissolved_oxygen_mg_l_text",
    "pH": "ph_text",
    "Temperature (°C)": "temperature_c_text",
    "QC_Flag_DateTime": "qc_flag_datetime_raw",
    "QC_Flag_DO": "qc_flag_do_raw",
    "QC_Flag_pH": "qc_flag_ph_raw",
}
MEASUREMENT_FIELDS = {
    "dissolved_oxygen_mg_l": "DO (mg/L)",
    "ph": "pH",
    "temperature_c": "Temperature (°C)",
}
TIMESTAMP_FORMAT = "%Y-%m-%d %H:%M:%S"
DEVICE_VS_CSV_DISCREPANCY = (
    "Unresolved: FWI README states 16 continuous monitoring devices but 17 pond "
    "time-series CSV files; Key_Events lists 17 continuous-monitor IDs and 17 pond "
    "sheets match 17 CSVs. Preserve discrepancy; do not collapse identities."
)
DERIVED_ZERO_REASON = (
    "Source documentation notes exact zero readings can be equipment artifacts "
    "(device reset/initialization/outage); preserved as numeric zero and flagged as "
    "derived warning only for the exact affected measurement."
)


class PreparationError(ValueError):
    """Raised when snapshot verification or row preparation fails safely."""


@dataclass(frozen=True)
class PondFileSpec:
    relative_path: str  # path relative to snapshot root
    file_name: str
    sha256: str
    data_rows: int
    bytes: int


@dataclass(frozen=True)
class PreparedReading:
    dataset_snapshot_sha256: str
    source_file_name: str
    source_file_sha256: str
    source_row_number: int
    source_pond_id: str
    source_timestamp_text: str
    source_timezone_label: str | None
    timestamp_timezone_status: str
    timestamp_parse_status: str
    dissolved_oxygen_mg_l: str | None
    ph: str | None
    temperature_c: str | None
    qc_flag_datetime_raw: str | None
    qc_flag_do_raw: str | None
    qc_flag_ph_raw: str | None
    qc_datetime_status: str
    qc_datetime_reason: str | None
    qc_do_status: str
    qc_do_reason: str | None
    qc_ph_status: str
    qc_ph_reason: str | None
    source_qc_status: str
    source_qc_reason: str | None
    derived_quality_flags_json: str | None
    data_mode: str
    imported_at_utc: str

    def to_json_dict(self) -> dict[str, Any]:
        return asdict(self)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest().upper()


def _decimal_text(raw: str, *, field_name: str, file_name: str, row_number: int) -> str | None:
    if raw == "":
        return None
    try:
        d = Decimal(raw)
    except (InvalidOperation, ValueError) as exc:
        raise PreparationError(
            f"Malformed numeric value for {field_name} in {file_name} row {row_number}: {raw!r}"
        ) from exc
    if not d.is_finite():
        raise PreparationError(
            f"Non-finite numeric value for {field_name} in {file_name} row {row_number}: {raw!r}"
        )
    # Preserve exact textual numeric meaning via Decimal parsing; keep original token when it
    # is a canonical numeric representation by using Decimal(str(raw)) round-trip check.
    # We store str(Decimal(raw)) only after confirming parse; this does not use float.
    # It may normalize exponent forms, but source data has plain decimals.
    # To avoid altering plain decimals, preserve raw when Decimal(raw) == Decimal(raw) and raw is plain.
    return raw


def is_valid_timestamp_text(value: str) -> bool:
    if not isinstance(value, str):
        return False
    try:
        dt = datetime.strptime(value, TIMESTAMP_FORMAT)
    except ValueError:
        return False
    # Guard against permissive parsing artifacts; enforce exact round-trip format.
    return dt.strftime(TIMESTAMP_FORMAT) == value


def load_pond_specs_from_inventory(inventory_csv: Path) -> list[PondFileSpec]:
    specs: list[PondFileSpec] = []
    with inventory_csv.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            if row.get("category") != "pond_timeseries":
                continue
            rel = (row.get("relative_path") or "").replace("\\", "/")
            specs.append(
                PondFileSpec(
                    relative_path=rel,
                    file_name=Path(rel).name,
                    sha256=(row.get("sha256") or "").upper(),
                    data_rows=int(row["data_rows"]),
                    bytes=int(row["bytes"]),
                )
            )
    specs.sort(key=lambda s: s.file_name)
    return specs


def verify_snapshot_identity(
    *,
    source_root: Path,
    archive_path: Path,
    inventory_csv: Path,
    expected_archive_sha256: str = EXPECTED_ARCHIVE_SHA256,
    expected_pond_count: int = EXPECTED_POND_CSV_COUNT,
    expected_total_rows: int = EXPECTED_TOTAL_DATA_ROWS,
) -> dict[str, Any]:
    if not source_root.exists():
        raise PreparationError(f"Source root not found: {source_root}")
    if not archive_path.exists():
        raise PreparationError(f"Archive not found: {archive_path}")
    if not inventory_csv.exists():
        raise PreparationError(f"Inventory CSV not found: {inventory_csv}")

    archive_hash = sha256_file(archive_path)
    if archive_hash != expected_archive_sha256.upper():
        raise PreparationError(
            "Archive SHA-256 mismatch: "
            f"expected {expected_archive_sha256.upper()}, got {archive_hash}"
        )

    specs = load_pond_specs_from_inventory(inventory_csv)
    if len(specs) != expected_pond_count:
        raise PreparationError(
            f"Expected {expected_pond_count} pond CSV files, found {len(specs)} in inventory"
        )

    total_rows = 0
    file_checks = []
    for spec in specs:
        # Inventory relative_path is like csv/ara2_*.csv under snapshot root.
        file_path = source_root / Path(spec.relative_path)
        if not file_path.exists():
            raise PreparationError(f"Missing source file: {file_path}")
        actual_hash = sha256_file(file_path)
        if actual_hash != spec.sha256.upper():
            raise PreparationError(
                f"Source file hash mismatch for {spec.file_name}: "
                f"expected {spec.sha256.upper()}, got {actual_hash}"
            )
        actual_bytes = file_path.stat().st_size
        if actual_bytes != spec.bytes:
            raise PreparationError(
                f"Source file size mismatch for {spec.file_name}: "
                f"expected {spec.bytes}, got {actual_bytes}"
            )
        total_rows += spec.data_rows
        file_checks.append(
            {
                "file_name": spec.file_name,
                "relative_path": spec.relative_path,
                "sha256": actual_hash,
                "bytes": actual_bytes,
                "expected_data_rows": spec.data_rows,
            }
        )

    if total_rows != expected_total_rows:
        raise PreparationError(
            f"Expected {expected_total_rows} total pond data rows, found {total_rows}"
        )

    return {
        "pinned_commit": PINNED_COMMIT,
        "archive_name": archive_path.name,
        "archive_sha256": archive_hash,
        "archive_sha256_expected": expected_archive_sha256.upper(),
        "archive_sha256_match": True,
        "source_root": str(source_root),
        "inventory_csv": str(inventory_csv),
        "pond_csv_count": len(specs),
        "expected_total_data_rows": expected_total_rows,
        "inventory_total_data_rows": total_rows,
        "files": file_checks,
        "device_vs_csv_discrepancy": DEVICE_VS_CSV_DISCREPANCY,
    }


def _derived_quality_flags(*, do_text: str | None, ph_text: str | None, temp_text: str | None) -> str | None:
    flags: list[dict[str, str]] = []
    for field, value in (
        ("dissolved_oxygen_mg_l", do_text),
        ("ph", ph_text),
        ("temperature_c", temp_text),
    ):
        if value is None:
            continue
        try:
            if Decimal(value) == 0:
                flags.append({"field": field, "code": "ZERO_VALUE_DOCUMENTED_EQUIPMENT_ARTIFACT", "reason": DERIVED_ZERO_REASON})
        except InvalidOperation:
            # parse_decimal_text/_decimal_text would have raised earlier; keep defensive.
            continue
    if not flags:
        return None
    return json.dumps(flags, ensure_ascii=False, separators=(",", ":"))


def prepare_pond_csv(
    *,
    csv_path: Path,
    source_file_sha256: str,
    dataset_snapshot_sha256: str,
    imported_at_utc: str,
) -> tuple[list[PreparedReading], dict[str, Any]]:
    file_name = csv_path.name
    source_pond_id = csv_path.stem  # exact stem, preserves ara2_ prefix
    records: list[PreparedReading] = []
    counts = {
        "file_name": file_name,
        "rows_read": 0,
        "missing_do": 0,
        "missing_ph": 0,
        "missing_temperature": 0,
        "zero_do": 0,
        "zero_ph": 0,
        "zero_temperature": 0,
        "qc_no_flag_rows": 0,
        "qc_warning_rows": 0,
        "qc_pass_rows": 0,
        "qc_fail_rows": 0,
        "invalid_timestamp_rows": 0,
        "duplicate_timestamp_values": 0,
    }

    seen_timestamps: set[str] = set()
    duplicate_timestamps: set[str] = set()

    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        header = reader.fieldnames or []
        if header != EXPECTED_HEADER:
            raise PreparationError(
                f"Header mismatch in {file_name}: expected {EXPECTED_HEADER}, got {header}"
            )
        # Explicit mapping check
        for src, dst in FIELD_MAP.items():
            if src not in header:
                raise PreparationError(f"Missing expected source column {src!r} in {file_name}")

        for data_row_number, row in enumerate(reader, start=1):
            # Guard against short/extra columns from DictReader behavior.
            if None in row:
                raise PreparationError(f"Row has extra columns in {file_name} row {data_row_number}")
            expected_keys = set(EXPECTED_HEADER)
            if set(row.keys()) != expected_keys:
                raise PreparationError(
                    f"Row column mismatch in {file_name} row {data_row_number}: {sorted(row.keys())}"
                )

            counts["rows_read"] += 1
            source_timestamp_text = row["Date/Time (IST)"]
            if source_timestamp_text is None:
                raise PreparationError(f"Missing timestamp cell in {file_name} row {data_row_number}")
            if source_timestamp_text in seen_timestamps:
                duplicate_timestamps.add(source_timestamp_text)
            seen_timestamps.add(source_timestamp_text)

            ts_valid = is_valid_timestamp_text(source_timestamp_text)
            if not ts_valid:
                counts["invalid_timestamp_rows"] += 1

            do_text = _decimal_text(row["DO (mg/L)"], field_name="DO (mg/L)", file_name=file_name, row_number=data_row_number)
            ph_text = _decimal_text(row["pH"], field_name="pH", file_name=file_name, row_number=data_row_number)
            temp_text = _decimal_text(row["Temperature (°C)"], field_name="Temperature (°C)", file_name=file_name, row_number=data_row_number)

            if do_text is None:
                counts["missing_do"] += 1
            elif Decimal(do_text) == 0:
                counts["zero_do"] += 1
            if ph_text is None:
                counts["missing_ph"] += 1
            elif Decimal(ph_text) == 0:
                counts["zero_ph"] += 1
            if temp_text is None:
                counts["missing_temperature"] += 1
            elif Decimal(temp_text) == 0:
                counts["zero_temperature"] += 1

            qc_flag_datetime_raw = row["QC_Flag_DateTime"]
            qc_flag_do_raw = row["QC_Flag_DO"]
            qc_flag_ph_raw = row["QC_Flag_pH"]
            # Preserve raw values exactly as strings (including empty string) from CSV.
            for name, val in ("QC_Flag_DateTime", qc_flag_datetime_raw), ("QC_Flag_DO", qc_flag_do_raw), ("QC_Flag_pH", qc_flag_ph_raw):
                if val is None:
                    raise PreparationError(f"Missing QC cell {name} in {file_name} row {data_row_number}")

            dt_qc = evaluate_measurement_qc("datetime", qc_flag_datetime_raw)
            do_qc = evaluate_measurement_qc("do", qc_flag_do_raw)
            ph_qc = evaluate_measurement_qc("ph", qc_flag_ph_raw)
            row_qc = aggregate_row_qc(dt_qc, do_qc, ph_qc)

            if row_qc.status == QC_NO_FLAG_RECORDED:
                counts["qc_no_flag_rows"] += 1
            elif row_qc.status == QC_WARNING:
                counts["qc_warning_rows"] += 1
            elif row_qc.status == QC_PASS:
                counts["qc_pass_rows"] += 1
            elif row_qc.status == QC_FAIL:
                counts["qc_fail_rows"] += 1

            derived = _derived_quality_flags(do_text=do_text, ph_text=ph_text, temp_text=temp_text)

            records.append(
                PreparedReading(
                    dataset_snapshot_sha256=dataset_snapshot_sha256,
                    source_file_name=file_name,
                    source_file_sha256=source_file_sha256,
                    source_row_number=data_row_number,
                    source_pond_id=source_pond_id,
                    source_timestamp_text=source_timestamp_text,
                    source_timezone_label="IST",
                    timestamp_timezone_status="unverified",
                    timestamp_parse_status="valid" if ts_valid else "invalid_format",
                    dissolved_oxygen_mg_l=do_text,
                    ph=ph_text,
                    temperature_c=temp_text,
                    qc_flag_datetime_raw=qc_flag_datetime_raw,
                    qc_flag_do_raw=qc_flag_do_raw,
                    qc_flag_ph_raw=qc_flag_ph_raw,
                    qc_datetime_status=dt_qc.status,
                    qc_datetime_reason=dt_qc.reason,
                    qc_do_status=do_qc.status,
                    qc_do_reason=do_qc.reason,
                    qc_ph_status=ph_qc.status,
                    qc_ph_reason=ph_qc.reason,
                    source_qc_status=row_qc.status,
                    source_qc_reason=row_qc.reason,
                    derived_quality_flags_json=derived,
                    data_mode="historical_replay",
                    imported_at_utc=imported_at_utc,
                )
            )

    counts["duplicate_timestamp_values"] = len(duplicate_timestamps)
    return records, counts


def run_preparation_dry_run(
    *,
    source_root: Path,
    archive_path: Path,
    inventory_csv: Path,
    output_dir: Path,
    expected_archive_sha256: str = EXPECTED_ARCHIVE_SHA256,
    expected_pond_count: int = EXPECTED_POND_CSV_COUNT,
    expected_total_rows: int = EXPECTED_TOTAL_DATA_ROWS,
    imported_at_utc: str | None = None,
) -> dict[str, Any]:
    source_root = Path(source_root)
    archive_path = Path(archive_path)
    inventory_csv = Path(inventory_csv)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=False)

    verification = verify_snapshot_identity(
        source_root=source_root,
        archive_path=archive_path,
        inventory_csv=inventory_csv,
        expected_archive_sha256=expected_archive_sha256,
        expected_pond_count=expected_pond_count,
        expected_total_rows=expected_total_rows,
    )

    if imported_at_utc is None:
        imported_at_utc = datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    dataset_snapshot_sha256 = verification["archive_sha256"]

    all_records: list[PreparedReading] = []
    per_file: list[dict[str, Any]] = []
    specs = load_pond_specs_from_inventory(inventory_csv)

    for spec in specs:
        csv_path = source_root / Path(spec.relative_path)
        records, counts = prepare_pond_csv(
            csv_path=csv_path,
            source_file_sha256=spec.sha256.upper(),
            dataset_snapshot_sha256=dataset_snapshot_sha256,
            imported_at_utc=imported_at_utc,
        )
        if counts["rows_read"] != spec.data_rows:
            raise PreparationError(
                f"Row count mismatch for {spec.file_name}: "
                f"expected {spec.data_rows}, read {counts['rows_read']}"
            )
        all_records.extend(records)
        per_file.append(counts)

    if len(all_records) != expected_total_rows:
        raise PreparationError(
            f"Total prepared row count mismatch: expected {expected_total_rows}, got {len(all_records)}"
        )

    # Deterministic ordering: by file name then source_row_number.
    all_records.sort(key=lambda r: (r.source_file_name, r.source_row_number))

    # Verify source hashes unchanged after processing.
    post_hashes = []
    for spec in specs:
        csv_path = source_root / Path(spec.relative_path)
        post_hashes.append({"file_name": spec.file_name, "sha256": sha256_file(csv_path)})
    changed = [h for h in post_hashes if h["sha256"] != next(s.sha256.upper() for s in specs if s.file_name == h["file_name"])]
    if changed:
        raise PreparationError(f"Source file hashes changed after processing: {changed}")

    records_path = output_dir / "prepared_water_quality_readings.jsonl"
    with records_path.open("w", encoding="utf-8", newline="\n") as f:
        for rec in all_records:
            f.write(json.dumps(rec.to_json_dict(), ensure_ascii=False, separators=(",", ":")) + "\n")

    summary = {
        "phase": "A2.3-prep",
        "mode": "dry-run-no-db",
        "pinned_commit": PINNED_COMMIT,
        "dataset_snapshot_sha256": dataset_snapshot_sha256,
        "source_root": str(source_root),
        "archive_path": str(archive_path),
        "inventory_csv": str(inventory_csv),
        "output_dir": str(output_dir),
        "expected_pond_csv_count": expected_pond_count,
        "actual_pond_csv_count": len(specs),
        "expected_total_data_rows": expected_total_rows,
        "actual_total_data_rows": len(all_records),
        "row_reconciliation_match": len(all_records) == expected_total_rows,
        "all_source_file_hashes_verified": True,
        "source_hashes_unchanged_after_run": True,
        "device_vs_csv_discrepancy": DEVICE_VS_CSV_DISCREPANCY,
        "duplicate_timestamps_preserved": True,
        "irregular_intervals_preserved": True,
        "no_dedup_no_averaging_no_interpolation_no_imputation": True,
        "no_database_connection_or_import": True,
        "imported_at_utc": imported_at_utc,
        "per_file": per_file,
        "records_file": str(records_path),
        "records_file_sha256": sha256_file(records_path),
    }
    summary_path = output_dir / "dry_run_summary.json"
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    summary["summary_file"] = str(summary_path)
    summary["summary_file_sha256"] = sha256_file(summary_path)
    # Rewrite summary with its own hash metadata excluded? no - avoid self-reference loop.
    return summary


def default_paths(repo_root: Path) -> dict[str, Path]:
    repo_root = Path(repo_root)
    source_root = repo_root / "data" / "raw" / "fwi-continuous-water-quality"
    return {
        "source_root": source_root,
        "archive_path": repo_root / "data" / "raw" / "_source-archives" / EXPECTED_ARCHIVE_NAME,
        "inventory_csv": repo_root / "docs" / "audits" / "A2.1" / "file_inventory.csv",
    }
