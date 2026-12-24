"""Normalized live reading contract for demo/hardware-ready ingestion."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

SourceMode = Literal["simulated_demo_stream", "hardware_sensor"]
DataQuality = Literal["ok", "missing", "unreliable", "invalid"]
StreamState = Literal["not_configured", "starting", "running", "stale", "stopped", "error"]

SIMULATED_LABEL = "SIMULATED DEMO SENSOR STREAM"


@dataclass(frozen=True)
class NormalizedReading:
    event_id: str
    pond_id: str
    source: str
    source_mode: SourceMode
    source_label: str
    observed_at: str
    ingested_at: str
    dissolved_oxygen_mg_l: float | None
    ph: float | None
    temperature_c: float | None
    do_quality: DataQuality
    ph_quality: DataQuality
    temperature_quality: DataQuality
    do_reason: str | None = None
    ph_reason: str | None = None
    temperature_reason: str | None = None


def utc_now_iso() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def parse_iso8601_utc(value: str) -> datetime:
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    dt = datetime.fromisoformat(text)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)
