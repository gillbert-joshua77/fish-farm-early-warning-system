"""Minimal, experimental inference interface for DO, pH and temperature.

The interface reuses the approved A3.3 baselines and eligibility rules. It is a
pure function: it never reads a database, a file or a clock. The caller supplies
the input window and the current time.

The returned forecast always states its method, method version, forecast origin,
horizon, target time, units and input window. Bad input returns an explicit
unavailable result with a reason code. It never returns a plausible number from
missing, stale, invalid, unreliable, out-of-order or insufficient input.

The forecasts are experimental. This module does not define biological
thresholds, risk levels, confidence values, dosing advice or alert states.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from app.forecasting.baselines import (
    METHOD_PERSISTENCE,
    METHOD_SIMPLE_TREND,
    BaselinePrediction,
    predict_persistence,
    predict_simple_trend,
)

APPROVED_HORIZONS_HOURS: tuple[int, ...] = (12, 24, 48)

MODEL_VERSION = "finora-a3.3-baseline/1.0.0"
SELECTED_METHOD = METHOD_PERSISTENCE
SERVED_METHODS: tuple[str, ...] = (METHOD_PERSISTENCE,)

METHOD_LABELS: dict[str, str] = {
    METHOD_PERSISTENCE: "Persistence baseline",
    METHOD_SIMPLE_TREND: "Simple-trend baseline",
}

PARAMETER_UNITS: dict[str, str] = {
    "dissolved_oxygen_mg_l": "mg/L",
    "ph": "pH",
    "temperature_c": "°C",
}

# System input-quality rule, not a biological threshold: a forecast origin older
# than this is treated as stale input and no forecast is produced.
DEFAULT_MAX_INPUT_AGE_MINUTES = 30.0

QUALITY_OK = "ok"
QUALITIES = ("ok", "missing", "unreliable", "invalid")

UNAVAILABLE_NO_INPUT = "no_input_observations"
UNAVAILABLE_NO_ELIGIBLE = "no_eligible_observations"
UNAVAILABLE_NO_OBSERVATION_AT_OR_BEFORE_ORIGIN = (
    "no_eligible_observation_at_or_before_origin"
)
UNAVAILABLE_STALE = "input_stale"
UNAVAILABLE_OUT_OF_ORDER = "out_of_order_input"
UNAVAILABLE_NO_PREDICTION = "baseline_returned_no_prediction"
UNAVAILABLE_NON_FINITE = "non_finite_prediction"

LIMITATIONS: tuple[str, ...] = (
    "Experimental forecast from an approved simple baseline. Not production "
    "validation.",
    "No confidence, probability, risk index or biological safety claim is given.",
    "The input data for the active pond is a SIMULATED DEMO SENSOR STREAM.",
    "Forecasts are separate from measured readings and are never shown as "
    "measurements.",
    "The app shows a forecast only when the input window is eligible, recent and "
    "in order.",
)

Status = Literal["ok", "unavailable"]


@dataclass(frozen=True)
class InferenceObservation:
    """One input observation. Non-ok quality values are never used as values."""

    timestamp: datetime
    value: float | None
    quality: str = QUALITY_OK
    event_id: str | None = None


@dataclass(frozen=True)
class ForecastResult:
    parameter: str
    unit: str
    method: str
    method_label: str
    model_version: str
    horizon_hours: int
    status: Status
    value: float | None
    unavailable_reason: str | None
    forecast_origin: datetime | None
    target_time: datetime | None
    window_start: datetime | None
    window_end: datetime | None
    input_observation_count: int
    excluded_missing: int
    excluded_unreliable: int
    excluded_invalid: int
    used_fallback: bool
    fallback_reason: str | None
    is_experimental: bool = True


def _validate(horizon_hours: int, method: str, parameter: str) -> None:
    if parameter not in PARAMETER_UNITS:
        raise ValueError(f"Unknown parameter: {parameter}")
    if horizon_hours not in APPROVED_HORIZONS_HOURS:
        raise ValueError(
            f"Unapproved horizon: {horizon_hours}. "
            f"Approved horizons are {APPROVED_HORIZONS_HOURS} hours."
        )
    if method not in METHOD_LABELS:
        raise ValueError(f"Unknown forecast method: {method}")


def _unavailable(
    *,
    parameter: str,
    method: str,
    horizon_hours: int,
    reason: str,
    observations: Sequence[InferenceObservation],
    eligible: Sequence[InferenceObservation],
    excluded: tuple[int, int, int],
    origin: datetime | None = None,
) -> ForecastResult:
    return ForecastResult(
        parameter=parameter,
        unit=PARAMETER_UNITS[parameter],
        method=method,
        method_label=METHOD_LABELS[method],
        model_version=MODEL_VERSION,
        horizon_hours=horizon_hours,
        status="unavailable",
        value=None,
        unavailable_reason=reason,
        forecast_origin=origin,
        target_time=None,
        window_start=eligible[0].timestamp if eligible else None,
        window_end=eligible[-1].timestamp if eligible else None,
        input_observation_count=len(eligible),
        excluded_missing=excluded[0],
        excluded_unreliable=excluded[1],
        excluded_invalid=excluded[2],
        used_fallback=False,
        fallback_reason=None,
    )


def _is_usable(observation: InferenceObservation) -> bool:
    if observation.quality != QUALITY_OK:
        return False
    if observation.value is None:
        return False
    return math.isfinite(observation.value)


def _latest_at_or_before(
    eligible: Sequence[InferenceObservation],
    moment: datetime,
) -> InferenceObservation | None:
    found: InferenceObservation | None = None
    for observation in eligible:
        if observation.timestamp <= moment:
            found = observation
        else:
            break
    return found


def forecast(
    observations: Sequence[InferenceObservation],
    parameter: str,
    horizon_hours: int,
    *,
    now: datetime,
    method: str = SELECTED_METHOD,
    max_input_age_minutes: float = DEFAULT_MAX_INPUT_AGE_MINUTES,
) -> ForecastResult:
    """Produce one experimental forecast, or an explicit unavailable result.

    ``now`` is the reference time. The forecast origin is the latest eligible
    observation at or before ``now``. The target time is the origin plus the
    horizon. All timestamps must be naive (timezone-free) values on one clock.
    """
    _validate(horizon_hours, method, parameter)
    if now.tzinfo is not None:
        raise ValueError("Inference timestamps must be naive; no UTC conversion is allowed")
    if max_input_age_minutes <= 0:
        raise ValueError("max_input_age_minutes must be positive")

    missing = unreliable = invalid = 0
    for observation in observations:
        if observation.quality == "missing":
            missing += 1
        elif observation.quality == "unreliable":
            unreliable += 1
        elif observation.quality == "invalid":
            invalid += 1
    excluded = (missing, unreliable, invalid)

    eligible = [observation for observation in observations if _is_usable(observation)]

    if not observations:
        return _unavailable(
            parameter=parameter,
            method=method,
            horizon_hours=horizon_hours,
            reason=UNAVAILABLE_NO_INPUT,
            observations=observations,
            eligible=eligible,
            excluded=excluded,
        )
    if not eligible:
        return _unavailable(
            parameter=parameter,
            method=method,
            horizon_hours=horizon_hours,
            reason=UNAVAILABLE_NO_ELIGIBLE,
            observations=observations,
            eligible=eligible,
            excluded=excluded,
        )

    for previous, current in zip(eligible, eligible[1:], strict=False):
        if current.timestamp < previous.timestamp:
            return _unavailable(
                parameter=parameter,
                method=method,
                horizon_hours=horizon_hours,
                reason=UNAVAILABLE_OUT_OF_ORDER,
                observations=observations,
                eligible=eligible,
                excluded=excluded,
            )

    latest = _latest_at_or_before(eligible, now)
    if latest is None:
        return _unavailable(
            parameter=parameter,
            method=method,
            horizon_hours=horizon_hours,
            reason=UNAVAILABLE_NO_OBSERVATION_AT_OR_BEFORE_ORIGIN,
            observations=observations,
            eligible=eligible,
            excluded=excluded,
        )
    if now - latest.timestamp > timedelta(minutes=max_input_age_minutes):
        return _unavailable(
            parameter=parameter,
            method=method,
            horizon_hours=horizon_hours,
            reason=UNAVAILABLE_STALE,
            observations=observations,
            eligible=eligible,
            excluded=excluded,
            origin=latest.timestamp,
        )

    origin = latest.timestamp
    target = origin + timedelta(hours=horizon_hours)
    history = [observation for observation in eligible if observation.timestamp <= origin]

    if method == METHOD_PERSISTENCE:
        prediction: BaselinePrediction = predict_persistence(history, origin)
    else:
        prediction = predict_simple_trend(history, origin, target)

    if prediction.value is None:
        return _unavailable(
            parameter=parameter,
            method=method,
            horizon_hours=horizon_hours,
            reason=prediction.fallback_reason or UNAVAILABLE_NO_PREDICTION,
            observations=observations,
            eligible=eligible,
            excluded=excluded,
            origin=origin,
        )
    if not math.isfinite(prediction.value):
        return _unavailable(
            parameter=parameter,
            method=method,
            horizon_hours=horizon_hours,
            reason=UNAVAILABLE_NON_FINITE,
            observations=observations,
            eligible=eligible,
            excluded=excluded,
            origin=origin,
        )

    return ForecastResult(
        parameter=parameter,
        unit=PARAMETER_UNITS[parameter],
        method=method,
        method_label=METHOD_LABELS[method],
        model_version=MODEL_VERSION,
        horizon_hours=horizon_hours,
        status="ok",
        value=prediction.value,
        unavailable_reason=None,
        forecast_origin=origin,
        target_time=target,
        window_start=eligible[0].timestamp,
        window_end=eligible[-1].timestamp,
        input_observation_count=len(eligible),
        excluded_missing=excluded[0],
        excluded_unreliable=excluded[1],
        excluded_invalid=excluded[2],
        used_fallback=prediction.used_fallback,
        fallback_reason=prediction.fallback_reason,
    )


def forecast_all_parameters(
    observations: Sequence[InferenceObservation],
    horizon_hours: int,
    *,
    now: datetime,
    method: str = SELECTED_METHOD,
    parameters: Sequence[str] = tuple(PARAMETER_UNITS),
    max_input_age_minutes: float = DEFAULT_MAX_INPUT_AGE_MINUTES,
) -> list[ForecastResult]:
    """Forecast each requested parameter from the same input window."""
    return [
        forecast(
            observations,
            parameter,
            horizon_hours,
            now=now,
            method=method,
            max_input_age_minutes=max_input_age_minutes,
        )
        for parameter in parameters
    ]
