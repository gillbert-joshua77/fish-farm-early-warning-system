"""Focused A3.3 MAE/RMSE and aggregation tests."""

from __future__ import annotations

import math

import pytest

from app.forecasting.evaluation import EvaluatedPair, build_metrics_summary, mae, rmse


def _pair(
    pond_id: str,
    prediction: float,
    actual: float,
    *,
    parameter: str = "dissolved_oxygen_mg_l",
    horizon: int = 12,
    method: str = "persistence",
    fallback: bool = False,
    zero_origin: bool = False,
    zero_target: bool = False,
) -> EvaluatedPair:
    return EvaluatedPair(
        pond_id=pond_id,
        parameter=parameter,
        horizon_hours=horizon,
        method=method,
        origin_timestamp="2026-01-12 00:00:00",
        target_timestamp="2026-01-12 12:00:00",
        prediction=prediction,
        actual=actual,
        used_fallback=fallback,
        zero_origin=zero_origin,
        zero_target=zero_target,
    )


def test_mae_and_rmse_formulas() -> None:
    errors = [1.0, -2.0, 3.0]
    assert mae(errors) == pytest.approx(2.0)
    assert rmse(errors) == pytest.approx(math.sqrt(14.0 / 3.0))
    with pytest.raises(ValueError):
        mae([])
    with pytest.raises(ValueError):
        rmse([])


def test_per_series_mean_across_series_and_pooled_metrics() -> None:
    pairs = [
        _pair("ara2_a", 10.0, 10.0),  # error 0
        _pair("ara2_a", 12.0, 10.0),  # error 2
        _pair("ara2_b", 16.0, 10.0, fallback=True, zero_target=True),  # error 6
    ]
    summary = build_metrics_summary(pairs)

    assert summary["primary_summary"] == "mean_across_series"
    assert summary["evaluated_pairs"] == 3
    assert summary["series_evaluated"] == 2

    assert summary["per_series"]["ara2_a"]["mae"] == pytest.approx(1.0)
    assert summary["per_series"]["ara2_a"]["rmse"] == pytest.approx(math.sqrt(2.0))
    assert summary["per_series"]["ara2_b"]["mae"] == pytest.approx(6.0)

    # Primary summary is the unweighted mean of per-series metrics.
    assert summary["mean_across_series"]["mae"] == pytest.approx((1.0 + 6.0) / 2.0)
    assert summary["mean_across_series"]["rmse"] == pytest.approx(
        (math.sqrt(2.0) + 6.0) / 2.0
    )

    # Pooled metrics use all evaluated pairs together.
    assert summary["pooled"]["evaluated_pairs"] == 3
    assert summary["pooled"]["mae"] == pytest.approx(8.0 / 3.0)
    assert summary["pooled"]["rmse"] == pytest.approx(math.sqrt(40.0 / 3.0))

    assert summary["trend_fallback_count"] == 1
    assert summary["zero_target_pairs"] == 1
    assert summary["zero_origin_pairs"] == 0


def test_empty_metrics_group_is_reported_without_error() -> None:
    summary = build_metrics_summary([])
    assert summary["evaluated_pairs"] == 0
    assert summary["mean_across_series"] == {"series_count": 0, "mae": None, "rmse": None}
    assert summary["pooled"] == {"evaluated_pairs": 0, "mae": None, "rmse": None}
