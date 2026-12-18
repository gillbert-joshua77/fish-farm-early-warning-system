"""Minimum viable SQLite backup/restore helpers for the local single-user MVP.

Safety contract:
* every database URL is resolved through the canonical ``app.db`` resolver and
  protected A1 / ambiguous / unsupported targets are rejected before any open;
* backup and restore destinations must be new files (never overwrite a source,
  live database, earlier backup, or existing restore target);
* every backup/restore copy is verified for SQLite integrity, FK violations, table
  counts and SHA-256 before it is reported as usable;
* callers must still enforce the documented single-writer stop condition. These
  helpers do not authorize or perform persistent database operations by themselves.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sqlite3
import sys
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from app.db import DatabaseTargetError, SQLiteTarget, is_same_path, resolve_sqlite_target


class BackupRestoreError(RuntimeError):
    """Raised when a backup, restore or verification operation is unsafe or fails."""


@dataclass(frozen=True)
class DatabaseVerification:
    path: str
    size_bytes: int
    sha256: str
    integrity_check: list[str]
    foreign_key_violations: list[tuple[Any, ...]]
    table_counts: dict[str, int]


@dataclass(frozen=True)
class BackupResult:
    source: DatabaseVerification
    backup: DatabaseVerification


@dataclass(frozen=True)
class RestoreResult:
    backup: DatabaseVerification
    restored: DatabaseVerification


def _resolve_target(database_url: str, label: str) -> SQLiteTarget:
    try:
        return resolve_sqlite_target(database_url)
    except DatabaseTargetError as exc:
        raise BackupRestoreError(f"{label}: {exc}") from exc


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest().upper()


def _open_read_only(path: Path) -> sqlite3.Connection:
    # Path.as_uri() percent-encodes special characters for a valid SQLite URI.
    uri = f"{path.resolve().as_uri()}?mode=ro"
    return sqlite3.connect(uri, uri=True)


def inspect_database(database_url: str) -> DatabaseVerification:
    """Verify one canonical SQLite database without modifying it."""
    target = _resolve_target(database_url, "database")
    if not target.path.is_file():
        raise BackupRestoreError(f"Database file does not exist: {target.path}")
    try:
        connection = _open_read_only(target.path)
        try:
            integrity_rows = connection.execute("PRAGMA integrity_check").fetchall()
            integrity = [str(row[0]) for row in integrity_rows]
            fk_rows = connection.execute("PRAGMA foreign_key_check").fetchall()
            table_rows = connection.execute(
                "SELECT name FROM sqlite_master "
                "WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
            ).fetchall()
            table_counts: dict[str, int] = {}
            for (table_name,) in table_rows:
                quoted = '"' + str(table_name).replace('"', '""') + '"'
                count = connection.execute(f"SELECT COUNT(*) FROM {quoted}").fetchone()[0]
                table_counts[str(table_name)] = int(count)
        finally:
            connection.close()
    except sqlite3.Error as exc:
        raise BackupRestoreError(f"SQLite verification failed for {target.path}: {exc}") from exc

    size_bytes = target.path.stat().st_size
    verification = DatabaseVerification(
        path=str(target.path),
        size_bytes=size_bytes,
        sha256=_sha256_file(target.path),
        integrity_check=integrity,
        foreign_key_violations=[tuple(row) for row in fk_rows],
        table_counts=table_counts,
    )
    if verification.integrity_check != ["ok"]:
        raise BackupRestoreError(
            f"SQLite integrity_check failed for {target.path}: {verification.integrity_check}"
        )
    if verification.foreign_key_violations:
        raise BackupRestoreError(
            f"SQLite foreign_key_check found violations for {target.path}: "
            f"{verification.foreign_key_violations}"
        )
    return verification


def _require_new_destination(target: SQLiteTarget, label: str) -> None:
    if target.path.exists():
        raise BackupRestoreError(
            f"{label} already exists and will not be overwritten: {target.path}"
        )
    if not target.path.parent.is_dir():
        raise BackupRestoreError(
            f"{label} parent directory does not exist: {target.path.parent}"
        )


def _copy_database(source_path: Path, destination_path: Path) -> None:
    source_connection: sqlite3.Connection | None = None
    destination_connection: sqlite3.Connection | None = None
    try:
        source_connection = _open_read_only(source_path)
        destination_connection = sqlite3.connect(str(destination_path))
        source_connection.backup(destination_connection)
    finally:
        if destination_connection is not None:
            destination_connection.close()
        if source_connection is not None:
            source_connection.close()


def _remove_exact_created_file(path: Path) -> None:
    try:
        if path.exists() and path.is_file():
            path.unlink()
    except OSError:
        pass


def create_backup(source_url: str, backup_url: str) -> BackupResult:
    """Create and verify a new SQLite backup file from a valid source database."""
    source = _resolve_target(source_url, "source")
    backup = _resolve_target(backup_url, "backup destination")
    if is_same_path(source.path, backup.path):
        raise BackupRestoreError("Backup destination must differ from the source database")
    _require_new_destination(backup, "Backup destination")

    source_verification = inspect_database(source.url)
    try:
        _copy_database(source.path, backup.path)
        backup_verification = inspect_database(backup.url)
        if backup_verification.table_counts != source_verification.table_counts:
            raise BackupRestoreError(
                "Backup logical table counts do not match the source: "
                f"source={source_verification.table_counts}, "
                f"backup={backup_verification.table_counts}"
            )
    except Exception as exc:
        _remove_exact_created_file(backup.path)
        if isinstance(exc, BackupRestoreError):
            raise
        raise BackupRestoreError(f"Backup creation failed: {exc}") from exc

    return BackupResult(source=source_verification, backup=backup_verification)


def restore_backup(backup_url: str, restore_url: str) -> RestoreResult:
    """Verify an existing backup and restore it into a new, unopened-by-app target file."""
    backup = _resolve_target(backup_url, "backup source")
    restore = _resolve_target(restore_url, "restore destination")
    if is_same_path(backup.path, restore.path):
        raise BackupRestoreError("Restore destination must differ from the backup source")
    _require_new_destination(restore, "Restore destination")

    backup_verification = inspect_database(backup.url)
    try:
        _copy_database(backup.path, restore.path)
        restored_verification = inspect_database(restore.url)
        if restored_verification.table_counts != backup_verification.table_counts:
            raise BackupRestoreError(
                "Restored logical table counts do not match the backup: "
                f"backup={backup_verification.table_counts}, "
                f"restored={restored_verification.table_counts}"
            )
    except Exception as exc:
        _remove_exact_created_file(restore.path)
        if isinstance(exc, BackupRestoreError):
            raise
        raise BackupRestoreError(f"Restore failed: {exc}") from exc

    return RestoreResult(backup=backup_verification, restored=restored_verification)


def _json_result(value: BackupResult | RestoreResult | DatabaseVerification) -> str:
    return json.dumps(asdict(value), indent=2, sort_keys=True)


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m app.backup_restore",
        description=(
            "Verify, back up or restore an explicitly targeted local SQLite database. "
            "Protected A1, ambiguous URLs and existing destinations are refused."
        ),
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    verify_parser = subparsers.add_parser("verify", help="Verify an existing SQLite database.")
    verify_parser.add_argument("--database-url", required=True)

    backup_parser = subparsers.add_parser("backup", help="Create a verified new backup file.")
    backup_parser.add_argument("--source-url", required=True)
    backup_parser.add_argument("--backup-url", required=True)

    restore_parser = subparsers.add_parser(
        "restore", help="Restore a verified backup into a new target file."
    )
    restore_parser.add_argument("--backup-url", required=True)
    restore_parser.add_argument("--restore-url", required=True)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    try:
        if args.command == "verify":
            result = inspect_database(args.database_url)
        elif args.command == "backup":
            result = create_backup(args.source_url, args.backup_url)
        else:
            result = restore_backup(args.backup_url, args.restore_url)
    except (BackupRestoreError, OSError, sqlite3.Error) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    print(_json_result(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
