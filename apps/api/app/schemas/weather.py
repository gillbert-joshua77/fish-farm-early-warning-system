"""Response models for the live weather context API (Task 7).

Weather is external context information. It is not pond sensor data, it is not
mixed into the live pond timeline or the historical FWI archive, and it is never
used by the Task 6 forecast. This contract is desktop-internal; it does not
change the Track A-B v1.0.0 contract, A4 alert thresholds or farmer guidance.

Every response keeps provider observation time separate from retrieval time, and
an unavailable or demo response never carries a provider observation timestamp.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

PROVIDER_NAME = "WeatherAPI.com"
PROVIDER_DOCS_URL = "https://www.weatherapi.com/docs/"
PROVIDER_ATTRIBUTION = "Weather data by WeatherAPI.com"

WEATHER_NOTE = (
    "Weather data is external context only. It is not pond sensor data, it is "
    "not pond water temperature, and it is not used by the experimental "
    "forecast."
)
WEATHER_SEPARATION_NOTE = (
    "Weather stays separate from the live pond timeline and the historical FWI "
    "archive. No weather value is written into pond sensor data, alert "
    "thresholds or Task 6 forecast input."
)

WEATHER_UNITS = {
    "temperature": "°C",
    "wind_speed": "km/h",
    "pressure": "mb",
    "precipitation": "mm",
    "humidity": "%",
}


class WeatherProviderInfo(BaseModel):
    name: str = PROVIDER_NAME
    docs_url: str = PROVIDER_DOCS_URL
    attribution: str = PROVIDER_ATTRIBUTION


class WeatherLocation(BaseModel):
    requested: str
    resolved_name: str | None = None
    region: str | None = None
    country: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    timezone: str | None = None
    provider_local_time: str | None = None


class WeatherCurrent(BaseModel):
    # Provider observation timestamp, converted to UTC. Null for demo data.
    observed_at: str | None = None
    condition_text: str | None = None
    condition_code: int | None = None
    is_day: bool | None = None
    air_temperature_c: float | None = None
    feels_like_c: float | None = None
    humidity_percent: float | None = None
    wind_kph: float | None = None
    wind_direction: str | None = None
    wind_degree: float | None = None
    pressure_mb: float | None = None
    precipitation_mm: float | None = None
    cloud_percent: float | None = None
    uv_index: float | None = None


class WeatherForecastDay(BaseModel):
    date: str
    condition_text: str | None = None
    condition_code: int | None = None
    max_temperature_c: float | None = None
    min_temperature_c: float | None = None
    avg_temperature_c: float | None = None
    chance_of_rain_percent: float | None = None
    total_precipitation_mm: float | None = None


class WeatherUnits(BaseModel):
    temperature: str = WEATHER_UNITS["temperature"]
    wind_speed: str = WEATHER_UNITS["wind_speed"]
    pressure: str = WEATHER_UNITS["pressure"]
    precipitation: str = WEATHER_UNITS["precipitation"]
    humidity: str = WEATHER_UNITS["humidity"]


class WeatherCacheInfo(BaseModel):
    served_from_cache: bool = False
    cache_age_seconds: float | None = None
    cache_ttl_seconds: float
    stale: bool = False


class WeatherResponse(BaseModel):
    provider: WeatherProviderInfo = Field(default_factory=WeatherProviderInfo)
    location: WeatherLocation
    current: WeatherCurrent = Field(default_factory=WeatherCurrent)
    forecast: list[WeatherForecastDay] = Field(default_factory=list)
    units: WeatherUnits = Field(default_factory=WeatherUnits)
    # live_provider: values come from the provider. simulated_demo: values are
    # deterministic demo values and are never presented as provider data.
    data_mode: Literal["live_provider", "simulated_demo"]
    data_status: Literal["live", "cached", "stale", "demo"]
    is_live: bool
    is_simulated: bool
    is_pond_measurement: Literal[False] = False
    provider_configured: bool
    # Machine-readable reason for a demo or stale payload. Null when live.
    fallback_reason: str | None = None
    message: str
    # Retrieval timestamp of the provider data. Null for demo data.
    retrieved_at: str | None = None
    cache: WeatherCacheInfo
    limitations: list[str] = Field(default_factory=list)
    note: str = WEATHER_NOTE
    separation_note: str = WEATHER_SEPARATION_NOTE
