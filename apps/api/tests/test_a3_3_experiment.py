"""Focused A3.3 experiment verification and validation-only execution tests."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.forecasting.experiment import (
    REPO_ROOT,
    DatasetVerificationError,
    run_validation_experiment,
    run_validation_metrics,
    sha256_file,
    verify_dataset,
)


def _row(
    timestamp: str,
    *,
    pond_id: str = "ara2_a",
    row: int = 1,
    do: str = "5.0",
    ph: str = "7.0",
    temp: str = "25.0",
) -> dict[str, object]:
    return {
        "dataset_snapshot_sha256": "A" * 64,
        "source_file_name": f"{pond_id}.csv",
        "source_file_sha256": "B" * 64,
        "source_row_number": row,
        "source_pond_id": pond_id,
        "source_timestamp_text": timestamp,
        "source_timezone_label": "IST",
        "timestamp_timezone_status": "unverified",
        "timestamp_parse_status": "valid",
        "dissolved_oxygen_mg_l": do,
        "ph": ph,
        "temperature_c": temp,
        "qc_flag_datetime_raw": "",
        "qc_flag_do_raw": "",
        "qc_flag_ph_raw": "",
        "qc_datetime_status": "NO_FLAG_RECORDED",
        "qc_datetime_reason": None,
        "qc_do_status": "NO_FLAG_RECORDED",
        "qc_do_reason": None,
        "qc_ph_status": "NO_FLAG_RECORDED",
        "qc_ph_reason": None,
        "source_qc_status": "NO_FLAG_RECORDED",
        "source_qc_reason": None,
        "derived_quality_flags_json": None,
        "data_mode": "historical_replay",
        "imported_at_utc": "2026-12-15T00:00:00Z",
    }


def _write_dataset(
    tmp_path: Path,
    rows: list[dict[str, object]],
    *,
    summary_rows: int | None = None,
    summary_series: int | None = None,
    summary_records_hash: str | None = None,
) -> tuple[Path, Path, str, str]:
    tmp_path.mkdir(parents=True, exist_ok=True)
    dataset_path = tmp_path / "prepared.jsonl"
    with dataset_path.open("w", encoding="utf-8", newline="\n") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n")
    dataset_hash = sha256_file(dataset_path)
    summary = {
        "actual_total_data_rows": len(rows) if summary_rows is None else summary_rows,
        "actual_pond_csv_count": (
            len({str(row["source_pond_id"]) for row in rows})
            if summary_series is None
            else summary_series
        ),
        "records_file_sha256": summary_records_hash or dataset_hash,
    }
    summary_path = tmp_path / "dry_run_summary.json"
    summary_path.write_text(json.dumps(summary), encoding="utf-8")
    return dataset_path, summary_path, dataset_hash, sha256_file(summary_path)


def test_verify_dataset_accepts_matching_hashes_fields_counts_and_timestamps(
    tmp_path: Path,
) -> None:
    rows = [
        _row("2026-01-12 00:00:00", row=1),
        _row("2026-01-12 00:15:00", row=2),
    ]
    dataset_path, summary_path, dataset_hash, summary_hash = _write_dataset(tmp_path, rows)
    loaded, verification = verify_dataset(
        dataset_path,
        summary_path,
        expected_dataset_sha256=dataset_hash,
        expected_summary_sha256=summary_hash,
        expected_rows=2,
        expected_series=1,
    )
    assert len(loaded) == 2
    assert verification["dataset_sha256_match"] is True
    assert verification["summary_sha256_match"] is True
    assert verification["row_count_match"] is True
    assert verification["series_count_match"] is True
    assert verification["required_fields_present"] is True
    assert verification["timestamps_valid"] is True
    assert verification["dataset_regenerated"] is False
    assert verification["dataset_modified"] is False


def test_verify_dataset_stops_on_hash_count_field_and_timestamp_failures(
    tmp_path: Path,
) -> None:
    rows = [_row("2026-01-12 00:00:00", row=1)]
    dataset_path, summary_path, dataset_hash, summary_hash = _write_dataset(tmp_path, rows)

    with pytest.raises(DatasetVerificationError, match="SHA-256 mismatch"):
        verify_dataset(
            dataset_path,
            summary_path,
            expected_dataset_sha256="0" * 64,
            expected_summary_sha256=summary_hash,
            expected_rows=1,
            expected_series=1,
        )
    with pytest.raises(DatasetVerificationError, match="Summary SHA-256 mismatch"):
        verify_dataset(
            dataset_path,
            summary_path,
            expected_dataset_sha256=dataset_hash,
            expected_summary_sha256="0" * 64,
            expected_rows=1,
            expected_series=1,
        )
    with pytest.raises(DatasetVerificationError, match="row count mismatch"):
        verify_dataset(
            dataset_path,
            summary_path,
            expected_dataset_sha256=dataset_hash,
            expected_summary_sha256=summary_hash,
            expected_rows=2,
            expected_series=1,
        )
    with pytest.raises(DatasetVerificationError, match="Prepared dataset not found"):
        verify_dataset(
            tmp_path / "missing.jsonl",
            summary_path,
            expected_dataset_sha256=dataset_hash,
            expected_summary_sha256=summary_hash,
            expected_rows=1,
            expected_series=1,
        )

    missing_field_row = _row("2026-01-12 00:00:00")
    missing_field_row.pop("ph")
    missing_path, missing_summary, missing_hash, missing_summary_hash = _write_dataset(
        tmp_path / "missing_field",
        [missing_field_row],
    )
    with pytest.raises(DatasetVerificationError, match="Missing required fields"):
        verify_dataset(
            missing_path,
            missing_summary,
            expected_dataset_sha256=missing_hash,
            expected_summary_sha256=missing_summary_hash,
            expected_rows=1,
            expected_series=1,
        )

    bad_ts_path, bad_ts_summary, bad_ts_hash, bad_ts_summary_hash = _write_dataset(
        tmp_path / "bad_ts",
        [_row("2026-01-12 00:00", row=1)],
    )
    with pytest.raises(DatasetVerificationError, match="Invalid timestamp format"):
        verify_dataset(
            bad_ts_path,
            bad_ts_summary,
            expected_dataset_sha256=bad_ts_hash,
            expected_summary_sha256=bad_ts_summary_hash,
            expected_rows=1,
            expected_series=1,
        )


def test_validation_metrics_use_exact_targets_and_never_evaluate_test_split() -> None:
    timestamps_and_values = [
        ("2026-01-12 00:00:00", 5.0, 7.0, 25.0, 1),
        ("2026-01-12 12:00:00", 6.0, 7.2, 26.0, 2),
        ("2026-01-13 00:00:00", 7.0, 7.4, 27.0, 3),
        ("2026-01-13 12:00:00", 8.0, 7.6, 28.0, 4),
        ("2026-01-21 23:00:00", 11.0, 9.0, 31.0, 5),  # validation origin -> test target
        ("2026-01-22 00:00:00", 9.0, 8.0, 29.0, 6),  # test split rows, must not be evaluated
        ("2026-01-22 12:00:00", 10.0, 8.2, 30.0, 7),
    ]
    records = [
        _row(ts, do=str(do), ph=str(ph), temp=str(temp), row=row)
        for ts, do, ph, temp, row in timestamps_and_values
    ]
    metrics = run_validation_metrics(records)
    assert metrics["split_evaluated"] == "validation"
    assert metrics["test_set_evaluated"] is False
    assert metrics["test_set_metrics"] is None

    do_horizons = metrics["parameters"]["dissolved_oxygen_mg_l"]["horizons"]
    h12 = do_horizons["12"]["methods"]["persistence"]
    assert h12["evaluated_pairs"] == 3
    assert h12["missing_exact_targets"] == 1
    assert h12["mean_across_series"]["mae"] == pytest.approx(1.0)
    assert h12["mean_across_series"]["rmse"] == pytest.approx(1.0)
    assert do_horizons["12"]["methods"]["simple_trend"]["trend_fallback_count"] == 3
    assert h12["purged_cross_boundary_samples"] == 1
    assert h12["purged_cross_boundary_by_direction"] == {"validation_to_test": 1}

    h24 = do_horizons["24"]["methods"]["persistence"]
    assert h24["evaluated_pairs"] == 2
    assert h24["missing_exact_targets"] == 2
    assert h24["mean_across_series"]["mae"] == pytest.approx(2.0)
    assert h24["mean_across_series"]["rmse"] == pytest.approx(2.0)

    h48 = do_horizons["48"]["methods"]["persistence"]
    assert h48["evaluated_pairs"] == 0
    assert h48["missing_exact_targets"] == 4
    assert h48["mean_across_series"]["mae"] is None

    # Parameters are reported separately, never as one combined error score.
    assert set(metrics["parameters"]) == {"dissolved_oxygen_mg_l", "ph", "temperature_c"}
    assert metrics["no_combined_cross_parameter_metric"] is True
    assert metrics["eligibility_summary"]["parameters"]["ph"]["eligible_rows"] == 7


def test_run_validation_experiment_writes_new_temp_outputs_only(tmp_path: Path) -> None:
    rows = [
        _row("2026-01-12 00:00:00", row=1),
        _row("2026-01-12 12:00:00", do="6.0", row=2),
    ]
    dataset_path, summary_path, dataset_hash, summary_hash = _write_dataset(tmp_path, rows)
    output_dir = tmp_path / "a3_3_output"

    result = run_validation_experiment(
        dataset_path,
        summary_path,
        output_dir,
        expected_dataset_sha256=dataset_hash,
        expected_summary_sha256=summary_hash,
        expected_rows=2,
        expected_series=1,
    )
    assert result["metrics"]["test_set_evaluated"] is False
    for path_text in result["output_files"].values():
        assert Path(path_text).is_file()
    assert (output_dir / "validation_metrics.json").is_file()
    assert (output_dir / "dataset_verification.json").is_file()
    assert (output_dir / "eligibility_summary.json").is_file()

    with pytest.raises(FileExistsError, match="Refusing to overwrite"):
        run_validation_experiment(
            dataset_path,
            summary_path,
            output_dir,
            expected_dataset_sha256=dataset_hash,
            expected_summary_sha256=summary_hash,
            expected_rows=2,
            expected_series=1,
        )

    inside_repo = REPO_ROOT / "apps" / "api" / "tests" / "_never_create_a3_3_output"
    with pytest.raises(ValueError, match="outside the repository"):
        run_validation_experiment(
            dataset_path,
            summary_path,
            inside_repo,
            expected_dataset_sha256=dataset_hash,
            expected_summary_sha256=summary_hash,
            expected_rows=2,
            expected_series=1,
        )
    assert not inside_repo.exists()
