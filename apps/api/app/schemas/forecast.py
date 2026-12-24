"""Response models for the experimental active-pond forecast API.

This contract is desktop-internal. It is not part of the Track A–B v1.0.0
contract, and it does not change A4.2/A4.3 alert logic or thresholds. Forecast
values are separate from measured readings. An unavailable forecast always says
why, and never shows a number.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

FORECAST_DATA_MODE = "simulated_demo_stream"
FORECAST_NOTE = (
    "Experimental baseline forecast computed from the simulated demo input "
    "window. This is not a measured reading, not a biological threshold and not "
    "a production-validated model."
)


class ParameterForecast(BaseModel):
    parameter: Literal["dissolved_oxygen_mg_l", "ph", "temperature_c"]
    unit: str
    method: str
    method_label: str
    model_version: str
    horizon_hours: int
    status: Literal["ok", "unavailable"]
    # Value is exposed only when status is "ok".
    value: float | None = None
    unavailable_reason: str | None = None
    forecast_origin: str | None = None
    target_time: str | None = None
    window_start: str | None = None
    window_end: str | None = None
    input_observation_count: int
    excluded_missing: int
    excluded_unreliable: int
    excluded_invalid: int
    used_fallback: bool
    fallback_reason: str | None = None
    is_experimental: bool = True


class ForecastResponse(BaseModel):
    pond_id: str
    data_mode: Literal["simulated_demo_stream"] = FORECAST_DATA_MODE
    is_simulated: Literal[True] = True
    is_physical_sensor: Literal[False] = False
    source: str
    source_label: str
    generated_at: str
    horizon_hours: int
    method: str
    method_label: str
    model_version: str
    max_input_age_minutes: float
    selected_on_split: Literal["validation"] = "validation"
    is_experimental: Literal[True] = True
    stored_reading_count: int = 0
    forecasts: list[ParameterForecast] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    note: str = FORECAST_NOTE
