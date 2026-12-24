"""Experimental forecast API for the active demo pond.

The route reads only the isolated live demo database and the pure A3.3 baseline
inference module. It never reads the historical FWI archive or its database, and
it never merges historical pond-series into the active pond timeline. A forecast
is produced only from eligible, recent and in-order input; otherwise the route
returns an explicit unavailable result with a reason.
"""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Query, status

from app.forecasting.inference import (
    APPROVED_HORIZONS_HOURS,
    DEFAULT_MAX_INPUT_AGE_MINUTES,
    LIMITATIONS,
    METHOD_LABELS,
    MODEL_VERSION,
    SELECTED_METHOD,
    SERVED_METHODS,
    InferenceObservation,
    forecast_all_parameters,
)
from app.live.config import (
    DEFAULT_LIVE_SOURCE,
    DEFAULT_LIVE_SOURCE_LABEL,
    get_live_runtime_config,
)
from app.live.contracts import parse_iso8601_utc, utc_now_iso
from app.live.db import get_live_db_status
from app.live.models import LivePondReading
from app.live.store import recent_readings
from app.schemas.forecast import ForecastResponse, ParameterForecast

router = APIRouter(tags=["forecast"])

LIVE_DB_NOT_CONFIGURED_DETAIL = "Live demo database is not configured."
UNSUPPORTED_METHOD_DETAIL = "Forecast method is not served by this experimental API."
UNSUPPORTED_HORIZON_DETAIL = "Forecast horizon is not approved. Use 12, 24 or 48 hours."
INFERENCE_WINDOW_LIMIT = 500

PARAMETER_VALUE_FIELDS = {
    "dissolved_oxygen_mg_l": ("dissolved_oxygen_mg_l", "do_quality"),
    "ph": ("ph", "ph_quality"),
    "temperature_c": ("temperature_c", "temperature_quality"),
}


def _require_live_db() -> None:
    if not get_live_db_status().configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=LIVE_DB_NOT_CONFIGURED_DETAIL,
        )


def _naive_utc(text: str) -> datetime:
    """Convert a live ISO-8601 UTC timestamp to a naive UTC datetime."""
    return parse_iso8601_utc(text).replace(tzinfo=None)


def _iso_utc_naive(value: datetime | None) -> str | None:
    if value is None:
        return None
    return value.isoformat(timespec="seconds") + "Z"


def _observations(
    rows: list[LivePondReading],
    parameter: str,
) -> list[InferenceObservation]:
    value_field, quality_field = PARAMETER_VALUE_FIELDS[parameter]
    observations: list[InferenceObservation] = []
    for row in rows:
        observations.append(
            InferenceObservation(
                timestamp=_naive_utc(row.observed_at),
                value=getattr(row, value_field),
                quality=getattr(row, quality_field),
                event_id=row.event_id,
            )
        )
    observations.sort(key=lambda observation: observation.timestamp)
    return observations


def _forecast_endpoint(horizon_hours: int, method: str) -> ForecastResponse:
    _require_live_db()
    cfg = get_live_runtime_config()
    pond_id = cfg.pond_id

    # Oldest-to-newest input window from the live demo database only.
    rows = list(reversed(recent_readings(pond_id, limit=INFERENCE_WINDOW_LIMIT)))
    now = datetime.now(UTC).replace(tzinfo=None)

    forecasts: list[ParameterForecast] = []
    for parameter in ("dissolved_oxygen_mg_l", "ph", "temperature_c"):
        [result] = forecast_all_parameters(
            _observations(rows, parameter),
            horizon_hours,
            now=now,
            method=method,
            parameters=(parameter,),
            max_input_age_minutes=DEFAULT_MAX_INPUT_AGE_MINUTES,
        )
        forecasts.append(
            ParameterForecast(
                parameter=result.parameter,
                unit=result.unit,
                method=result.method,
                method_label=result.method_label,
                model_version=result.model_version,
                horizon_hours=result.horizon_hours,
                status=result.status,
                value=result.value,
                unavailable_reason=result.unavailable_reason,
                forecast_origin=_iso_utc_naive(result.forecast_origin),
                target_time=_iso_utc_naive(result.target_time),
                window_start=_iso_utc_naive(result.window_start),
                window_end=_iso_utc_naive(result.window_end),
                input_observation_count=result.input_observation_count,
                excluded_missing=result.excluded_missing,
                excluded_unreliable=result.excluded_unreliable,
                excluded_invalid=result.excluded_invalid,
                used_fallback=result.used_fallback,
                fallback_reason=result.fallback_reason,
                is_experimental=result.is_experimental,
            )
        )

    return ForecastResponse(
        pond_id=pond_id,
        source=rows[-1].source if rows else DEFAULT_LIVE_SOURCE,
        source_label=DEFAULT_LIVE_SOURCE_LABEL,
        generated_at=utc_now_iso(),
        horizon_hours=horizon_hours,
        method=method,
        method_label=METHOD_LABELS[method],
        model_version=MODEL_VERSION,
        max_input_age_minutes=DEFAULT_MAX_INPUT_AGE_MINUTES,
        stored_reading_count=len(rows),
        forecasts=forecasts,
        limitations=list(LIMITATIONS),
    )


@router.get(
    "/forecast/live",
    response_model=ForecastResponse,
    summary="Return experimental DO, pH and temperature forecasts for the demo pond.",
)
def live_forecast(
    horizon_hours: int = Query(default=12),
    method: str = Query(default=SELECTED_METHOD),
) -> ForecastResponse:
    if horizon_hours not in APPROVED_HORIZONS_HOURS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=UNSUPPORTED_HORIZON_DETAIL,
        )
    if method not in SERVED_METHODS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=UNSUPPORTED_METHOD_DETAIL,
        )
    return _forecast_endpoint(horizon_hours, method)
