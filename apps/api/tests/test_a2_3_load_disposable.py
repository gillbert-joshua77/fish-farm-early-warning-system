"""A2.3 load + A2.4.1 integrity tests - disposable SQLite only.

SAFETY: uses only temp directories outside the repository and never touches the
protected A1 database (apps/api/var/fishfarm.db).
"""

from __future__ import annotations

import csv
import json
import os
import sqlite3
from dataclasses import replace
from decimal import Decimal
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import Session

from alembic import command
from app.data_prep.fwi_import import (
    INTEGRITY_FIELDS,
    ImportSafetyError,
    ProvenanceContext,
    assert_safe_disposable_db_target,
    default_provenance_context,
    import_prepared_records,
    integrity_signature_from_reading,
    integrity_signature_from_record,
    load_prepared_jsonl,
    verify_import_provenance,
    verify_prepared_artifact,
)
from app.data_prep.fwi_water_quality import (
    EXPECTED_HEADER,
    run_preparation_dry_run,
    sha256_file,
)
from app.db import PROTECTED_A1_DB_PATH, DatabaseTargetError, resolve_sqlite_target
from app.models import Base, WaterQualityReading

REPO_ROOT = Path(__file__).resolve().parents[3]
API_DIR = Path(__file__).resolve().parents[1]
ARTIFACT = Path(
    r"C:\Users\User\AppData\Local\Temp\finora_a2_3_prep_dryrun\run_001"
    r"\prepared_water_quality_readings.jsonl"
)
SUMMARY = Path(
    r"C:\Users\User\AppData\Local\Temp\finora_a2_3_prep_dryrun\run_001\dry_run_summary.json"
)
EXPECTED_ARTIFACT_SHA256 = "52FA8E291773AB6D0E2B45A84479195E11C07C52A58369C7A7984CB046C7FC9B"
EXPECTED_SUMMARY_SHA256 = "31A31BB93992A691FAD892C2789EFF881BD275D09213E41DA7EE5BD1EF083E5B"
EXPECTED_ROWS = 72750
EXPECTED_PONDS = 17

PROVENANCE_CRITICAL_FIELDS = frozenset(
    {
        "dataset_snapshot_sha256",
        "source_file_name",
        "source_file_sha256",
        "source_row_number",
        "source_pond_id",
    }
)
MUTABLE_FIELDS = sorted(set(INTEGRITY_FIELDS) - PROVENANCE_CRITICAL_FIELDS)

# One deliberately different, schema-valid-in-isolation value per persisted field.
FIELD_MUTATIONS: dict[str, object] = {
    "dataset_snapshot_sha256": "f" * 64,
    "source_file_name": "ara2_other.csv",
    "source_row_number": 99,
    "source_file_sha256": "e" * 64,
    "source_pond_id": "ara2_other",
    "source_timestamp_text": "2026-01-01 00:00:00",
    "source_timezone_label": "UTC",
    "timestamp_timezone_status": "verified",
    "dissolved_oxygen_mg_l": "9.99",
    "ph": "6.66",
    "temperature_c": "30.1",
    "qc_flag_datetime_raw": "time_gap_>20min",
    "qc_flag_do_raw": "DO_<0.1",
    "qc_flag_ph_raw": "pH_out_of_range",
    "qc_datetime_status": "WARNING",
    "qc_datetime_reason": "changed reason",
    "qc_do_status": "WARNING",
    "qc_do_reason": "changed reason",
    "qc_ph_status": "WARNING",
    "qc_ph_reason": "changed reason",
    "source_qc_status": "WARNING",
    "source_qc_reason": "changed reason",
    "derived_quality_flags_json": '[{"field":"ph","code":"CHANGED","reason":"changed"}]',
    "data_mode": "live_sensor",
    "imported_at_utc": "2026-12-16T00:00:00Z",
}


def _sha256(path: Path) -> str:
    return sha256_file(path)


def _alembic_config(db_path: Path) -> Config:
    cfg = Config(str(API_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path.as_posix()}")
    return cfg


def _upgrade(db_path: Path) -> None:
    command.upgrade(_alembic_config(db_path), "head")


def _engine(db_path: Path):
    engine = create_engine(f"sqlite:///{db_path.as_posix()}")

    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_connection, _connection_record):  # noqa: ANN001
        cur = dbapi_connection.cursor()
        try:
            cur.execute("PRAGMA foreign_keys=ON")
        finally:
            cur.close()

    return engine


def _create_schema(db_path: Path) -> None:
    engine = _engine(db_path)
    Base.metadata.create_all(engine)
    engine.dispose()


def _real_provenance() -> ProvenanceContext:
    return default_provenance_context(
        repo_root=REPO_ROOT,
        artifact_path=ARTIFACT,
        artifact_sha256=EXPECTED_ARTIFACT_SHA256,
        summary_path=SUMMARY,
        summary_sha256=EXPECTED_SUMMARY_SHA256,
    )


def _assert_artifact_verified() -> tuple[list[dict], ProvenanceContext]:
    assert ARTIFACT.exists(), f"Missing artifact: {ARTIFACT}"
    assert SUMMARY.exists(), f"Missing summary: {SUMMARY}"
    assert _sha256(ARTIFACT) == EXPECTED_ARTIFACT_SHA256
    assert _sha256(SUMMARY) == EXPECTED_SUMMARY_SHA256
    records = load_prepared_jsonl(ARTIFACT)
    meta = verify_prepared_artifact(
        records, expected_records_sha256=EXPECTED_ARTIFACT_SHA256, artifact_path=ARTIFACT
    )
    assert meta["records"] == EXPECTED_ROWS
    assert meta["unique_identities"] == EXPECTED_ROWS
    assert len(meta["files"]) == 17
    return records, _real_provenance()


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


def _two_rows() -> list[dict[str, str]]:
    return [_sample_row(), _sample_row(**{"Date/Time (IST)": "2025-12-14 02:30:00"})]


def _write_mini_csv(path: Path, rows: list[dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=EXPECTED_HEADER)
        writer.writeheader()
        writer.writerows(rows)


def _mini_provenance(
    tmp_path: Path,
    *,
    file_rows: dict[str, list[dict[str, str]]],
    label: str = "base",
    imported_at_utc: str = "2026-12-15T00:00:00Z",
    archive_bytes: bytes | None = None,
) -> tuple[ProvenanceContext, list[dict]]:
    base = tmp_path / label
    source_root = base / "src"
    csv_dir = source_root / "csv"
    csv_dir.mkdir(parents=True)
    inventory_rows = []
    for name, rows in file_rows.items():
        path = csv_dir / name
        _write_mini_csv(path, rows)
        inventory_rows.append(
            {
                "relative_path": f"csv/{name}",
                "category": "pond_timeseries",
                "bytes": str(path.stat().st_size),
                "sha256": sha256_file(path),
                "last_write_time_utc": "",
                "csv_header": " | ".join(EXPECTED_HEADER),
                "data_rows": str(len(rows)),
            }
        )
    inventory_csv = base / "file_inventory.csv"
    with inventory_csv.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=[
                "relative_path",
                "category",
                "bytes",
                "sha256",
                "last_write_time_utc",
                "csv_header",
                "data_rows",
            ],
        )
        writer.writeheader()
        writer.writerows(inventory_rows)
    archive = base / "archive.zip"
    payload = archive_bytes if archive_bytes is not None else f"mini-archive:{label}".encode()
    archive.write_bytes(payload)
    total_rows = sum(len(rows) for rows in file_rows.values())
    summary = run_preparation_dry_run(
        source_root=source_root,
        archive_path=archive,
        inventory_csv=inventory_csv,
        output_dir=base / "out",
        expected_archive_sha256=sha256_file(archive),
        expected_pond_count=len(file_rows),
        expected_total_rows=total_rows,
        imported_at_utc=imported_at_utc,
    )
    context = ProvenanceContext(
        artifact_path=Path(summary["records_file"]),
        artifact_sha256=summary["records_file_sha256"],
        source_root=source_root,
        archive_path=archive,
        inventory_csv=inventory_csv,
        archive_sha256=summary["dataset_snapshot_sha256"],
        expected_pond_csv_count=len(file_rows),
        expected_total_data_rows=total_rows,
        summary_path=Path(summary["summary_file"]),
        summary_sha256=summary["summary_file_sha256"],
    )
    return context, load_prepared_jsonl(context.artifact_path)


def _rewrite_artifact(
    context: ProvenanceContext, records: list[dict], *, name: str = "mutated"
) -> ProvenanceContext:
    path = context.artifact_path.parent / f"{name}.jsonl"
    with path.open("w", encoding="utf-8", newline="\n") as f:
        for record in records:
            f.write(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n")
    return replace(
        context,
        artifact_path=path,
        artifact_sha256=sha256_file(path),
        summary_path=None,
        summary_sha256=None,
    )


def _import(
    tmp_path: Path, context: ProvenanceContext, records: list[dict], *, db_name: str = "test.db"
):
    allowed = tmp_path / "allowed"
    allowed.mkdir(exist_ok=True)
    db_path = allowed / db_name
    _create_schema(db_path)
    url = f"sqlite:///{db_path.as_posix()}"
    result = import_prepared_records(
        database_url=url,
        allowed_temp_root=allowed,
        records=records,
        provenance=context,
    )
    return result, db_path, allowed, url


# ---------------------------------------------------------------------------
# Real accepted-artifact verification (no database)
# ---------------------------------------------------------------------------


def test_artifact_and_source_verification_preconditions() -> None:
    records, provenance = _assert_artifact_verified()
    report = verify_import_provenance(records, provenance=provenance)
    assert report["records"] == EXPECTED_ROWS
    assert report["unique_identities"] == EXPECTED_ROWS
    assert report["source_files_verified"] == 17
    assert report["dataset_snapshot_sha256"] == provenance.archive_sha256

    files = {r["source_file_name"] for r in records}
    assert len(files) == 17
    ids = {
        (r["dataset_snapshot_sha256"], r["source_file_name"], r["source_row_number"])
        for r in records
    }
    assert len(ids) == 72750


# ---------------------------------------------------------------------------
# Database path safety
# ---------------------------------------------------------------------------


def test_protected_db_and_outside_temp_root_guards(tmp_path: Path) -> None:
    allowed = tmp_path / "allowed"
    allowed.mkdir()
    with pytest.raises(ImportSafetyError):
        assert_safe_disposable_db_target(f"sqlite:///{PROTECTED_A1_DB_PATH.as_posix()}", allowed)
    outside = tmp_path / "outside.db"
    with pytest.raises(ImportSafetyError, match="outside allowed temp root"):
        assert_safe_disposable_db_target(f"sqlite:///{outside.as_posix()}", allowed)
    inside = allowed / "ok.db"
    p = assert_safe_disposable_db_target(f"sqlite:///{inside.as_posix()}", allowed)
    assert p == inside.resolve()
    # Canonical resolver agrees with the guard for a legal target.
    assert resolve_sqlite_target(f"sqlite:///{inside.as_posix()}").path == inside.resolve()


def test_path_guard_rejects_unsafe_urls(tmp_path: Path) -> None:
    allowed = tmp_path / "allowed"
    allowed.mkdir()
    outside = tmp_path / "outside.db"
    protected = PROTECTED_A1_DB_PATH
    unsafe = [
        "postgresql://localhost/fishfarm",
        "sqlite://user:secret@localhost/fishfarm.db",
        "sqlite://",
        "sqlite:///",
        "sqlite:///:memory:",
        f"sqlite:///{allowed.as_posix()}/ok.db?mode=ro",
        f"sqlite:///{allowed.as_posix()}/ok.db#fragment",
        f"sqlite:///{allowed.as_posix()}/bad%ZZ.db",
        f"sqlite:///{allowed.as_posix()}/encoded%25.db",
        f"sqlite:///{outside.as_posix()}",
        f"sqlite:///{(allowed / '..' / 'outside.db').as_posix()}",
        f"sqlite:///{protected.as_posix()}",
        f"sqlite:///{str(protected).upper()}",
    ]
    for url in unsafe:
        with pytest.raises(ImportSafetyError):
            assert_safe_disposable_db_target(url, allowed)
    # Positive control: supported SQLite driver spelling is accepted.
    assert_safe_disposable_db_target(f"sqlite+pysqlite:///{allowed.as_posix()}/ok.db", allowed)


def test_case_and_dot_segment_targets_are_canonicalised(tmp_path: Path) -> None:
    allowed = tmp_path / "allowed"
    (allowed / "sub").mkdir(parents=True)
    raw = f"sqlite:///{(allowed / 'sub' / '..' / 'canon.db').as_posix()}"
    assert assert_safe_disposable_db_target(raw, allowed) == (allowed / "canon.db").resolve()
    if os.name == "nt":
        case_url = f"sqlite:///{str(allowed).upper()}/case.db"
        assert assert_safe_disposable_db_target(case_url, allowed) == (
            allowed / "case.db"
        ).resolve()


def test_symlink_escape_rejected(tmp_path: Path) -> None:
    allowed = tmp_path / "allowed"
    allowed.mkdir()
    outside = tmp_path / "outside.db"
    outside.write_bytes(b"not a database")
    link = allowed / "link.db"
    try:
        link.symlink_to(outside)
    except (OSError, NotImplementedError) as exc:  # Windows privilege may block symlinks.
        pytest.skip(f"symlink creation not supported here: {exc}")
    with pytest.raises(ImportSafetyError):
        assert_safe_disposable_db_target(f"sqlite:///{link.as_posix()}", allowed)


def test_hardlink_alias_of_protected_target_rejected(tmp_path: Path, monkeypatch) -> None:
    protected = tmp_path / "protected.db"
    protected.write_bytes(b"")
    allowed = tmp_path / "allowed"
    allowed.mkdir()
    alias = allowed / "alias.db"
    try:
        os.link(protected, alias)
    except (OSError, NotImplementedError) as exc:  # Some filesystems disallow links.
        pytest.skip(f"hardlink creation not supported here: {exc}")

    import app.db as db_module

    monkeypatch.setattr(db_module, "PROTECTED_A1_DB_PATH", protected.resolve())
    with pytest.raises(DatabaseTargetError, match="protected A1 database"):
        resolve_sqlite_target(f"sqlite:///{alias.as_posix()}")


def test_importer_uses_canonical_engine_url_and_shared_guard(tmp_path: Path, monkeypatch) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    allowed = tmp_path / "allowed"
    (allowed / "sub").mkdir(parents=True)
    db_path = allowed / "canon.db"
    _create_schema(db_path)

    import app.data_prep.fwi_import as fwi_import

    real_create_engine = fwi_import.create_engine
    real_guard = fwi_import.assert_safe_disposable_db_target
    captured_urls: list[str] = []
    guard_calls: list[str] = []

    def capture_engine(url, *args, **kwargs):  # noqa: ANN001
        captured_urls.append(url)
        return real_create_engine(url, *args, **kwargs)

    def counting_guard(url, root):  # noqa: ANN001
        guard_calls.append(url)
        return real_guard(url, root)

    monkeypatch.setattr(fwi_import, "create_engine", capture_engine)
    monkeypatch.setattr(fwi_import, "assert_safe_disposable_db_target", counting_guard)

    raw_url = f"sqlite:///{(allowed / 'sub' / '..' / 'canon.db').as_posix()}"
    result = import_prepared_records(
        database_url=raw_url,
        allowed_temp_root=allowed,
        records=records,
        provenance=context,
    )
    canonical_url = f"sqlite:///{db_path.resolve().as_posix()}"
    assert captured_urls == [canonical_url]
    assert result.db_path == str(db_path.resolve())
    # First call validates the caller-supplied URL; every connection route that
    # follows (pre-engine + do_connect) uses the canonical URL only.
    assert guard_calls[0] == raw_url
    assert len(guard_calls) >= 2
    assert set(guard_calls[1:]) == {canonical_url}


# ---------------------------------------------------------------------------
# Duplicate identity / transaction integrity
# ---------------------------------------------------------------------------


def test_identical_replay_is_idempotent_mini(tmp_path: Path) -> None:
    context, records = _mini_provenance(
        tmp_path,
        file_rows={"ara2_a.csv": _two_rows()},
    )
    first, db_path, allowed, url = _import(tmp_path, context, records)
    second = import_prepared_records(
        database_url=url, allowed_temp_root=allowed, records=records, provenance=context
    )
    assert first.readings_inserted == 2
    assert second.readings_inserted == 0
    assert second.skipped_existing_rows == 2
    engine = _engine(db_path)
    with Session(engine) as session:
        assert session.query(WaterQualityReading).count() == 2
    engine.dispose()


def test_integrity_signature_matches_round_tripped_row(tmp_path: Path) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    _, db_path, _, _ = _import(tmp_path, context, records)
    engine = _engine(db_path)
    with Session(engine) as session:
        row = session.query(WaterQualityReading).one()
        assert integrity_signature_from_reading(row) == integrity_signature_from_record(records[0])
    engine.dispose()


@pytest.mark.parametrize("field", sorted(INTEGRITY_FIELDS))
def test_integrity_signature_covers_every_persisted_field(tmp_path: Path, field: str) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    base = records[0]
    base_signature = integrity_signature_from_record(base)
    mutated = dict(base)
    mutated[field] = FIELD_MUTATIONS[field]
    assert integrity_signature_from_record(mutated) != base_signature, f"{field} was not compared"


@pytest.mark.parametrize("field", MUTABLE_FIELDS)
def test_conflicting_replay_of_each_mutable_field_rolls_back(tmp_path: Path, field: str) -> None:
    context, records = _mini_provenance(
        tmp_path,
        file_rows={"ara2_a.csv": _two_rows()},
    )
    _, db_path, allowed, url = _import(tmp_path, context, records)
    original = dict(records[0])
    mutated = [dict(r) for r in records]
    mutated[0][field] = FIELD_MUTATIONS[field]
    # A corrected re-export is a different artifact with the same source-row
    # identities; provenance accepts it and duplicate comparison must reject it.
    mutated_context = _rewrite_artifact(context, mutated, name=f"conflict_{field}")
    with pytest.raises(ImportSafetyError, match="Conflicting payload"):
        import_prepared_records(
            database_url=url,
            allowed_temp_root=allowed,
            records=mutated,
            provenance=mutated_context,
        )
    engine = _engine(db_path)
    with Session(engine) as session:
        assert session.query(WaterQualityReading).count() == 2
        stored = session.query(WaterQualityReading).filter_by(source_row_number=1).one()
        assert integrity_signature_from_reading(stored) == integrity_signature_from_record(original)
    engine.dispose()


@pytest.mark.parametrize("field", sorted(PROVENANCE_CRITICAL_FIELDS))
def test_provenance_critical_replay_rejected_before_write(tmp_path: Path, field: str) -> None:
    context, records = _mini_provenance(
        tmp_path,
        file_rows={"ara2_a.csv": _two_rows()},
    )
    _, db_path, allowed, url = _import(tmp_path, context, records)
    mutated = [dict(r) for r in records]
    mutated[0][field] = FIELD_MUTATIONS[field]
    with pytest.raises(ImportSafetyError):
        import_prepared_records(
            database_url=url, allowed_temp_root=allowed, records=mutated, provenance=context
        )
    engine = _engine(db_path)
    with Session(engine) as session:
        assert session.query(WaterQualityReading).count() == 2
    engine.dispose()


def test_late_batch_failure_rolls_back_earlier_inserts_in_same_transaction(tmp_path: Path) -> None:
    shared_archive = b"shared-archive-bytes"
    row1 = _sample_row()
    row2 = _sample_row(**{"Date/Time (IST)": "2025-12-14 02:30:00"})
    row3 = _sample_row(**{"Date/Time (IST)": "2025-12-14 02:45:00"})
    seed_context, seed_records = _mini_provenance(
        tmp_path,
        file_rows={"ara2_a.csv": [row1]},
        label="seed",
        archive_bytes=shared_archive,
    )
    _, db_path, allowed, url = _import(tmp_path, seed_context, seed_records, db_name="late.db")

    batch_context, batch_records = _mini_provenance(
        tmp_path,
        file_rows={"ara2_a.csv": [row1, row2, row3]},
        label="batch",
        archive_bytes=shared_archive,
    )
    assert batch_context.archive_sha256 == seed_context.archive_sha256
    by_row = {int(r["source_row_number"]): r for r in batch_records}
    conflict = dict(by_row[1])
    conflict["ph"] = "1.23"
    # Row 1 (already stored) is deliberately last, so rows 2 and 3 insert first.
    ordered = [dict(by_row[2]), dict(by_row[3]), conflict]
    mutated_context = _rewrite_artifact(batch_context, ordered, name="late_batch")
    with pytest.raises(ImportSafetyError, match="Conflicting payload"):
        import_prepared_records(
            database_url=url,
            allowed_temp_root=allowed,
            records=ordered,
            provenance=mutated_context,
        )
    engine = _engine(db_path)
    with Session(engine) as session:
        rows = (
            session.query(WaterQualityReading)
            .order_by(WaterQualityReading.source_row_number)
            .all()
        )
        assert [r.source_row_number for r in rows] == [1]
        assert rows[0].ph == Decimal("8.53")
    engine.dispose()


def test_duplicate_timestamps_remain_distinct_records(tmp_path: Path) -> None:
    context, records = _mini_provenance(
        tmp_path,
        file_rows={
            "ara2_a.csv": [
                _sample_row(**{"DO (mg/L)": "1.0"}),
                _sample_row(**{"DO (mg/L)": "2.0"}),
            ]
        },
    )
    _, db_path, _, _ = _import(tmp_path, context, records)
    engine = _engine(db_path)
    with Session(engine) as session:
        rows = (
            session.query(WaterQualityReading)
            .order_by(WaterQualityReading.source_row_number)
            .all()
        )
        assert [r.source_timestamp_text for r in rows] == [
            "2025-12-14 02:15:00",
            "2025-12-14 02:15:00",
        ]
        assert [r.dissolved_oxygen_mg_l for r in rows] == [Decimal("1.0"), Decimal("2.0")]
    engine.dispose()


# ---------------------------------------------------------------------------
# Provenance verification
# ---------------------------------------------------------------------------


def test_provenance_rejects_missing_source_file(tmp_path: Path) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    (context.source_root / "csv" / "ara2_a.csv").unlink()
    with pytest.raises(ImportSafetyError, match="Missing source file"):
        verify_import_provenance(records, provenance=context)


def test_provenance_rejects_unexpected_source_file(tmp_path: Path) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    _write_mini_csv(context.source_root / "csv" / "ara2_zzz.csv", [_sample_row()])
    with pytest.raises(ImportSafetyError, match="Source pond CSV set mismatch"):
        verify_import_provenance(records, provenance=context)


def test_provenance_rejects_incorrect_source_hash(tmp_path: Path) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    csv_path = context.source_root / "csv" / "ara2_a.csv"
    csv_path.write_bytes(csv_path.read_bytes() + b"x")
    with pytest.raises(ImportSafetyError, match="hash mismatch"):
        verify_import_provenance(records, provenance=context)


def test_provenance_rejects_incorrect_source_row_counts(tmp_path: Path) -> None:
    context, records = _mini_provenance(
        tmp_path,
        file_rows={
            "ara2_a.csv": _two_rows(),
            "ara2_b.csv": _two_rows(),
        },
    )
    # Keep the total row count unchanged while making per-file counts wrong.
    inventory = context.inventory_csv.read_text(encoding="utf-8").splitlines()
    out = []
    for line in inventory:
        if line.startswith("csv/ara2_a.csv"):
            line = line.rsplit(",", 1)[0] + ",3"
        elif line.startswith("csv/ara2_b.csv"):
            line = line.rsplit(",", 1)[0] + ",1"
        out.append(line)
    context.inventory_csv.write_text("\n".join(out) + "\n", encoding="utf-8")
    with pytest.raises(ImportSafetyError, match="row count mismatch"):
        verify_import_provenance(records, provenance=context)


def test_provenance_rejects_snapshot_mismatch(tmp_path: Path) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    mismatched = replace(
        context, archive_sha256="0" * 64, summary_path=None, summary_sha256=None
    )
    with pytest.raises(ImportSafetyError, match="Archive SHA-256 mismatch"):
        verify_import_provenance(records, provenance=mismatched)


def test_provenance_rejects_record_snapshot_mismatch(tmp_path: Path) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    mutated = [dict(r) for r in records]
    mutated[0]["dataset_snapshot_sha256"] = "d" * 64
    context = _rewrite_artifact(context, mutated, name="wrong_snapshot")
    with pytest.raises(ImportSafetyError, match="snapshot identity mismatch"):
        verify_import_provenance(mutated, provenance=context)


def test_provenance_rejects_incorrect_prepared_metadata(tmp_path: Path) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    summary = json.loads(context.summary_path.read_text(encoding="utf-8"))
    summary["records_file_sha256"] = "0" * 64
    mutated_summary = context.summary_path.parent / "mutated_summary.json"
    mutated_summary.write_text(json.dumps(summary), encoding="utf-8")
    context = replace(
        context,
        summary_path=mutated_summary,
        summary_sha256=sha256_file(mutated_summary),
    )
    with pytest.raises(ImportSafetyError, match="summary metadata mismatch"):
        verify_import_provenance(records, provenance=context)


def test_provenance_rejects_duplicate_source_row_identities(tmp_path: Path) -> None:
    context, records = _mini_provenance(
        tmp_path,
        file_rows={"ara2_a.csv": _two_rows()},
    )
    mutated = [dict(r) for r in records]
    for field in ("dataset_snapshot_sha256", "source_file_name", "source_row_number"):
        mutated[1][field] = mutated[0][field]
    context = _rewrite_artifact(context, mutated, name="duplicate_ids")
    with pytest.raises(ImportSafetyError, match="duplicate source-row identities"):
        verify_import_provenance(mutated, provenance=context)


def test_provenance_rejects_invalid_source_row_numbers(tmp_path: Path) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    mutated = [dict(r) for r in records]
    mutated[0]["source_row_number"] = 99
    context = _rewrite_artifact(context, mutated, name="bad_row_numbers")
    with pytest.raises(ImportSafetyError, match="invalid source-row numbers"):
        verify_import_provenance(mutated, provenance=context)


def test_provenance_rejects_payload_that_differs_from_artifact(tmp_path: Path) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    mutated = [dict(r) for r in records]
    mutated[0]["source_pond_id"] = "ara2_other"
    with pytest.raises(ImportSafetyError, match="pond identity mismatch"):
        verify_import_provenance(mutated, provenance=context)


def test_provenance_rejects_measurement_tampering(tmp_path: Path) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    mutated = [dict(r) for r in records]
    mutated[0]["dissolved_oxygen_mg_l"] = "1.11"
    with pytest.raises(ImportSafetyError, match="payload provenance does not match"):
        verify_import_provenance(mutated, provenance=context)


def test_provenance_rejects_wrong_artifact_hash(tmp_path: Path) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": [_sample_row()]})
    with pytest.raises(ImportSafetyError, match="artifact SHA-256 mismatch"):
        verify_import_provenance(records, provenance=replace(context, artifact_sha256="0" * 64))


def test_provenance_rejects_missing_required_field_in_later_record(tmp_path: Path) -> None:
    context, records = _mini_provenance(tmp_path, file_rows={"ara2_a.csv": _two_rows()})
    mutated = [dict(r) for r in records]
    del mutated[1]["qc_do_reason"]
    context = _rewrite_artifact(context, mutated, name="missing_field")
    with pytest.raises(ImportSafetyError, match="missing required fields"):
        verify_import_provenance(mutated, provenance=context)


# ---------------------------------------------------------------------------
# Full accepted-artifact load on disposable databases
# ---------------------------------------------------------------------------


def test_full_load_72k_disposable_db_and_counts_and_integrity(tmp_path: Path) -> None:
    records, provenance = _assert_artifact_verified()
    allowed = tmp_path / "allowed"
    allowed.mkdir()
    db_path = allowed / "a23_load_test.db"
    assert not db_path.exists()
    _upgrade(db_path)

    result = import_prepared_records(
        database_url=f"sqlite:///{db_path.as_posix()}",
        allowed_temp_root=allowed,
        records=records,
        provenance=provenance,
    )
    assert result.records_read == EXPECTED_ROWS
    assert result.readings_inserted == EXPECTED_ROWS
    assert result.ponds_inserted == EXPECTED_PONDS
    assert result.skipped_existing_rows == 0
    assert len(result.source_files) == 17

    engine = _engine(db_path)
    with engine.connect() as conn:
        pond_count = conn.execute(text("SELECT COUNT(*) FROM ponds")).scalar_one()
        reading_count = conn.execute(
            text("SELECT COUNT(*) FROM water_quality_readings")
        ).scalar_one()
        distinct_files = conn.execute(
            text("SELECT COUNT(DISTINCT source_file_name) FROM water_quality_readings")
        ).scalar_one()
        distinct_ponds = conn.execute(
            text("SELECT COUNT(DISTINCT pond_id) FROM water_quality_readings")
        ).scalar_one()
        fk_violations = conn.execute(text("PRAGMA foreign_key_check")).fetchall()
        dupes = conn.execute(text("""
            SELECT dataset_snapshot_sha256, source_file_name, source_row_number, COUNT(*)
            FROM water_quality_readings
            GROUP BY dataset_snapshot_sha256, source_file_name, source_row_number
            HAVING COUNT(*) > 1
        """)).fetchall()
    engine.dispose()

    assert pond_count == 17
    assert reading_count == 72750
    assert distinct_files == 17
    assert distinct_ponds == 17
    assert fk_violations == []
    assert dupes == []

    assert PROTECTED_A1_DB_PATH.exists()
    assert PROTECTED_A1_DB_PATH.stat().st_size == 0


def test_decimal_zero_null_raw_qc_derived_flags_and_duplicate_timestamps_preserved(
    tmp_path: Path,
) -> None:
    records, provenance = _assert_artifact_verified()
    allowed = tmp_path / "allowed"
    allowed.mkdir()
    db_path = allowed / "a23_load_test.db"
    _upgrade(db_path)
    import_prepared_records(
        database_url=f"sqlite:///{db_path.as_posix()}",
        allowed_temp_root=allowed,
        records=records,
        provenance=provenance,
    )

    engine = _engine(db_path)
    with Session(engine) as session:
        zero = (
            session.query(WaterQualityReading)
            .filter_by(source_file_name="ara2_0677080b.csv", source_row_number=1720)
            .one()
        )
        null_row = session.query(WaterQualityReading).filter(
            (WaterQualityReading.dissolved_oxygen_mg_l.is_(None)) |
            (WaterQualityReading.ph.is_(None)) |
            (WaterQualityReading.temperature_c.is_(None))
        ).first()
        dup_rows = session.query(WaterQualityReading).filter_by(
            source_file_name='ara2_3ed4df8e.csv', source_timestamp_text='2025-12-23 09:30:00'
        ).order_by(WaterQualityReading.source_row_number).all()
        fly = (
            session.query(WaterQualityReading)
            .filter_by(qc_flag_datetime_raw="flyover_window")
            .first()
        )
        dec_row = (
            session.query(WaterQualityReading)
            .filter_by(source_file_name="ara2_0677080b.csv", source_row_number=1)
            .one()
        )

    engine.dispose()

    assert zero.dissolved_oxygen_mg_l == Decimal('0')
    assert zero.ph == Decimal('0')
    assert zero.temperature_c == Decimal('0')
    assert all(
        isinstance(v, Decimal)
        for v in (zero.dissolved_oxygen_mg_l, zero.ph, zero.temperature_c)
    )
    assert zero.qc_flag_do_raw == 'DO_<0.1'
    assert zero.qc_flag_ph_raw == 'pH_out_of_range; pH_jump_>1'
    assert zero.qc_do_status == 'WARNING'
    assert zero.qc_ph_status == 'WARNING'
    assert zero.source_qc_status == 'WARNING'
    derived = json.loads(zero.derived_quality_flags_json)
    assert {d['field'] for d in derived} == {'dissolved_oxygen_mg_l', 'ph', 'temperature_c'}

    assert null_row is None

    assert len(dup_rows) == 2
    assert dup_rows[0].source_row_number == 890 and dup_rows[1].source_row_number == 891
    assert dup_rows[0].source_timestamp_text == '2025-12-23 09:30:00'
    assert dup_rows[1].source_timestamp_text == '2025-12-23 09:30:00'
    assert dup_rows[0].dissolved_oxygen_mg_l == Decimal('2.16')
    assert dup_rows[1].dissolved_oxygen_mg_l == Decimal('2.57')
    assert isinstance(dup_rows[0].dissolved_oxygen_mg_l, Decimal)

    assert fly is not None
    assert fly.qc_flag_datetime_raw == 'flyover_window'
    assert fly.qc_datetime_status == 'WARNING'
    assert 'Unmapped source QC flag' in (fly.qc_datetime_reason or '')

    assert dec_row.dissolved_oxygen_mg_l == Decimal('5.69')
    assert dec_row.ph == Decimal('8.53')
    assert dec_row.temperature_c == Decimal('25.2')
    assert not isinstance(dec_row.dissolved_oxygen_mg_l, float)
    assert isinstance(dec_row.dissolved_oxygen_mg_l, Decimal)

    assert PROTECTED_A1_DB_PATH.stat().st_size == 0


def test_same_snapshot_rerun_is_idempotent_no_duplicates(tmp_path: Path) -> None:
    records, provenance = _assert_artifact_verified()
    allowed = tmp_path / "allowed"
    allowed.mkdir()
    db_path = allowed / "a23_load_test.db"
    _upgrade(db_path)
    url = f"sqlite:///{db_path.as_posix()}"

    r1 = import_prepared_records(
        database_url=url, allowed_temp_root=allowed, records=records, provenance=provenance
    )
    r2 = import_prepared_records(
        database_url=url, allowed_temp_root=allowed, records=records, provenance=provenance
    )

    assert r1.readings_inserted == 72750
    assert r2.readings_inserted == 0
    assert r2.skipped_existing_rows == 72750

    engine = _engine(db_path)
    with engine.connect() as conn:
        count = conn.execute(text("SELECT COUNT(*) FROM water_quality_readings")).scalar_one()
        ponds = conn.execute(text("SELECT COUNT(*) FROM ponds")).scalar_one()
    engine.dispose()
    assert count == 72750
    assert ponds == 17
    assert PROTECTED_A1_DB_PATH.stat().st_size == 0


def test_different_snapshot_does_not_overwrite_existing_data(tmp_path: Path) -> None:
    context_a, records_a = _mini_provenance(
        tmp_path,
        file_rows={"ara2_a.csv": [_sample_row()]},
        label="snapshot_a",
        archive_bytes=b"snapshot-a",
    )
    _, db_path, allowed, url = _import(tmp_path, context_a, records_a)
    context_b, records_b = _mini_provenance(
        tmp_path,
        file_rows={"ara2_a.csv": [_sample_row(**{"DO (mg/L)": "6.00"})]},
        label="snapshot_b",
        archive_bytes=b"snapshot-b",
    )
    assert context_a.archive_sha256 != context_b.archive_sha256
    result_b = import_prepared_records(
        database_url=url, allowed_temp_root=allowed, records=records_b, provenance=context_b
    )
    assert result_b.readings_inserted == 1

    engine = _engine(db_path)
    with Session(engine) as session:
        rows = session.query(WaterQualityReading).order_by(WaterQualityReading.id).all()
        assert len(rows) == 2
        assert {r.dataset_snapshot_sha256 for r in rows} == {
            context_a.archive_sha256,
            context_b.archive_sha256,
        }
        original = [r for r in rows if r.dataset_snapshot_sha256 == context_a.archive_sha256][0]
        assert original.dissolved_oxygen_mg_l == Decimal("5.69")
    engine.dispose()
    assert PROTECTED_A1_DB_PATH.stat().st_size == 0


def test_migration_upgrade_downgrade_reupgrade_on_disposable_temp_db(tmp_path: Path) -> None:
    allowed = tmp_path / "allowed"
    allowed.mkdir()
    db_path = allowed / "mig.db"
    url = f"sqlite:///{db_path.as_posix()}"
    assert_safe_disposable_db_target(url, allowed)

    command.upgrade(_alembic_config(db_path), "head")
    conn = sqlite3.connect(db_path)
    try:
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert {"ponds", "water_quality_readings", "alembic_version"}.issubset(tables)
    finally:
        conn.close()

    command.downgrade(_alembic_config(db_path), "base")
    conn = sqlite3.connect(db_path)
    try:
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert "ponds" not in tables
        assert "water_quality_readings" not in tables
    finally:
        conn.close()

    command.upgrade(_alembic_config(db_path), "head")
    conn = sqlite3.connect(db_path)
    try:
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert "ponds" in tables
        assert "water_quality_readings" in tables
    finally:
        conn.close()

    assert PROTECTED_A1_DB_PATH.stat().st_size == 0
