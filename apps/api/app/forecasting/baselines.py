"""Deterministic persistence and simple-trend baselines for A3.3.

Predictions use only eligible observations at or before the forecast origin.
Predictions are never clipped or silently replaced.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Protocol

TREND_WINDOW = timedelta(minutes=60)

METHOD_PERSISTENCE = "persistence"
METHOD_SIMPLE_TREND = "simple_trend"
BASELINE_METHODS: tuple[str, ...] = (METHOD_PERSISTENCE, METHOD_SIMPLE_TREND)


class ObservationLike(Protocol):
    timestamp: datetime
    value: float


@dataclass(frozen=True)
class BaselinePrediction:
    method: str
    value: float | None
    used_fallback: bool
    fallback_reason: str | None
    observation_count_used: int


def _latest_index_at_or_before(
    history: Sequence[ObservationLike],
    origin: datetime,
) -> int:
    """Binary search the latest observation with timestamp <= origin.

    ``history`` must be sorted by timestamp in ascending order.
    """
    low = 0
    high = len(history)
    while low < high:
        mid = (low + high) // 2
        if history[mid].timestamp <= origin:
            low = mid + 1
        else:
            high = mid
    return low - 1


def _as_utc_naive_not_allowed(origin: datetime) -> None:
    """Guard against accidentally mixing timezone-aware and naive timestamps."""
    if origin.tzinfo is not None:
        raise ValueError("Source-clock timestamps must be naive; no UTC conversion is allowed")


def predict_persistence(
    history: Sequence[ObservationLike],
    origin: datetime,
) -> BaselinePrediction:
    """Use the latest eligible observation at or before the forecast origin."""
    _as_utc_naive_not_allowed(origin)
    index = _latest_index_at_or_before(history, origin)
    if index < 0:
        return BaselinePrediction(
            method=METHOD_PERSISTENCE,
            value=None,
            used_fallback=False,
            fallback_reason="no_eligible_observation_at_or_before_origin",
            observation_count_used=0,
        )
    return BaselinePrediction(
        method=METHOD_PERSISTENCE,
        value=history[index].value,
        used_fallback=False,
        fallback_reason=None,
        observation_count_used=1,
    )


def predict_simple_trend(
    history: Sequence[ObservationLike],
    origin: datetime,
    target: datetime,
) -> BaselinePrediction:
    """Extrapolate from the latest two eligible observations within 60 minutes.

    Both observations must be at or before the origin and within 60 minutes of
    the origin. If two suitable observations are unavailable, fall back to
    persistence. The returned prediction is not clipped.
    """
    _as_utc_naive_not_allowed(origin)
    if origin.tzinfo is not None or target.tzinfo is not None:
        raise ValueError("Source-clock timestamps must be naive; no UTC conversion is allowed")
    if target <= origin:
        raise ValueError("Target timestamp must be after origin timestamp")

    persistence = predict_persistence(history, origin)

    latest_index = _latest_index_at_or_before(history, origin)
    if latest_index < 0:
        return BaselinePrediction(
            method=METHOD_SIMPLE_TREND,
            value=None,
            used_fallback=True,
            fallback_reason="no_eligible_observation_at_or_before_origin",
            observation_count_used=0,
        )

    latest = history[latest_index]
    if origin - latest.timestamp > TREND_WINDOW:
        return BaselinePrediction(
            method=METHOD_SIMPLE_TREND,
            value=persistence.value,
            used_fallback=True,
            fallback_reason="latest_observation_older_than_60_minutes",
            observation_count_used=1,
        )

    if latest_index < 1:
        return BaselinePrediction(
            method=METHOD_SIMPLE_TREND,
            value=persistence.value,
            used_fallback=True,
            fallback_reason="fewer_than_two_observations_within_60_minutes",
            observation_count_used=1,
        )

    previous = history[latest_index - 1]
    if origin - previous.timestamp > TREND_WINDOW:
        return BaselinePrediction(
            method=METHOD_SIMPLE_TREND,
            value=persistence.value,
            used_fallback=True,
            fallback_reason="fewer_than_two_observations_within_60_minutes",
            observation_count_used=1,
        )

    delta_seconds = (latest.timestamp - previous.timestamp).total_seconds()
    if delta_seconds <= 0:
        return BaselinePrediction(
            method=METHOD_SIMPLE_TREND,
            value=persistence.value,
            used_fallback=True,
            fallback_reason="non_positive_observation_interval",
            observation_count_used=1,
        )

    slope_per_second = (latest.value - previous.value) / delta_seconds
    target_seconds = (target - latest.timestamp).total_seconds()
    prediction = latest.value + slope_per_second * target_seconds
    return BaselinePrediction(
        method=METHOD_SIMPLE_TREND,
        value=prediction,
        used_fallback=False,
        fallback_reason=None,
        observation_count_used=2,
    )
