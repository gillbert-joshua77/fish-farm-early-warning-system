"""Per-parameter eligibility checks for A3.3 baseline experiments.

Original records are never modified. Zeros are preserved and are not treated as
equipment errors automatically. A zero is excluded for artifact evidence only
when an explicit approved artifact key is supplied. A QC WARNING or FAIL can
still exclude a zero reading independently; that exclusion is not proof that the
zero is an equipment artifact. Duplicate records stay in the source data, but
every row in an ambiguous duplicate pond-series/timestamp group is excluded from
primary forecasting origins and targets.

Source QC flags whose timing or meaning is uncertain are kept for reporting only.
They never override a WARNING or FAIL exclusion. This covers ``flyover_window``
(unverified per-measurement meaning), time-gap flags (attached on both sides of
a gap), and jump flags (derived from neighbouring readings at approximate
intervals).
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Collection, Mapping, Sequence, Set
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any

from app.models.qc_rules import (
    QC_FAIL,
    QC_NO_FLAG_RECORDED,
    QC_PASS,
    QC_WARNING,
    split_flags,
)

SOURCE_TIMESTAMP_FORMAT = "%Y-%m-%d %H:%M:%S"

PARAMETERS: tuple[str, ...] = (
    "dissolved_oxygen_mg_l",
    "ph",
    "temperature_c",
)

PARAMETER_LABELS: dict[str, str] = {
    "dissolved_oxygen_mg_l": "Dissolved Oxygen (DO)",
    "ph": "pH",
    "temperature_c": "Temperature",
}

# QC fields relevant to each parameter. Temperature has no dedicated source QC
# column, so only timestamp-level QC status applies to it.
PARAMETER_QC_FIELDS: dict[str, tuple[tuple[str, str, str], ...]] = {
    "dissolved_oxygen_mg_l": (
        ("do", "qc_do_status", "qc_flag_do_raw"),
        ("datetime", "qc_datetime_status", "qc_flag_datetime_raw"),
    ),
    "ph": (
        ("ph", "qc_ph_status", "qc_flag_ph_raw"),
        ("datetime", "qc_datetime_status", "qc_flag_datetime_raw"),
    ),
    "temperature_c": (
        ("datetime", "qc_datetime_status", "qc_flag_datetime_raw"),
    ),
}

# These documented source flags are reported for reporting only. They never
# override a WARNING or FAIL exclusion and are not used as model inputs:
# - flyover_window: per-measurement meaning is not verified (A2.4 BLK-03).
# - time_gap_>20min: source applies it on both sides of a gap.
# - DO_jump_>2 / pH_jump_>1: neighbour-based flags with approximate timing.
UNCERTAIN_ELIGIBILITY_FLAGS: frozenset[str] = frozenset(
    {
        "flyover_window",
        "time_gap_>20min",
        "DO_jump_>2",
        "pH_jump_>1",
    }
)

# Explicit approved artifact key: (source_file_name, source_row_number, parameter).
# No default artifact list is inferred from auto-generated derived zero flags.
ZeroArtifactKey = tuple[str, int, str]
ZERO_ARTIFACT_REASON = "documented_equipment_artifact_zero"


@dataclass(frozen=True)
class EligibilityDecision:
    eligible: bool
    reasons: tuple[str, ...]
    uncertain_flags: tuple[str, ...]
    timestamp: datetime | None
    timestamp_text: str
    value: float | None
    zero_value: bool
    duplicate_timestamp: bool


@dataclass(frozen=True)
class EligibleObservation:
    pond_id: str
    timestamp_text: str
    timestamp: datetime
    value: float
    zero_value: bool
    source_file_name: str | None
    source_row_number: int | None


def parse_source_timestamp(value: object) -> datetime | None:
    """Parse exact source-clock timestamp text without timezone conversion."""
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.strptime(value, SOURCE_TIMESTAMP_FORMAT)
    except ValueError:
        return None
    if parsed.strftime(SOURCE_TIMESTAMP_FORMAT) != value:
        return None
    return parsed


def duplicate_timestamp_groups(
    records: Sequence[Mapping[str, Any]],
) -> dict[tuple[str, str], int]:
    """Return pond-series/timestamp groups with more than one source row."""
    counts: Counter[tuple[str, str]] = Counter()
    for record in records:
        pond_id = record.get("source_pond_id")
        timestamp_text = record.get("source_timestamp_text")
        if isinstance(pond_id, str) and isinstance(timestamp_text, str):
            counts[(pond_id, timestamp_text)] += 1
    return {key: count for key, count in counts.items() if count > 1}


def _parse_decimal(raw: object) -> tuple[Decimal | None, str | None]:
    if raw is None or (isinstance(raw, str) and raw.strip() == ""):
        return None, "missing_measurement"
    try:
        value = Decimal(str(raw))
    except (InvalidOperation, ValueError):
        return None, "invalid_measurement"
    if not value.is_finite():
        return None, "invalid_measurement"
    return value, None


def _evaluate_qc_fields(
    record: Mapping[str, Any],
    parameter: str,
    reasons: list[str],
) -> list[str]:
    uncertain_flags: list[str] = []
    for field, status_key, raw_key in PARAMETER_QC_FIELDS[parameter]:
        tokens = split_flags(record.get(raw_key))
        uncertain_flags.extend(
            token for token in tokens if token in UNCERTAIN_ELIGIBILITY_FLAGS
        )
        status = record.get(status_key)
        if status == QC_FAIL:
            reasons.append(f"qc_fail:{field}")
            continue
        if status == QC_WARNING:
            reasons.append(f"qc_warning:{field}")
            continue
        if status not in (QC_PASS, QC_NO_FLAG_RECORDED):
            reasons.append(f"unknown_qc_status:{field}")
    return sorted(set(uncertain_flags))


def evaluate_eligibility(
    record: Mapping[str, Any],
    parameter: str,
    duplicate_keys: Set[tuple[str, str]],
    zero_artifact_keys: Collection[ZeroArtifactKey] = (),
) -> EligibilityDecision:
    """Evaluate one record for one parameter without changing the record."""
    if parameter not in PARAMETERS:
        raise ValueError(f"Unknown parameter: {parameter}")

    reasons: list[str] = []
    pond_id = record.get("source_pond_id")
    timestamp_text = record.get("source_timestamp_text")
    if not isinstance(pond_id, str) or not pond_id:
        reasons.append("missing_pond_id")
    timestamp = parse_source_timestamp(timestamp_text)

    duplicate_key: tuple[str, str] | None = None
    if isinstance(pond_id, str) and isinstance(timestamp_text, str):
        duplicate_key = (pond_id, timestamp_text)
    duplicate_timestamp = duplicate_key is not None and duplicate_key in duplicate_keys

    if timestamp is None:
        reasons.append("invalid_timestamp")
    if duplicate_timestamp:
        reasons.append("duplicate_timestamp_group")

    decimal_value, value_reason = _parse_decimal(record.get(parameter))
    if value_reason is not None:
        reasons.append(value_reason)

    uncertain_flags = _evaluate_qc_fields(record, parameter, reasons)
    value = float(decimal_value) if decimal_value is not None else None
    zero_value = decimal_value is not None and decimal_value == 0

    source_file_name = record.get("source_file_name")
    source_row_number = record.get("source_row_number")
    if (
        zero_value
        and isinstance(source_file_name, str)
        and isinstance(source_row_number, int)
        and (source_file_name, source_row_number, parameter) in zero_artifact_keys
    ):
        reasons.append(ZERO_ARTIFACT_REASON)

    return EligibilityDecision(
        eligible=not reasons,
        reasons=tuple(reasons),
        uncertain_flags=tuple(uncertain_flags),
        timestamp=timestamp,
        timestamp_text=timestamp_text if isinstance(timestamp_text, str) else "",
        value=value,
        zero_value=zero_value,
        duplicate_timestamp=duplicate_timestamp,
    )


def build_eligible_observations(
    records: Sequence[Mapping[str, Any]],
    parameter: str,
    duplicate_keys: Set[tuple[str, str]],
    zero_artifact_keys: Collection[ZeroArtifactKey] = (),
) -> tuple[dict[str, list[EligibleObservation]], dict[str, Any]]:
    """Return eligible observations by pond-series and a parameter summary."""
    by_series: dict[str, list[EligibleObservation]] = defaultdict(list)
    exclusion_reasons: Counter[str] = Counter()
    uncertain_row_flags: Counter[str] = Counter()
    zero_exclusion_reasons: Counter[str] = Counter()
    eligible_by_series: Counter[str] = Counter()
    qc_status_counts: dict[str, Counter[str]] = defaultdict(Counter)

    eligible_rows = 0
    duplicate_excluded_rows = 0
    zero_total = 0
    zero_eligible = 0
    zero_excluded = 0
    zero_artifact_excluded = 0
    zero_by_series: Counter[str] = Counter()
    eligible_zero_by_series: Counter[str] = Counter()
    uncertain_rows = 0

    relevant_status_keys = [status_key for _, status_key, _ in PARAMETER_QC_FIELDS[parameter]]

    for record in records:
        decision = evaluate_eligibility(
            record,
            parameter,
            duplicate_keys,
            zero_artifact_keys,
        )
        pond_id = record.get("source_pond_id")
        pond_key = pond_id if isinstance(pond_id, str) else ""

        for status_key in relevant_status_keys:
            status = record.get(status_key)
            qc_status_counts[status_key][str(status) if status is not None else "MISSING"] += 1
        source_status = record.get("source_qc_status")
        qc_status_counts["source_qc_status"][
            str(source_status) if source_status is not None else "MISSING"
        ] += 1

        if decision.duplicate_timestamp:
            duplicate_excluded_rows += 1
        if decision.zero_value:
            zero_total += 1
            zero_by_series[pond_key] += 1
        if decision.uncertain_flags:
            uncertain_rows += 1
            for flag in decision.uncertain_flags:
                uncertain_row_flags[flag] += 1

        if decision.eligible:
            eligible_rows += 1
            eligible_by_series[pond_key] += 1
            if decision.zero_value:
                zero_eligible += 1
                eligible_zero_by_series[pond_key] += 1
            assert decision.timestamp is not None
            assert decision.value is not None
            row_number = record.get("source_row_number")
            source_file_name = record.get("source_file_name")
            by_series[pond_key].append(
                EligibleObservation(
                    pond_id=pond_key,
                    timestamp_text=decision.timestamp_text,
                    timestamp=decision.timestamp,
                    value=decision.value,
                    zero_value=decision.zero_value,
                    source_file_name=(
                        source_file_name if isinstance(source_file_name, str) else None
                    ),
                    source_row_number=(
                        row_number if isinstance(row_number, int) else None
                    ),
                )
            )
        else:
            if decision.zero_value:
                zero_excluded += 1
                if ZERO_ARTIFACT_REASON in decision.reasons:
                    zero_artifact_excluded += 1
                for reason in decision.reasons:
                    zero_exclusion_reasons[reason] += 1
            for reason in decision.reasons:
                exclusion_reasons[reason] += 1

    for observations in by_series.values():
        observations.sort(key=lambda obs: obs.timestamp)

    summary = {
        "label": PARAMETER_LABELS[parameter],
        "total_rows": len(records),
        "eligible_rows": eligible_rows,
        "excluded_rows": len(records) - eligible_rows,
        "duplicate_timestamp_excluded_rows": duplicate_excluded_rows,
        "exclusion_reason_counts": dict(sorted(exclusion_reasons.items())),
        "zero_value_rows_total": zero_total,
        "zero_value_rows_eligible": zero_eligible,
        "zero_value_rows_excluded": zero_excluded,
        "zero_value_rows_excluded_by_documented_artifact": zero_artifact_excluded,
        "zero_value_exclusion_reason_counts": dict(
            sorted(zero_exclusion_reasons.items())
        ),
        "zero_value_rows_by_series": dict(sorted(zero_by_series.items())),
        "eligible_zero_value_rows_by_series": dict(
            sorted(eligible_zero_by_series.items())
        ),
        "eligible_rows_by_series": dict(sorted(eligible_by_series.items())),
        "uncertain_flag_rows": uncertain_rows,
        "uncertain_flag_counts": dict(sorted(uncertain_row_flags.items())),
        "qc_status_counts": {
            key: dict(sorted(counts.items()))
            for key, counts in sorted(qc_status_counts.items())
        },
    }
    return dict(by_series), summary


def prepare_eligibility(
    records: Sequence[Mapping[str, Any]],
    zero_artifact_keys: Collection[ZeroArtifactKey] = (),
) -> tuple[dict[str, Any], dict[str, dict[str, list[EligibleObservation]]]]:
    """Build the overall eligibility report and per-parameter observation indices."""
    duplicate_groups = duplicate_timestamp_groups(records)
    duplicate_keys = set(duplicate_groups)

    observations_by_parameter: dict[str, dict[str, list[EligibleObservation]]] = {}
    parameter_reports: dict[str, Any] = {}
    for parameter in PARAMETERS:
        observations, report = build_eligible_observations(
            records,
            parameter,
            duplicate_keys,
            zero_artifact_keys,
        )
        observations_by_parameter[parameter] = observations
        parameter_reports[parameter] = report

    source_qc_counts = Counter(
        str(record.get("source_qc_status"))
        if record.get("source_qc_status") is not None
        else "MISSING"
        for record in records
    )
    series_ids = {
        record.get("source_pond_id")
        for record in records
        if isinstance(record.get("source_pond_id"), str)
    }

    summary = {
        "total_rows": len(records),
        "series_count": len(series_ids),
        "duplicate_timestamp_groups": len(duplicate_groups),
        "duplicate_timestamp_rows": sum(duplicate_groups.values()),
        "duplicate_timestamp_excess_rows": sum(
            count - 1 for count in duplicate_groups.values()
        ),
        "source_qc_status_counts": dict(sorted(source_qc_counts.items())),
        "derived_zero_flag_rows": sum(
            1 for record in records if record.get("derived_quality_flags_json")
        ),
        "zero_value_cell_counts": {
            parameter: parameter_reports[parameter]["zero_value_rows_total"]
            for parameter in PARAMETERS
        },
        "parameters": parameter_reports,
    }
    return summary, observations_by_parameter


def summarize_eligibility(records: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Return eligibility counts and exclusion reasons for all parameters."""
    summary, _ = prepare_eligibility(records)
    return summary
