"""Configuration for the live weather context integration (Task 7).

The WeatherAPI.com key is backend-only. It is read from the process environment
or from apps/api/.env (loaded by the app settings module). It is never sent to
the desktop app, logged, or written into source, tests or documentation.

The backend therefore supports the same two configuration paths as the rest of
the API:

* environment variables in the shell or process manager, and
* apps/api/.env, because app.config.Settings already loads that file.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.config import get_settings

WEATHER_API_KEY_ENV = "WEATHERAPI_API_KEY"
WEATHER_LOCATION_ENV = "FINORA_WEATHER_LOCATION"

DEFAULT_WEATHER_LOCATION = "Rajkot, Gujarat, India"
DEFAULT_CACHE_TTL_SECONDS = 600.0
MIN_CACHE_TTL_SECONDS = 60.0
MAX_CACHE_TTL_SECONDS = 3600.0
DEFAULT_TIMEOUT_SECONDS = 5.0
MIN_TIMEOUT_SECONDS = 1.0
MAX_TIMEOUT_SECONDS = 15.0
DEFAULT_FORECAST_DAYS = 3
MIN_FORECAST_DAYS = 1
MAX_FORECAST_DAYS = 3
# Cached provider data older than this is no longer shown; the dashboard then
# falls back to the labelled demo payload instead of an old observation.
MAX_STALE_SECONDS = 3600.0
MAX_LOCATION_LENGTH = 120


class WeatherConfigError(ValueError):
    """Raised for an invalid weather request input."""


@dataclass(frozen=True)
class WeatherConfig:
    api_key: str | None
    location: str
    cache_ttl_seconds: float
    timeout_seconds: float
    forecast_days: int

    @property
    def configured(self) -> bool:
        return self.api_key is not None


def _clamp(value: float | None, default: float, low: float, high: float) -> float:
    if value is None:
        return default
    if value < low or value > high:
        return default
    return value


def _clamp_int(value: int | None, default: int, low: int, high: int) -> int:
    if value is None:
        return default
    if value < low or value > high:
        return default
    return value


def normalise_location(value: str | None) -> str:
    """Return a safe requested location string, or raise for bad input."""
    if value is None:
        return DEFAULT_WEATHER_LOCATION
    text = value.strip()
    if not text:
        raise WeatherConfigError("Weather location must not be empty.")
    if len(text) > MAX_LOCATION_LENGTH:
        raise WeatherConfigError(
            f"Weather location must be at most {MAX_LOCATION_LENGTH} characters."
        )
    if any(character < " " for character in text):
        raise WeatherConfigError("Weather location must not contain control characters.")
    return text


def get_weather_config() -> WeatherConfig:
    settings = get_settings()
    api_key = (settings.weatherapi_api_key or "").strip() or None
    location = normalise_location(settings.weather_location)
    return WeatherConfig(
        api_key=api_key,
        location=location,
        cache_ttl_seconds=_clamp(
            settings.weather_cache_ttl_seconds,
            DEFAULT_CACHE_TTL_SECONDS,
            MIN_CACHE_TTL_SECONDS,
            MAX_CACHE_TTL_SECONDS,
        ),
        timeout_seconds=_clamp(
            settings.weather_timeout_seconds,
            DEFAULT_TIMEOUT_SECONDS,
            MIN_TIMEOUT_SECONDS,
            MAX_TIMEOUT_SECONDS,
        ),
        forecast_days=_clamp_int(
            settings.weather_forecast_days,
            DEFAULT_FORECAST_DAYS,
            MIN_FORECAST_DAYS,
            MAX_FORECAST_DAYS,
        ),
    )


def weather_api_key_configured() -> bool:
    """Report only whether a key is present. Never return or log the key."""
    return bool((get_settings().weatherapi_api_key or "").strip())
