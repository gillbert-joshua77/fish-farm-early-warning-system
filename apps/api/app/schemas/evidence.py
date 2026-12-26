"""Request and response schemas for the A6-MVP-01 Insurance Evidence Log.

This API is a local evidence-organising system only. It does not approve
insurance, decide eligibility or settle claims, and it never creates incident
records automatically from threshold crossings.
"""

from __future__ import annotations

from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.evidence.validation import (
    is_valid_sha256,
    normalise_pond_id,
    parse_aware_timestamp,
    timestamp_offset_label,
    utc_iso,
    validate_display_filename,
    validate_media_type,
)

EVIDENCE_DISCLAIMER = (
    "Supporting evidence record only. This report does not guarantee insurance "
    "eligibility, claim acceptance or settlement, and does not replace insurer "
    "assessment or official inspection."
)

EVIDENCE_LIMITATIONS = [
    "Evidence records are entered explicitly by the user. The system does not "
    "create incident records automatically from readings or threshold crossings.",
    "Simulated demo readings, historical replay readings, experimental forecasts, "
    "external weather and scenario context stay separate. They are not physical "
    "measurements unless the user explicitly marks them as physical measurements.",
    "Unavailable information is shown as unavailable. Missing attachments are "
    "kept as missing and are never recreated or replaced.",
    "Amendments are appended and linked to the original record. Original record "
    "entries are never overwritten or deleted.",
]

RecordType = Literal["incident", "farmer_note", "farmer_action"]
ContextType = Literal[
    "pond_reading",
    "weather",
    "alert",
    "forecast",
    "historical_context",
    "scenario_context",
]
DataMode = Literal[
    "physical_measurement",
    "simulated_demo",
    "historical_replay",
    "experimental_forecast",
    "external_weather",
    "scenario_context",
    "unavailable",
]

# Each context type only accepts data modes that keep sources clearly separate.
ALLOWED_DATA_MODES: dict[str, frozenset[str]] = {
    "pond_reading": frozenset(
        {"physical_measurement", "simulated_demo", "historical_replay", "unavailable"}
    ),
    "weather": frozenset({"external_weather", "simulated_demo", "unavailable"}),
    "alert": frozenset({"historical_replay", "simulated_demo", "unavailable"}),
    "forecast": frozenset({"experimental_forecast", "unavailable"}),
    "historical_context": frozenset({"historical_replay", "unavailable"}),
    "scenario_context": frozenset({"scenario_context", "unavailable"}),
}

IntegrityStatus = Literal[
    "verified",
    "hash_mismatch",
    "file_missing",
    "declared_missing",
    "not_checked",
]

CANONICAL_POND_READING_PARAMETERS = frozenset(
    {"dissolved_oxygen_mg_l", "ph", "temperature_c"}
)


def _require_aware(value: str, label: str) -> None:
    try:
        parse_aware_timestamp(value)
    except ValueError as exc:
        raise ValueError(f"{label} must be an ISO 8601 timestamp with timezone.") from exc


class ContextReference(BaseModel):
    """Reference from an evidence record to an existing context source.

    The server assigns ``reference_id``. Any client-supplied value is ignored.
    """

    model_config = ConfigDict(extra="forbid")

    reference_id: str | None = Field(default=None, max_length=64)
    context_type: ContextType
    source_identity: str = Field(min_length=1, max_length=200)
    source_timestamp: str | None = Field(default=None, max_length=64)
    source_timezone: str | None = Field(default=None, max_length=16)
    data_mode: DataMode
    provenance: str = Field(min_length=1, max_length=500)
    parameter: str | None = Field(default=None, min_length=1, max_length=100)
    value: float | None = Field(default=None, allow_inf_nan=False)
    unit: str | None = Field(default=None, min_length=1, max_length=50)
    quality_status: str | None = Field(default=None, min_length=1, max_length=100)
    summary: str | None = Field(default=None, max_length=2000)
    note: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def _check_source_and_mode(self) -> ContextReference:
        allowed_modes = ALLOWED_DATA_MODES[self.context_type]
        if self.data_mode not in allowed_modes:
            raise ValueError(
                "Context reference data_mode does not match context_type. "
                f"Allowed modes: {sorted(allowed_modes)}."
            )
        if self.source_timestamp is not None:
            _require_aware(self.source_timestamp, "source_timestamp")
            offset = timestamp_offset_label(self.source_timestamp)
            if self.source_timezone is not None and self.source_timezone != offset:
                raise ValueError("source_timezone does not match source_timestamp.")
            self.source_timezone = offset
        else:
            if self.data_mode != "unavailable":
                raise ValueError(
                    "source_timestamp is required unless data_mode is 'unavailable'."
                )
            self.source_timezone = None

        if self.data_mode == "unavailable" and (
            self.value is not None
            or self.unit is not None
            or self.quality_status is not None
        ):
            raise ValueError(
                "Unavailable context must not include a value, unit or quality status."
            )

        if self.context_type == "pond_reading":
            if (
                self.parameter is not None
                and self.parameter not in CANONICAL_POND_READING_PARAMETERS
            ):
                raise ValueError(
                    "Pond reading parameter must be one of: "
                    f"{', '.join(sorted(CANONICAL_POND_READING_PARAMETERS))}."
                )
            if self.data_mode != "unavailable":
                if not self.parameter or not self.unit or not self.quality_status:
                    raise ValueError(
                        "Pond reading references require parameter, unit and quality_status."
                    )
                if self.value is None:
                    raise ValueError(
                        "Pond reading references require a value unless data_mode is "
                        "'unavailable'."
                    )

        if self.value is not None and not self.unit:
            raise ValueError("Context references with a value require a unit.")
        return self


class EvidenceRecordCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    pond_id: str = Field(min_length=1, max_length=64)
    record_type: RecordType
    description: str = Field(min_length=1, max_length=4000)
    event_at: str = Field(min_length=1, max_length=64)
    context_references: list[ContextReference] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def _normalise(self) -> EvidenceRecordCreate:
        self.pond_id = normalise_pond_id(self.pond_id)
        _require_aware(self.event_at, "event_at")
        if not self.description.strip():
            raise ValueError("description must not be blank.")
        for reference in self.context_references:
            reference.reference_id = str(uuid4())
        return self


class StoredRecord(BaseModel):
    """Immutable record entry as written to the append-only event log."""

    model_config = ConfigDict(extra="forbid")

    evidence_id: str
    pond_id: str
    record_type: RecordType
    description: str = Field(min_length=1, max_length=4000)
    event_at: str = Field(min_length=1, max_length=64)
    event_at_utc: str = Field(min_length=1, max_length=64)
    event_timezone: str = Field(min_length=1, max_length=16)
    recorded_at: str = Field(min_length=1, max_length=64)
    recorded_timezone: str = Field(min_length=1, max_length=16)
    context_references: list[ContextReference] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def _check_record(self) -> StoredRecord:
        normalise_pond_id(self.pond_id)
        _require_aware(self.event_at, "event_at")
        if timestamp_offset_label(self.event_at) != self.event_timezone:
            raise ValueError("event_timezone does not match event_at.")
        _require_aware(self.event_at_utc, "event_at_utc")
        if utc_iso(parse_aware_timestamp(self.event_at)) != utc_iso(
            parse_aware_timestamp(self.event_at_utc)
        ):
            raise ValueError("event_at_utc does not match event_at.")
        _require_aware(self.recorded_at, "recorded_at")
        if timestamp_offset_label(self.recorded_at) != self.recorded_timezone:
            raise ValueError("recorded_timezone does not match recorded_at.")
        seen: set[str] = set()
        for reference in self.context_references:
            if not reference.reference_id:
                raise ValueError("Stored context references require a reference_id.")
            if reference.reference_id in seen:
                raise ValueError("Duplicate context reference_id in stored record.")
            seen.add(reference.reference_id)
        return self


class EvidenceRecord(StoredRecord):
    """Record response with derived amendment and attachment counts."""

    amendment_count: int = Field(default=0, ge=0)
    attachment_count: int = Field(default=0, ge=0)


class AmendmentCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    correction_text: str = Field(min_length=1, max_length=4000)
    reason: str | None = Field(default=None, min_length=1, max_length=500)

    @model_validator(mode="after")
    def _check_text(self) -> AmendmentCreate:
        if not self.correction_text.strip():
            raise ValueError("correction_text must not be blank.")
        return self


class Amendment(BaseModel):
    """Appended correction linked to an original evidence record."""

    model_config = ConfigDict(extra="forbid")

    amendment_id: str
    evidence_id: str
    pond_id: str
    amendment_seq: int = Field(ge=1)
    recorded_at: str = Field(min_length=1, max_length=64)
    recorded_timezone: str = Field(min_length=1, max_length=16)
    correction_text: str = Field(min_length=1, max_length=4000)
    reason: str | None = Field(default=None, min_length=1, max_length=500)
    preserves_original_record: Literal[True] = True

    @model_validator(mode="after")
    def _check_times(self) -> Amendment:
        normalise_pond_id(self.pond_id)
        _require_aware(self.recorded_at, "recorded_at")
        if timestamp_offset_label(self.recorded_at) != self.recorded_timezone:
            raise ValueError("recorded_timezone does not match recorded_at.")
        return self


class AttachmentUploadRequest(BaseModel):
    """JSON upload request. ``content_base64`` carries the exact original bytes."""

    model_config = ConfigDict(extra="forbid")

    filename: str = Field(min_length=1, max_length=255)
    media_type: str = Field(min_length=1, max_length=127)
    content_base64: str = Field(min_length=1)

    @model_validator(mode="after")
    def _check_attachment(self) -> AttachmentUploadRequest:
        self.filename = validate_display_filename(self.filename)
        self.media_type = validate_media_type(self.media_type)
        return self


class AttachmentMissingRequest(BaseModel):
    """Declare that a referenced attachment is not available."""

    model_config = ConfigDict(extra="forbid")

    filename: str = Field(min_length=1, max_length=255)
    note: str | None = Field(default=None, min_length=1, max_length=500)

    @model_validator(mode="after")
    def _check_attachment(self) -> AttachmentMissingRequest:
        self.filename = validate_display_filename(self.filename)
        return self


class StoredAttachment(BaseModel):
    """Stored attachment entry written to the append-only event log."""

    model_config = ConfigDict(extra="forbid")

    attachment_id: str
    evidence_id: str
    pond_id: str
    status: Literal["stored", "missing"]
    original_filename: str = Field(min_length=1, max_length=255)
    storage_name: str | None = Field(default=None, max_length=128)
    sha256: str | None = Field(default=None, max_length=64)
    size_bytes: int | None = Field(default=None, ge=0)
    media_type: str | None = Field(default=None, max_length=127)
    recorded_at: str = Field(min_length=1, max_length=64)
    recorded_timezone: str = Field(min_length=1, max_length=16)
    note: str | None = Field(default=None, min_length=1, max_length=500)

    @model_validator(mode="after")
    def _check_attachment(self) -> StoredAttachment:
        validate_display_filename(self.original_filename)
        normalise_pond_id(self.pond_id)
        _require_aware(self.recorded_at, "recorded_at")
        if timestamp_offset_label(self.recorded_at) != self.recorded_timezone:
            raise ValueError("recorded_timezone does not match recorded_at.")
        if self.status == "stored":
            if (
                not self.storage_name
                or not self.sha256
                or not is_valid_sha256(self.sha256)
                or self.size_bytes is None
                or not self.media_type
            ):
                raise ValueError(
                    "Stored attachments require storage_name, sha256, size_bytes and media_type."
                )
            if "/" in self.storage_name or "\\" in self.storage_name or ".." in self.storage_name:
                raise ValueError("storage_name must be a safe file name.")
        else:
            if (
                self.storage_name is not None
                or self.sha256 is not None
                or self.size_bytes is not None
                or self.media_type is not None
            ):
                raise ValueError(
                    "Missing attachments must not include storage_name, sha256, size_bytes "
                    "or media_type."
                )
        return self


class Attachment(StoredAttachment):
    """Attachment response with read-time file integrity information."""

    file_available: bool | None = None
    integrity: IntegrityStatus = "not_checked"


class EvidenceRecordDetail(EvidenceRecord):
    amendments: list[Amendment] = Field(default_factory=list)
    attachments: list[Attachment] = Field(default_factory=list)


class EvidenceListResponse(BaseModel):
    pond_id: str
    from_timestamp: str | None = None
    to_timestamp: str | None = None
    order: Literal["chronological"] = "chronological"
    count: int = Field(ge=0)
    records: list[EvidenceRecord] = Field(default_factory=list)


class ExportPond(BaseModel):
    pond_id: str
    display_name: str


class ExportFilters(BaseModel):
    from_timestamp: str | None = None
    to_timestamp: str | None = None


class EvidenceExport(BaseModel):
    """Machine-readable export report. Also used to build the printable HTML."""

    export_version: Literal["1.0"] = "1.0"
    generated_at: str
    pond: ExportPond
    filters: ExportFilters
    record_count: int = Field(ge=0)
    amendment_count: int = Field(ge=0)
    attachment_count: int = Field(ge=0)
    records: list[EvidenceRecordDetail] = Field(default_factory=list)
    disclaimer: str = EVIDENCE_DISCLAIMER
    limitations: list[str] = Field(default_factory=lambda: list(EVIDENCE_LIMITATIONS))
    is_evidence_organising_only: Literal[True] = True
