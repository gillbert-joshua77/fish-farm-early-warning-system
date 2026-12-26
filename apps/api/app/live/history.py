"""Read-only historical access to the isolated demo store.

This module is used only when the explicit demo runtime profile is enabled. It
reads the actual readings that the simulated demo stream already saved in the
isolated ``FINORA_LIVE_DATABASE_URL`` database. It never opens
``FISHFARM_DATABASE_URL``, never reads ``data/raw/``, and never writes, creates
tables, migrates or backfills anything.

Honesty rules:

* Only stored rows are returned. Nothing is generated, interpolated, shifted
  or duplicated.
* ``observed_at`` is stored as ``YYYY-MM-DDTHH:MM:SSZ`` by the demo stream. It
  is published as the same UTC instant in the existing ``YYYY-MM-DD HH:MM:SS``
  text layout, with the clock labelled ``UTC`` / ``verified_utc``. A stored
  timestamp that does not match that strict pattern is excluded and logged;
  it is never repaired.
* Quality comes from the demo store's per-parameter ``*_quality`` columns and
  is published through the existing QC vocabulary with the documented mapping
  below. The stored quality text is kept in the ``qc_*_raw`` fields.
* The demo store records no separate timestamp QC column. The existing series
  schema has no temperature quality column, so the stored temperature quality
  is published in ``qc_datetime_status`` (the channel the renderer uses for the
  temperature series) and the stored text is kept in ``qc_datetime_raw``.
"""

from __future__ import annotations

import logging
import re
from datetime import datetime

from sqlalchemy import func, select

from app.alerts.models import MODE_HISTORICAL_REPLAY, PARAMETER_LABELS, PARAMETER_UNITS
from app.live.config import get_live_runtime_config, live_demo_pond_id
from app.live.db import get_live_db_status, get_live_session_factory
from app.live.models import LivePondReading
from app.schemas.live import DemoHistoryPond, DemoHistoryPondsResponse
from app.schemas.water_quality import (
    HistoricalSeriesResponse,
    LatestParameterValue,
    LatestTiedValue,
    SeriesRecord,
    SeriesSource,
    SeriesTimestampClock,
)

logger = logging.getLogger(__name__)

# Fixed, truthful provenance labels for the isolated demo store. The pinned
# commit value is deliberately not a commit hash: the demo store has none.
DEMO_HISTORY_DATASET = "FINORA isolated demo store (SIMULATED DEMO HISTORY)"
DEMO_HISTORY_PINNED_COMMIT = "not_applicable_isolated_demo_store"
DEMO_HISTORY_ATTRIBUTION = (
    "SIMULATED DEMO HISTORY. These records were saved by the FINORA simulated "
    "demo sensor stream in the isolated demo database. They are not Fish "
    "Welfare Initiative data and they are not physical sensor measurements."
)
DEMO_HISTORY_LICENCE_NOTE = (
    "Internal FINORA demo data. Each reading carries the demo store's own "
    "quality value; the store records no separate timestamp QC. Timestamps are "
    "the recorded UTC instants. Values are not live or current readings."
)
DEMO_HISTORY_CLOCK_LABEL = "UTC"
DEMO_HISTORY_CLOCK_STATUS = "verified_utc"

# Documented, never-upgrading mapping from demo store quality to QC labels.
# ``ok`` means the demo store accepted the value, so it maps to PASS.
DEMO_QUALITY_TO_QC = {
    "ok": "PASS",
    "unreliable": "WARNING",
    "invalid": "FAIL",
    "missing": "MISSING",
}

DEMO_STORE_UNAVAILABLE_DETAIL = (
    "Demo history store is not available in this runtime."
)

PARAMETER_FIELDS = {
    "dissolved_oxygen_mg_l": ("dissolved_oxygen_mg_l", "do_unit", "do_quality"),
    "ph": ("ph", "ph_unit", "ph_quality"),
    "temperature_c": ("temperature_c", "temperature_unit", "temperature_quality"),
}

_STORED_UTC_PATTERN = re.compile(r"^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})Z$")


def demo_history_available() -> bool:
    """Return True when demo mode is on and the isolated store is configured."""
    from app.config import demo_mode_enabled

    return demo_mode_enabled() and get_live_db_status().configured


def _to_series_timestamp(observed_at: str) -> str | None:
    """Convert a stored UTC timestamp to the series text layout, or None.

    The instant is unchanged. Only the separator becomes a space, because the
    existing response format and replay code use ``YYYY-MM-DD HH:MM:SS``.
    """
    match = _STORED_UTC_PATTERN.match(observed_at or "")
    if match is None:
        return None
    try:
        datetime.strptime(f"{match.group(1)} {match.group(2)}", "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None
    return f"{match.group(1)} {match.group(2)}"


def _qc_label(quality: str) -> str:
    return DEMO_QUALITY_TO_QC.get(quality, "MISSING")


def _finite_or_none(value: object) -> float | None:
    if value is None:
        return None
    try:
        number = float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    if number != number or number in (float("inf"), float("-inf")):
        return None
    return number


def _read_rows(pond_id: str) -> list[LivePondReading]:
    """Run one read-only SELECT for one pond. No session write is possible."""
    factory = get_live_session_factory()
    with factory() as session:
        rows = session.scalars(
            select(LivePondReading)
            .where(LivePondReading.pond_id == pond_id)
            .order_by(LivePondReading.observed_at.asc(), LivePondReading.event_id.asc())
        ).all()
        return list(rows)


def _series_record(row: LivePondReading, timestamp: str) -> SeriesRecord:
    return SeriesRecord(
        timestamp=timestamp,
        dissolved_oxygen_mg_l=_finite_or_none(row.dissolved_oxygen_mg_l),
        ph=_finite_or_none(row.ph),
        temperature_c=_finite_or_none(row.temperature_c),
        qc_do_status=_qc_label(row.do_quality),
        qc_ph_status=_qc_label(row.ph_quality),
        qc_datetime_status=_qc_label(row.temperature_quality),
        qc_do_raw=row.do_quality,
        qc_ph_raw=row.ph_quality,
        qc_datetime_raw=row.temperature_quality,
    )


def _unit_for(rows: list[LivePondReading], parameter: str) -> str:
    _value_field, unit_field, _quality_field = PARAMETER_FIELDS[parameter]
    for row in reversed(rows):
        unit = getattr(row, unit_field)
        if isinstance(unit, str) and unit.strip():
            return unit
    return PARAMETER_UNITS[parameter]


def _latest_value(
    rows: list[LivePondReading], parameter: str
) -> LatestParameterValue:
    """Newest stored reading for one parameter. Nothing is selected on a tie."""
    _value_field, _unit_field, quality_field = PARAMETER_FIELDS[parameter]
    value_field = PARAMETER_FIELDS[parameter][0]
    base = {
        "parameter": parameter,
        "label": PARAMETER_LABELS[parameter],
        "unit": _unit_for(rows, parameter),
    }

    if not rows:
        return LatestParameterValue(
            **base,
            status="no_reading",
            value=None,
            qc_status=None,
            qc_reason=(
                "The isolated demo store has no stored reading for this pond, "
                "so no latest value can be selected."
            ),
            timestamp=None,
            tied_values=[],
        )

    newest = rows[-1].observed_at
    at_newest = [row for row in rows if row.observed_at == newest]
    timestamp = _to_series_timestamp(newest)

    if timestamp is None:
        return LatestParameterValue(
            **base,
            status="no_reading",
            value=None,
            qc_status=None,
            qc_reason=(
                "The newest stored reading has no valid UTC timestamp, so no "
                "latest value can be selected."
            ),
            timestamp=None,
            tied_values=[],
        )

    if len(at_newest) > 1:
        return LatestParameterValue(
            **base,
            status="tie",
            value=None,
            qc_status=None,
            qc_reason=(
                f"{len(at_newest)} stored readings share the newest timestamp "
                f"{timestamp}. No value is selected, averaged or collapsed."
            ),
            timestamp=timestamp,
            tied_values=[
                LatestTiedValue(
                    value=_finite_or_none(getattr(row, value_field)),
                    qc_status=_qc_label(getattr(row, quality_field)),
                    timestamp=timestamp,
                )
                for row in at_newest
            ],
        )

    row = at_newest[0]
    quality = getattr(row, quality_field)
    qc_status = _qc_label(quality)
    value = _finite_or_none(getattr(row, value_field))

    if value is None:
        return LatestParameterValue(
            **base,
            status="unusable",
            value=None,
            qc_status=qc_status,
            qc_reason=(
                f"The newest stored reading at {timestamp} has no recorded "
                "value for this parameter."
            ),
            timestamp=timestamp,
            tied_values=[],
        )

    if quality != "ok" or qc_status != "PASS":
        return LatestParameterValue(
            **base,
            status="unusable",
            value=None,
            qc_status=qc_status,
            qc_reason=(
                f"The newest stored reading at {timestamp} has demo store "
                f"quality {quality}. A latest usable value needs quality ok, "
                "so no value is shown."
            ),
            timestamp=timestamp,
            tied_values=[],
        )

    return LatestParameterValue(
        **base,
        status="usable",
        value=value,
        qc_status=qc_status,
        qc_reason=(
            "Newest stored demo reading with demo store quality ok (mapped to "
            "QC label PASS). This is recorded history, not a live reading."
        ),
        timestamp=timestamp,
        tied_values=[],
    )


def list_demo_ponds() -> DemoHistoryPondsResponse:
    """Return the ponds that already have stored readings. Read-only."""
    factory = get_live_session_factory()
    with factory() as session:
        rows = session.execute(
            select(
                LivePondReading.pond_id,
                func.count(),
                func.min(LivePondReading.observed_at),
                func.max(LivePondReading.observed_at),
            ).group_by(LivePondReading.pond_id)
        ).all()

    ponds = [
        DemoHistoryPond(
            pond_id=pond_id,
            record_count=int(count or 0),
            first_observed_at=_to_series_timestamp(first or "") or "",
            last_observed_at=_to_series_timestamp(last or "") or "",
        )
        for pond_id, count, first, last in rows
    ]
    configured = live_demo_pond_id()
    return DemoHistoryPondsResponse(
        ponds=sorted(ponds, key=lambda item: item.pond_id),
        configured_pond_id=configured,
        configured_pond_has_readings=any(item.pond_id == configured for item in ponds),
    )


def build_demo_series(pond_id: str) -> HistoricalSeriesResponse | None:
    """Build the existing series response from stored demo readings only.

    Returns ``None`` when the store has no reading for the pond and the pond is
    not the configured demo pond. A configured pond with no readings yet
    returns an honest empty series.
    """
    rows = _read_rows(pond_id)

    converted: list[tuple[LivePondReading, str]] = []
    skipped = 0
    for row in rows:
        timestamp = _to_series_timestamp(row.observed_at)
        if timestamp is None:
            skipped += 1
            continue
        converted.append((row, timestamp))

    if skipped:
        logger.warning(
            "Demo history excluded %d stored reading(s) with no valid UTC "
            "timestamp for pond %s.",
            skipped,
            pond_id,
        )

    configured_pond = live_demo_pond_id()
    if not rows and pond_id != configured_pond:
        return None

    converted.sort(key=lambda item: (item[1], item[0].event_id))
    ordered_rows = [row for row, _timestamp in converted]
    records = [
        _series_record(row, timestamp) for row, timestamp in converted
    ]

    pond_count = 0
    if get_live_db_status().configured:
        pond_count = len(list_demo_ponds().ponds)

    return HistoricalSeriesResponse(
        pond_id=pond_id,
        data_mode=MODE_HISTORICAL_REPLAY,
        is_live=False,
        source=SeriesSource(
            dataset=DEMO_HISTORY_DATASET,
            pinned_commit=DEMO_HISTORY_PINNED_COMMIT,
            attribution=DEMO_HISTORY_ATTRIBUTION,
            licence_note=DEMO_HISTORY_LICENCE_NOTE,
        ),
        timestamp_clock=SeriesTimestampClock(
            label=DEMO_HISTORY_CLOCK_LABEL,
            timezone_status=DEMO_HISTORY_CLOCK_STATUS,
        ),
        available_pond_count=pond_count,
        record_count=len(records),
        latest=[
            _latest_value(ordered_rows, parameter)
            for parameter in PARAMETER_FIELDS
        ],
        records=records,
    )


def configured_demo_pond_id() -> str:
    """Expose the configured demo pond ID for the history route's empty state."""
    return get_live_runtime_config().pond_id
