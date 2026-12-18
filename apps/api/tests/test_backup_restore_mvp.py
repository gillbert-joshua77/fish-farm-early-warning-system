"""BLK-02 backup/restore MVP tests - unique disposable SQLite databases only."""

from __future__ import annotations

import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

import pytest
from alembic.config import Config

from alembic import command
from app import backup_restore as br
from app.db import PROTECTED_A1_DB_PATH

API_DIR = Path(__file__).resolve().parents[1]


def _url(path: Path) -> str:
    return f"sqlite:///{path.as_posix()}"


@pytest.fixture
def disposable_root():
    root = Path(tempfile.mkdtemp(prefix="finora_a2_4_blk02_"))
    try:
        yield root
    finally:
        shutil.rmtree(root, ignore_errors=True)


def _create_source_database(root: Path) -> Path:
    source_dir = root / "disposable_source"
    source_dir.mkdir()
    db_path = source_dir / "source.db"
    cfg = Config(str(API_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(API_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", _url(db_path))
    command.upgrade(cfg, "head")

    connection = sqlite3.connect(db_path)
    try:
        connection.execute("PRAGMA foreign_keys=ON")
        connection.executemany(
            "INSERT INTO ponds (id, source_pond_id, display_name) VALUES (?, ?, ?)",
            [
                (1, "ara2_test_a", None),
                (2, "ara2_test_b", "Local test label"),
            ],
        )
        placeholders = ", ".join(["?"] * 26)
        insert_sql = (
            "INSERT INTO water_quality_readings ("
            "id, pond_id, dataset_snapshot_sha256, source_file_name, source_file_sha256, "
            "source_row_number, source_timestamp_text, source_timezone_label, "
            "timestamp_timezone_status, dissolved_oxygen_mg_l, ph, temperature_c, "
            "qc_flag_datetime_raw, qc_flag_do_raw, qc_flag_ph_raw, "
            "qc_datetime_status, qc_datetime_reason, qc_do_status, qc_do_reason, "
            "qc_ph_status, qc_ph_reason, source_qc_status, source_qc_reason, "
            "derived_quality_flags_json, data_mode, imported_at_utc"
            f") VALUES ({placeholders})"
        )
        common = [
            1,
            "a" * 64,
            "ara2_test_a.csv",
            "b" * 64,
            1,
            "2026-01-01 10:20:00",
            "IST",
            "unverified",
            "0",
            "0",
            "0",
            "flyover_window",
            None,
            None,
            "WARNING",
            "flyover_window: conservative warning",
            "NO_FLAG_RECORDED",
            None,
            "NO_FLAG_RECORDED",
            None,
            "WARNING",
            "flyover_window: aggregate warning",
            "[]",
            "historical_replay",
            "2026-12-16T00:00:00Z",
        ]
        row_one = [1] + common
        row_two = list(row_one)
        row_two[0] = 2
        row_two[5] = 2  # source_row_number; duplicate timestamp intentionally retained
        row_two[9] = "5.5"
        connection.executemany(insert_sql, [row_one, row_two])
        connection.commit()
    finally:
        connection.close()
    return db_path


def _all_table_rows(db_path: Path) -> dict[str, list[tuple]]:
    connection = sqlite3.connect(db_path)
    try:
        tables = [
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master "
                "WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            )
        ]
        result: dict[str, list[tuple]] = {}
        for table in tables:
            quoted = '"' + table.replace('"', '""') + '"'
            result[table] = connection.execute(
                f"SELECT * FROM {quoted} ORDER BY 1"
            ).fetchall()
        return result
    finally:
        connection.close()


def test_backup_verify_restore_reconcile_and_fresh_connection(disposable_root: Path) -> None:
    source = _create_source_database(disposable_root)
    backup_dir = disposable_root / "backups"
    backup_dir.mkdir()
    restore_dir = disposable_root / "restore"
    restore_dir.mkdir()
    backup_path = backup_dir / "backup_001.db"
    restore_path = restore_dir / "restored_001.db"

    source_verification = br.inspect_database(_url(source))
    assert source_verification.integrity_check == ["ok"]
    assert source_verification.foreign_key_violations == []
    assert source_verification.table_counts == {
        "alembic_version": 1,
        "ponds": 2,
        "water_quality_readings": 2,
    }

    backup_result = br.create_backup(_url(source), _url(backup_path))
    assert backup_path.is_file()
    assert backup_result.source.sha256 == source_verification.sha256
    assert backup_result.backup.integrity_check == ["ok"]
    assert backup_result.backup.foreign_key_violations == []
    assert backup_result.backup.table_counts == source_verification.table_counts

    restore_result = br.restore_backup(_url(backup_path), _url(restore_path))
    assert restore_path.is_file()
    assert restore_result.backup.sha256 == backup_result.backup.sha256
    assert restore_result.restored.integrity_check == ["ok"]
    assert restore_result.restored.foreign_key_violations == []
    assert restore_result.restored.table_counts == source_verification.table_counts

    source_rows = _all_table_rows(source)
    assert _all_table_rows(backup_path) == source_rows
    assert _all_table_rows(restore_path) == source_rows
    reading_rows = source_rows["water_quality_readings"]
    assert len(reading_rows) == 2
    assert [row[6] for row in reading_rows] == [
        "2026-01-01 10:20:00",
        "2026-01-01 10:20:00",
    ]
    assert [row[9:12] for row in reading_rows] == [
        (0, 0, 0),
        (5.5, 0, 0),
    ]

    fresh = sqlite3.connect(restore_path)
    try:
        assert fresh.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert fresh.execute("PRAGMA foreign_key_check").fetchall() == []
        assert fresh.execute("SELECT COUNT(*) FROM water_quality_readings").fetchone()[0] == 2
        assert fresh.execute("SELECT version_num FROM alembic_version").fetchone()[0] == (
            "20261215_a22_001"
        )
    finally:
        fresh.close()


def test_backup_and_restore_cli_smoke(disposable_root: Path) -> None:
    source = _create_source_database(disposable_root)
    backup_dir = disposable_root / "cli_backups"
    backup_dir.mkdir()
    restore_dir = disposable_root / "cli_restore"
    restore_dir.mkdir()
    backup_path = backup_dir / "cli_backup.db"
    restore_path = restore_dir / "cli_restored.db"
    env = os.environ.copy()
    env.pop("FISHFARM_DATABASE_URL", None)

    def run_cli(*args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-m", "app.backup_restore", *args],
            cwd=API_DIR,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    verify_proc = run_cli("verify", "--database-url", _url(source))
    assert verify_proc.returncode == 0, verify_proc.stderr
    assert json.loads(verify_proc.stdout)["integrity_check"] == ["ok"]

    backup_proc = run_cli(
        "backup", "--source-url", _url(source), "--backup-url", _url(backup_path)
    )
    assert backup_proc.returncode == 0, backup_proc.stderr
    assert json.loads(backup_proc.stdout)["backup"]["table_counts"]["ponds"] == 2

    restore_proc = run_cli(
        "restore", "--backup-url", _url(backup_path), "--restore-url", _url(restore_path)
    )
    assert restore_proc.returncode == 0, restore_proc.stderr
    assert json.loads(restore_proc.stdout)["restored"]["integrity_check"] == ["ok"]
    assert _all_table_rows(restore_path) == _all_table_rows(source)


def test_protected_a1_targets_are_refused_before_creation(disposable_root: Path) -> None:
    source = _create_source_database(disposable_root)
    protected_url = _url(PROTECTED_A1_DB_PATH)
    backup_dir = disposable_root / "backups"
    backup_dir.mkdir()
    restore_dir = disposable_root / "restore"
    restore_dir.mkdir()
    backup_path = backup_dir / "never_created.db"
    restore_path = restore_dir / "never_created.db"

    with pytest.raises(br.BackupRestoreError, match="protected A1 database"):
        br.inspect_database(protected_url)
    with pytest.raises(br.BackupRestoreError, match="protected A1 database"):
        br.create_backup(protected_url, _url(backup_path))
    with pytest.raises(br.BackupRestoreError, match="protected A1 database"):
        br.create_backup(_url(source), protected_url)
    with pytest.raises(br.BackupRestoreError, match="protected A1 database"):
        br.restore_backup(protected_url, _url(restore_path))

    valid_backup = backup_dir / "valid.db"
    br.create_backup(_url(source), _url(valid_backup))
    with pytest.raises(br.BackupRestoreError, match="protected A1 database"):
        br.restore_backup(_url(valid_backup), protected_url)

    assert not backup_path.exists()
    assert not restore_path.exists()


def test_existing_destinations_and_invalid_paths_are_not_overwritten(
    disposable_root: Path,
) -> None:
    source = _create_source_database(disposable_root)
    existing = disposable_root / "existing_backup.db"
    existing.write_bytes(b"sentinel-backup")
    with pytest.raises(br.BackupRestoreError, match="already exists"):
        br.create_backup(_url(source), _url(existing))
    assert existing.read_bytes() == b"sentinel-backup"

    backup_dir = disposable_root / "backups"
    backup_dir.mkdir()
    backup_path = backup_dir / "valid.db"
    br.create_backup(_url(source), _url(backup_path))

    existing_restore = disposable_root / "existing_restore.db"
    existing_restore.write_bytes(b"sentinel-restore")
    with pytest.raises(br.BackupRestoreError, match="already exists"):
        br.restore_backup(_url(backup_path), _url(existing_restore))
    assert existing_restore.read_bytes() == b"sentinel-restore"

    with pytest.raises(br.BackupRestoreError, match="does not exist"):
        br.inspect_database(_url(disposable_root / "missing.db"))
    with pytest.raises(br.BackupRestoreError, match="parent directory does not exist"):
        br.create_backup(_url(source), _url(disposable_root / "missing_dir" / "backup.db"))


def test_corrupt_source_or_backup_fails_without_creating_restore(
    disposable_root: Path,
) -> None:
    corrupt = disposable_root / "corrupt.db"
    corrupt.write_bytes(b"not a sqlite database")
    with pytest.raises(br.BackupRestoreError):
        br.inspect_database(_url(corrupt))

    backup_dir = disposable_root / "backups"
    backup_dir.mkdir()
    never_backup = backup_dir / "should_not_exist.db"
    with pytest.raises(br.BackupRestoreError):
        br.create_backup(_url(corrupt), _url(never_backup))
    assert not never_backup.exists()

    source = _create_source_database(disposable_root)
    backup_path = backup_dir / "valid_then_corrupted.db"
    br.create_backup(_url(source), _url(backup_path))
    backup_path.write_bytes(b"corrupted backup bytes")
    restore_path = disposable_root / "must_not_exist.db"
    with pytest.raises(br.BackupRestoreError):
        br.restore_backup(_url(backup_path), _url(restore_path))
    assert not restore_path.exists()


def test_failed_verification_removes_only_the_exact_new_destination(
    disposable_root: Path,
    monkeypatch,  # noqa: ANN001
) -> None:
    source = _create_source_database(disposable_root)
    backup_dir = disposable_root / "backups"
    backup_dir.mkdir()
    backup_path = backup_dir / "verify_failure.db"
    backup_url = _url(backup_path)
    real_inspect = br.inspect_database
    unrelated = disposable_root / "unrelated_keep.txt"
    unrelated.write_text("keep me", encoding="utf-8")

    def fail_backup_verification(database_url: str):
        if database_url == backup_url:
            raise br.BackupRestoreError("simulated backup verification failure")
        return real_inspect(database_url)

    monkeypatch.setattr(br, "inspect_database", fail_backup_verification)
    with pytest.raises(br.BackupRestoreError, match="simulated backup verification failure"):
        br.create_backup(_url(source), backup_url)
    assert not backup_path.exists()
    assert unrelated.read_text(encoding="utf-8") == "keep me"

    monkeypatch.setattr(br, "inspect_database", real_inspect)
    valid_backup = backup_dir / "valid.db"
    br.create_backup(_url(source), _url(valid_backup))
    restore_path = disposable_root / "restore_verify_failure.db"
    restore_url = _url(restore_path)

    def fail_restore_verification(database_url: str):
        if database_url == restore_url:
            raise br.BackupRestoreError("simulated restore verification failure")
        return real_inspect(database_url)

    monkeypatch.setattr(br, "inspect_database", fail_restore_verification)
    with pytest.raises(br.BackupRestoreError, match="simulated restore verification failure"):
        br.restore_backup(_url(valid_backup), restore_url)
    assert not restore_path.exists()
    assert unrelated.read_text(encoding="utf-8") == "keep me"
