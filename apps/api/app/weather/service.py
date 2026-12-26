"""Weather context service for the live weather dashboard (Task 7).

The service normalizes WeatherAPI.com responses into a stable schema, caches
them for a bounded time, and falls back to clearly labelled deterministic demo
weather when the provider is not configured or cannot be reached.

It never writes weather into the live pond database, the historical FWI archive
or the experimental forecast input. It never invents a provider observation
timestamp.
"""

from __future__ import annotations

import logging
import math
from datetime import UTC, datetime, timedelta
from typing import Any

from app.schemas.weather import (
    WEATHER_NOTE,
    WEATHER_SEPARATION_NOTE,
    WeatherCacheInfo,
    WeatherCurrent,
    WeatherForecastDay,
    WeatherLocation,
    WeatherProviderInfo,
    WeatherResponse,
    WeatherUnits,
)
from app.weather.cache import CachedWeather, cache_key, get_weather_cache
from app.weather.config import (
    DEFAULT_CACHE_TTL_SECONDS,
    MAX_STALE_SECONDS,
    WeatherConfig,
    get_weather_config,
    normalise_location,
)
from app.weather.provider import WeatherProviderError, fetch_weather_payload

logger = logging.getLogger(__name__)

LIVE_MESSAGE = "Live weather data from WeatherAPI.com."
CACHED_MESSAGE = "Cached live weather data from WeatherAPI.com."
STALE_MESSAGE = "Cached weather data from WeatherAPI.com. The provider is not reachable now."
DEMO_CONFIG_MESSAGE = (
    "WeatherAPI.com is not configured. Simulated demo weather is shown."
)
DEMO_ERROR_MESSAGE = (
    "WeatherAPI.com could not be reached. Simulated demo weather is shown."
)

LIVE_LIMITATIONS = [
    "Weather is external context data. It is not a pond sensor measurement.",
    "Air temperature is not pond water temperature.",
    "Weather values are not used by the experimental forecast or by alert thresholds.",
    "Provider data is cached in the backend for a short time to avoid unnecessary calls.",
]
STALE_LIMITATIONS = [
    "Weather is external context data. It is not a pond sensor measurement.",
    "Air temperature is not pond water temperature.",
    "Weather values are not used by the experimental forecast or by alert thresholds.",
    "Provider data is cached and stale. The retrieval time is the original retrieval time.",
]
DEMO_LIMITATIONS = [
    "Weather is external context data. It is not a pond sensor measurement.",
    "Air temperature is not pond water temperature.",
    "Weather values are not used by the experimental forecast or by alert thresholds.",
    "Simulated demo weather is shown. It is not a WeatherAPI.com observation "
    "and it has no provider observation time.",
]

DEMO_CONDITION_TEXT = "Partly cloudy"
DEMO_CONDITION_CODE = 1003
DEMO_CURRENT_VALUES: dict[str, Any] = {
    "is_day": True,
    "air_temperature_c": 29.4,
    "feels_like_c": 31.2,
    "humidity_percent": 64.0,
    "wind_kph": 12.0,
    "wind_direction": "SW",
    "wind_degree": 225.0,
    "pressure_mb": 1012.0,
    "precipitation_mm": 0.0,
    "cloud_percent": 40.0,
    "uv_index": 6.0,
}
DEMO_FORECAST_DAYS: tuple[tuple[str, int, float, float, float, float, float], ...] = (
    ("Sunny", 1000, 31.2, 19.8, 25.4, 10.0, 0.0),
    ("Partly cloudy", 1003, 32.0, 20.4, 26.1, 20.0, 0.6),
    ("Patchy rain nearby", 1063, 29.6, 19.2, 24.2, 40.0, 3.4),
)


def _iso_utc(moment: datetime) -> str:
    return moment.astimezone(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    result = float(value)
    return result if math.isfinite(result) else None


def _integer(value: Any) -> int | None:
    number = _number(value)
    if number is None or number != int(number):
        return None
    return int(number)


def _text(value: Any) -> str | None:
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


def _boolean(value: Any) -> bool | None:
    if isinstance(value, bool):
        return value
    if isinstance(value, int) and value in (0, 1):
        return bool(value)
    return None


def _observed_at_iso(epoch: Any) -> str | None:
    """Convert the provider epoch observation timestamp to UTC ISO text.

    If the provider does not supply a usable epoch timestamp, no observation
    timestamp is shown. It is never guessed.
    """
    seconds = _integer(epoch)
    if seconds is None or seconds <= 0:
        return None
    try:
        moment = datetime.fromtimestamp(seconds, UTC)
    except (OverflowError, OSError, ValueError):
        return None
    return _iso_utc(moment)


def _current(block: dict[str, Any]) -> WeatherCurrent:
    condition = block.get("condition")
    condition_block = condition if isinstance(condition, dict) else {}
    return WeatherCurrent(
        observed_at=_observed_at_iso(block.get("last_updated_epoch")),
        condition_text=_text(condition_block.get("text")),
        condition_code=_integer(condition_block.get("code")),
        is_day=_boolean(block.get("is_day")),
        air_temperature_c=_number(block.get("temp_c")),
        feels_like_c=_number(block.get("feelslike_c")),
        humidity_percent=_number(block.get("humidity")),
        wind_kph=_number(block.get("wind_kph")),
        wind_direction=_text(block.get("wind_dir")),
        wind_degree=_number(block.get("wind_degree")),
        pressure_mb=_number(block.get("pressure_mb")),
        precipitation_mm=_number(block.get("precip_mm")),
        cloud_percent=_number(block.get("cloud")),
        uv_index=_number(block.get("uv")),
    )


def _forecast(payload: dict[str, Any], limit: int) -> list[WeatherForecastDay]:
    forecast_block = payload.get("forecast")
    if not isinstance(forecast_block, dict):
        return []
    days = forecast_block.get("forecastday")
    if not isinstance(days, list):
        return []

    result: list[WeatherForecastDay] = []
    for entry in days[:limit]:
        if not isinstance(entry, dict):
            continue
        date = _text(entry.get("date"))
        if date is None:
            continue
        day = entry.get("day")
        day_block = day if isinstance(day, dict) else {}
        condition = day_block.get("condition")
        condition_block = condition if isinstance(condition, dict) else {}
        result.append(
            WeatherForecastDay(
                date=date,
                condition_text=_text(condition_block.get("text")),
                condition_code=_integer(condition_block.get("code")),
                max_temperature_c=_number(day_block.get("maxtemp_c")),
                min_temperature_c=_number(day_block.get("mintemp_c")),
                avg_temperature_c=_number(day_block.get("avgtemp_c")),
                chance_of_rain_percent=_number(day_block.get("daily_chance_of_rain")),
                total_precipitation_mm=_number(day_block.get("totalprecip_mm")),
            )
        )
    return result


def _location_block(payload: dict[str, Any], requested: str) -> WeatherLocation:
    location = payload.get("location")
    block = location if isinstance(location, dict) else {}
    return WeatherLocation(
        requested=requested,
        resolved_name=_text(block.get("name")),
        region=_text(block.get("region")),
        country=_text(block.get("country")),
        latitude=_number(block.get("lat")),
        longitude=_number(block.get("lon")),
        timezone=_text(block.get("tz_id")),
        provider_local_time=_text(block.get("localtime")),
    )


def _normalize_provider_payload(
    payload: dict[str, Any],
    requested: str,
    retrieved_at: datetime,
    config: WeatherConfig,
) -> WeatherResponse:
    current_block = payload.get("current")
    current_source = current_block if isinstance(current_block, dict) else {}
    return WeatherResponse(
        provider=WeatherProviderInfo(),
        location=_location_block(payload, requested),
        current=_current(current_source),
        forecast=_forecast(payload, config.forecast_days),
        units=WeatherUnits(),
        data_mode="live_provider",
        data_status="live",
        is_live=True,
        is_simulated=False,
        provider_configured=True,
        fallback_reason=None,
        message=LIVE_MESSAGE,
        retrieved_at=_iso_utc(retrieved_at),
        cache=WeatherCacheInfo(
            served_from_cache=False,
            cache_age_seconds=0.0,
            cache_ttl_seconds=config.cache_ttl_seconds,
            stale=False,
        ),
        limitations=list(LIVE_LIMITATIONS),
        note=WEATHER_NOTE,
        separation_note=WEATHER_SEPARATION_NOTE,
    )


def _with_cache_state(
    cached: WeatherResponse,
    data_status: str,
    age_seconds: float,
    config: WeatherConfig,
    message: str,
    fallback_reason: str | None,
) -> WeatherResponse:
    return cached.model_copy(
        update={
            "data_status": data_status,
            "message": message,
            "fallback_reason": fallback_reason,
            "limitations": list(STALE_LIMITATIONS if data_status == "stale" else LIVE_LIMITATIONS),
            "cache": WeatherCacheInfo(
                served_from_cache=True,
                cache_age_seconds=round(age_seconds, 3),
                cache_ttl_seconds=config.cache_ttl_seconds,
                stale=data_status == "stale",
            ),
        }
    )


def _demo_weather(
    requested: str,
    config: WeatherConfig,
    reason: str,
    now: datetime,
) -> WeatherResponse:
    today = now.astimezone(UTC).date()
    forecast: list[WeatherForecastDay] = []
    for index, (
        condition,
        code,
        maximum,
        minimum,
        average,
        rain_chance,
        precipitation,
    ) in enumerate(DEMO_FORECAST_DAYS[: config.forecast_days]):
        forecast.append(
            WeatherForecastDay(
                date=(today + timedelta(days=index)).isoformat(),
                condition_text=condition,
                condition_code=code,
                max_temperature_c=maximum,
                min_temperature_c=minimum,
                avg_temperature_c=average,
                chance_of_rain_percent=rain_chance,
                total_precipitation_mm=precipitation,
            )
        )

    configured = config.configured
    return WeatherResponse(
        provider=WeatherProviderInfo(),
        location=WeatherLocation(requested=requested),
        current=WeatherCurrent(
            observed_at=None,
            condition_text=DEMO_CONDITION_TEXT,
            condition_code=DEMO_CONDITION_CODE,
            **DEMO_CURRENT_VALUES,
        ),
        forecast=forecast,
        units=WeatherUnits(),
        data_mode="simulated_demo",
        data_status="demo",
        is_live=False,
        is_simulated=True,
        provider_configured=configured,
        fallback_reason=reason,
        message=DEMO_CONFIG_MESSAGE if not configured else DEMO_ERROR_MESSAGE,
        retrieved_at=None,
        cache=WeatherCacheInfo(
            served_from_cache=False,
            cache_age_seconds=None,
            cache_ttl_seconds=config.cache_ttl_seconds,
            stale=False,
        ),
        limitations=list(DEMO_LIMITATIONS),
        note=WEATHER_NOTE,
        separation_note=WEATHER_SEPARATION_NOTE,
    )


def get_weather(
    location: str | None = None,
    *,
    now: datetime | None = None,
) -> WeatherResponse:
    """Return weather context for one requested location.

    Order of resolution:

    1. a fresh cache entry (no provider call),
    2. one provider request, cached on success,
    3. a stale cache entry when the provider fails,
    4. clearly labelled deterministic demo weather.
    """
    config = get_weather_config()
    requested = normalise_location(location if location is not None else config.location)
    moment = now if now is not None else datetime.now(UTC)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)

    cache = get_weather_cache()
    key = cache_key(requested)
    entry = cache.get(key)

    def age_of(cached_entry: CachedWeather) -> float:
        return max(0.0, (moment - cached_entry.retrieved_at).total_seconds())

    if entry is not None:
        age = age_of(entry)
        if age <= config.cache_ttl_seconds:
            cached_response = entry.response
            assert isinstance(cached_response, WeatherResponse)
            return _with_cache_state(
                cached_response,
                "cached",
                age,
                config,
                CACHED_MESSAGE,
                None,
            )

    if config.api_key is None:
        return _demo_weather(requested, config, "provider_not_configured", moment)

    try:
        payload = fetch_weather_payload(
            requested,
            config.api_key,
            config.forecast_days,
            config.timeout_seconds,
        )
    except WeatherProviderError as error:
        logger.warning(
            "Weather provider request failed: category=%s location=%r",
            error.category,
            requested,
        )
        if entry is not None:
            age = age_of(entry)
            if age <= MAX_STALE_SECONDS:
                cached_response = entry.response
                assert isinstance(cached_response, WeatherResponse)
                return _with_cache_state(
                    cached_response,
                    "stale",
                    age,
                    config,
                    STALE_MESSAGE,
                    error.category,
                )
        return _demo_weather(requested, config, error.category, moment)

    response = _normalize_provider_payload(payload, requested, moment, config)
    cache.set(key, CachedWeather(response=response, retrieved_at=moment))
    return response


def cache_ttl_seconds() -> float:
    try:
        return get_weather_config().cache_ttl_seconds
    except Exception:  # noqa: BLE001 - a config problem must not break reporting
        return DEFAULT_CACHE_TTL_SECONDS
