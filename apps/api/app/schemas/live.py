"""Response models for the isolated live demo stream API.

This contract is desktop-internal. It is not part of the Track A–B v1.0.0
contract, which remains unchanged. Every response states that the data is
simulated demo data and never claims physical sensor health.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

LIVE_DATA_MODE = "simulated_demo_stream"
LIVE_SOURCE_LABEL = "SIMULATED DEMO SENSOR STREAM"
LIVE_STREAM_NOTE = (
    "Demo JSON stream status only. This is not a physical sensor connection "
    "or sensor health check."
)

DataQuality = Literal["ok", "missing", "unreliable", "invalid"]
DataFreshness = Literal["fresh", "stale", "no_data"]
StreamState = Literal["not_configured", "starting", "running", "stopped", "error"]


class LiveSource(BaseModel):
    source: str
    source_mode: Literal["simulated_demo_stream"]
    source_label: Literal["SIMULATED DEMO SENSOR STREAM"]
    is_simulated: Literal[True] = True


class LiveReadingRecord(BaseModel):
    event_id: str
    pond_id: str
    source: str
    source_mode: Literal["simulated_demo_stream"]
    source_label: Literal["SIMULATED DEMO SENSOR STREAM"]
    is_simulated: Literal[True] = True
    observed_at: str
    ingested_at: str
    dissolved_oxygen_mg_l: float | None = None
    do_unit: str
    do_quality: DataQuality
    do_reason: str | None = None
    ph: float | None = None
    ph_unit: str
    ph_quality: DataQuality
    ph_reason: str | None = None
    temperature_c: float | None = None
    temperature_unit: str
    temperature_quality: DataQuality
    temperature_reason: str | None = None


class LiveParameterState(BaseModel):
    parameter: Literal["dissolved_oxygen_mg_l", "ph", "temperature_c"]
    unit: str
    quality: DataQuality
    # Value is exposed only when quality is "ok". Missing, unreliable and
    # invalid readings are never presented as a usable number.
    value: float | None = None
    reason: str | None = None
    observed_at: str | None = None


class LiveStreamStatusResponse(BaseModel):
    state: StreamState
    pond_id: str
    source: str
    source_mode: str
    source_label: str
    is_simulated: bool
    interval_seconds: float
    started_at: str | None = None
    stopped_at: str | None = None
    last_error: str | None = None
    last_error_at: str | None = None
    last_success_at: str | None = None
    error_count: int = 0
    consecutive_failures: int = 0
    retry_count: int = 0
    retry_scheduled: bool = False
    retry_backoff_seconds: float = 0.0
    accepted_count: int
    duplicate_count: int
    rejected_count: int
    stored_reading_count: int = 0
    last_ingested_at: str | None = None
    data_freshness: DataFreshness
    stale_after_seconds: float
    note: str = LIVE_STREAM_NOTE


class DemoHistoryPond(BaseModel):
    """One pond that already has stored readings in the isolated demo store."""

    pond_id: str
    record_count: int
    first_observed_at: str
    last_observed_at: str


class DemoHistoryPondsResponse(BaseModel):
    """Read-only list of demo-store ponds for historical analytics.

    Served only in explicit demo mode. It never lists FWI archive ponds.
    """

    data_mode: Literal["simulated_demo_stream"] = LIVE_DATA_MODE
    is_simulated: Literal[True] = True
    source_label: Literal["SIMULATED DEMO SENSOR STREAM"] = LIVE_SOURCE_LABEL
    ponds: list[DemoHistoryPond] = Field(default_factory=list)
    configured_pond_id: str
    configured_pond_has_readings: bool


class LiveReadingsResponse(BaseModel):
    pond_id: str
    data_mode: Literal["simulated_demo_stream"] = LIVE_DATA_MODE
    is_simulated: Literal[True] = True
    is_physical_sensor: Literal[False] = False
    source: LiveSource
    latest: LiveReadingRecord | None = None
    latest_by_parameter: list[LiveParameterState]
    readings: list[LiveReadingRecord] = Field(default_factory=list)
    stream: LiveStreamStatusResponse
