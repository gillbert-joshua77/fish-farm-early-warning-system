"""Focused A3.3 persistence and simple-trend baseline tests."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

import pytest

from app.forecasting.baselines import predict_persistence, predict_simple_trend


@dataclass(frozen=True)
class _Obs:
    timestamp: datetime
    value: float


def _dt(hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 1, 12, hour, minute, 0)


def test_persistence_uses_latest_eligible_observation_at_or_before_origin() -> None:
    history = [
        _Obs(_dt(10), 5.0),
        _Obs(_dt(10, 30), 6.0),
        _Obs(_dt(11), 99.0),  # future relative to the origin below
    ]
    prediction = predict_persistence(history, _dt(10, 45))
    assert prediction.value == 6.0
    assert prediction.used_fallback is False
    assert prediction.method == "persistence"

    assert predict_persistence(history, _dt(10)).value == 5.0
    assert predict_persistence(history, _dt(9)).value is None


def test_simple_trend_uses_two_latest_observations_within_sixty_minutes() -> None:
    history = [
        _Obs(_dt(9), 4.0),  # outside the 60-minute window
        _Obs(_dt(10, 30), 5.0),
        _Obs(_dt(11), 7.0),
    ]
    prediction = predict_simple_trend(history, _dt(11), _dt(13))
    # Slope is 2.0 per 30 minutes, or 4.0 per hour; 2 hours ahead -> 15.0.
    assert prediction.value == pytest.approx(15.0)
    assert prediction.used_fallback is False
    assert prediction.observation_count_used == 2


def test_simple_trend_falls_back_to_persistence_when_two_observations_unavailable() -> None:
    only_one = predict_simple_trend([_Obs(_dt(11), 7.0)], _dt(11), _dt(13))
    assert only_one.value == 7.0
    assert only_one.used_fallback is True
    assert only_one.fallback_reason == "fewer_than_two_observations_within_60_minutes"

    older_pair = predict_simple_trend(
        [_Obs(_dt(9), 4.0), _Obs(_dt(9, 30), 5.0)],
        _dt(11),
        _dt(13),
    )
    assert older_pair.value == 5.0
    assert older_pair.used_fallback is True
    assert older_pair.fallback_reason == "latest_observation_older_than_60_minutes"

    no_history = predict_simple_trend([], _dt(11), _dt(13))
    assert no_history.value is None
    assert no_history.used_fallback is True


def test_trend_predictions_are_not_clipped_or_silently_replaced() -> None:
    history = [_Obs(_dt(10, 30), 10.0), _Obs(_dt(11), 0.0)]
    prediction = predict_simple_trend(history, _dt(11), _dt(13))
    assert prediction.value == pytest.approx(-40.0)
    assert prediction.used_fallback is False


def test_no_future_data_leakage_in_baselines() -> None:
    past = [_Obs(_dt(10, 30), 5.0), _Obs(_dt(11), 7.0)]
    with_future = [*past, _Obs(_dt(11, 15), 500.0), _Obs(_dt(12), -500.0)]
    origin = _dt(11)
    target = _dt(13)

    assert predict_persistence(past, origin).value == predict_persistence(with_future, origin).value
    assert predict_simple_trend(past, origin, target).value == pytest.approx(
        predict_simple_trend(with_future, origin, target).value
    )
