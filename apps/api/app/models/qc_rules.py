"""QC mapping and evaluation helpers for A2.2.

This module encodes only the approved/documented source-flag mappings.
It does not import data and does not invent thresholds.
"""

from __future__ import annotations

from dataclasses import dataclass

QC_PASS = "PASS"
QC_WARNING = "WARNING"
QC_FAIL = "FAIL"
QC_NO_FLAG_RECORDED = "NO_FLAG_RECORDED"

AGGREGATE_PRECEDENCE = {
    QC_FAIL: 3,
    QC_WARNING: 2,
    QC_PASS: 1,
    QC_NO_FLAG_RECORDED: 0,
}

# Documented source QC flag mappings (exact).
# flyover_window is intentionally NOT mapped to PASS here because the official
# FWI documentation at the pinned commit could not be verified in this workspace
# (GitHub raw/API returned 404 for the pinned commit). The local QC_Flags.csv
# legend documents it as a flyover-time marker in DateTime context but does not
# provide an unambiguous per-measurement PASS association rule beyond that.
# Conservative handling: preserve raw flag and treat as unmapped WARNING.
DOCUMENTED_WARNING_MAPPINGS: dict[tuple[str, str], str] = {
    ("datetime", "time_gap_>20min"): "Gap in recording >20 minutes; source QC flagged time series discontinuity.",
    ("do", "DO_<0.1"): "Near-zero dissolved oxygen flagged by source QC; possible probe issue or extreme event.",
    ("do", "DO_jump_>2"): "Dissolved oxygen changed by more than 2 mg/L within ~15 minutes per source QC.",
    ("do", "DO_>10_before_noon"): "Dissolved oxygen above 10 mg/L before noon flagged by source QC.",
    ("ph", "pH_out_of_range"): "pH below 6 or above 10 flagged by source QC.",
    ("ph", "pH_jump_>1"): "pH changed by more than 1 unit within ~15 minutes per source QC.",
}

KNOWN_SOURCE_FLAGS = {
    "time_gap_>20min",
    "DO_<0.1",
    "DO_jump_>2",
    "DO_>10_before_noon",
    "pH_out_of_range",
    "pH_jump_>1",
    "flyover_window",
}

UNMAPPED_FLAG_REASON = "Unmapped source QC flag"


@dataclass(frozen=True)
class QCEvaluation:
    status: str
    reason: str | None
    raw_flag: str | None


def _normalize_raw_flag(raw: str | None) -> str | None:
    if raw is None:
        return None
    # Preserve original text for storage; normalization is only for evaluation.
    stripped = raw.strip()
    return raw if stripped == "" else raw


def split_flags(raw: str | None) -> list[str]:
    """Split a raw QC flag cell into individual flag tokens.

    Source uses semicolon-separated flags in some cases (e.g. 'pH_out_of_range; pH_jump_>1').
    Empty/None means no flag recorded.
    """
    if raw is None:
        return []
    if raw.strip() == "":
        return []
    return [part.strip() for part in raw.split(";") if part.strip()]


def evaluate_measurement_qc(measurement: str, raw_flag: str | None) -> QCEvaluation:
    """Evaluate a single measurement QC flag cell.

    measurement: 'datetime' | 'do' | 'ph'
    """
    flags = split_flags(raw_flag)
    if not flags:
        return QCEvaluation(status=QC_NO_FLAG_RECORDED, reason=None, raw_flag=raw_flag)

    reasons: list[str] = []
    statuses: list[str] = []
    for flag in flags:
        mapping = DOCUMENTED_WARNING_MAPPINGS.get((measurement, flag))
        if mapping is not None:
            statuses.append(QC_WARNING)
            reasons.append(f"{flag}: {mapping}")
            continue
        # Any non-empty unknown/ambiguous flag (including flyover_window under
        # conservative handling) is preserved as WARNING.
        statuses.append(QC_WARNING)
        if flag in KNOWN_SOURCE_FLAGS:
            reasons.append(
                f"{flag}: {UNMAPPED_FLAG_REASON} (no verified per-measurement PASS mapping; raw flag preserved)"
            )
        else:
            reasons.append(f"{flag}: {UNMAPPED_FLAG_REASON}")

    # No FAIL mappings exist for current source flags.
    status = aggregate_statuses(statuses)
    reason = " | ".join(reasons) if reasons else None
    return QCEvaluation(status=status, reason=reason, raw_flag=raw_flag)


def aggregate_statuses(statuses: list[str]) -> str:
    """Aggregate per-measurement statuses using FAIL > WARNING > PASS > NO_FLAG_RECORDED."""
    if not statuses:
        return QC_NO_FLAG_RECORDED
    best = QC_NO_FLAG_RECORDED
    for status in statuses:
        if status not in AGGREGATE_PRECEDENCE:
            raise ValueError(f"Unknown QC status: {status}")
        if AGGREGATE_PRECEDENCE[status] > AGGREGATE_PRECEDENCE[best]:
            best = status
    return best


def aggregate_row_qc(*evaluations: QCEvaluation) -> QCEvaluation:
    statuses = [e.status for e in evaluations]
    status = aggregate_statuses(statuses)
    if status in (QC_PASS, QC_NO_FLAG_RECORDED):
        return QCEvaluation(status=status, reason=None, raw_flag=None)
    reasons = [e.reason for e in evaluations if e.reason and e.status in (QC_WARNING, QC_FAIL)]
    return QCEvaluation(status=status, reason=" || ".join(reasons) if reasons else UNMAPPED_FLAG_REASON, raw_flag=None)


def is_eligible_latest_measurement(
    *,
    timestamp_valid: bool,
    measurement_present: bool,
    measurement_parsed_without_alteration: bool,
    final_qc_status: str,
) -> bool:
    """Eligibility rule for 'latest usable value' (schema/foundation helper).

    NO_FLAG_RECORDED is not PASS and cannot qualify.
    """
    return (
        timestamp_valid
        and measurement_present
        and measurement_parsed_without_alteration
        and final_qc_status == QC_PASS
    )
