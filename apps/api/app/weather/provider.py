"""WeatherAPI.com HTTP client (Task 7).

The API key is sent as a query parameter by the provider's design, so the
authenticated URL is never logged, raised or returned. Every error carries only
a fixed message and a machine-readable category.
"""

from __future__ import annotations

import json
import socket
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

PROVIDER_NAME = "WeatherAPI.com"
PROVIDER_API_BASE = "https://api.weatherapi.com/v1/forecast.json"
MAX_RESPONSE_BYTES = 2_000_000

# Fixed, credential-free error messages per category.
ERROR_MESSAGES = {
    "provider_not_configured": "Weather provider API key is not configured.",
    "invalid_location": "Weather provider could not match the requested location.",
    "rate_limited": "Weather provider quota or rate limit was reached.",
    "unauthorized": "Weather provider rejected the configured API key.",
    "timeout": "Weather provider did not respond in time.",
    "network_error": "Weather provider could not be reached.",
    "provider_error": "Weather provider returned an error.",
    "invalid_response": "Weather provider returned an unexpected response.",
}


class WeatherProviderError(Exception):
    """A provider failure with a fixed category and a credential-free message."""

    def __init__(self, category: str) -> None:
        if category not in ERROR_MESSAGES:
            category = "provider_error"
        self.category = category
        super().__init__(ERROR_MESSAGES[category])


def redact_api_key(text: str, api_key: str | None) -> str:
    """Replace any occurrence of the API key with a redaction marker."""
    if not api_key:
        return text
    return text.replace(api_key, "[REDACTED]")


def build_forecast_url(location: str, api_key: str, days: int) -> str:
    """Build the provider request URL. Never log or return this to the desktop."""
    query = urllib.parse.urlencode(
        {
            "key": api_key,
            "q": location,
            "days": days,
            "aqi": "no",
            "alerts": "no",
            "lang": "en",
        }
    )
    return f"{PROVIDER_API_BASE}?{query}"


def http_get_json(url: str, timeout: float) -> dict[str, Any]:
    """Perform one GET request and return the decoded JSON object.

    This is the only function that touches the network. Tests replace it to
    avoid external internet access.
    """
    request = urllib.request.Request(
        url,
        headers={"Accept": "application/json", "User-Agent": "FINORA-weather/1.0"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310
            raw = response.read(MAX_RESPONSE_BYTES + 1)
    except urllib.error.HTTPError as exc:
        body = b""
        try:
            body = exc.read(MAX_RESPONSE_BYTES)
        except Exception:  # noqa: BLE001 - body is only used for error mapping
            body = b""
        raise WeatherProviderError(_map_http_error(exc.code, body)) from None
    except (TimeoutError, socket.timeout):  # noqa: UP041 - socket.timeout may differ
        raise WeatherProviderError("timeout") from None
    except urllib.error.URLError as exc:
        reason = getattr(exc, "reason", None)
        if isinstance(reason, (TimeoutError, socket.timeout)):
            raise WeatherProviderError("timeout") from None
        raise WeatherProviderError("network_error") from None
    except OSError:
        raise WeatherProviderError("network_error") from None

    if len(raw) > MAX_RESPONSE_BYTES:
        raise WeatherProviderError("invalid_response")
    try:
        payload = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise WeatherProviderError("invalid_response") from None
    if not isinstance(payload, dict):
        raise WeatherProviderError("invalid_response")
    return payload


def _map_http_error(status_code: int, body: bytes) -> str:
    if status_code == 429:
        return "rate_limited"
    if status_code in (401, 403):
        return "unauthorized"
    provider_code = _error_code_from_body(body)
    if status_code == 400:
        if provider_code in (2006, 2007, 2008, 2009):
            return "unauthorized"
        return "invalid_location"
    if status_code >= 500:
        return "provider_error"
    return "provider_error"


def _error_code_from_body(body: bytes) -> int | None:
    if not body:
        return None
    try:
        decoded = json.loads(body.decode("utf-8", errors="ignore"))
    except (json.JSONDecodeError, ValueError):
        return None
    if not isinstance(decoded, dict):
        return None
    error = decoded.get("error")
    if not isinstance(error, dict):
        return None
    code = error.get("code")
    if isinstance(code, int) and not isinstance(code, bool):
        return code
    return None


def fetch_weather_payload(
    location: str,
    api_key: str,
    days: int,
    timeout: float,
) -> dict[str, Any]:
    """Fetch the raw provider payload for one location."""
    if not api_key:
        raise WeatherProviderError("provider_not_configured")
    url = build_forecast_url(location, api_key, days)
    payload = http_get_json(url, timeout)
    if "error" in payload:
        error = payload.get("error")
        code = error.get("code") if isinstance(error, dict) else None
        if code in (2006, 2007, 2008, 2009):
            raise WeatherProviderError("unauthorized")
        if code in (1006, 1003, 1002, 1005):
            raise WeatherProviderError("invalid_location")
        raise WeatherProviderError("provider_error")
    if not isinstance(payload.get("location"), dict) or not isinstance(
        payload.get("current"), dict
    ):
        raise WeatherProviderError("invalid_response")
    return payload
