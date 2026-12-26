"""Focused A3.3 eligibility tests."""

from __future__ import annotations

import copy
from datetime import datetime

from app.forecasting.eligibility import (
    ZERO_ARTIFACT_REASON,
    build_eligible_observations,
    duplicate_timestamp_groups,
    evaluate_eligibility,
    parse_source_timestamp,
    prepare_eligibility,
)


def _record(
    *,
    pond_id: str = "ara2_a",
    timestamp: str = "2026-01-12 00:00:00",
    row: int = 1,
    do: str = "6.0",
    ph: str = "8.0",
    temp: str = "25.0",
    dt_status: str = "NO_FLAG_RECORDED",
    do_status: str = "NO_FLAG_RECORDED",
    ph_status: str = "NO_FLAG_RECORDED",
    dt_raw: str = "",
    do_raw: str = "",
    ph_raw: str = "",
    derived: str | None = None,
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
        "qc_flag_datetime_raw": dt_raw,
        "qc_flag_do_raw": do_raw,
        "qc_flag_ph_raw": ph_raw,
        "qc_datetime_status": dt_status,
        "qc_datetime_reason": None,
        "qc_do_status": do_status,
        "qc_do_reason": None,
        "qc_ph_status": ph_status,
        "qc_ph_reason": None,
        "source_qc_status": "NO_FLAG_RECORDED",
        "source_qc_reason": None,
        "derived_quality_flags_json": derived,
        "data_mode": "historical_replay",
        "imported_at_utc": "2026-12-15T00:00:00Z",
    }


def test_parse_source_timestamp_is_exact_and_naive() -> None:
    parsed = parse_source_timestamp("2026-01-12 00:00:00")
    assert parsed == datetime(2026, 1, 12, 0, 0, 0)
    assert parsed is not None and parsed.tzinfo is None
    assert parse_source_timestamp("2026-01-12 0:00:00") is None
    assert parse_source_timestamp("2026-01-12T00:00:00") is None
    assert parse_source_timestamp(None) is None


def test_duplicate_timestamp_groups_excluded_but_records_preserved() -> None:
    records = [
        _record(pond_id="ara2_a", timestamp="2026-01-12 00:00:00", row=1, do="5.0"),
        _record(pond_id="ara2_a", timestamp="2026-01-12 00:00:00", row=2, do="6.0"),
        _record(pond_id="ara2_a", timestamp="2026-01-12 00:15:00", row=3, do="7.0"),
        _record(pond_id="ara2_b", timestamp="2026-01-12 00:00:00", row=1, do="8.0"),
    ]
    original = copy.deepcopy(records)
    duplicate_groups = duplicate_timestamp_groups(records)
    assert duplicate_groups == {("ara2_a", "2026-01-12 00:00:00"): 2}

    observations, summary = build_eligible_observations(
        records,
        "dissolved_oxygen_mg_l",
        set(duplicate_groups),
    )
    assert summary["eligible_rows"] == 2
    assert summary["excluded_rows"] == 2
    assert summary["duplicate_timestamp_excluded_rows"] == 2
    assert summary["exclusion_reason_counts"]["duplicate_timestamp_group"] == 2
    assert [obs.value for obs in observations["ara2_a"]] == [7.0]
    assert [obs.value for obs in observations["ara2_b"]] == [8.0]
    # Source records, including both duplicate rows, remain unchanged and present.
    assert records == original
    assert len(records) == 4
    assert [record["dissolved_oxygen_mg_l"] for record in records[:2]] == ["5.0", "6.0"]


def test_zero_values_are_preserved_and_not_auto_excluded() -> None:
    derived = (
        '[{"field":"dissolved_oxygen_mg_l","code":'
        '"ZERO_VALUE_DOCUMENTED_EQUIPMENT_ARTIFACT","reason":"test"}]'
    )
    record = _record(do="0", derived=derived)
    original = copy.deepcopy(record)
    decision = evaluate_eligibility(record, "dissolved_oxygen_mg_l", set())
    assert decision.eligible is True
    assert decision.value == 0.0
    assert decision.zero_value is True
    assert record == original

    observations, summary = build_eligible_observations(
        [record],
        "dissolved_oxygen_mg_l",
        set(),
    )
    assert [obs.value for obs in observations["ara2_a"]] == [0.0]
    assert summary["zero_value_rows_total"] == 1
    assert summary["zero_value_rows_eligible"] == 1
    assert summary["zero_value_rows_excluded"] == 0
    assert summary["zero_value_rows_excluded_by_documented_artifact"] == 0
    assert summary["zero_value_exclusion_reason_counts"] == {}


def test_zero_exclusion_requires_documented_artifact_evidence() -> None:
    parameter = "dissolved_oxygen_mg_l"
    artifact_key = ("ara2_a.csv", 1, parameter)
    derived = (
        '[{"field":"dissolved_oxygen_mg_l","code":'
        '"ZERO_VALUE_DOCUMENTED_EQUIPMENT_ARTIFACT","reason":"test"}]'
    )
    zero_row = _record(do="0", derived=derived)

    # Derived zero flags alone are not approved artifact evidence.
    no_evidence = evaluate_eligibility(zero_row, parameter, set())
    assert no_evidence.eligible is True
    assert ZERO_ARTIFACT_REASON not in no_evidence.reasons

    with_evidence = evaluate_eligibility(
        zero_row,
        parameter,
        set(),
        {artifact_key},
    )
    assert with_evidence.eligible is False
    assert with_evidence.zero_value is True
    assert ZERO_ARTIFACT_REASON in with_evidence.reasons

    wrong_key = evaluate_eligibility(
        zero_row,
        parameter,
        set(),
        {("ara2_b.csv", 1, parameter)},
    )
    assert wrong_key.eligible is True

    nonzero_row = _record(do="5.0")
    nonzero_decision = evaluate_eligibility(
        nonzero_row,
        parameter,
        set(),
        {artifact_key},
    )
    assert nonzero_decision.eligible is True
    assert ZERO_ARTIFACT_REASON not in nonzero_decision.reasons

    observations, summary = build_eligible_observations(
        [zero_row],
        parameter,
        set(),
        {artifact_key},
    )
    assert observations == {}
    assert summary["zero_value_rows_total"] == 1
    assert summary["zero_value_rows_eligible"] == 0
    assert summary["zero_value_rows_excluded"] == 1
    assert summary["zero_value_rows_excluded_by_documented_artifact"] == 1
    assert summary["zero_value_exclusion_reason_counts"] == {
        ZERO_ARTIFACT_REASON: 1
    }


def test_qc_warning_excludes_zero_independently_of_artifact_handling() -> None:
    parameter = "dissolved_oxygen_mg_l"
    warning_zero = _record(do="0", do_status="WARNING", do_raw="DO_<0.1")
    decision = evaluate_eligibility(warning_zero, parameter, set())
    assert decision.eligible is False
    assert decision.zero_value is True
    assert "qc_warning:do" in decision.reasons
    assert ZERO_ARTIFACT_REASON not in decision.reasons

    observations, summary = build_eligible_observations(
        [warning_zero],
        parameter,
        set(),
    )
    assert observations == {}
    assert summary["zero_value_rows_total"] == 1
    assert summary["zero_value_rows_eligible"] == 0
    assert summary["zero_value_rows_excluded"] == 1
    assert summary["zero_value_rows_excluded_by_documented_artifact"] == 0
    assert summary["zero_value_exclusion_reason_counts"] == {"qc_warning:do": 1}


def test_qc_eligibility_pass_no_flag_warning_and_fail() -> None:
    pass_row = _record(dt_status="PASS", do_status="PASS", ph_status="PASS")
    no_flag_row = _record()
    warning_row = _record(do_status="WARNING", do_raw="DO_<0.1")
    fail_row = _record(do_status="FAIL")
    empty_warning_row = _record(do_status="WARNING", do_raw="")

    assert evaluate_eligibility(pass_row, "dissolved_oxygen_mg_l", set()).eligible is True
    assert evaluate_eligibility(no_flag_row, "dissolved_oxygen_mg_l", set()).eligible is True

    warning_decision = evaluate_eligibility(
        warning_row,
        "dissolved_oxygen_mg_l",
        set(),
    )
    assert warning_decision.eligible is False
    assert "qc_warning:do" in warning_decision.reasons

    fail_decision = evaluate_eligibility(fail_row, "dissolved_oxygen_mg_l", set())
    assert fail_decision.eligible is False
    assert "qc_fail:do" in fail_decision.reasons

    empty_warning_decision = evaluate_eligibility(
        empty_warning_row,
        "dissolved_oxygen_mg_l",
        set(),
    )
    assert empty_warning_decision.eligible is False


def test_warning_exclusion_includes_uncertain_flags_and_keeps_reporting() -> None:
    cases = [
        (
            _record(do_status="WARNING", do_raw="DO_jump_>2"),
            "dissolved_oxygen_mg_l",
            "qc_warning:do",
            "DO_jump_>2",
        ),
        (
            _record(ph_status="WARNING", ph_raw="pH_jump_>1"),
            "ph",
            "qc_warning:ph",
            "pH_jump_>1",
        ),
        (
            _record(dt_status="WARNING", dt_raw="flyover_window; time_gap_>20min"),
            "temperature_c",
            "qc_warning:datetime",
            "flyover_window",
        ),
    ]
    for row, parameter, reason, expected_flag in cases:
        decision = evaluate_eligibility(row, parameter, set())
        assert decision.eligible is False
        assert reason in decision.reasons
        assert expected_flag in decision.uncertain_flags

    # Verified point-in-time flags still exclude, even when mixed with uncertain flags.
    mixed = _record(
        do_status="WARNING",
        do_raw="DO_<0.1; DO_jump_>2",
        ph_status="WARNING",
        ph_raw="pH_out_of_range",
    )
    do_decision = evaluate_eligibility(mixed, "dissolved_oxygen_mg_l", set())
    assert do_decision.eligible is False
    assert "qc_warning:do" in do_decision.reasons
    assert "DO_jump_>2" in do_decision.uncertain_flags
    assert evaluate_eligibility(mixed, "ph", set()).eligible is False
    # A DO warning does not exclude temperature; temperature has no DO QC field.
    assert evaluate_eligibility(mixed, "temperature_c", set()).eligible is True


def test_prepare_eligibility_reports_counts_statuses_and_reasons() -> None:
    records = [
        _record(row=1, do="5.0", ph="8.0", temp="25.0"),
        _record(row=2, timestamp="2026-01-12 00:15:00", do="0", ph="8.2", temp="25.2"),
        _record(
            row=3,
            timestamp="2026-01-12 00:30:00",
            do="6.0",
            dt_status="WARNING",
            dt_raw="flyover_window",
        ),
    ]
    summary, _ = prepare_eligibility(records)
    assert summary["total_rows"] == 3
    assert summary["series_count"] == 1
    assert summary["duplicate_timestamp_groups"] == 0
    assert summary["zero_value_cell_counts"]["dissolved_oxygen_mg_l"] == 1
    assert summary["parameters"]["dissolved_oxygen_mg_l"]["eligible_rows"] == 2
    assert summary["parameters"]["dissolved_oxygen_mg_l"]["excluded_rows"] == 1
    assert summary["parameters"]["dissolved_oxygen_mg_l"]["zero_value_rows_eligible"] == 1
    assert summary["parameters"]["dissolved_oxygen_mg_l"]["uncertain_flag_rows"] == 1
    assert (
        summary["parameters"]["dissolved_oxygen_mg_l"]["uncertain_flag_counts"][
            "flyover_window"
        ]
        == 1
    )
    assert summary["parameters"]["ph"]["qc_status_counts"]["qc_ph_status"][
        "NO_FLAG_RECORDED"
    ] == 3
