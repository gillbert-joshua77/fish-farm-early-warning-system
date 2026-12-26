"""Live Monitoring API for the simulated demo active pond.

The routes read only the isolated live demo database. Historical FWI data is
never read, referenced or returned here, and the configured active demo pond is
always stated explicitly.
"""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Query, status

from app.config import demo_mode_enabled
from app.live.config import (
    DEFAULT_LIVE_SOURCE,
    DEFAULT_LIVE_SOURCE_LABEL,
    DEFAULT_LIVE_SOURCE_MODE,
    get_live_runtime_config,
    live_stale_after_seconds,
)
from app.live.contracts import parse_iso8601_utc
from app.live.db import get_live_db_status
from app.live.history import list_demo_ponds
from app.live.models import LivePondReading
from app.live.status import get_stream_status
from app.live.store import count_readings, last_ingested_at, latest_reading, recent_readings
from app.schemas.live import (
    LIVE_DATA_MODE,
    DemoHistoryPondsResponse,
    LiveParameterState,
    LiveReadingRecord,
    LiveReadingsResponse,
    LiveSource,
    LiveStreamStatusResponse,
)

router = APIRouter(tags=["live"])

LIVE_DB_NOT_CONFIGURED_DETAIL = "Live demo database is not configured."

PARAMETER_COLUMNS = {
    "dissolved_oxygen_mg_l": (
        "dissolved_oxygen_mg_l",
        "do_unit",
        "do_quality",
        "do_reason",
    ),
    "ph": ("ph", "ph_unit", "ph_quality", "ph_reason"),
    "temperature_c": (
        "temperature_c",
        "temperature_unit",
        "temperature_quality",
        "temperature_reason",
    ),
}


def _require_live_db() -> str:
    db_status = get_live_db_status()
    if not db_status.configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=LIVE_DB_NOT_CONFIGURED_DETAIL,
        )
    return db_status.database_path or ""


def _record(row: LivePondReading) -> LiveReadingRecord:
    return LiveReadingRecord(
        event_id=row.event_id,
        pond_id=row.pond_id,
        source=row.source,
        source_mode="simulated_demo_stream",
        source_label=DEFAULT_LIVE_SOURCE_LABEL,
        is_simulated=True,
        observed_at=row.observed_at,
        ingested_at=row.ingested_at,
        dissolved_oxygen_mg_l=row.dissolved_oxygen_mg_l,
        do_unit=row.do_unit,
        do_quality=row.do_quality,
        do_reason=row.do_reason,
        ph=row.ph,
        ph_unit=row.ph_unit,
        ph_quality=row.ph_quality,
        ph_reason=row.ph_reason,
        temperature_c=row.temperature_c,
        temperature_unit=row.temperature_unit,
        temperature_quality=row.temperature_quality,
        temperature_reason=row.temperature_reason,
    )


def _freshness(last_ingested_at: str | None, stale_after_seconds: float) -> str:
    if last_ingested_at is None:
        return "no_data"
    try:
        age = (datetime.now(UTC) - parse_iso8601_utc(last_ingested_at)).total_seconds()
    except (ValueError, TypeError):
        return "stale"
    return "fresh" if age <= stale_after_seconds else "stale"


def _stream_status(pond_id: str) -> LiveStreamStatusResponse:
    snapshot = get_stream_status().snapshot()
    last_ingested = last_ingested_at(pond_id)
    stale_after = live_stale_after_seconds()
    return LiveStreamStatusResponse(
        state=snapshot.state,
        pond_id=pond_id,
        source=snapshot.source or DEFAULT_LIVE_SOURCE,
        source_mode=snapshot.source_mode or DEFAULT_LIVE_SOURCE_MODE,
        source_label=snapshot.source_label or DEFAULT_LIVE_SOURCE_LABEL,
        is_simulated=True,
        interval_seconds=snapshot.interval_seconds,
        started_at=snapshot.started_at,
        stopped_at=snapshot.stopped_at,
        last_error=snapshot.last_error,
        last_error_at=snapshot.last_error_at,
        last_success_at=snapshot.last_success_at,
        error_count=snapshot.error_count,
        consecutive_failures=snapshot.consecutive_failures,
        retry_count=snapshot.retry_count,
        retry_scheduled=snapshot.retry_scheduled,
        retry_backoff_seconds=snapshot.retry_backoff_seconds,
        accepted_count=snapshot.accepted_count,
        duplicate_count=snapshot.duplicate_count,
        rejected_count=snapshot.rejected_count,
        stored_reading_count=count_readings(pond_id),
        last_ingested_at=last_ingested,
        data_freshness=_freshness(last_ingested, stale_after),
        stale_after_seconds=stale_after,
    )


def _parameter_state(row: LivePondReading, parameter: str) -> LiveParameterState:
    value_column, unit_column, quality_column, reason_column = PARAMETER_COLUMNS[parameter]
    quality = getattr(row, quality_column)
    raw_value = getattr(row, value_column)
    return LiveParameterState(
        parameter=parameter,
        unit=getattr(row, unit_column),
        quality=quality,
        value=raw_value if quality == "ok" else None,
        reason=getattr(row, reason_column),
        observed_at=row.observed_at,
    )


@router.get(
    "/live/demo-history/ponds",
    response_model=DemoHistoryPondsResponse,
    summary="List demo-store ponds that already have stored readings.",
)
def demo_history_ponds() -> DemoHistoryPondsResponse:
    """Read-only pond list for historical analytics in explicit demo mode."""
    if not demo_mode_enabled():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Demo history is not available in this runtime.",
        )
    _require_live_db()
    return list_demo_ponds()


@router.get(
    "/live/readings",
    response_model=LiveReadingsResponse,
    summary="Return latest simulated active-pond readings and recent history.",
)
def live_readings(
    limit: int = Query(default=30, ge=1, le=200),
) -> LiveReadingsResponse:
    _require_live_db()
    cfg = get_live_runtime_config()
    pond_id = cfg.pond_id
    rows = recent_readings(pond_id, limit=limit)
    latest = latest_reading(pond_id)

    return LiveReadingsResponse(
        pond_id=pond_id,
        data_mode=LIVE_DATA_MODE,
        is_simulated=True,
        is_physical_sensor=False,
        source=LiveSource(
            source=latest.source if latest else DEFAULT_LIVE_SOURCE,
            source_mode="simulated_demo_stream",
            source_label=DEFAULT_LIVE_SOURCE_LABEL,
        ),
        latest=_record(latest) if latest else None,
        latest_by_parameter=(
            [
                _parameter_state(latest, parameter)
                for parameter in PARAMETER_COLUMNS
            ]
            if latest
            else []
        ),
        readings=[_record(row) for row in rows],
        stream=_stream_status(pond_id),
    )


@router.get(
    "/live/stream-status",
    response_model=LiveStreamStatusResponse,
    summary="Return simulated demo stream status and last ingestion time.",
)
def live_stream_status() -> LiveStreamStatusResponse:
    _require_live_db()
    pond_id = get_live_runtime_config().pond_id
    return _stream_status(pond_id)
