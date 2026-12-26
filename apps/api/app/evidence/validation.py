"""Validation helpers for evidence identifiers, timestamps and attachments."""

from __future__ import annotations

import base64
import binascii
import re
from datetime import UTC, datetime
from pathlib import PurePath
from urllib.parse import quote

from app.evidence.errors import AttachmentTooLargeError, AttachmentValidationError

POND_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$")
EVIDENCE_ID_PATTERN = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
)
MEDIA_TYPE_PATTERN = re.compile(
    r"^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*$"
)
SAFE_EXTENSION_PATTERN = re.compile(r"^\.[A-Za-z0-9]{1,10}$")
_SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")

_FORBIDDEN_FILENAME_CHARS = frozenset('<>:"/\\|?*')
_WINDOWS_RESERVED_NAMES = frozenset(
    {
        "CON",
        "PRN",
        "AUX",
        "NUL",
        *(f"COM{index}" for index in range(1, 10)),
        *(f"LPT{index}" for index in range(1, 10)),
    }
)


def utc_now_iso() -> str:
    """Return the current UTC time as a second-precision ISO 8601 string."""
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def utc_iso(value: datetime) -> str:
    """Convert an aware datetime to a UTC ISO 8601 string with a trailing Z."""
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_aware_timestamp(value: str) -> datetime:
    """Parse an ISO 8601 timestamp that must include an explicit timezone."""
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Timestamp is required.")
    raw = value.strip()
    try:
        parsed = datetime.fromisoformat(raw)
    except ValueError as exc:
        raise ValueError("Timestamp must be an ISO 8601 timestamp.") from exc
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError("Timestamp must include a timezone offset.")
    return parsed


def timestamp_offset_label(value: str) -> str:
    """Return the original UTC offset label (for example '+05:30')."""
    parsed = parse_aware_timestamp(value)
    offset = parsed.utcoffset()
    if offset is None:
        raise ValueError("Timestamp must include a timezone offset.")
    total_seconds = int(offset.total_seconds())
    sign = "+" if total_seconds >= 0 else "-"
    hours, remainder = divmod(abs(total_seconds), 3600)
    minutes = remainder // 60
    return f"{sign}{hours:02d}:{minutes:02d}"


def normalise_pond_id(value: str) -> str:
    """Validate a pond identifier used in the independent evidence store."""
    if not isinstance(value, str):
        raise ValueError("Invalid pond identifier.")
    candidate = value.strip()
    if not candidate or ".." in candidate or not POND_ID_PATTERN.fullmatch(candidate):
        raise ValueError("Invalid pond identifier.")
    return candidate


def validate_evidence_id(value: str) -> str:
    """Validate an evidence identifier (lowercase UUID string)."""
    if not isinstance(value, str) or not EVIDENCE_ID_PATTERN.fullmatch(value):
        raise ValueError("Invalid evidence identifier.")
    return value


def validate_attachment_id(value: str) -> str:
    """Validate an attachment identifier (lowercase UUID string)."""
    if not isinstance(value, str) or not EVIDENCE_ID_PATTERN.fullmatch(value):
        raise ValueError("Invalid attachment identifier.")
    return value


def is_valid_sha256(value: str) -> bool:
    return isinstance(value, str) and bool(_SHA256_PATTERN.fullmatch(value))


def validate_display_filename(value: str) -> str:
    """Reject unsafe display filenames, path traversal and control characters."""
    if not isinstance(value, str):
        raise AttachmentValidationError("Unsafe attachment filename.")
    if not value or value != value.strip():
        raise AttachmentValidationError("Unsafe attachment filename.")
    if len(value) > 255:
        raise AttachmentValidationError("Attachment filename is too long.")
    if ".." in value:
        raise AttachmentValidationError("Unsafe attachment filename.")
    if value in {".", ".."} or value.endswith("."):
        raise AttachmentValidationError("Unsafe attachment filename.")
    if any(ord(char) < 32 or ord(char) == 127 for char in value):
        raise AttachmentValidationError("Unsafe attachment filename.")
    if any(char in _FORBIDDEN_FILENAME_CHARS for char in value):
        raise AttachmentValidationError("Unsafe attachment filename.")
    base_name = value.split(".", 1)[0].upper()
    if base_name in _WINDOWS_RESERVED_NAMES:
        raise AttachmentValidationError("Unsafe attachment filename.")
    return value


def validate_media_type(value: str) -> str:
    """Validate a simple media type such as 'image/jpeg' or 'application/pdf'."""
    if not isinstance(value, str):
        raise AttachmentValidationError("Invalid attachment media type.")
    candidate = value.strip().lower()
    if not candidate or len(candidate) > 127 or not MEDIA_TYPE_PATTERN.fullmatch(candidate):
        raise AttachmentValidationError("Invalid attachment media type.")
    return candidate


def safe_storage_name(attachment_id: str, display_filename: str) -> str:
    """Build a safe, unique storage name that never reuses user path text."""
    suffix = PurePath(display_filename).suffix
    extension = suffix.lower() if SAFE_EXTENSION_PATTERN.fullmatch(suffix) else ""
    return f"{attachment_id}{extension}"


def content_disposition_attachment(filename: str) -> str:
    """Build an ASCII-safe attachment Content-Disposition for one filename."""
    validate_display_filename(filename)
    fallback_chars: list[str] = []
    for character in filename:
        if character.isascii() and (character.isalnum() or character in "._- ()"):
            fallback_chars.append(character)
        else:
            fallback_chars.append("_")
    fallback = "".join(fallback_chars).strip()
    if not fallback or fallback in {".", ".."}:
        fallback = "attachment"
    encoded = quote(filename, safe="")
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{encoded}"


def decode_attachment_base64(content_base64: str, max_bytes: int) -> bytes:
    """Decode a strictly base64 attachment payload and enforce the size limit."""
    if not isinstance(content_base64, str) or not content_base64:
        raise AttachmentValidationError("Attachment content is required.")
    # Reject clearly oversized payloads before allocating memory for decoding.
    if len(content_base64) > (max_bytes * 4) // 3 + 16:
        raise AttachmentTooLargeError(
            f"Attachment exceeds the maximum size of {max_bytes} bytes."
        )
    try:
        data = base64.b64decode(content_base64.encode("ascii"), validate=True)
    except (binascii.Error, ValueError, UnicodeEncodeError) as exc:
        raise AttachmentValidationError("Attachment content is not valid base64.") from exc
    if len(data) > max_bytes:
        raise AttachmentTooLargeError(
            f"Attachment exceeds the maximum size of {max_bytes} bytes."
        )
    return data
