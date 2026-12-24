"""Response schemas for the A4.3 read-only historical alert preview."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

HISTORICAL_PREVIEW_WARNING = (
    "Historical preview only. This summary describes verified replayed records "
    "from the past. It does not show the pond's current or live condition and "
    "is not real-time monitoring."
)

# Exact A4.2 state identifiers; no new or renamed states are introduced.
AlertState = Literal[
    "NORMAL",
    "WARNING",
    "CRITICAL",
    "MISSING_DATA",
    "UNRELIABLE_DATA",
    "THRESHOLD_NOT_CONFIGURED",
]


class QCDataQualitySummary(BaseModel):
    """Non-identifying QC and data-quality counts over the verified series."""

    qc_status_counts: dict[str, int] = Field(
        description="Counts of each original QC status label, preserved verbatim."
    )
    no_flag_recorded_count: int = Field(
        description="Count of NO_FLAG_RECORDED statuses. Never folded into PASS."
    )
    warning_count: int = Field(description="Count of QC WARNING statuses.")
    fail_count: int = Field(description="Count of QC FAIL statuses.")
    pass_count: int = Field(description="Count of QC PASS statuses only.")
    missing_status_count: int = Field(
        description="Count of missing or unknown QC statuses."
    )
    qc_caution_records: int = Field(
        description="Number of records carrying a QC caution."
    )
    data_quality_notes: list[str] = Field(
        description="All distinct data-quality and QC caution notes, kept as text."
    )


class HistoricalPreviewResponse(BaseModel):
    """Summary-only historical preview for one pond and one parameter."""

    pond_id: str = Field(description="Pond identifier from the verified series.")
    parameter: str = Field(description="Supported canonical parameter identifier.")
    data_mode: Literal["historical_replay"] = Field(
        default="historical_replay",
        description="Fixed at the response boundary; never a live sensor mode.",
    )
    is_confirmed: Literal[False] = Field(
        default=False,
        description="Fixed at the response boundary; historical caution is preserved.",
    )
    total_records_analysed: int = Field(
        description="Number of verified records summarised for this pond and parameter."
    )
    state_counts: dict[AlertState, int] = Field(
        description="Counts keyed only by existing A4.2 evaluator state identifiers."
    )
    overall_preview_state: AlertState = Field(
        description="Aggregated state using existing A4.2 combine_alerts semantics."
    )
    qc_data_quality: QCDataQualitySummary = Field(
        description="QC/data-quality summary preserving every caution."
    )
    thresholds_status: Literal["THRESHOLD_NOT_CONFIGURED"] = Field(
        default="THRESHOLD_NOT_CONFIGURED",
        description="No owner-approved numeric threshold exists in this framework.",
    )
    warning: str = Field(
        default=HISTORICAL_PREVIEW_WARNING,
        description="Explicit notice that this is not current or live monitoring.",
    )
