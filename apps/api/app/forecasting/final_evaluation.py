"""Final test-split evaluation of the baseline selected on validation only.

The A3.3 runner evaluated the validation split only. This module performs the
one approved final evaluation: the persistence baseline, which was selected on
train/validation evidence in A3.3, is scored once on the test split. The simple
trend baseline was not selected and is not scored here.

Timestamps are naive source-clock values. Sample assignment and cross-boundary
purging reuse the approved A3.3 split rules. No data is imputed, interpolated or
clipped. Outputs are written only to a new directory outside the repository.
"""

from __future__ import annotations

import argparse
import json
import math
from collections import defaultdict
from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from app.forecasting.baselines import METHOD_PERSISTENCE, predict_persistence
from app.forecasting.eligibility import (
    PARAMETER_LABELS,
    PARAMETERS,
    SOURCE_TIMESTAMP_FORMAT,
    EligibleObservation,
    prepare_eligibility,
)
from app.forecasting.evaluation import EvaluatedPair, build_metrics_summary
from app.forecasting.experiment import (
    EXPECTED_DATASET_SHA256,
    EXPECTED_ROWS,
    EXPECTED_SERIES,
    EXPECTED_SUMMARY_SHA256,
    HORIZONS_HOURS,
    _ensure_safe_output_directory,
    _raw_timestamps_by_series,
    _write_json_new,
    verify_dataset,
)
from app.forecasting.splits import (
    SPLIT_TEST,
    TEST_START,
    assign_sample_split,
    split_for_timestamp,
)

SELECTED_METHOD = METHOD_PERSISTENCE

SELECTION_RATIONALE = (
    "Persistence was selected from train/validation evidence alone. On the "
    "validation split it had the lower mean-across-series MAE and RMSE for every "
    "parameter at 12 h, 24 h and 48 h. Simple trend was not selected. No test "
    "metric took part in this choice."
)


def _evaluate_test_parameter(
    observations_by_series: Mapping[str, Sequence[EligibleObservation]],
    raw_timestamps: Mapping[str, set[datetime]],
    parameter: str,
) -> dict[str, Any]:
    target_indices: dict[str, dict[datetime, EligibleObservation]] = {
        pond_id: {observation.timestamp: observation for observation in observations}
        for pond_id, observations in observations_by_series.items()
    }

    pairs_by_horizon: dict[int, list[EvaluatedPair]] = {
        horizon: [] for horizon in HORIZONS_HOURS
    }
    counts: dict[int, dict[str, int]] = {
        horizon: {
            "candidate_test_origins": 0,
            "evaluated_origin_target_pairs": 0,
            "missing_exact_targets": 0,
            "target_exists_but_ineligible": 0,
            "prediction_unavailable": 0,
            "purged_cross_boundary_samples": 0,
            "purged_by_direction": defaultdict(int),
        }
        for horizon in HORIZONS_HOURS
    }

    for pond_id in sorted(observations_by_series):
        history = observations_by_series[pond_id]
        target_index = target_indices[pond_id]
        raw_series_timestamps = raw_timestamps.get(pond_id, set())

        for origin in history:
            origin_split = split_for_timestamp(origin.timestamp)
            if origin_split != SPLIT_TEST:
                continue
            for horizon_hours in HORIZONS_HOURS:
                target_timestamp = origin.timestamp + timedelta(hours=horizon_hours)
                assignment = assign_sample_split(origin.timestamp, target_timestamp)
                if assignment.purged:
                    counts[horizon_hours]["purged_cross_boundary_samples"] += 1
                    direction = f"{origin_split}_to_{assignment.assigned_split}"
                    counts[horizon_hours]["purged_by_direction"][direction] += 1
                    continue
                if assignment.assigned_split != SPLIT_TEST:
                    continue
                counts[horizon_hours]["candidate_test_origins"] += 1

                target = target_index.get(target_timestamp)
                if target is None:
                    if target_timestamp in raw_series_timestamps:
                        counts[horizon_hours]["target_exists_but_ineligible"] += 1
                    else:
                        counts[horizon_hours]["missing_exact_targets"] += 1
                    continue

                counts[horizon_hours]["evaluated_origin_target_pairs"] += 1
                prediction = predict_persistence(history, origin.timestamp)
                if prediction.value is None:
                    counts[horizon_hours]["prediction_unavailable"] += 1
                    continue
                if not math.isfinite(prediction.value):
                    raise ValueError(
                        f"Non-finite prediction for {pond_id} {parameter} at "
                        f"{origin.timestamp_text}"
                    )
                pairs_by_horizon[horizon_hours].append(
                    EvaluatedPair(
                        pond_id=pond_id,
                        parameter=parameter,
                        horizon_hours=horizon_hours,
                        method=SELECTED_METHOD,
                        origin_timestamp=origin.timestamp_text,
                        target_timestamp=target.timestamp_text,
                        prediction=prediction.value,
                        actual=target.value,
                        used_fallback=prediction.used_fallback,
                        zero_origin=origin.zero_value,
                        zero_target=target.zero_value,
                    )
                )

    horizons_result: dict[str, Any] = {}
    for horizon_hours in HORIZONS_HOURS:
        base_counts = counts[horizon_hours]
        summary = build_metrics_summary(pairs_by_horizon[horizon_hours])
        summary.update(
            {
                "candidate_test_origins": base_counts["candidate_test_origins"],
                "evaluated_origin_target_pairs": base_counts[
                    "evaluated_origin_target_pairs"
                ],
                "missing_exact_targets": base_counts["missing_exact_targets"],
                "target_exists_but_ineligible": base_counts[
                    "target_exists_but_ineligible"
                ],
                "prediction_unavailable": base_counts["prediction_unavailable"],
                "purged_cross_boundary_samples": base_counts[
                    "purged_cross_boundary_samples"
                ],
                "purged_cross_boundary_by_direction": dict(
                    base_counts["purged_by_direction"]
                ),
            }
        )
        horizons_result[str(horizon_hours)] = {
            "horizon_hours": horizon_hours,
            "methods": {SELECTED_METHOD: summary},
        }

    return {"label": PARAMETER_LABELS[parameter], "horizons": horizons_result}


def run_test_metrics(records: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Evaluate the selected method once on the test split."""
    eligibility_summary, observations_by_parameter = prepare_eligibility(records)
    raw_timestamps = _raw_timestamps_by_series(records)

    parameters_result: dict[str, Any] = {}
    for parameter in PARAMETERS:
        parameters_result[parameter] = _evaluate_test_parameter(
            observations_by_parameter[parameter],
            raw_timestamps,
            parameter,
        )

    return {
        "phase": "A6-final-test-evaluation",
        "split_evaluated": SPLIT_TEST,
        "test_start": TEST_START.strftime(SOURCE_TIMESTAMP_FORMAT),
        "test_end": None,
        "selected_method": SELECTED_METHOD,
        "selection_rationale": SELECTION_RATIONALE,
        "methods_scored": [SELECTED_METHOD],
        "test_used_for_model_selection": False,
        "horizons_hours": list(HORIZONS_HOURS),
        "primary_summary": "mean_across_series",
        "no_combined_cross_parameter_metric": True,
        "eligibility_summary": eligibility_summary,
        "parameters": parameters_result,
    }


def run_final_test_evaluation(
    dataset_path: Path | str,
    summary_path: Path | str,
    output_dir: Path | str,
    *,
    expected_dataset_sha256: str = EXPECTED_DATASET_SHA256,
    expected_summary_sha256: str = EXPECTED_SUMMARY_SHA256,
    expected_rows: int = EXPECTED_ROWS,
    expected_series: int = EXPECTED_SERIES,
) -> dict[str, Any]:
    """Verify the pinned dataset, evaluate the test split once, write new outputs."""
    records, verification = verify_dataset(
        dataset_path,
        summary_path,
        expected_dataset_sha256=expected_dataset_sha256,
        expected_summary_sha256=expected_summary_sha256,
        expected_rows=expected_rows,
        expected_series=expected_series,
    )
    metrics = run_test_metrics(records)

    resolved_output = _ensure_safe_output_directory(Path(output_dir))
    resolved_output.mkdir(parents=True, exist_ok=False)
    verification_path = resolved_output / "dataset_verification.json"
    metrics_path = resolved_output / "test_metrics.json"
    _write_json_new(verification_path, verification)
    _write_json_new(metrics_path, metrics)

    return {
        "verification": verification,
        "metrics": metrics,
        "output_files": {
            "dataset_verification": str(verification_path),
            "test_metrics": str(metrics_path),
        },
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Run the A6 final test-split evaluation of the selected baseline."
    )
    parser.add_argument("--dataset", required=True, help="Prepared JSONL path")
    parser.add_argument("--summary", required=True, help="Dry-run summary JSON path")
    parser.add_argument(
        "--output-dir",
        required=True,
        help="New temporary output directory outside the repository",
    )
    args = parser.parse_args(argv)
    result = run_final_test_evaluation(args.dataset, args.summary, args.output_dir)
    print(
        json.dumps(
            {
                "dataset_sha256": result["verification"]["dataset_sha256"],
                "rows": result["verification"]["actual_rows"],
                "series": result["verification"]["actual_series"],
                "split_evaluated": result["metrics"]["split_evaluated"],
                "selected_method": result["metrics"]["selected_method"],
                "output_files": result["output_files"],
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
