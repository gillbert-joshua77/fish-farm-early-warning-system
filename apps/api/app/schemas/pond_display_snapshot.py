"""Pydantic models for the Track A–B Data Interface Contract v1.0.0.

Defines the ``pond_display_snapshot`` envelope that Laptop A produces and
Laptop B consumes. Only ``historical_replay`` is authorised for this sprint.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

CONTRACT_VERSION: str = "1.0.0"
MESSAGE_TYPE: str = "pond_display_snapshot"

SUPPORTED_MODES = Literal[
    "historical_replay",
    "scenario_simulation",
    "experimental_forecast",
]
READING_STATUSES = Literal[
    "available",
    "missing",
    "unreliable",
    "unavailable",
]
WEATHER_STATUSES = Literal[
    "available",
    "stale",
    "unavailable",
    "not_requested",
    "simulated",
]
WEATHER_MODES = Literal[
    "live_observation",
    "forecast",
    "scenario_simulation",
    "not_available",
]


class StrictModel(BaseModel):
    """Base model that rejects unknown fields."""

    model_config = ConfigDict(extra="forbid")


class PondContext(StrictModel):
    """Stable demo pond identity and production-system context."""

    pond_id: str = Field(min_length=1)
    display_name: str | None = None
    species: str | None = None
    life_stage: str | None = None
    production_system: str | None = None


class DataContext(StrictModel):
    """Mode, source labels, replay clock and flags."""

    mode: SUPPORTED_MODES
    source_type: str = Field(min_length=1)
    source_label: str = Field(min_length=1)
    source_reference: str = Field(min_length=1)
    recorded_at: str | None = None
    replay_clock: str | None = None
    is_confirmed: bool = False
    is_simulated: bool = False
    # Additive: makes source timezone uncertainty explicit without inventing an offset.
    timezone_status: Literal["unverified", "verified"] | None = None


class Reading(StrictModel):
    """One parameter reading in the snapshot."""

    value: float | None = None
    unit: str = Field(min_length=1)
    status: READING_STATUSES
    observed_at: str | None = None
    depth_m: float | None = None
    qc_status: str = Field(min_length=1)


class Readings(StrictModel):
    """The three contracted water-quality readings."""

    dissolved_oxygen_mg_l: Reading
    ph: Reading
    temperature_c: Reading


class WeatherContext(StrictModel):
    """Weather context — separate from pond readings."""

    status: WEATHER_STATUSES
    mode: WEATHER_MODES
    provider: str | None = None
    location_label: str | None = None
    observed_at: str | None = None
    forecast_for: str | None = None
    air_temperature_c: float | None = None
    rainfall_mm: float | None = None
    condition_text: str | None = None
    is_separate_from_pond_readings: bool = True


class AlertPreview(StrictModel):
    """Optional backend-supplied alert summary only."""

    status: str
    evaluated_parameter: str | None = None
    overall_preview_state: str
    state_counts: dict[str, int]
    data_mode: SUPPORTED_MODES
    is_confirmed: bool = False
    summary_only: bool = True


class ForecastPreview(StrictModel):
    """Optional experimental forecast preview."""

    status: str
    mode: Literal["experimental_forecast"] = "experimental_forecast"
    parameter: str | None = None
    value: float | None = None
    unit: str | None = None
    forecast_for: str | None = None
    model_label: str | None = None
    is_confirmed: bool = False


class ScenarioVisual(StrictModel):
    """Optional simulated visual preset."""

    status: str
    category: str | None = None
    visual_preset: str | None = None
    label: Literal["SIMULATED"] = "SIMULATED"
    is_simulated: bool = True
    not_a_measurement: bool = True


class PondDisplaySnapshot(StrictModel):
    """Top-level contract v1.0.0 envelope."""

    contract_version: Literal["1.0.0"] = CONTRACT_VERSION
    message_type: Literal["pond_display_snapshot"] = MESSAGE_TYPE
    message_id: str = Field(min_length=1)
    created_at: str = Field(min_length=1)
    pond: PondContext
    data_context: DataContext
    readings: Readings
    weather_context: WeatherContext
    alert_preview: AlertPreview | None = None
    forecast_preview: ForecastPreview | None = None
    scenario_visual: ScenarioVisual | None = None
