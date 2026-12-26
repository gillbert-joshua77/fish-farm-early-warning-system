"""Read-only historical water-quality series route.

The route reuses the verified same-pass accessor from ``app.alerts``. It adds
no new data source, database query, threshold or live-sensor claim. All
records and timestamps come from the pinned historical archive.

Latest-value policy (A2): each parameter is evaluated separately at the newest
valid source timestamp. A usable latest value needs a present, parsed
measurement and final QC status exactly ``PASS``. There is no fallback to an
older reading. Timestamp ties are surfaced, never selected or averaged.
"""

from __future__ import annotations

import math
from collections import Counter
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.alerts import (
    PARAMETERS,
    HistoricalVerificationError,
    get_verified_historical_pond_series,
)
from app.alerts.completeness import CanonicalRecordSnapshot
from app.alerts.data_quality import parse_timestamp
from app.alerts.messages import TEMPERATURE_QC_NOTE
from app.alerts.models import (
    MODE_HISTORICAL_REPLAY,
    PARAMETER_LABELS,
    PARAMETER_UNITS,
)
from app.config import API_DIR, demo_mode_enabled
from app.live.history import (
    DEMO_STORE_UNAVAILABLE_DETAIL,
    build_demo_series,
    demo_history_available,
)
from app.models.qc_rules import (
    AGGREGATE_PRECEDENCE,
    QC_PASS,
    aggregate_statuses,
)
from app.schemas.water_quality import (
    SERIES_ATTRIBUTION,
    SERIES_DATASET_NAME,
    SERIES_LICENCE_NOTE,
    SERIES_PINNED_COMMIT,
    HistoricalSeriesResponse,
    LatestParameterValue,
    LatestTiedValue,
    SeriesRecord,
    SeriesSource,
    SeriesTimestampClock,
)

router = APIRouter(tags=["water-quality"])

# API_DIR is apps/api; approved evidence paths are repository-root relative.
REPO_ROOT = API_DIR.parent.parent

ALLOWED_QUERY_PARAMS = frozenset({"pond_id"})
UNSUPPORTED_QUERY_DETAIL = "Unsupported query parameter."
INVALID_POND_DETAIL = "Invalid pond identifier."
UNKNOWN_POND_DETAIL = "Pond not found."
EVIDENCE_UNAVAILABLE_DETAIL = "Historical evidence is unavailable or could not be verified."
MISSING_QC_LABEL = "MISSING"

MEASUREMENT_FIELD = {
    "dissolved_oxygen_mg_l": "dissolved_oxygen_mg_l",
    "ph": "ph",
    "temperature_c": "temperature_c",
}
MEASUREMENT_QC_FIELD = {
    "dissolved_oxygen_mg_l": "qc_do_status",
    "ph": "qc_ph_status",
    "temperature_c": "qc_datetime_status",
}


def _reject_unknown_query_params(request: Request) -> None:
    """Refuse any client-supplied input outside the contracted query key."""
    query_counts = Counter(key for key, _ in request.query_params.multi_items())
    extra = set(query_counts) - ALLOWED_QUERY_PARAMS
    duplicated = any(
        key in ALLOWED_QUERY_PARAMS and count > 1
        for key, count in query_counts.items()
    )
    if extra or duplicated:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=UNSUPPORTED_QUERY_DETAIL,
        )


def _measurement(value: object) -> float | None:
    """Return a finite float or None. Missing or invalid input becomes None."""
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    try:
        number = float(text)
    except ValueError:
        return None
    return number if math.isfinite(number) else None


def _has_measurement_text(value: object) -> bool:
    return value is not None and str(value).strip() != ""


def _combined_qc(statuses: tuple[str, ...]) -> str:
    """Aggregate existing QC status labels. Unknown or empty labels fail safe."""
    if not statuses or any(label not in AGGREGATE_PRECEDENCE for label in statuses):
        return MISSING_QC_LABEL
    return aggregate_statuses(list(statuses))


def _final_qc(record: CanonicalRecordSnapshot, parameter: str) -> str:
    """Final QC for one parameter: measurement QC plus timestamp QC.

    Temperature has no dedicated measurement QC column in the source, so only
    the timestamp QC applies.
    """
    measurement_status = str(getattr(record, MEASUREMENT_QC_FIELD[parameter]))
    if parameter == "temperature_c":
        return _combined_qc((measurement_status,))
    return _combined_qc((measurement_status, record.qc_datetime_status))


def _newest_timestamp(
    records: tuple[CanonicalRecordSnapshot, ...],
) -> tuple[str, datetime] | None:
    """Return the newest valid timestamp text and parsed value, or None."""
    best: tuple[str, datetime] | None = None
    for record in records:
        parsed = parse_timestamp(record.source_timestamp_text)
        if parsed is None:
            continue
        if best is None or parsed > best[1]:
            best = (record.source_timestamp_text, parsed)
    return best


def _rows_at(
    records: tuple[CanonicalRecordSnapshot, ...], timestamp: str
) -> list[CanonicalRecordSnapshot]:
    return [record for record in records if record.source_timestamp_text == timestamp]


def _latest_value(
    records: tuple[CanonicalRecordSnapshot, ...],
    parameter: str,
) -> LatestParameterValue:
    """Apply the PASS-only latest-value policy for one parameter."""
    label = PARAMETER_LABELS[parameter]
    unit = PARAMETER_UNITS[parameter]
    newest = _newest_timestamp(records)
    base: dict[str, Any] = {
        "parameter": parameter,
        "label": label,
        "unit": unit,
    }

    if newest is None:
        return LatestParameterValue(
            **base,
            status="no_reading",
            value=None,
            qc_status=None,
            qc_reason=(
                "No reading in this series has a valid source timestamp, so no "
                "latest value can be selected."
            ),
            timestamp=None,
            tied_values=[],
        )

    timestamp, _parsed = newest
    rows = _rows_at(records, timestamp)

    if len(rows) > 1:
        tied = [
            LatestTiedValue(
                value=_measurement(getattr(row, MEASUREMENT_FIELD[parameter])),
                qc_status=_final_qc(row, parameter),
                timestamp=row.source_timestamp_text,
            )
            for row in rows
        ]
        reason = (
            f"{len(rows)} readings share the newest timestamp {timestamp}. "
            "No value is selected, averaged or collapsed."
        )
        if parameter == "temperature_c":
            reason = f"{reason} {TEMPERATURE_QC_NOTE}"
        return LatestParameterValue(
            **base,
            status="tie",
            value=None,
            qc_status=None,
            qc_reason=reason,
            timestamp=timestamp,
            tied_values=tied,
        )

    record = rows[0]
    raw_value = getattr(record, MEASUREMENT_FIELD[parameter])
    qc_status = _final_qc(record, parameter)

    def result(reason: str, usable: bool, value: float | None) -> LatestParameterValue:
        full_reason = reason
        if parameter == "temperature_c":
            full_reason = f"{reason} {TEMPERATURE_QC_NOTE}"
        return LatestParameterValue(
            **base,
            status="usable" if usable else "unusable",
            value=value if usable else None,
            qc_status=qc_status,
            qc_reason=full_reason,
            timestamp=timestamp,
            tied_values=[],
        )

    if not _has_measurement_text(raw_value):
        return result(
            f"The newest reading at {timestamp} has no recorded {label} value.",
            usable=False,
            value=None,
        )

    value = _measurement(raw_value)
    if value is None:
        return result(
            f"The newest {label} value at {timestamp} cannot be parsed as a "
            "finite number.",
            usable=False,
            value=None,
        )

    if qc_status != QC_PASS:
        return result(
            f"The newest reading at {timestamp} has final QC status {qc_status}. "
            "A latest usable value requires PASS, so no value is shown.",
            usable=False,
            value=None,
        )

    return result("Final QC status is PASS.", usable=True, value=value)


def _series_record(record: CanonicalRecordSnapshot) -> SeriesRecord:
    return SeriesRecord(
        timestamp=record.source_timestamp_text,
        dissolved_oxygen_mg_l=_measurement(record.dissolved_oxygen_mg_l),
        ph=_measurement(record.ph),
        temperature_c=_measurement(record.temperature_c),
        qc_do_status=record.qc_do_status,
        qc_ph_status=record.qc_ph_status,
        qc_datetime_status=record.qc_datetime_status,
        qc_do_raw=record.qc_flag_do_raw,
        qc_ph_raw=record.qc_flag_ph_raw,
        qc_datetime_raw=record.qc_flag_datetime_raw,
    )


@router.get(
    "/water-quality/historical-series",
    response_model=HistoricalSeriesResponse,
    summary="Return verified historical water-quality records for one pond.",
)
def historical_series(
    pond_id: str = Query(min_length=1, max_length=200),
    _query_guard: None = Depends(_reject_unknown_query_params),
) -> HistoricalSeriesResponse:
    """Return recorded history only. This route never claims live conditions."""
    if not pond_id.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=INVALID_POND_DETAIL,
        )

    # Explicit demo mode serves the readings already saved by the simulated
    # demo stream in the isolated store. The pinned archive path and the
    # primary database are not touched. Normal mode keeps the existing path.
    if demo_mode_enabled():
        if not demo_history_available():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=DEMO_STORE_UNAVAILABLE_DETAIL,
            )
        demo_series = build_demo_series(pond_id.strip())
        if demo_series is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=UNKNOWN_POND_DETAIL,
            )
        return demo_series

    try:
        bundle = get_verified_historical_pond_series(REPO_ROOT, pond_id)
    except HistoricalVerificationError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=EVIDENCE_UNAVAILABLE_DETAIL,
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=EVIDENCE_UNAVAILABLE_DETAIL,
        ) from exc
    if bundle is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=UNKNOWN_POND_DETAIL,
        )

    records = bundle.records
    return HistoricalSeriesResponse(
        pond_id=pond_id,
        data_mode=MODE_HISTORICAL_REPLAY,
        is_live=False,
        source=SeriesSource(
            dataset=SERIES_DATASET_NAME,
            pinned_commit=SERIES_PINNED_COMMIT,
            attribution=SERIES_ATTRIBUTION,
            licence_note=SERIES_LICENCE_NOTE,
        ),
        timestamp_clock=SeriesTimestampClock(label="IST", timezone_status="unverified"),
        available_pond_count=bundle.proof.pond_csv_count,
        record_count=len(records),
        latest=[_latest_value(records, parameter) for parameter in PARAMETERS],
        records=[_series_record(record) for record in records],
    )
