"""Tests for the minimal experimental inference interface (Task 6)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from app.forecasting import inference
from app.forecasting.inference import (
    DEFAULT_MAX_INPUT_AGE_MINUTES,
    InferenceObservation,
    forecast,
    forecast_all_parameters,
)

BASE = datetime(2026, 1, 22, 12, 0, 0)


def obs(minutes_before: float, value: float | None, quality: str = "ok"):
    return InferenceObservation(
        timestamp=BASE - timedelta(minutes=minutes_before),
        value=value,
        quality=quality,
    )


def test_persistence_forecast_uses_latest_eligible_observation() -> None:
    result = forecast(
        [obs(30, 5.0), obs(20, 5.5), obs(10, 6.0)],
        "dissolved_oxygen_mg_l",
        12,
        now=BASE,
    )

    assert result.status == "ok"
    assert result.value == pytest.approx(6.0)
    assert result.method == "persistence"
    assert result.model_version == inference.MODEL_VERSION
    assert result.unit == "mg/L"
    assert result.horizon_hours == 12
    assert result.forecast_origin == BASE - timedelta(minutes=10)
    assert result.target_time == result.forecast_origin + timedelta(hours=12)
    assert result.window_start == BASE - timedelta(minutes=30)
    assert result.window_end == BASE - timedelta(minutes=10)
    assert result.input_observation_count == 3
    assert result.used_fallback is False
    assert result.is_experimental is True


def test_bad_quality_observations_are_excluded_and_counted() -> None:
    result = forecast(
        [
            obs(50, 4.0),
            obs(40, None, "missing"),
            obs(30, 9.9, "unreliable"),
            obs(20, None, "invalid"),
            obs(10, 5.25),
        ],
        "ph",
        24,
        now=BASE,
    )

    assert result.status == "ok"
    assert result.value == pytest.approx(5.25)
    assert result.excluded_missing == 1
    assert result.excluded_unreliable == 1
    assert result.excluded_invalid == 1
    assert result.input_observation_count == 2


def test_empty_input_is_unavailable_with_reason() -> None:
    result = forecast([], "temperature_c", 12, now=BASE)
    assert result.status == "unavailable"
    assert result.value is None
    assert result.unavailable_reason == inference.UNAVAILABLE_NO_INPUT


def test_all_ineligible_input_is_unavailable() -> None:
    result = forecast(
        [obs(10, None, "missing"), obs(5, 7.0, "unreliable")],
        "ph",
        12,
        now=BASE,
    )
    assert result.status == "unavailable"
    assert result.value is None
    assert result.unavailable_reason == inference.UNAVAILABLE_NO_ELIGIBLE


def test_stale_input_is_unavailable_not_a_forecast() -> None:
    result = forecast(
        [obs(DEFAULT_MAX_INPUT_AGE_MINUTES + 5, 6.0)],
        "dissolved_oxygen_mg_l",
        12,
        now=BASE,
    )
    assert result.status == "unavailable"
    assert result.value is None
    assert result.unavailable_reason == inference.UNAVAILABLE_STALE


def test_only_future_observations_are_unavailable() -> None:
    future = InferenceObservation(
        timestamp=BASE + timedelta(minutes=5),
        value=6.0,
    )
    result = forecast([future], "dissolved_oxygen_mg_l", 12, now=BASE)
    assert result.status == "unavailable"
    assert result.value is None
    assert (
        result.unavailable_reason
        == inference.UNAVAILABLE_NO_OBSERVATION_AT_OR_BEFORE_ORIGIN
    )


def test_out_of_order_input_is_unavailable() -> None:
    result = forecast(
        [obs(10, 6.0), obs(20, 5.0)],
        "dissolved_oxygen_mg_l",
        12,
        now=BASE,
    )
    assert result.status == "unavailable"
    assert result.value is None
    assert result.unavailable_reason == inference.UNAVAILABLE_OUT_OF_ORDER


def test_zero_values_are_kept_as_measurements() -> None:
    result = forecast([obs(5, 0.0)], "ph", 12, now=BASE)
    assert result.status == "ok"
    assert result.value == 0.0


def test_horizon_must_be_approved() -> None:
    with pytest.raises(ValueError):
        forecast([obs(5, 6.0)], "ph", 6, now=BASE)


def test_timezone_aware_now_is_rejected() -> None:
    with pytest.raises(ValueError):
        forecast([obs(5, 6.0)], "ph", 12, now=BASE.replace(tzinfo=UTC))


def test_simple_trend_is_supported_only_as_a_benchmark() -> None:
    result = forecast(
        [obs(20, 5.0), obs(10, 6.0)],
        "dissolved_oxygen_mg_l",
        12,
        now=BASE,
        method="simple_trend",
    )
    assert result.status == "ok"
    # Straight line through 5.0 -> 6.0 per 10 minutes extrapolated 12 h.
    assert result.value is not None
    assert result.used_fallback is False


def test_simple_trend_falls_back_to_persistence_with_reason() -> None:
    result = forecast(
        [obs(20, 5.0)],
        "dissolved_oxygen_mg_l",
        12,
        now=BASE,
        method="simple_trend",
    )
    assert result.status == "ok"
    assert result.value == pytest.approx(5.0)
    assert result.used_fallback is True
    assert result.fallback_reason == "fewer_than_two_observations_within_60_minutes"


def test_forecast_all_parameters_returns_three_separate_results() -> None:
    results = forecast_all_parameters([obs(5, 6.0)], 12, now=BASE)
    assert [result.parameter for result in results] == [
        "dissolved_oxygen_mg_l",
        "ph",
        "temperature_c",
    ]
    assert [result.unit for result in results] == ["mg/L", "pH", "°C"]
    assert all(result.status == "ok" for result in results)
