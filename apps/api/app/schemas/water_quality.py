"""Response schemas for the read-only historical water-quality series route.

This is a Track A internal API. It is not part of the approved Track A-B v1.0.0
contract and must not be consumed directly by Track B.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

SERIES_DATASET_NAME = "FWI Continuous Water Quality Campaign"
SERIES_PINNED_COMMIT = "4cfa138e725db541e7ae14b89170909bef7dafb1"
SERIES_ATTRIBUTION = (
    "Data source: Fish Welfare Initiative, Data-Campaign-Data "
    f"(pinned commit {SERIES_PINNED_COMMIT})."
)
SERIES_LICENCE_NOTE = (
    "No formal licence file was found in the source repository. Use is limited to "
    "this college Expo project with FWI attribution. Do not re-host or redistribute "
    "this dataset."
)

LatestStatus = Literal["usable", "unusable", "tie", "no_reading"]


class SeriesSource(BaseModel):
    """Approved provenance labels. No hashes or file paths are exposed."""

    dataset: str = Field(description="Human-readable dataset name.")
    pinned_commit: str = Field(description="Pinned source repository commit.")
    attribution: str = Field(description="Required attribution text.")
    licence_note: str = Field(description="Plain-language use limit.")


class SeriesTimestampClock(BaseModel):
    """The source clock label and its verification status.

    ``unverified`` is the FWI archive case: the source timestamps carry no
    offset. ``verified_utc`` is used only by the isolated demo store, whose
    readings are recorded as UTC instants. The field, its values' vocabulary
    and every other response field stay unchanged.
    """

    label: str = Field(description="Clock label from the source header.")
    timezone_status: Literal["unverified", "verified_utc"] = Field(
        description=(
            "Timezone offset is not present in the source timestamps, or the "
            "demo store recorded verified UTC instants."
        )
    )


class LatestTiedValue(BaseModel):
    """One reading that shares the newest valid source timestamp."""

    value: float | None = Field(description="Recorded value, or null when absent.")
    qc_status: str = Field(description="Exact final QC status for this reading.")
    timestamp: str = Field(description="Unchanged source timestamp text.")


class LatestParameterValue(BaseModel):
    """Latest-value result for one parameter under the PASS-only A2 policy.

    A usable value needs one newest-timestamp reading with a present, parsed
    measurement and final QC status exactly ``PASS``. Nothing is chosen,
    averaged or collapsed when readings tie.
    """

    parameter: str = Field(description="Canonical parameter identifier.")
    label: str = Field(description="Display label.")
    unit: str = Field(description="Display unit.")
    status: LatestStatus = Field(description="usable, unusable, tie or no_reading.")
    value: float | None = Field(description="Usable value, or null.")
    qc_status: str | None = Field(
        description="Exact final QC status of the newest reading, or null."
    )
    qc_reason: str | None = Field(
        description="Plain-language reason for this result, or null."
    )
    timestamp: str | None = Field(
        description="Unchanged timestamp text of the newest valid reading, or null."
    )
    tied_values: list[LatestTiedValue] = Field(
        default_factory=list,
        description="Every reading at the newest timestamp when a tie exists.",
    )


class SeriesRecord(BaseModel):
    """One verified historical record with original timestamp text."""

    timestamp: str = Field(description="Unchanged source timestamp text.")
    dissolved_oxygen_mg_l: float | None = Field(description="DO in mg/L, or null.")
    ph: float | None = Field(description="pH in pH units, or null.")
    temperature_c: float | None = Field(description="Water temperature in °C, or null.")
    qc_do_status: str = Field(description="Source QC status for DO.")
    qc_ph_status: str = Field(description="Source QC status for pH.")
    qc_datetime_status: str = Field(description="Source QC status for timestamp.")
    qc_do_raw: str = Field(description="Original DO QC flag text, unchanged.")
    qc_ph_raw: str = Field(description="Original pH QC flag text, unchanged.")
    qc_datetime_raw: str = Field(description="Original timestamp QC flag text, unchanged.")


class HistoricalSeriesResponse(BaseModel):
    """Read-only historical series for one verified pond. Never live data."""

    pond_id: str = Field(description="Pond identifier from the verified series.")
    data_mode: Literal["historical_replay"] = Field(
        default="historical_replay",
        description="Fixed at the response boundary; never a live sensor mode.",
    )
    is_live: Literal[False] = Field(
        default=False,
        description="Fixed at the response boundary; this is recorded history.",
    )
    source: SeriesSource = Field(description="Dataset provenance labels.")
    timestamp_clock: SeriesTimestampClock = Field(
        description="Source clock label and timezone status."
    )
    available_pond_count: int = Field(
        description="Number of verified ponds in the pinned archive."
    )
    record_count: int = Field(description="Number of records in this pond series.")
    latest: list[LatestParameterValue] = Field(
        description="Latest-value results for DO, pH and temperature, in fixed order."
    )
    records: list[SeriesRecord] = Field(
        description="All verified records in original source order."
    )
