"""Ingestion service: adapter -> validation -> storage.

This is the single ingestion entry point for the live demo stream. The same
normalized contract is intended for future physical sensor adapters.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, Literal

from app.live.adapter import DemoEventFormatError, parse_demo_event
from app.live.contracts import utc_now_iso
from app.live.store import insert_reading
from app.live.validation import (
    DemoEventValidationError,
    ValidatedReading,
    validate_demo_event,
)

IngestOutcomeKind = Literal["accepted", "duplicate", "rejected"]


@dataclass(frozen=True)
class IngestOutcome:
    outcome: IngestOutcomeKind
    event_id: str | None
    reason: str | None = None


def validate_raw_event(raw: str | bytes) -> ValidatedReading:
    """Parse and validate raw JSON input without storing it.

    Raises ``DemoEventFormatError`` for structural faults and
    ``DemoEventValidationError`` for contract faults.
    """
    parsed = parse_demo_event(raw)
    return validate_demo_event(parsed)


def ingest_raw_event(raw: str | bytes) -> IngestOutcome:
    """Parse, validate and store one event. Never stores a partial event."""
    try:
        validated = validate_raw_event(raw)
    except (DemoEventFormatError, DemoEventValidationError) as exc:
        return IngestOutcome(outcome="rejected", event_id=None, reason=exc.reason)

    stored = insert_reading(validated)
    if not stored:
        return IngestOutcome(
            outcome="duplicate",
            event_id=validated.reading.event_id,
            reason="Event identity already recorded.",
        )
    return IngestOutcome(outcome="accepted", event_id=validated.reading.event_id)


def ingest_event_dict(payload: dict[str, Any]) -> IngestOutcome:
    """Convenience path for an already-decoded JSON object."""
    return ingest_raw_event(json.dumps(payload))


def record_outcome(outcome: IngestOutcome) -> None:
    """Update the in-process stream counters for one ingestion outcome."""
    from app.live.status import get_stream_status

    get_stream_status().record(outcome.outcome)


def ingest_and_record(raw: str | bytes) -> IngestOutcome:
    outcome = ingest_raw_event(raw)
    record_outcome(outcome)
    return outcome


def now_iso() -> str:
    return utc_now_iso()
