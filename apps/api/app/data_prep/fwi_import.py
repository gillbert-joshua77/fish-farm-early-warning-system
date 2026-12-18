"""Import prepared FWI water-quality JSONL records into a disposable SQLite DB.

A2.4.1 integrity hardening. Safety contract:

* every engine/connection is created from one canonical SQLite target resolved by
  ``app.db.resolve_sqlite_target`` and re-checked with the shared guard;
* source-row identity stays exactly
  ``(dataset_snapshot_sha256, source_file_name, source_row_number)``;
* replay of an existing identity is skipped only when every integrity-relevant
  persisted field matches, otherwise the whole transaction is rolled back;
* source/prepared provenance is verified against the authoritative manifest
  before any database connection is opened.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Any

from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session

from app.data_prep.fwi_water_quality import (
    EXPECTED_ARCHIVE_SHA256,
    EXPECTED_POND_CSV_COUNT,
    EXPECTED_TOTAL_DATA_ROWS,
    default_paths,
    sha256_file,
    verify_snapshot_identity,
)
from app.db import (
    SQLITE_CONNECT_TIMEOUT_SECONDS,
    DatabaseTargetError,
    SQLiteTarget,
    is_path_within,
    is_same_path,
    resolve_sqlite_target,
)
from app.models import Pond, WaterQualityReading


class ImportSafetyError(ValueError):
    """Raised when an import target, artifact or payload is unsafe/invalid."""


@dataclass(frozen=True)
class ImportResult:
    db_path: str
    records_read: int
    ponds_inserted: int
    readings_inserted: int
    skipped_existing_rows: int
    source_files: list[str]


@dataclass(frozen=True)
class ProvenanceContext:
    """Verified-expected provenance for one accepted preparation run."""

    artifact_path: Path
    artifact_sha256: str
    source_root: Path
    archive_path: Path
    inventory_csv: Path
    archive_sha256: str
    expected_pond_csv_count: int
    expected_total_data_rows: int
    summary_path: Path | None = None
    summary_sha256: str | None = None


INTEGRITY_FIELDS: tuple[str, ...] = (
    # Source identity (unchanged from A2.2/A2.3 approved design).
    "dataset_snapshot_sha256",
    "source_file_name",
    "source_row_number",
    # Source provenance.
    "source_file_sha256",
    "source_pond_id",
    # Timestamp interpretation.
    "source_timestamp_text",
    "source_timezone_label",
    "timestamp_timezone_status",
    # Measurement meaning.
    "dissolved_oxygen_mg_l",
    "ph",
    "temperature_c",
    # Original raw QC cells.
    "qc_flag_datetime_raw",
    "qc_flag_do_raw",
    "qc_flag_ph_raw",
    # Derived QC interpretation.
    "qc_datetime_status",
    "qc_datetime_reason",
    "qc_do_status",
    "qc_do_reason",
    "qc_ph_status",
    "qc_ph_reason",
    "source_qc_status",
    "source_qc_reason",
    "derived_quality_flags_json",
    # Replay metadata produced by the preparation pipeline (not by the importer).
    "data_mode",
    "imported_at_utc",
)

# Explicit exclusion policy (no silent omission of source-derived fields):
#   * WaterQualityReading.id / Pond.id: database-generated primary keys.
#   * water_quality_readings.pond_id: database-generated FK; the source pond
#     identity is compared explicitly through Pond.source_pond_id.
#   * Pond.display_name: local presentation label, never populated from source.
# imported_at_utc is produced by the accepted preparation run and is stored in
# the prepared payload, so it is intentionally INCLUDED in the comparison.

MEASUREMENT_FIELDS = frozenset({"dissolved_oxygen_mg_l", "ph", "temperature_c"})
REQUIRED_RECORD_FIELDS = frozenset(INTEGRITY_FIELDS)


def assert_safe_disposable_db_target(database_url: str, allowed_temp_root: Path) -> Path:
    """Resolve and guard a disposable DB target; return its canonical path."""
    root = Path(allowed_temp_root).expanduser().resolve(strict=False)
    if not root.is_dir():
        raise ImportSafetyError(f"Allowed temp root is not an existing directory: {root}")
    try:
        target = resolve_sqlite_target(database_url)
    except DatabaseTargetError as exc:
        raise ImportSafetyError(str(exc)) from exc
    if not is_path_within(target.path, root):
        raise ImportSafetyError(
            f"Refusing DB path outside allowed temp root. db={target.path} root={root}"
        )
    return target.path


def _make_engine(database_url: str, allowed_temp_root: Path) -> tuple[Any, SQLiteTarget]:
    """Create the only importer engine, always from the canonical guarded URL."""
    assert_safe_disposable_db_target(database_url, allowed_temp_root)
    try:
        target = resolve_sqlite_target(database_url)
    except DatabaseTargetError as exc:
        raise ImportSafetyError(str(exc)) from exc

    engine = create_engine(
        target.url,
        connect_args={"timeout": SQLITE_CONNECT_TIMEOUT_SECONDS},
    )

    @event.listens_for(engine, "do_connect")
    def _target_guard(dialect, conn_rec, cargs, cparams):  # noqa: ANN001
        # Re-validate immediately before every DBAPI connection is opened.
        assert_safe_disposable_db_target(target.url, allowed_temp_root)

    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_connection, _connection_record):  # noqa: ANN001
        cur = dbapi_connection.cursor()
        try:
            cur.execute("PRAGMA foreign_keys=ON")
        finally:
            cur.close()

    return engine, target


def _dec(value: str | None) -> Decimal | None:
    if value is None:
        return None
    return Decimal(value)


def _dec_or_none(value: Any) -> Decimal | None:
    if value is None or value == "":
        return None
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def _tag(value: Any) -> tuple[Any, ...]:
    if value is None:
        return ("null",)
    if isinstance(value, Decimal):
        return ("decimal", value)
    if isinstance(value, bool):
        return ("bool", value)
    if isinstance(value, int):
        return ("int", value)
    if isinstance(value, str):
        return ("str", value)
    return ("repr", type(value).__name__, repr(value))


def _canonical_json_text(value: Any) -> tuple[Any, ...]:
    if value is None:
        return ("null",)
    if not isinstance(value, str):
        return _tag(value)
    try:
        parsed = json.loads(value)
    except (json.JSONDecodeError, TypeError):
        # Malformed text remains distinguishable; it is never silently accepted.
        return ("str", value)
    return (
        "json",
        json.dumps(parsed, ensure_ascii=False, sort_keys=True, separators=(",", ":")),
    )


def _build_integrity_signature(values: dict[str, Any]) -> dict[str, tuple[Any, ...]]:
    signature: dict[str, tuple[Any, ...]] = {}
    for field in INTEGRITY_FIELDS:
        value = values.get(field)
        if field in MEASUREMENT_FIELDS:
            signature[field] = _tag(_dec_or_none(value))
        elif field == "derived_quality_flags_json":
            signature[field] = _canonical_json_text(value)
        elif field == "source_row_number":
            signature[field] = ("int", int(value)) if value is not None else ("null",)
        else:
            signature[field] = _tag(value)
    return signature


def integrity_signature_from_record(record: dict[str, Any]) -> dict[str, tuple[Any, ...]]:
    """Explicit canonical representation of a prepared record's persisted meaning."""
    values = {field: record.get(field) for field in INTEGRITY_FIELDS}
    return _build_integrity_signature(values)


def integrity_signature_from_reading(
    row: WaterQualityReading, *, source_pond_id: str | None = None
) -> dict[str, tuple[Any, ...]]:
    """Explicit canonical representation of a stored reading's persisted meaning."""
    values = {field: getattr(row, field) for field in INTEGRITY_FIELDS if field != "source_pond_id"}
    values["source_pond_id"] = (
        source_pond_id if source_pond_id is not None else row.pond.source_pond_id
    )
    return _build_integrity_signature(values)


def load_prepared_jsonl(path: Path) -> list[dict[str, Any]]:
    path = Path(path)
    if not path.exists():
        raise ImportSafetyError(f"Prepared artifact not found: {path}")
    records: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as f:
        for line_no, line in enumerate(f, start=1):
            line = line.strip()
            if not line:
                raise ImportSafetyError(f"Blank line in artifact at line {line_no}")
            try:
                obj = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ImportSafetyError(f"Invalid JSON at line {line_no}: {exc}") from exc
            if not isinstance(obj, dict):
                raise ImportSafetyError(f"Record at line {line_no} is not a JSON object")
            records.append(obj)
    return records


def _record_identity(r: dict[str, Any]) -> tuple[str, str, int]:
    return (r["dataset_snapshot_sha256"], r["source_file_name"], int(r["source_row_number"]))


def verify_prepared_artifact(
    records: list[dict[str, Any]],
    *,
    expected_records_sha256: str | None = None,
    artifact_path: Path | None = None,
    expected_total_rows: int = EXPECTED_TOTAL_DATA_ROWS,
    expected_file_count: int = EXPECTED_POND_CSV_COUNT,
) -> dict[str, Any]:
    """Structural validation of a prepared artifact (kept for existing callers)."""
    if expected_records_sha256 and artifact_path is not None:
        actual = sha256_file(Path(artifact_path))
        if actual != expected_records_sha256.upper():
            raise ImportSafetyError(
                "Artifact SHA-256 mismatch: expected "
                f"{expected_records_sha256.upper()} got {actual}"
            )
    if len(records) != expected_total_rows:
        raise ImportSafetyError(f"Expected {expected_total_rows} records, got {len(records)}")
    if not records:
        raise ImportSafetyError("Prepared artifact contains no records")
    for index, record in enumerate(records, start=1):
        missing = REQUIRED_RECORD_FIELDS - record.keys()
        if missing:
            raise ImportSafetyError(
                f"Artifact missing required fields at record {index}: {sorted(missing)}"
            )
    files = sorted({r["source_file_name"] for r in records})
    if len(files) != expected_file_count:
        raise ImportSafetyError(
            f"Expected {expected_file_count} source files, got {len(files)}: {files}"
        )
    ids = [_record_identity(r) for r in records]
    if len(set(ids)) != len(ids):
        raise ImportSafetyError("Duplicate source-row identities found in artifact")
    return {"records": len(records), "files": files, "unique_identities": len(set(ids))}


def default_provenance_context(
    *,
    repo_root: Path,
    artifact_path: Path,
    artifact_sha256: str,
    summary_path: Path | None = None,
    summary_sha256: str | None = None,
) -> ProvenanceContext:
    """Bind an accepted preparation artifact to the repository's pinned snapshot."""
    paths = default_paths(Path(repo_root))
    return ProvenanceContext(
        artifact_path=Path(artifact_path),
        artifact_sha256=artifact_sha256.upper(),
        source_root=paths["source_root"],
        archive_path=paths["archive_path"],
        inventory_csv=paths["inventory_csv"],
        archive_sha256=EXPECTED_ARCHIVE_SHA256.upper(),
        expected_pond_csv_count=EXPECTED_POND_CSV_COUNT,
        expected_total_data_rows=EXPECTED_TOTAL_DATA_ROWS,
        summary_path=Path(summary_path) if summary_path is not None else None,
        summary_sha256=summary_sha256.upper() if summary_sha256 is not None else None,
    )


def _verify_record_set(
    records: list[dict[str, Any]],
    *,
    snapshot: str,
    manifest: list[tuple[str, str, int]],
    expected_total_rows: int,
    label: str,
) -> dict[str, Any]:
    if len(records) != expected_total_rows:
        raise ImportSafetyError(
            f"{label}: expected {expected_total_rows} records, got {len(records)}"
        )
    if not records:
        raise ImportSafetyError(f"{label}: no records")
    for index, record in enumerate(records, start=1):
        missing = REQUIRED_RECORD_FIELDS - record.keys()
        if missing:
            raise ImportSafetyError(
                f"{label}: missing required fields at record {index}: {sorted(missing)}"
            )

    identities = [_record_identity(r) for r in records]
    if len(set(identities)) != len(identities):
        raise ImportSafetyError(f"{label}: duplicate source-row identities")

    snapshots = {r["dataset_snapshot_sha256"] for r in records}
    if snapshots != {snapshot}:
        raise ImportSafetyError(
            f"{label}: snapshot identity mismatch: expected {snapshot}, got {sorted(snapshots)}"
        )

    files = {r["source_file_name"] for r in records}
    expected_files = {name for name, _, _ in manifest}
    if files != expected_files:
        raise ImportSafetyError(
            f"{label}: source file set mismatch: "
            f"missing={sorted(expected_files - files)}, unexpected={sorted(files - expected_files)}"
        )

    by_file: dict[str, list[dict[str, Any]]] = {}
    for record in records:
        by_file.setdefault(record["source_file_name"], []).append(record)

    for name, expected_sha, expected_rows in manifest:
        rows = by_file[name]
        if len(rows) != expected_rows:
            raise ImportSafetyError(
                f"{label}: row count mismatch for {name}: expected {expected_rows}, got {len(rows)}"
            )
        hashes = {r["source_file_sha256"] for r in rows}
        if hashes != {expected_sha}:
            raise ImportSafetyError(
                f"{label}: source file hash mismatch for {name}: "
                f"expected {expected_sha}, got {sorted(hashes)}"
            )
        pond_ids = {r["source_pond_id"] for r in rows}
        expected_pond_id = Path(name).stem
        if pond_ids != {expected_pond_id}:
            raise ImportSafetyError(
                f"{label}: pond identity mismatch for {name}: "
                f"expected {expected_pond_id}, got {sorted(pond_ids)}"
            )
        row_numbers = sorted(int(r["source_row_number"]) for r in rows)
        if row_numbers != list(range(1, expected_rows + 1)):
            raise ImportSafetyError(f"{label}: invalid source-row numbers for {name}")

    return {
        "records": len(records),
        "files": sorted(files),
        "unique_identities": len(set(identities)),
    }


def verify_import_provenance(
    records: list[dict[str, Any]], *, provenance: ProvenanceContext
) -> dict[str, Any]:
    """Establish artifact, snapshot and source-manifest provenance before import."""
    context = provenance
    artifact = Path(context.artifact_path)
    if not artifact.is_file():
        raise ImportSafetyError(f"Prepared artifact not found: {artifact}")
    artifact_hash = sha256_file(artifact)
    if artifact_hash != context.artifact_sha256.upper():
        raise ImportSafetyError(
            "Prepared artifact SHA-256 mismatch: expected "
            f"{context.artifact_sha256.upper()}, got {artifact_hash}"
        )

    if context.summary_path is not None:
        summary_path = Path(context.summary_path)
        if not summary_path.is_file():
            raise ImportSafetyError(f"Preparation summary not found: {summary_path}")
        if context.summary_sha256 is None:
            raise ImportSafetyError("Summary SHA-256 was not supplied for verification")
        summary_hash = sha256_file(summary_path)
        if summary_hash != context.summary_sha256.upper():
            raise ImportSafetyError(
                "Preparation summary SHA-256 mismatch: expected "
                f"{context.summary_sha256.upper()}, got {summary_hash}"
            )
        try:
            summary = json.loads(summary_path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeError) as exc:
            raise ImportSafetyError(f"Preparation summary is not valid JSON: {exc}") from exc
        expected_summary = {
            "dataset_snapshot_sha256": context.archive_sha256.upper(),
            "records_file_sha256": context.artifact_sha256.upper(),
            "actual_pond_csv_count": context.expected_pond_csv_count,
            "actual_total_data_rows": context.expected_total_data_rows,
        }
        for key, value in expected_summary.items():
            if summary.get(key) != value:
                raise ImportSafetyError(
                    f"Preparation summary metadata mismatch for {key}: "
                    f"expected {value}, got {summary.get(key)!r}"
                )

    try:
        verification = verify_snapshot_identity(
            source_root=Path(context.source_root),
            archive_path=Path(context.archive_path),
            inventory_csv=Path(context.inventory_csv),
            expected_archive_sha256=context.archive_sha256.upper(),
            expected_pond_count=context.expected_pond_csv_count,
            expected_total_rows=context.expected_total_data_rows,
        )
    except Exception as exc:
        raise ImportSafetyError(f"Source snapshot verification failed: {exc}") from exc

    snapshot = verification["archive_sha256"]
    manifest = [
        (item["file_name"], item["sha256"].upper(), item["expected_data_rows"])
        for item in verification["files"]
    ]
    csv_dir = Path(context.source_root) / "csv"
    actual_pond_files = (
        {path.name for path in csv_dir.glob("ara2_*.csv")} if csv_dir.exists() else set()
    )
    expected_pond_files = {name for name, _, _ in manifest}
    if actual_pond_files != expected_pond_files:
        raise ImportSafetyError(
            "Source pond CSV set mismatch: "
            f"missing={sorted(expected_pond_files - actual_pond_files)}, "
            f"unexpected={sorted(actual_pond_files - expected_pond_files)}"
        )

    artifact_records = load_prepared_jsonl(artifact)
    common = {
        "snapshot": snapshot,
        "manifest": manifest,
        "expected_total_rows": context.expected_total_data_rows,
    }
    _verify_record_set(artifact_records, label="prepared artifact", **common)
    payload_meta = _verify_record_set(records, label="import payload", **common)

    # The payload must be exactly the verified artifact, field for field. Any
    # difference (including measurements/QC text not covered by the manifest)
    # means the caller is not importing the artifact that was just verified.
    artifact_signatures = {
        _record_identity(r): integrity_signature_from_record(r) for r in artifact_records
    }
    payload_signatures = {
        _record_identity(r): integrity_signature_from_record(r) for r in records
    }
    if artifact_signatures != payload_signatures:
        differing = sorted(
            str(identity)
            for identity in set(artifact_signatures) | set(payload_signatures)
            if artifact_signatures.get(identity) != payload_signatures.get(identity)
        )
        raise ImportSafetyError(
            "Import payload provenance does not match the verified prepared artifact: "
            f"differing identities={differing[:5]} (total {len(differing)})"
        )

    return {
        "dataset_snapshot_sha256": snapshot,
        "records": payload_meta["records"],
        "files": payload_meta["files"],
        "unique_identities": payload_meta["unique_identities"],
        "source_files_verified": len(manifest),
    }


def import_prepared_records(
    *,
    database_url: str,
    allowed_temp_root: Path,
    records: list[dict[str, Any]],
    provenance: ProvenanceContext,
    mode: str = "skip_existing",
) -> ImportResult:
    """Import verified prepared records into a disposable SQLite database."""
    if mode not in {"skip_existing", "fail_on_conflict"}:
        raise ImportSafetyError(f"Unsupported mode: {mode}")
    verify_import_provenance(records, provenance=provenance)

    engine, target = _make_engine(database_url, allowed_temp_root)
    ponds_inserted = 0
    readings_inserted = 0
    skipped = 0
    files = sorted({r["source_file_name"] for r in records})
    with Session(engine) as session:
        try:
            pond_ids: dict[str, int] = {}
            for r in records:
                pond_key = r["source_pond_id"]
                if pond_key not in pond_ids:
                    existing = session.execute(
                        select(Pond).where(Pond.source_pond_id == pond_key)
                    ).scalar_one_or_none()
                    if existing is None:
                        pond = Pond(source_pond_id=pond_key, display_name=None)
                        session.add(pond)
                        session.flush()
                        pond_ids[pond_key] = pond.id
                        ponds_inserted += 1
                    else:
                        pond_ids[pond_key] = existing.id

                ident = _record_identity(r)
                existing_row = session.execute(
                    select(WaterQualityReading).where(
                        WaterQualityReading.dataset_snapshot_sha256 == ident[0],
                        WaterQualityReading.source_file_name == ident[1],
                        WaterQualityReading.source_row_number == ident[2],
                    )
                ).scalar_one_or_none()
                if existing_row is not None:
                    if mode == "skip_existing":
                        # Compare the *stored* pond identity, never the incoming one.
                        existing_signature = integrity_signature_from_reading(existing_row)
                        new_signature = integrity_signature_from_record(r)
                        if existing_signature != new_signature:
                            differing = [
                                field
                                for field in INTEGRITY_FIELDS
                                if existing_signature[field] != new_signature[field]
                            ]
                            raise ImportSafetyError(
                                f"Conflicting payload for existing source-row identity {ident}: "
                                f"differing fields={differing}"
                            )
                        skipped += 1
                        continue
                    raise ImportSafetyError(f"Row already exists for identity {ident}")

                row = WaterQualityReading(
                    pond_id=pond_ids[pond_key],
                    dataset_snapshot_sha256=r["dataset_snapshot_sha256"],
                    source_file_name=r["source_file_name"],
                    source_file_sha256=r["source_file_sha256"],
                    source_row_number=int(r["source_row_number"]),
                    source_timestamp_text=r["source_timestamp_text"],
                    source_timezone_label=r.get("source_timezone_label"),
                    timestamp_timezone_status=r["timestamp_timezone_status"],
                    dissolved_oxygen_mg_l=_dec(r.get("dissolved_oxygen_mg_l")),
                    ph=_dec(r.get("ph")),
                    temperature_c=_dec(r.get("temperature_c")),
                    qc_flag_datetime_raw=r.get("qc_flag_datetime_raw"),
                    qc_flag_do_raw=r.get("qc_flag_do_raw"),
                    qc_flag_ph_raw=r.get("qc_flag_ph_raw"),
                    qc_datetime_status=r["qc_datetime_status"],
                    qc_datetime_reason=r.get("qc_datetime_reason"),
                    qc_do_status=r["qc_do_status"],
                    qc_do_reason=r.get("qc_do_reason"),
                    qc_ph_status=r["qc_ph_status"],
                    qc_ph_reason=r.get("qc_ph_reason"),
                    source_qc_status=r["source_qc_status"],
                    source_qc_reason=r.get("source_qc_reason"),
                    derived_quality_flags_json=r.get("derived_quality_flags_json"),
                    data_mode=r["data_mode"],
                    imported_at_utc=r["imported_at_utc"],
                )
                session.add(row)
                readings_inserted += 1

            session.commit()
        except Exception:
            session.rollback()
            raise
        finally:
            engine.dispose()

    try:
        final_target = resolve_sqlite_target(database_url)
    except DatabaseTargetError as exc:
        raise ImportSafetyError(str(exc)) from exc
    if not is_same_path(final_target.path, target.path):
        raise ImportSafetyError("Canonical database target changed during import")

    return ImportResult(
        db_path=str(target.path),
        records_read=len(records),
        ponds_inserted=ponds_inserted,
        readings_inserted=readings_inserted,
        skipped_existing_rows=skipped,
        source_files=files,
    )
