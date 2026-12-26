"""Backend tests for the live weather context integration (Task 7).

All provider HTTP calls are mocked. No test needs a real API key or internet
access.
"""

from __future__ import annotations

import io
import urllib.error
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient

from app.live.config import LIVE_DB_ENV
from app.live.db import dispose_live_engine, init_live_db
from app.live.store import recent_readings
from app.main import app
from app.weather.cache import get_weather_cache, reset_weather_cache
from app.weather.config import (
    DEFAULT_CACHE_TTL_SECONDS,
    DEFAULT_FORECAST_DAYS,
    DEFAULT_TIMEOUT_SECONDS,
    DEFAULT_WEATHER_LOCATION,
    MAX_STALE_SECONDS,
    WeatherConfig,
    WeatherConfigError,
    normalise_location,
)
from app.weather.provider import (
    WeatherProviderError,
    build_forecast_url,
    http_get_json,
    redact_api_key,
)
from app.weather.service import get_weather

TEST_KEY = "test-weather-key-0000"
NOW = datetime(2026, 12, 23, 6, 0, tzinfo=UTC)

PROVIDER_PAYLOAD: dict[str, Any] = {
    "location": {
        "name": "Rajkot",
        "region": "Gujarat",
        "country": "India",
        "lat": 22.3,
        "lon": 70.8,
        "tz_id": "Asia/Kolkata",
        "localtime": "2026-12-23 11:30",
    },
    "current": {
        "last_updated_epoch": 1766482200,
        "last_updated": "2026-12-23 11:30",
        "temp_c": 29.4,
        "feelslike_c": 31.2,
        "humidity": 64,
        "wind_kph": 12.0,
        "wind_dir": "SW",
        "wind_degree": 225,
        "pressure_mb": 1012.0,
        "precip_mm": 0.0,
        "cloud": 40,
        "uv": 6.0,
        "is_day": 1,
        "condition": {"text": "Partly cloudy", "code": 1003},
    },
    "forecast": {
        "forecastday": [
            {
                "date": "2026-12-23",
                "day": {
                    "maxtemp_c": 31.2,
                    "mintemp_c": 19.8,
                    "avgtemp_c": 25.4,
                    "daily_chance_of_rain": 10,
                    "totalprecip_mm": 0.0,
                    "condition": {"text": "Sunny", "code": 1000},
                },
            },
            {
                "date": "2026-12-24",
                "day": {
                    "maxtemp_c": 32.0,
                    "mintemp_c": 20.4,
                    "avgtemp_c": 26.1,
                    "daily_chance_of_rain": 20,
                    "totalprecip_mm": 0.6,
                    "condition": {"text": "Partly cloudy", "code": 1003},
                },
            },
            {
                "date": "2026-12-25",
                "day": {
                    "maxtemp_c": 29.6,
                    "mintemp_c": 19.2,
                    "avgtemp_c": 24.2,
                    "daily_chance_of_rain": 40,
                    "totalprecip_mm": 3.4,
                    "condition": {"text": "Patchy rain nearby", "code": 1063},
                },
            },
        ]
    },
}


def configure(
    monkeypatch: pytest.MonkeyPatch,
    *,
    key: str | None = TEST_KEY,
    location: str | None = None,
    ttl: float | None = None,
    timeout: float | None = None,
) -> None:
    """Inject deterministic weather settings without reading local .env."""
    resolved_key = key.strip() if isinstance(key, str) and key.strip() else None
    config = WeatherConfig(
        api_key=resolved_key,
        location=location if location is not None else DEFAULT_WEATHER_LOCATION,
        cache_ttl_seconds=ttl if ttl is not None else DEFAULT_CACHE_TTL_SECONDS,
        timeout_seconds=timeout if timeout is not None else DEFAULT_TIMEOUT_SECONDS,
        forecast_days=DEFAULT_FORECAST_DAYS,
    )
    monkeypatch.setattr("app.weather.service.get_weather_config", lambda: config)


@pytest.fixture(autouse=True)
def clean_weather_state(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    reset_weather_cache()

    def block_live_transport(*args: Any, **kwargs: Any) -> Any:
        raise AssertionError("Live weather transport must be mocked in tests.")

    monkeypatch.setattr(
        "app.weather.provider.urllib.request.urlopen", block_live_transport
    )
    yield
    reset_weather_cache()


def test_weather_config_is_injected_without_reading_local_settings(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch, key=None)

    def fail_settings_read() -> None:
        raise AssertionError("local settings must not be read by weather tests")

    monkeypatch.setattr("app.weather.config.get_settings", fail_settings_read)
    response = get_weather(now=NOW)

    assert response.data_mode == "simulated_demo"
    assert response.fallback_reason == "provider_not_configured"


def fake_provider(
    monkeypatch: pytest.MonkeyPatch,
    payload: dict[str, Any] | None = None,
) -> list[str]:
    """Return the list of requested URLs and serve one fixed payload."""
    requests: list[str] = []

    def _fake(url: str, timeout: float) -> dict[str, Any]:
        requests.append(url)
        return payload if payload is not None else PROVIDER_PAYLOAD

    monkeypatch.setattr("app.weather.provider.http_get_json", _fake)
    return requests


def failing_provider(
    monkeypatch: pytest.MonkeyPatch,
    category: str,
) -> list[str]:
    requests: list[str] = []

    def _fake(url: str, timeout: float) -> dict[str, Any]:
        requests.append(url)
        raise WeatherProviderError(category)

    monkeypatch.setattr("app.weather.provider.http_get_json", _fake)
    return requests


def test_live_provider_response_is_normalized_with_units(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch)
    requests = fake_provider(monkeypatch)

    response = get_weather(now=NOW)

    assert len(requests) == 1
    assert response.provider.name == "WeatherAPI.com"
    assert response.data_mode == "live_provider"
    assert response.data_status == "live"
    assert response.is_live is True
    assert response.is_simulated is False
    assert response.is_pond_measurement is False
    assert response.provider_configured is True
    assert response.fallback_reason is None
    assert response.location.requested == "Rajkot, Gujarat, India"
    assert response.location.resolved_name == "Rajkot"
    assert response.location.country == "India"
    assert response.location.latitude == pytest.approx(22.3)
    assert response.current.air_temperature_c == pytest.approx(29.4)
    assert response.current.humidity_percent == pytest.approx(64.0)
    assert response.current.wind_kph == pytest.approx(12.0)
    assert response.current.condition_text == "Partly cloudy"
    assert response.units.temperature == "°C"
    assert response.units.wind_speed == "km/h"
    assert response.units.pressure == "mb"
    assert response.units.precipitation == "mm"
    # Observation time comes from the provider; retrieval time is our own.
    assert response.current.observed_at is not None
    assert response.current.observed_at.endswith("Z")
    assert response.retrieved_at is not None
    assert response.retrieved_at.endswith("Z")
    assert response.current.observed_at != response.retrieved_at
    assert response.cache.served_from_cache is False
    assert response.cache.stale is False
    assert len(response.forecast) == 3
    assert response.forecast[0].date == "2026-12-23"
    assert response.forecast[0].max_temperature_c == pytest.approx(31.2)
    assert response.forecast[0].chance_of_rain_percent == pytest.approx(10.0)
    assert response.limitations
    assert "not pond sensor data" in response.note


def test_provider_request_uses_key_location_and_day_count(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch, location="Ahmedabad, India")
    requests = fake_provider(monkeypatch)

    response = get_weather(now=NOW)

    assert response.location.requested == "Ahmedabad, India"
    query = parse_qs(urlparse(requests[0]).query)
    assert query["key"] == [TEST_KEY]
    assert query["q"] == ["Ahmedabad, India"]
    assert query["days"] == ["3"]
    assert query["aqi"] == ["no"]
    assert query["alerts"] == ["no"]


def test_forecast_days_are_bounded(monkeypatch: pytest.MonkeyPatch) -> None:
    configure(monkeypatch)
    payload = {
        **PROVIDER_PAYLOAD,
        "forecast": {
            "forecastday": PROVIDER_PAYLOAD["forecast"]["forecastday"] * 4
        },
    }
    fake_provider(monkeypatch, payload)

    response = get_weather(now=NOW)

    assert len(response.forecast) == 3


def test_missing_observation_epoch_never_becomes_a_timestamp(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch)
    current = dict(PROVIDER_PAYLOAD["current"])
    current.pop("last_updated_epoch")
    fake_provider(monkeypatch, {**PROVIDER_PAYLOAD, "current": current})

    response = get_weather(now=NOW)

    assert response.data_status == "live"
    assert response.current.observed_at is None
    assert response.retrieved_at is not None


def test_missing_api_key_returns_labelled_demo_without_any_provider_call(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch, key=None)
    requests = fake_provider(monkeypatch)

    response = get_weather(now=NOW)

    assert requests == []
    assert response.data_mode == "simulated_demo"
    assert response.data_status == "demo"
    assert response.is_live is False
    assert response.is_simulated is True
    assert response.provider_configured is False
    assert response.fallback_reason == "provider_not_configured"
    assert response.current.observed_at is None
    assert response.retrieved_at is None
    assert response.current.air_temperature_c is not None
    assert response.location.requested == "Rajkot, Gujarat, India"
    assert response.location.resolved_name is None
    assert "not configured" in response.message
    assert all("not a WeatherAPI.com observation" in item for item in response.limitations[-1:])


def test_blank_api_key_is_treated_as_not_configured(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch, key="   ")
    requests = fake_provider(monkeypatch)

    response = get_weather(now=NOW)

    assert requests == []
    assert response.provider_configured is False
    assert response.fallback_reason == "provider_not_configured"


@pytest.mark.parametrize("location", ["", "   ", "x" * 200, "bad\nlocation"])
def test_invalid_location_input_is_rejected(location: str) -> None:
    with pytest.raises(WeatherConfigError):
        normalise_location(location)


def test_timeout_falls_back_to_demo(monkeypatch: pytest.MonkeyPatch) -> None:
    configure(monkeypatch)
    requests = failing_provider(monkeypatch, "timeout")

    response = get_weather(now=NOW)

    assert len(requests) == 1
    assert response.data_mode == "simulated_demo"
    assert response.data_status == "demo"
    assert response.provider_configured is True
    assert response.fallback_reason == "timeout"
    assert response.current.observed_at is None


@pytest.mark.parametrize(
    ("status_code", "body", "expected"),
    [
        (429, b"", "rate_limited"),
        (500, b"", "provider_error"),
        (503, b"", "provider_error"),
        (401, b"", "unauthorized"),
        (
            400,
            b'{"error": {"code": 1006, "message": "No matching location found."}}',
            "invalid_location",
        ),
        (
            400,
            b'{"error": {"code": 2008, "message": "Invalid API key."}}',
            "unauthorized",
        ),
    ],
)
def test_provider_http_errors_map_to_categories_and_fall_back_to_demo(
    monkeypatch: pytest.MonkeyPatch,
    status_code: int,
    body: bytes,
    expected: str,
) -> None:
    configure(monkeypatch)

    def _raise(url: str, timeout: float) -> dict[str, Any]:
        raise urllib.error.HTTPError(
            url,
            status_code,
            "Provider failure",
            {"Content-Type": "application/json"},
            io.BytesIO(body),
        )

    monkeypatch.setattr("app.weather.provider.urllib.request.urlopen", _raise)

    response = get_weather(now=NOW)

    assert response.data_status == "demo"
    assert response.fallback_reason == expected
    assert response.current.observed_at is None


def test_provider_error_body_and_key_are_not_exposed(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    configure(monkeypatch)
    body = (
        b'{"error": {"code": 1006, "message": "No matching location found for '
        + TEST_KEY.encode()
        + b'"}}'
    )

    def _raise(url: str, timeout: float) -> dict[str, Any]:
        raise urllib.error.HTTPError(
            url,
            400,
            f"Bad request for {url}",
            {"Content-Type": "application/json"},
            io.BytesIO(body),
        )

    monkeypatch.setattr("app.weather.provider.urllib.request.urlopen", _raise)

    with caplog.at_level("DEBUG"):
        response = get_weather(now=NOW)

    serialized = response.model_dump_json()
    assert TEST_KEY not in serialized
    assert "Bad request" not in serialized
    assert "No matching location" not in serialized
    assert TEST_KEY not in caplog.text
    assert response.fallback_reason == "invalid_location"
    assert redact_api_key(f"key={TEST_KEY}", TEST_KEY) == "key=[REDACTED]"


def test_unexpected_provider_shape_is_invalid_response(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch)
    fake_provider(monkeypatch, {"location": {"name": "Rajkot"}})

    response = get_weather(now=NOW)

    assert response.data_status == "demo"
    assert response.fallback_reason == "invalid_response"


def test_cache_prevents_repeated_provider_calls(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch)
    requests = fake_provider(monkeypatch)

    first = get_weather(now=NOW)
    second = get_weather(now=NOW + timedelta(minutes=2))

    assert len(requests) == 1
    assert first.data_status == "live"
    assert second.data_status == "cached"
    assert second.cache.served_from_cache is True
    assert second.cache.cache_age_seconds == pytest.approx(120.0)
    assert second.cache.stale is False
    assert second.retrieved_at == first.retrieved_at
    assert second.current.observed_at == first.current.observed_at


def test_cache_refreshes_after_ttl(monkeypatch: pytest.MonkeyPatch) -> None:
    configure(monkeypatch, ttl=60)
    requests = fake_provider(monkeypatch)

    get_weather(now=NOW)
    refreshed = get_weather(now=NOW + timedelta(seconds=61))

    assert len(requests) == 2
    assert refreshed.data_status == "live"
    assert refreshed.cache.served_from_cache is False


def test_provider_failure_serves_stale_cache_and_never_calls_it_live(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch, ttl=60)
    fake_provider(monkeypatch)

    first = get_weather(now=NOW)
    failing_provider(monkeypatch, "timeout")
    second = get_weather(now=NOW + timedelta(seconds=120))

    assert second.data_status == "stale"
    assert second.is_live is True
    assert second.is_simulated is False
    assert second.cache.served_from_cache is True
    assert second.cache.stale is True
    assert second.fallback_reason == "timeout"
    assert "not reachable" in second.message
    assert second.retrieved_at == first.retrieved_at
    assert second.current.observed_at == first.current.observed_at


def test_cache_older_than_stale_limit_falls_back_to_demo(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch, ttl=60)
    fake_provider(monkeypatch)
    get_weather(now=NOW)

    failing_provider(monkeypatch, "network_error")
    response = get_weather(now=NOW + timedelta(seconds=MAX_STALE_SECONDS + 60))

    assert response.data_status == "demo"
    assert response.fallback_reason == "network_error"
    assert response.current.observed_at is None


def test_provider_not_configured_category_is_never_requested(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch, key=None)

    def _explode(url: str, timeout: float) -> dict[str, Any]:
        raise AssertionError("provider must not be called without a key")

    monkeypatch.setattr("app.weather.provider.http_get_json", _explode)

    response = get_weather(now=NOW)

    assert response.fallback_reason == "provider_not_configured"


def test_weather_does_not_read_or_write_the_live_pond_timeline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch)
    fake_provider(monkeypatch)

    def _forbidden(*args: Any, **kwargs: Any) -> Any:
        raise AssertionError("weather must not touch the live pond store")

    monkeypatch.setattr("app.live.store.recent_readings", _forbidden)
    monkeypatch.setattr("app.live.store.count_readings", _forbidden)

    response = get_weather(now=NOW)

    assert response.data_mode == "live_provider"
    dumped = response.model_dump()
    assert "pond_id" not in dumped
    assert "readings" not in dumped
    assert dumped["is_pond_measurement"] is False


def test_provider_url_builder_keeps_the_key_on_the_backend_only() -> None:
    url = build_forecast_url("Rajkot", TEST_KEY, 3)

    assert url.startswith("https://api.weatherapi.com/v1/forecast.json?")
    assert "key=" in url
    # A provider error message must never carry the authenticated URL.
    error = WeatherProviderError("timeout")
    assert str(error) == "Weather provider did not respond in time."
    assert TEST_KEY not in str(error)


def test_http_get_json_rejects_non_json_body(monkeypatch: pytest.MonkeyPatch) -> None:
    class _Response:
        def __enter__(self) -> _Response:
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def read(self, size: int = -1) -> bytes:
            return b"<html>not json</html>"

    monkeypatch.setattr(
        "app.weather.provider.urllib.request.urlopen",
        lambda request, timeout: _Response(),
    )

    with pytest.raises(WeatherProviderError) as excinfo:
        http_get_json("https://api.weatherapi.com/v1/forecast.json", 1.0)

    assert excinfo.value.category == "invalid_response"


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv(
        "FISHFARM_DATABASE_URL",
        f"sqlite:///{(tmp_path / 'weather_api.db').as_posix()}",
    )
    monkeypatch.setenv(
        LIVE_DB_ENV,
        f"sqlite:///{(tmp_path / 'weather_live.db').as_posix()}",
    )
    monkeypatch.delenv("FINORA_LIVE_STREAM_ENABLED", raising=False)
    dispose_live_engine()
    init_live_db()
    with TestClient(app) as test_client:
        yield test_client
    dispose_live_engine()


def test_api_returns_live_weather_and_keeps_the_live_timeline_untouched(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch)
    fake_provider(monkeypatch)

    before = len(recent_readings("demo_active_pond_01", limit=10))
    response = client.get("/api/v1/weather/current")
    after = len(recent_readings("demo_active_pond_01", limit=10))

    assert response.status_code == 200
    payload = response.json()
    assert payload["data_mode"] == "live_provider"
    assert payload["data_status"] == "live"
    assert payload["provider"]["name"] == "WeatherAPI.com"
    assert payload["is_pond_measurement"] is False
    assert payload["current"]["air_temperature_c"] == pytest.approx(29.4)
    assert payload["units"]["temperature"] == "°C"
    assert payload["cache"]["cache_ttl_seconds"] == pytest.approx(600.0)
    assert TEST_KEY not in response.text
    assert before == after == 0


def test_api_returns_labelled_demo_without_a_key(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch, key=None)
    requests = fake_provider(monkeypatch)

    response = client.get("/api/v1/weather/current")

    assert requests == []
    assert response.status_code == 200
    payload = response.json()
    assert payload["data_mode"] == "simulated_demo"
    assert payload["data_status"] == "demo"
    assert payload["is_simulated"] is True
    assert payload["is_live"] is False
    assert payload["provider_configured"] is False
    assert payload["fallback_reason"] == "provider_not_configured"
    assert payload["current"]["observed_at"] is None
    assert payload["retrieved_at"] is None


@pytest.mark.parametrize("location", ["   ", "x" * 200])
def test_api_rejects_invalid_location(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    location: str,
) -> None:
    configure(monkeypatch, key=None)

    response = client.get("/api/v1/weather/current", params={"location": location})

    assert response.status_code == 400


def test_api_accepts_a_requested_location(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    configure(monkeypatch, key=None)

    response = client.get(
        "/api/v1/weather/current", params={"location": "Surat, Gujarat"}
    )

    assert response.status_code == 200
    assert response.json()["location"]["requested"] == "Surat, Gujarat"


def test_weather_cache_is_process_local() -> None:
    assert get_weather_cache() is get_weather_cache()
