"""Live weather context API (Task 7).

Weather is external context only. This route reads the configured
WeatherAPI.com integration through the backend. It does not touch the live pond
database, the historical FWI archive, alert thresholds or the experimental
forecast, and it never returns or logs the provider API key.

When the provider is not configured or cannot be reached, the route returns a
clearly labelled simulated demo payload with a machine-readable reason.
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, status

from app.schemas.weather import WeatherResponse
from app.weather.config import WeatherConfigError, normalise_location
from app.weather.service import get_weather

router = APIRouter(tags=["weather"])


@router.get(
    "/weather/current",
    response_model=WeatherResponse,
    summary="Return current weather context for the configured location.",
)
def current_weather(location: str | None = Query(default=None)) -> WeatherResponse:
    if location is not None:
        try:
            normalise_location(location)
        except WeatherConfigError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc
    return get_weather(location)
