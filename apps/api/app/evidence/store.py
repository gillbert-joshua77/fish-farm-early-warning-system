"""Append-only local evidence store.

The store is a versioned directory outside the repository. It contains:

- ``manifest.json``        store format and version (written once)
- ``records.jsonl``        append-only event log (one JSON object per line)
- ``attachments/``         copied attachment bytes with safe unique names

The event log is the single source of truth. Records are never edited or
deleted in place. Amendments and attachment metadata are appended as new events
linked to the original record.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import os
import threading
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

from pydantic import ValidationError

from app.db import is_path_within
from app.evidence.config import resolve_evidence_dir
from app.evidence.errors import (
    EvidenceAttachmentIntegrityError,
    EvidenceAttachmentNotFoundError,
    EvidenceAttachmentUnavailableError,
    EvidenceConfigError,
    EvidenceRecordNotFoundError,
    EvidenceStoreCorruptedError,
    EvidenceStoreError,
    EvidenceUnsupportedVersionError,
)
from app.evidence.validation import (
    decode_attachment_base64,
    normalise_pond_id,
    parse_aware_timestamp,
    safe_storage_name,
    timestamp_offset_label,
    utc_iso,
    utc_now_iso,
    validate_attachment_id,
    validate_display_filename,
    validate_evidence_id,
)
from app.schemas.evidence import (
    Amendment,
    AmendmentCreate,
    Attachment,
    AttachmentMissingRequest,
    AttachmentUploadRequest,
    ContextReference,
    EvidenceExport,
    EvidenceListResponse,
    EvidenceRecord,
    EvidenceRecordCreate,
    EvidenceRecordDetail,
    ExportFilters,
    ExportPond,
    StoredAttachment,
    StoredRecord,
)

STORE_VERSION = 1
STORE_FORMAT = "finora-evidence-jsonl"
MANIFEST_NAME = "manifest.json"
LOG_NAME = "records.jsonl"
ATTACHMENTS_DIR = "attachments"

MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024

EVENT_RECORD_CREATED = "record_created"
EVENT_AMENDMENT_ADDED = "amendment_added"
EVENT_ATTACHMENT_ADDED = "attachment_added"
EVENT_ATTACHMENT_MISSING = "attachment_missing_declared"
KNOWN_EVENT_TYPES = frozenset(
    {
        EVENT_RECORD_CREATED,
        EVENT_AMENDMENT_ADDED,
        EVENT_ATTACHMENT_ADDED,
        EVENT_ATTACHMENT_MISSING,
    }
)

_UTC_LABEL = "+00:00"
_LOCK = threading.RLock()


@dataclass
class _StoreState:
    records: list[StoredRecord] = field(default_factory=list)
    records_by_id: dict[str, StoredRecord] = field(default_factory=dict)
    amendments: dict[str, list[Amendment]] = field(default_factory=dict)
    attachments: dict[str, list[StoredAttachment]] = field(default_factory=dict)
    amendment_ids: set[str] = field(default_factory=set)
    attachment_ids: set[str] = field(default_factory=set)


def _empty_state() -> _StoreState:
    return _StoreState()


def _manifest_payload() -> dict[str, Any]:
    return {
        "store_format": STORE_FORMAT,
        "store_version": STORE_VERSION,
        "created_at": utc_now_iso(),
        "description": "FINORA local insurance evidence log (append-only JSONL)",
    }


def _read_manifest(root: Path) -> dict[str, Any] | None:
    manifest_path = root / MANIFEST_NAME
    if not manifest_path.exists():
        return None
    if not manifest_path.is_file():
        raise EvidenceStoreCorruptedError("Evidence store manifest is not a file.")
    try:
        text = manifest_path.read_text(encoding="utf-8")
        manifest = json.loads(text)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise EvidenceStoreCorruptedError("Evidence store manifest is unreadable.") from exc
    if not isinstance(manifest, dict):
        raise EvidenceStoreCorruptedError("Evidence store manifest is invalid.")
    if manifest.get("store_format") != STORE_FORMAT:
        raise EvidenceStoreCorruptedError("Evidence store format is not recognised.")
    version = manifest.get("store_version")
    if not isinstance(version, int) or isinstance(version, bool):
        raise EvidenceStoreCorruptedError("Evidence store version is invalid.")
    if version != STORE_VERSION:
        raise EvidenceUnsupportedVersionError(
            f"Evidence store version {version} is not supported by this build."
        )
    return manifest


def _ensure_store(root: Path) -> None:
    if root.exists() and not root.is_dir():
        raise EvidenceConfigError("Evidence store path is not a directory.")
    manifest_path = root / MANIFEST_NAME
    if manifest_path.exists():
        _read_manifest(root)
    try:
        root.mkdir(parents=True, exist_ok=True)
        (root / ATTACHMENTS_DIR).mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise EvidenceStoreError("Evidence store directory could not be created.") from exc
    if not manifest_path.exists():
        payload = json.dumps(_manifest_payload(), ensure_ascii=False, indent=2) + "\n"
        try:
            with manifest_path.open("x", encoding="utf-8", newline="\n") as handle:
                handle.write(payload)
                handle.flush()
                os.fsync(handle.fileno())
        except FileExistsError:
            pass
        except OSError as exc:
            raise EvidenceStoreError("Evidence store manifest could not be written.") from exc
    _read_manifest(root)


def _replay_event(state: _StoreState, event: Any, line_number: int) -> None:
    def corrupted(message: str) -> EvidenceStoreCorruptedError:
        return EvidenceStoreCorruptedError(
            f"Evidence store is corrupted at line {line_number}: {message}"
        )

    if not isinstance(event, dict):
        raise corrupted("event is not an object.")
    if event.get("event_version") != 1:
        raise corrupted("unsupported or missing event version.")
    event_type = event.get("event_type")
    if event_type not in KNOWN_EVENT_TYPES:
        raise corrupted("unknown event type.")
    appended_at = event.get("appended_at")
    try:
        parse_aware_timestamp(appended_at)
    except (ValueError, TypeError) as exc:
        raise corrupted("invalid appended_at timestamp.") from exc
    payload = event.get("payload")
    if not isinstance(payload, dict):
        raise corrupted("event payload is not an object.")

    try:
        if event_type == EVENT_RECORD_CREATED:
            record = StoredRecord.model_validate(payload)
            if record.evidence_id in state.records_by_id:
                raise corrupted("duplicate evidence_id.")
            state.records.append(record)
            state.records_by_id[record.evidence_id] = record
            state.amendments[record.evidence_id] = []
            state.attachments[record.evidence_id] = []
        elif event_type == EVENT_AMENDMENT_ADDED:
            amendment = Amendment.model_validate(payload)
            record = state.records_by_id.get(amendment.evidence_id)
            if record is None:
                raise corrupted("amendment references an unknown evidence_id.")
            if amendment.pond_id != record.pond_id:
                raise corrupted("amendment pond_id does not match the original record.")
            if amendment.amendment_id in state.amendment_ids:
                raise corrupted("duplicate amendment_id.")
            existing = state.amendments[amendment.evidence_id]
            if amendment.amendment_seq != len(existing) + 1:
                raise corrupted("amendment sequence is not contiguous.")
            state.amendments[amendment.evidence_id].append(amendment)
            state.amendment_ids.add(amendment.amendment_id)
        elif event_type in {EVENT_ATTACHMENT_ADDED, EVENT_ATTACHMENT_MISSING}:
            attachment = StoredAttachment.model_validate(payload)
            record = state.records_by_id.get(attachment.evidence_id)
            if record is None:
                raise corrupted("attachment references an unknown evidence_id.")
            if attachment.pond_id != record.pond_id:
                raise corrupted("attachment pond_id does not match the original record.")
            expected_status = "stored" if event_type == EVENT_ATTACHMENT_ADDED else "missing"
            if attachment.status != expected_status:
                raise corrupted("attachment status does not match event type.")
            if attachment.attachment_id in state.attachment_ids:
                raise corrupted("duplicate attachment_id.")
            state.attachments[attachment.evidence_id].append(attachment)
            state.attachment_ids.add(attachment.attachment_id)
    except ValidationError as exc:
        raise corrupted("event payload failed validation.") from exc


def _load_state(root: Path) -> _StoreState:
    if not root.exists():
        return _empty_state()
    if not root.is_dir():
        raise EvidenceConfigError("Evidence store path is not a directory.")
    manifest = _read_manifest(root)
    log_path = root / LOG_NAME
    log_exists = log_path.exists()
    if manifest is None:
        if log_exists and log_path.is_file() and log_path.stat().st_size > 0:
            raise EvidenceStoreCorruptedError("Evidence store manifest is missing.")
        return _empty_state()
    if log_exists and not log_path.is_file():
        raise EvidenceStoreCorruptedError("Evidence store log is not a file.")
    attachments_dir = root / ATTACHMENTS_DIR
    if attachments_dir.exists() and not attachments_dir.is_dir():
        raise EvidenceStoreCorruptedError("Evidence attachments path is not a directory.")
    if not log_exists:
        return _empty_state()
    try:
        text = log_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        raise EvidenceStoreCorruptedError("Evidence store log is unreadable.") from exc

    state = _empty_state()
    for line_number, line in enumerate(text.splitlines(), start=1):
        if not line.strip():
            raise EvidenceStoreCorruptedError(
                f"Evidence store is corrupted at line {line_number}: empty line."
            )
        try:
            event = json.loads(line)
        except json.JSONDecodeError as exc:
            raise EvidenceStoreCorruptedError(
                f"Evidence store is corrupted at line {line_number}: invalid JSON."
            ) from exc
        _replay_event(state, event, line_number)
    return state


def _append_event(root: Path, event_type: str, payload: dict[str, Any]) -> None:
    _ensure_store(root)
    event = {
        "event_version": 1,
        "event_type": event_type,
        "appended_at": utc_now_iso(),
        "payload": payload,
    }
    line = json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n"
    log_path = root / LOG_NAME
    try:
        with log_path.open("a", encoding="utf-8", newline="\n") as handle:
            handle.write(line)
            handle.flush()
            os.fsync(handle.fileno())
    except OSError as exc:
        raise EvidenceStoreError("Evidence event could not be appended.") from exc


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _attachment_with_integrity(root: Path, stored: StoredAttachment) -> Attachment:
    if stored.status == "missing":
        return Attachment(
            **stored.model_dump(),
            file_available=False,
            integrity="declared_missing",
        )
    attachments_dir = root / ATTACHMENTS_DIR
    path = attachments_dir / (stored.storage_name or "")
    if not stored.storage_name or not is_path_within(path, attachments_dir):
        return Attachment(
            **stored.model_dump(),
            file_available=False,
            integrity="file_missing",
        )
    if not path.is_file():
        return Attachment(
            **stored.model_dump(),
            file_available=False,
            integrity="file_missing",
        )
    try:
        digest = _sha256_file(path)
    except OSError:
        return Attachment(
            **stored.model_dump(),
            file_available=False,
            integrity="file_missing",
        )
    integrity = "verified" if digest == stored.sha256 else "hash_mismatch"
    return Attachment(
        **stored.model_dump(),
        file_available=True,
        integrity=integrity,
    )


def _record_summary(
    state: _StoreState, record: StoredRecord
) -> EvidenceRecord:
    return EvidenceRecord(
        **record.model_dump(),
        amendment_count=len(state.amendments.get(record.evidence_id, [])),
        attachment_count=len(state.attachments.get(record.evidence_id, [])),
    )


def _detail(root: Path, state: _StoreState, record: StoredRecord) -> EvidenceRecordDetail:
    return EvidenceRecordDetail(
        **_record_summary(state, record).model_dump(),
        amendments=list(state.amendments.get(record.evidence_id, [])),
        attachments=[
            _attachment_with_integrity(root, stored)
            for stored in state.attachments.get(record.evidence_id, [])
        ],
    )


def _parse_filters(
    from_timestamp: str | None, to_timestamp: str | None
) -> tuple[datetime | None, datetime | None]:
    from_dt: datetime | None = None
    to_dt: datetime | None = None
    if from_timestamp is not None:
        from_dt = parse_aware_timestamp(from_timestamp)
    if to_timestamp is not None:
        to_dt = parse_aware_timestamp(to_timestamp)
    if from_dt is not None and to_dt is not None and from_dt > to_dt:
        raise ValueError("from_timestamp must not be after to_timestamp.")
    return from_dt, to_dt


def _filtered_records(
    state: _StoreState,
    pond_id: str,
    from_dt: datetime | None,
    to_dt: datetime | None,
) -> list[StoredRecord]:
    selected: list[StoredRecord] = []
    for record in state.records:
        if record.pond_id != pond_id:
            continue
        event_dt = parse_aware_timestamp(record.event_at_utc)
        if from_dt is not None and event_dt < from_dt:
            continue
        if to_dt is not None and event_dt > to_dt:
            continue
        selected.append(record)
    selected.sort(
        key=lambda record: (
            parse_aware_timestamp(record.event_at_utc),
            parse_aware_timestamp(record.recorded_at),
            record.evidence_id,
        )
    )
    return selected


def _get_record_or_404(state: _StoreState, evidence_id: str) -> StoredRecord:
    validate_evidence_id(evidence_id)
    record = state.records_by_id.get(evidence_id)
    if record is None:
        raise EvidenceRecordNotFoundError("Evidence record not found.")
    return record


def create_record(request: EvidenceRecordCreate) -> EvidenceRecordDetail:
    """Append one user-created evidence record and return the full record."""
    root = resolve_evidence_dir()
    with _LOCK:
        state = _load_state(root)
        event_dt = parse_aware_timestamp(request.event_at)
        now = utc_now_iso()
        references = [
            ContextReference.model_validate(
                {
                    **reference.model_dump(),
                    "reference_id": reference.reference_id or str(uuid4()),
                }
            )
            for reference in request.context_references
        ]
        record = StoredRecord(
            evidence_id=str(uuid4()),
            pond_id=request.pond_id,
            record_type=request.record_type,
            description=request.description,
            event_at=request.event_at,
            event_at_utc=utc_iso(event_dt),
            event_timezone=timestamp_offset_label(request.event_at),
            recorded_at=now,
            recorded_timezone=_UTC_LABEL,
            context_references=references,
        )
        _append_event(root, EVENT_RECORD_CREATED, record.model_dump(mode="json"))
        state.records.append(record)
        state.records_by_id[record.evidence_id] = record
        state.amendments[record.evidence_id] = []
        state.attachments[record.evidence_id] = []
        return _detail(root, state, record)


def list_records(
    pond_id: str,
    from_timestamp: str | None = None,
    to_timestamp: str | None = None,
) -> EvidenceListResponse:
    """List records for one pond in chronological event order."""
    normalised_pond = normalise_pond_id(pond_id)
    from_dt, to_dt = _parse_filters(from_timestamp, to_timestamp)
    root = resolve_evidence_dir()
    with _LOCK:
        state = _load_state(root)
        records = _filtered_records(state, normalised_pond, from_dt, to_dt)
        return EvidenceListResponse(
            pond_id=normalised_pond,
            from_timestamp=from_timestamp,
            to_timestamp=to_timestamp,
            count=len(records),
            records=[_record_summary(state, record) for record in records],
        )


def get_record(evidence_id: str) -> EvidenceRecordDetail:
    """Read one record with its amendments and attachment status."""
    validate_evidence_id(evidence_id)
    root = resolve_evidence_dir()
    with _LOCK:
        state = _load_state(root)
        record = _get_record_or_404(state, evidence_id)
        return _detail(root, state, record)


def add_amendment(evidence_id: str, request: AmendmentCreate) -> Amendment:
    """Append a correction linked to the original record."""
    validate_evidence_id(evidence_id)
    root = resolve_evidence_dir()
    with _LOCK:
        state = _load_state(root)
        record = _get_record_or_404(state, evidence_id)
        existing = state.amendments.get(evidence_id, [])
        amendment = Amendment(
            amendment_id=str(uuid4()),
            evidence_id=evidence_id,
            pond_id=record.pond_id,
            amendment_seq=len(existing) + 1,
            recorded_at=utc_now_iso(),
            recorded_timezone=_UTC_LABEL,
            correction_text=request.correction_text,
            reason=request.reason,
        )
        _append_event(root, EVENT_AMENDMENT_ADDED, amendment.model_dump(mode="json"))
        state.amendments[evidence_id].append(amendment)
        state.amendment_ids.add(amendment.amendment_id)
        return amendment


def add_attachment(
    evidence_id: str, request: AttachmentUploadRequest
) -> Attachment:
    """Copy user-selected bytes into the store and append attachment metadata."""
    validate_evidence_id(evidence_id)
    data = decode_attachment_base64(request.content_base64, MAX_ATTACHMENT_BYTES)
    root = resolve_evidence_dir()
    with _LOCK:
        state = _load_state(root)
        record = _get_record_or_404(state, evidence_id)
        _ensure_store(root)
        attachment_id = str(uuid4())
        storage_name = safe_storage_name(attachment_id, request.filename)
        attachments_dir = root / ATTACHMENTS_DIR
        target = attachments_dir / storage_name
        if not is_path_within(target, attachments_dir):
            raise EvidenceStoreError("Attachment storage path is unsafe.")
        try:
            handle = target.open("xb")
        except FileExistsError as exc:
            raise EvidenceStoreError("Attachment storage name collision.") from exc
        except OSError as exc:
            raise EvidenceStoreError("Attachment bytes could not be stored.") from exc
        try:
            with handle:
                handle.write(data)
                handle.flush()
                os.fsync(handle.fileno())
        except OSError as exc:
            # Remove only the new unreferenced copy; never touch a source file.
            with contextlib.suppress(OSError):
                target.unlink(missing_ok=True)
            raise EvidenceStoreError("Attachment bytes could not be stored.") from exc

        stored = StoredAttachment(
            attachment_id=attachment_id,
            evidence_id=evidence_id,
            pond_id=record.pond_id,
            status="stored",
            original_filename=request.filename,
            storage_name=storage_name,
            sha256=hashlib.sha256(data).hexdigest(),
            size_bytes=len(data),
            media_type=request.media_type,
            recorded_at=utc_now_iso(),
            recorded_timezone=_UTC_LABEL,
            note=None,
        )
        try:
            _append_event(root, EVENT_ATTACHMENT_ADDED, stored.model_dump(mode="json"))
        except Exception:
            # Remove only the new unreferenced copy; never touch a source file.
            with contextlib.suppress(OSError):
                target.unlink(missing_ok=True)
            raise
        state.attachments[evidence_id].append(stored)
        state.attachment_ids.add(attachment_id)
        return Attachment(
            **stored.model_dump(),
            file_available=True,
            integrity="verified",
        )


def declare_missing_attachment(
    evidence_id: str, request: AttachmentMissingRequest
) -> Attachment:
    """Record that an expected attachment is missing, without inventing bytes."""
    validate_evidence_id(evidence_id)
    root = resolve_evidence_dir()
    with _LOCK:
        state = _load_state(root)
        record = _get_record_or_404(state, evidence_id)
        stored = StoredAttachment(
            attachment_id=str(uuid4()),
            evidence_id=evidence_id,
            pond_id=record.pond_id,
            status="missing",
            original_filename=validate_display_filename(request.filename),
            storage_name=None,
            sha256=None,
            size_bytes=None,
            media_type=None,
            recorded_at=utc_now_iso(),
            recorded_timezone=_UTC_LABEL,
            note=request.note,
        )
        _append_event(root, EVENT_ATTACHMENT_MISSING, stored.model_dump(mode="json"))
        state.attachments[evidence_id].append(stored)
        state.attachment_ids.add(stored.attachment_id)
        return Attachment(
            **stored.model_dump(),
            file_available=False,
            integrity="declared_missing",
        )


def read_attachment(evidence_id: str, attachment_id: str) -> tuple[StoredAttachment, bytes]:
    """Return verified attachment metadata and exact bytes for one record."""
    validate_evidence_id(evidence_id)
    validate_attachment_id(attachment_id)
    root = resolve_evidence_dir()
    with _LOCK:
        state = _load_state(root)
        _get_record_or_404(state, evidence_id)
        stored = next(
            (
                item
                for item in state.attachments.get(evidence_id, [])
                if item.attachment_id == attachment_id
            ),
            None,
        )
        if stored is None:
            raise EvidenceAttachmentNotFoundError("Evidence attachment not found.")
        if stored.status != "stored":
            raise EvidenceAttachmentUnavailableError("Attachment is not available.")
        attachments_dir = root / ATTACHMENTS_DIR
        path = attachments_dir / (stored.storage_name or "")
        if not stored.storage_name or not is_path_within(path, attachments_dir):
            raise EvidenceAttachmentUnavailableError("Attachment is not available.")
        try:
            data = path.read_bytes()
        except FileNotFoundError as exc:
            raise EvidenceAttachmentUnavailableError(
                "Attachment is not available."
            ) from exc
        except OSError as exc:
            raise EvidenceStoreError("Attachment file could not be read.") from exc
        if hashlib.sha256(data).hexdigest() != stored.sha256:
            raise EvidenceAttachmentIntegrityError("Attachment integrity check failed.")
        return stored, data


def build_export(
    pond_id: str,
    from_timestamp: str | None = None,
    to_timestamp: str | None = None,
) -> EvidenceExport:
    """Build the JSON export report for one pond and optional time range."""
    normalised_pond = normalise_pond_id(pond_id)
    from_dt, to_dt = _parse_filters(from_timestamp, to_timestamp)
    root = resolve_evidence_dir()
    with _LOCK:
        state = _load_state(root)
        records = _filtered_records(state, normalised_pond, from_dt, to_dt)
        details = [_detail(root, state, record) for record in records]
    return EvidenceExport(
        generated_at=utc_now_iso(),
        pond=ExportPond(
            pond_id=normalised_pond,
            display_name=normalised_pond.replace("_", " ").upper(),
        ),
        filters=ExportFilters(
            from_timestamp=from_timestamp,
            to_timestamp=to_timestamp,
        ),
        record_count=len(details),
        amendment_count=sum(len(detail.amendments) for detail in details),
        attachment_count=sum(len(detail.attachments) for detail in details),
        records=details,
    )


__all__ = [
    "ATTACHMENTS_DIR",
    "EVIDENCE_LIMITATIONS",
    "KNOWN_EVENT_TYPES",
    "LOG_NAME",
    "MANIFEST_NAME",
    "MAX_ATTACHMENT_BYTES",
    "STORE_FORMAT",
    "STORE_VERSION",
    "add_amendment",
    "add_attachment",
    "build_export",
    "create_record",
    "declare_missing_attachment",
    "get_record",
    "list_records",
    "read_attachment",
]

# Re-exported for callers that only import the store.
from app.schemas.evidence import EVIDENCE_LIMITATIONS as EVIDENCE_LIMITATIONS  # noqa: E402
