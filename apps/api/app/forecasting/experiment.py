"""A3.3 validation-only baseline experiment runner.

The runner verifies the pinned prepared JSONL evidence, builds per-parameter
eligibility indices, evaluates persistence and simple-trend baselines on the
validation split only, and writes generated outputs to a new temporary directory.
The test split is never evaluated.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from collections import defaultdict
from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from app.forecasting.baselines import (
    BASELINE_METHODS,
    METHOD_PERSISTENCE,
    METHOD_SIMPLE_TREND,
    predict_persistence,
    predict_simple_trend,
)
from app.forecasting.eligibility import (
    PARAMETER_LABELS,
    PARAMETERS,
    SOURCE_TIMESTAMP_FORMAT,
    EligibleObservation,
    parse_source_timestamp,
    prepare_eligibility,
)
from app.forecasting.evaluation import EvaluatedPair, build_metrics_summary
from app.forecasting.splits import (
    SPLIT_TEST,
    SPLIT_VALIDATION,
    TEST_START,
    VALIDATION_END,
    VALIDATION_START,
    assign_sample_split,
    split_for_timestamp,
)

EXPECTED_DATASET_SHA256 = (
    "52FA8E291773AB6D0E2B45A84479195E11C07C52A58369C7A7984CB046C7FC9B"
)
EXPECTED_SUMMARY_SHA256 = (
    "31A31BB93992A691FAD892C2789EFF881BD275D09213E41DA7EE5BD1EF083E5B"
)
EXPECTED_ROWS = 72_750
EXPECTED_SERIES = 17
HORIZONS_HOURS: tuple[int, ...] = (12, 24, 48)

REQUIRED_FIELDS: frozenset[str] = frozenset(
    {
        "dataset_snapshot_sha256",
        "source_file_name",
        "source_file_sha256",
        "source_row_number",
        "source_pond_id",
        "source_timestamp_text",
        "source_timezone_label",
        "timestamp_timezone_status",
        "timestamp_parse_status",
        "dissolved_oxygen_mg_l",
        "ph",
        "temperature_c",
        "qc_flag_datetime_raw",
        "qc_flag_do_raw",
        "qc_flag_ph_raw",
        "qc_datetime_status",
        "qc_datetime_reason",
        "qc_do_status",
        "qc_do_reason",
        "qc_ph_status",
        "qc_ph_reason",
        "source_qc_status",
        "source_qc_reason",
        "derived_quality_flags_json",
        "data_mode",
        "imported_at_utc",
    }
)

REPO_ROOT = Path(__file__).resolve().parents[4]


class DatasetVerificationError(ValueError):
    """Raised when the approved prepared dataset fails verification."""


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest().upper()


def verify_dataset(
    dataset_path: Path | str,
    summary_path: Path | str,
    *,
    expected_dataset_sha256: str = EXPECTED_DATASET_SHA256,
    expected_summary_sha256: str = EXPECTED_SUMMARY_SHA256,
    expected_rows: int = EXPECTED_ROWS,
    expected_series: int = EXPECTED_SERIES,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Verify the pinned dataset before any experiment runs.

    Raises ``DatasetVerificationError`` on any failure. The dataset is never
    regenerated or replaced.
    """
    dataset_path = Path(dataset_path)
    summary_path = Path(summary_path)

    if not dataset_path.is_file():
        raise DatasetVerificationError(f"Prepared dataset not found: {dataset_path}")
    if not summary_path.is_file():
        raise DatasetVerificationError(f"Summary file not found: {summary_path}")

    actual_dataset_sha256 = sha256_file(dataset_path)
    expected_dataset_sha256 = expected_dataset_sha256.upper()
    if actual_dataset_sha256 != expected_dataset_sha256:
        raise DatasetVerificationError(
            "Prepared dataset SHA-256 mismatch: "
            f"expected {expected_dataset_sha256}, got {actual_dataset_sha256}"
        )

    actual_summary_sha256 = sha256_file(summary_path)
    expected_summary_sha256 = expected_summary_sha256.upper()
    if actual_summary_sha256 != expected_summary_sha256:
        raise DatasetVerificationError(
            "Summary SHA-256 mismatch: "
            f"expected {expected_summary_sha256}, got {actual_summary_sha256}"
        )

    try:
        summary_metadata = json.loads(summary_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise DatasetVerificationError(f"Summary file is not valid JSON: {exc}") from exc
    if not isinstance(summary_metadata, dict):
        raise DatasetVerificationError("Summary JSON root must be an object")

    summary_rows = summary_metadata.get("actual_total_data_rows")
    summary_series = summary_metadata.get("actual_pond_csv_count")
    summary_records_hash = summary_metadata.get("records_file_sha256")
    if summary_rows != expected_rows:
        raise DatasetVerificationError(
            f"Summary row count mismatch: expected {expected_rows}, got {summary_rows!r}"
        )
    if summary_series != expected_series:
        raise DatasetVerificationError(
            f"Summary pond-series count mismatch: expected {expected_series}, "
            f"got {summary_series!r}"
        )
    if not isinstance(summary_records_hash, str) or (
        summary_records_hash.upper() != expected_dataset_sha256
    ):
        raise DatasetVerificationError(
            "Summary records_file_sha256 does not match the expected dataset SHA-256"
        )

    records: list[dict[str, Any]] = []
    series_ids: set[str] = set()
    try:
        with dataset_path.open("r", encoding="utf-8") as handle:
            for line_number, line in enumerate(handle, start=1):
                if not line.strip():
                    raise DatasetVerificationError(
                        f"Blank line in prepared JSONL at line {line_number}"
                    )
                try:
                    row = json.loads(line)
                except json.JSONDecodeError as exc:
                    raise DatasetVerificationError(
                        f"Invalid JSON in prepared JSONL at line {line_number}: {exc}"
                    ) from exc
                if not isinstance(row, dict):
                    raise DatasetVerificationError(
                        f"Prepared JSONL line {line_number} is not a JSON object"
                    )
                missing_fields = REQUIRED_FIELDS - set(row)
                if missing_fields:
                    raise DatasetVerificationError(
                        f"Missing required fields at line {line_number}: "
                        f"{sorted(missing_fields)}"
                    )
                timestamp_text = row.get("source_timestamp_text")
                if parse_source_timestamp(timestamp_text) is None:
                    raise DatasetVerificationError(
                        f"Invalid timestamp format at line {line_number}: {timestamp_text!r}"
                    )
                pond_id = row.get("source_pond_id")
                if not isinstance(pond_id, str) or not pond_id:
                    raise DatasetVerificationError(
                        f"Missing source_pond_id at line {line_number}"
                    )
                series_ids.add(pond_id)
                records.append(row)
    except OSError as exc:
        raise DatasetVerificationError(f"Cannot read prepared dataset: {exc}") from exc

    if len(records) != expected_rows:
        raise DatasetVerificationError(
            f"Prepared row count mismatch: expected {expected_rows}, got {len(records)}"
        )
    if len(series_ids) != expected_series:
        raise DatasetVerificationError(
            f"Pond-series identity count mismatch: expected {expected_series}, "
            f"got {len(series_ids)}"
        )

    verification = {
        "dataset_path": str(dataset_path),
        "dataset_exists": True,
        "dataset_size_bytes": dataset_path.stat().st_size,
        "dataset_sha256": actual_dataset_sha256,
        "expected_dataset_sha256": expected_dataset_sha256,
        "dataset_sha256_match": True,
        "summary_path": str(summary_path),
        "summary_exists": True,
        "summary_size_bytes": summary_path.stat().st_size,
        "summary_sha256": actual_summary_sha256,
        "expected_summary_sha256": expected_summary_sha256,
        "summary_sha256_match": True,
        "summary_metadata_consistent": True,
        "expected_rows": expected_rows,
        "actual_rows": len(records),
        "row_count_match": True,
        "expected_series": expected_series,
        "actual_series": len(series_ids),
        "series_count_match": True,
        "series_ids": sorted(series_ids),
        "required_fields_count": len(REQUIRED_FIELDS),
        "required_fields_present": True,
        "timestamp_format": SOURCE_TIMESTAMP_FORMAT,
        "timestamps_valid": True,
        "dataset_regenerated": False,
        "dataset_modified": False,
    }
    return records, verification


def _raw_timestamps_by_series(
    records: Sequence[Mapping[str, Any]],
) -> dict[str, set[datetime]]:
    result: dict[str, set[datetime]] = defaultdict(set)
    for record in records:
        pond_id = record.get("source_pond_id")
        timestamp = parse_source_timestamp(record.get("source_timestamp_text"))
        if isinstance(pond_id, str) and timestamp is not None:
            result[pond_id].add(timestamp)
    return result


def _cross_boundary_purge_counts(
    observations_by_series: Mapping[str, Sequence[EligibleObservation]],
) -> dict[str, dict[str, int]]:
    counts: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for observations in observations_by_series.values():
        for observation in observations:
            origin_split = split_for_timestamp(observation.timestamp)
            if origin_split == SPLIT_TEST:
                continue
            for horizon_hours in HORIZONS_HOURS:
                target = observation.timestamp + timedelta(hours=horizon_hours)
                assignment = assign_sample_split(observation.timestamp, target)
                if not assignment.purged:
                    continue
                direction = f"{origin_split}_to_{assignment.assigned_split}"
                key = str(horizon_hours)
                counts[key][direction] += 1
    return {key: dict(value) for key, value in counts.items()}


def run_validation_metrics(records: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Evaluate baselines on the validation split only; never evaluate the test set."""
    eligibility_summary, observations_by_parameter = prepare_eligibility(records)
    raw_timestamps = _raw_timestamps_by_series(records)

    parameter_results: dict[str, Any] = {}
    for parameter in PARAMETERS:
        observations_by_series = observations_by_parameter[parameter]
        target_indices: dict[str, dict[datetime, EligibleObservation]] = {
            pond_id: {observation.timestamp: observation for observation in observations}
            for pond_id, observations in observations_by_series.items()
        }
        purge_counts = _cross_boundary_purge_counts(observations_by_series)

        pairs_by_horizon: dict[int, dict[str, list[EvaluatedPair]]] = {
            horizon: {method: [] for method in BASELINE_METHODS}
            for horizon in HORIZONS_HOURS
        }
        horizon_counts: dict[int, dict[str, int]] = {
            horizon: {
                "candidate_validation_origins": 0,
                "evaluated_origin_target_pairs": 0,
                "missing_exact_targets": 0,
                "target_exists_but_ineligible": 0,
                "prediction_unavailable": 0,
            }
            for horizon in HORIZONS_HOURS
        }

        for pond_id in sorted(observations_by_series):
            history = observations_by_series[pond_id]
            target_index = target_indices[pond_id]
            raw_series_timestamps = raw_timestamps.get(pond_id, set())

            for origin in history:
                if split_for_timestamp(origin.timestamp) != SPLIT_VALIDATION:
                    continue
                for horizon_hours in HORIZONS_HOURS:
                    target_timestamp = origin.timestamp + timedelta(hours=horizon_hours)
                    assignment = assign_sample_split(origin.timestamp, target_timestamp)
                    if assignment.purged:
                        continue
                    if assignment.assigned_split != SPLIT_VALIDATION:
                        continue
                    horizon_counts[horizon_hours]["candidate_validation_origins"] += 1

                    target = target_index.get(target_timestamp)
                    if target is None:
                        if target_timestamp in raw_series_timestamps:
                            horizon_counts[horizon_hours]["target_exists_but_ineligible"] += 1
                        else:
                            horizon_counts[horizon_hours]["missing_exact_targets"] += 1
                        continue

                    horizon_counts[horizon_hours]["evaluated_origin_target_pairs"] += 1
                    predictions = (
                        (
                            METHOD_PERSISTENCE,
                            predict_persistence(history, origin.timestamp),
                        ),
                        (
                            METHOD_SIMPLE_TREND,
                            predict_simple_trend(
                                history,
                                origin.timestamp,
                                target_timestamp,
                            ),
                        ),
                    )
                    for method, prediction in predictions:
                        if prediction.value is None:
                            horizon_counts[horizon_hours]["prediction_unavailable"] += 1
                            continue
                        if not math.isfinite(prediction.value):
                            raise ValueError(
                                f"Non-finite prediction for {pond_id} {parameter} "
                                f"{method} at {origin.timestamp_text}"
                            )
                        pairs_by_horizon[horizon_hours][method].append(
                            EvaluatedPair(
                                pond_id=pond_id,
                                parameter=parameter,
                                horizon_hours=horizon_hours,
                                method=method,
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
            base_counts = horizon_counts[horizon_hours]
            purge_for_horizon = purge_counts.get(str(horizon_hours), {})
            methods_result: dict[str, Any] = {}
            for method in BASELINE_METHODS:
                summary = build_metrics_summary(
                    pairs_by_horizon[horizon_hours][method]
                )
                summary.update(
                    {
                        "candidate_validation_origins": base_counts[
                            "candidate_validation_origins"
                        ],
                        "evaluated_origin_target_pairs": base_counts[
                            "evaluated_origin_target_pairs"
                        ],
                        "missing_exact_targets": base_counts["missing_exact_targets"],
                        "target_exists_but_ineligible": base_counts[
                            "target_exists_but_ineligible"
                        ],
                        "prediction_unavailable": base_counts["prediction_unavailable"],
                        "purged_cross_boundary_samples": sum(purge_for_horizon.values()),
                        "purged_cross_boundary_by_direction": purge_for_horizon,
                    }
                )
                methods_result[method] = summary
            horizons_result[str(horizon_hours)] = {
                "horizon_hours": horizon_hours,
                "methods": methods_result,
            }

        parameter_results[parameter] = {
            "label": PARAMETER_LABELS[parameter],
            "horizons": horizons_result,
        }

    return {
        "phase": "A3.3-validation-only",
        "split_evaluated": SPLIT_VALIDATION,
        "validation_start": VALIDATION_START.strftime(SOURCE_TIMESTAMP_FORMAT),
        "validation_end_exclusive": VALIDATION_END.strftime(SOURCE_TIMESTAMP_FORMAT),
        "test_start": TEST_START.strftime(SOURCE_TIMESTAMP_FORMAT),
        "test_set_evaluated": False,
        "test_set_metrics": None,
        "horizons_hours": list(HORIZONS_HOURS),
        "baseline_methods": list(BASELINE_METHODS),
        "primary_summary": "mean_across_series",
        "no_combined_cross_parameter_metric": True,
        "eligibility_summary": eligibility_summary,
        "parameters": parameter_results,
    }


def _ensure_safe_output_directory(output_dir: Path) -> Path:
    resolved = output_dir.resolve()
    if resolved.is_relative_to(REPO_ROOT):
        raise ValueError(
            "Experiment output directory must be a temporary directory outside the repository"
        )
    if resolved.exists():
        raise FileExistsError(
            f"Refusing to overwrite existing experiment output directory: {resolved}"
        )
    return resolved


def _write_json_new(path: Path, payload: Mapping[str, Any]) -> None:
    with path.open("x", encoding="utf-8", newline="\n") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")


def run_validation_experiment(
    dataset_path: Path | str,
    summary_path: Path | str,
    output_dir: Path | str,
    *,
    expected_dataset_sha256: str = EXPECTED_DATASET_SHA256,
    expected_summary_sha256: str = EXPECTED_SUMMARY_SHA256,
    expected_rows: int = EXPECTED_ROWS,
    expected_series: int = EXPECTED_SERIES,
) -> dict[str, Any]:
    """Verify the dataset, run validation metrics, and write new temp outputs."""
    records, verification = verify_dataset(
        dataset_path,
        summary_path,
        expected_dataset_sha256=expected_dataset_sha256,
        expected_summary_sha256=expected_summary_sha256,
        expected_rows=expected_rows,
        expected_series=expected_series,
    )
    metrics = run_validation_metrics(records)

    resolved_output = _ensure_safe_output_directory(Path(output_dir))
    resolved_output.mkdir(parents=True, exist_ok=False)
    verification_path = resolved_output / "dataset_verification.json"
    metrics_path = resolved_output / "validation_metrics.json"
    eligibility_path = resolved_output / "eligibility_summary.json"
    _write_json_new(verification_path, verification)
    _write_json_new(metrics_path, metrics)
    _write_json_new(eligibility_path, metrics["eligibility_summary"])

    return {
        "verification": verification,
        "metrics": metrics,
        "output_files": {
            "dataset_verification": str(verification_path),
            "validation_metrics": str(metrics_path),
            "eligibility_summary": str(eligibility_path),
        },
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Run A3.3 validation-only baseline experiments."
    )
    parser.add_argument("--dataset", required=True, help="Prepared JSONL path")
    parser.add_argument("--summary", required=True, help="Dry-run summary JSON path")
    parser.add_argument(
        "--output-dir",
        required=True,
        help="New temporary output directory outside the repository",
    )
    args = parser.parse_args(argv)
    result = run_validation_experiment(args.dataset, args.summary, args.output_dir)
    print(
        json.dumps(
            {
                "dataset_sha256": result["verification"]["dataset_sha256"],
                "rows": result["verification"]["actual_rows"],
                "series": result["verification"]["actual_series"],
                "split_evaluated": result["metrics"]["split_evaluated"],
                "test_set_evaluated": result["metrics"]["test_set_evaluated"],
                "output_files": result["output_files"],
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
