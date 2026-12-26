"""Tests for the Task 6 final test-split evaluation of the selected baseline."""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest

from app.forecasting.final_evaluation import SELECTED_METHOD, run_test_metrics

TEST_START = datetime(2026, 1, 22, 0, 0, 0)
HOUR = timedelta(hours=1)


def record(
    pond_id: str,
    timestamp: datetime,
    *,
    do: float | None = 5.0,
    ph: float | None = 7.0,
    temperature: float | None = 27.0,
    do_status: str = "PASS",
    ph_status: str = "PASS",
    datetime_status: str = "PASS",
) -> dict:
    return {
        "source_pond_id": pond_id,
        "source_timestamp_text": timestamp.strftime("%Y-%m-%d %H:%M:%S"),
        "dissolved_oxygen_mg_l": do,
        "ph": ph,
        "temperature_c": temperature,
        "qc_do_status": do_status,
        "qc_flag_do_raw": "",
        "qc_ph_status": ph_status,
        "qc_flag_ph_raw": "",
        "qc_datetime_status": datetime_status,
        "qc_flag_datetime_raw": "",
        "source_qc_status": "NO_FLAG_RECORDED",
        "source_qc_reason": None,
        "derived_quality_flags_json": None,
        "source_file_name": "aria_0001.csv",
        "source_row_number": 1,
    }


def hourly_records(count: int, pond_id: str = "ara2_test_0001") -> list[dict]:
    return [
        record(
            pond_id,
            TEST_START + index * HOUR,
            do=5.0 + index * 0.1,
        )
        for index in range(count)
    ]


def test_selected_method_is_persistence_and_test_is_not_used_for_selection() -> None:
    metrics = run_test_metrics(hourly_records(30))
    assert metrics["split_evaluated"] == "test"
    assert metrics["selected_method"] == SELECTED_METHOD == "persistence"
    assert metrics["methods_scored"] == ["persistence"]
    assert metrics["test_used_for_model_selection"] is False
    assert metrics["test_start"] == "2026-01-22 00:00:00"


def test_persistence_errors_are_computed_per_parameter_and_horizon() -> None:
    metrics = run_test_metrics(hourly_records(30))

    do_12 = metrics["parameters"]["dissolved_oxygen_mg_l"]["horizons"]["12"]["methods"][
        "persistence"
    ]
    # 30 hourly rows start at test start: 18 origins have an exact 12 h target.
    assert do_12["evaluated_pairs"] == 18
    assert do_12["series_evaluated"] == 1
    # The ramp increases by 0.1 per hour, so persistence is 1.2 low at 12 h.
    assert do_12["mean_across_series"]["mae"] == pytest.approx(1.2)
    assert do_12["pooled"]["mae"] == pytest.approx(1.2)
    # 12 origins (18:00-29:00) have 12 h targets beyond the end of the data.
    assert do_12["missing_exact_targets"] == 12

    do_24 = metrics["parameters"]["dissolved_oxygen_mg_l"]["horizons"]["24"]["methods"][
        "persistence"
    ]
    assert do_24["evaluated_pairs"] == 6
    assert do_24["mean_across_series"]["mae"] == pytest.approx(2.4)

    do_48 = metrics["parameters"]["dissolved_oxygen_mg_l"]["horizons"]["48"]["methods"][
        "persistence"
    ]
    assert do_48["evaluated_pairs"] == 0
    assert do_48["mean_across_series"]["mae"] is None

    ph_12 = metrics["parameters"]["ph"]["horizons"]["12"]["methods"]["persistence"]
    assert ph_12["mean_across_series"]["mae"] == 0.0
    assert ph_12["evaluated_pairs"] == 18


def test_validation_origins_are_not_used_for_test_evaluation() -> None:
    records = [
        record("ara2_test_0001", TEST_START - index * HOUR) for index in range(1, 30)
    ] + hourly_records(30)
    metrics = run_test_metrics(records)
    do_12 = metrics["parameters"]["dissolved_oxygen_mg_l"]["horizons"]["12"]["methods"][
        "persistence"
    ]
    assert do_12["evaluated_pairs"] == 18
    # Every test-split observation is a candidate origin, including those whose
    # exact target falls beyond the end of the data.
    assert do_12["candidate_test_origins"] == 30


def test_missing_exact_targets_are_skipped_not_interpolated() -> None:
    records = hourly_records(30)
    # Remove the 12:00 row, which is the exact 12 h target of the 00:00 origin.
    records = [
        item
        for item in records
        if item["source_timestamp_text"] != "2026-01-22 12:00:00"
    ]
    metrics = run_test_metrics(records)
    do_12 = metrics["parameters"]["dissolved_oxygen_mg_l"]["horizons"]["12"]["methods"][
        "persistence"
    ]
    assert do_12["evaluated_pairs"] == 16
    assert do_12["missing_exact_targets"] == 13


def test_ineligible_targets_are_counted_separately() -> None:
    records = hourly_records(30)
    target_index = next(
        index
        for index, item in enumerate(records)
        if item["source_timestamp_text"] == "2026-01-22 12:00:00"
    )
    records[target_index]["qc_do_status"] = "WARNING"
    records[target_index]["qc_flag_do_raw"] = "DO_jump_>2"

    metrics = run_test_metrics(records)
    do_12 = metrics["parameters"]["dissolved_oxygen_mg_l"]["horizons"]["12"]["methods"][
        "persistence"
    ]
    assert do_12["evaluated_pairs"] == 16
    assert do_12["target_exists_but_ineligible"] == 1
    assert do_12["missing_exact_targets"] == 12
