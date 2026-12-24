"""Per-parameter error metrics for A3.3 baseline experiments.

MAE and RMSE are computed per series and pooled for one parameter/horizon/method
group. DO, pH, and temperature errors are never combined into one score.
"""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class EvaluatedPair:
    pond_id: str
    parameter: str
    horizon_hours: int
    method: str
    origin_timestamp: str
    target_timestamp: str
    prediction: float
    actual: float
    used_fallback: bool
    zero_origin: bool
    zero_target: bool

    @property
    def error(self) -> float:
        return self.prediction - self.actual


def mae(errors: Sequence[float]) -> float:
    """Mean absolute error; an empty sequence is invalid."""
    if not errors:
        raise ValueError("MAE requires at least one error")
    return sum(abs(error) for error in errors) / len(errors)


def rmse(errors: Sequence[float]) -> float:
    """Root mean squared error; an empty sequence is invalid."""
    if not errors:
        raise ValueError("RMSE requires at least one error")
    return math.sqrt(sum(error * error for error in errors) / len(errors))


def error_metrics(errors: Sequence[float]) -> dict[str, Any]:
    if not errors:
        raise ValueError("At least one error is required")
    return {
        "evaluated_pairs": len(errors),
        "mae": mae(errors),
        "rmse": rmse(errors),
    }


def build_metrics_summary(pairs: Sequence[EvaluatedPair]) -> dict[str, Any]:
    """Return per-series, mean-across-series, and pooled metrics for one group."""
    if not pairs:
        return {
            "primary_summary": "mean_across_series",
            "evaluated_pairs": 0,
            "series_evaluated": 0,
            "per_series": {},
            "mean_across_series": {
                "series_count": 0,
                "mae": None,
                "rmse": None,
            },
            "pooled": {
                "evaluated_pairs": 0,
                "mae": None,
                "rmse": None,
            },
            "trend_fallback_count": 0,
            "zero_origin_pairs": 0,
            "zero_target_pairs": 0,
        }

    by_series: dict[str, list[EvaluatedPair]] = defaultdict(list)
    for pair in pairs:
        by_series[pair.pond_id].append(pair)

    per_series: dict[str, dict[str, Any]] = {}
    series_mae_values: list[float] = []
    series_rmse_values: list[float] = []
    for pond_id in sorted(by_series):
        series_pairs = by_series[pond_id]
        series_errors = [pair.error for pair in series_pairs]
        series_metrics = {
            "evaluated_pairs": len(series_pairs),
            "mae": mae(series_errors),
            "rmse": rmse(series_errors),
            "trend_fallback_count": sum(1 for pair in series_pairs if pair.used_fallback),
            "zero_origin_pairs": sum(1 for pair in series_pairs if pair.zero_origin),
            "zero_target_pairs": sum(1 for pair in series_pairs if pair.zero_target),
        }
        per_series[pond_id] = series_metrics
        series_mae_values.append(series_metrics["mae"])
        series_rmse_values.append(series_metrics["rmse"])

    all_errors = [pair.error for pair in pairs]
    return {
        "primary_summary": "mean_across_series",
        "evaluated_pairs": len(pairs),
        "series_evaluated": len(per_series),
        "per_series": per_series,
        "mean_across_series": {
            "series_count": len(per_series),
            "mae": sum(series_mae_values) / len(series_mae_values),
            "rmse": sum(series_rmse_values) / len(series_rmse_values),
        },
        "pooled": {
            "evaluated_pairs": len(pairs),
            "mae": mae(all_errors),
            "rmse": rmse(all_errors),
        },
        "trend_fallback_count": sum(1 for pair in pairs if pair.used_fallback),
        "zero_origin_pairs": sum(1 for pair in pairs if pair.zero_origin),
        "zero_target_pairs": sum(1 for pair in pairs if pair.zero_target),
    }
