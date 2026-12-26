"""Demo JSON stream adapter.

This module is the source adapter. It converts raw JSON text into a raw event
record. It does not validate measurement values, write to a database, or know
about API/UI presentation. A future physical sensor adapter would produce the
same ``RawDemoEvent`` shape (or reuse the normalized contract directly).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

REQUIRED_ENVELOPE_FIELDS = (
    "event_id",
    "pond_id",
    "source",
    "mode",
    "observed_at",
    "readings",
)
READING_PARAMETERS = ("dissolved_oxygen_mg_l", "ph", "temperature_c")


class DemoEventFormatError(ValueError):
    """Raised when raw input is not a structurally valid demo event."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class RawReading:
    """One parameter exactly as supplied by the source, without interpretation."""

    parameter: str
    value: Any
    unit: Any
    status: Any


@dataclass(frozen=True)
class RawDemoEvent:
    """De-serialized event envelope plus unvalidated readings."""

    event_id: str
    pond_id: str
    source: str
    mode: str
    source_label: str | None
    observed_at: str
    is_simulated: Any
    readings: tuple[RawReading, ...]


def _require_text(container: dict[str, Any], key: str) -> str:
    value = container.get(key)
    if not isinstance(value, str) or not value.strip():
        raise DemoEventFormatError(f"missing or invalid field: {key}")
    return value.strip()


def parse_demo_event(raw: str | bytes) -> RawDemoEvent:
    """Parse one JSON event. Raises ``DemoEventFormatError`` on any structural fault."""
    if isinstance(raw, bytes):
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise DemoEventFormatError("invalid JSON encoding") from exc
    else:
        text = raw

    if not isinstance(text, str) or not text.strip():
        raise DemoEventFormatError("empty payload")

    try:
        payload = json.loads(text)
    except json.JSONDecodeError as exc:
        raise DemoEventFormatError(f"invalid JSON: {exc.msg}") from exc

    if not isinstance(payload, dict):
        raise DemoEventFormatError("event must be a JSON object")

    for field in REQUIRED_ENVELOPE_FIELDS:
        if field not in payload:
            raise DemoEventFormatError(f"missing field: {field}")

    readings = payload.get("readings")
    if not isinstance(readings, dict):
        raise DemoEventFormatError("readings must be a JSON object")

    parsed_readings: list[RawReading] = []
    for parameter in READING_PARAMETERS:
        entry = readings.get(parameter)
        if not isinstance(entry, dict):
            raise DemoEventFormatError(f"missing reading entry: {parameter}")
        parsed_readings.append(
            RawReading(
                parameter=parameter,
                value=entry.get("value"),
                unit=entry.get("unit"),
                status=entry.get("status"),
            )
        )

    raw_mode = payload.get("mode")
    if not isinstance(raw_mode, str) or not raw_mode.strip():
        raise DemoEventFormatError("missing or invalid field: mode")

    return RawDemoEvent(
        event_id=_require_text(payload, "event_id"),
        pond_id=_require_text(payload, "pond_id"),
        source=_require_text(payload, "source"),
        mode=raw_mode.strip(),
        source_label=payload.get("source_label")
        if isinstance(payload.get("source_label"), str)
        else None,
        observed_at=_require_text(payload, "observed_at"),
        is_simulated=payload.get("is_simulated"),
        readings=tuple(parsed_readings),
    )
