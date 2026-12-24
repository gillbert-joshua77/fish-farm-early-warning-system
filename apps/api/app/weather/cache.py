"""Small in-process cache for normalized weather responses (Task 7).

The cache prevents a provider request on every UI render or poll. It is
process-local, bounded to a few locations, and thread-safe.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass
from datetime import datetime

MAX_ENTRIES = 8


@dataclass(frozen=True)
class CachedWeather:
    response: object  # app.schemas.weather.WeatherResponse
    retrieved_at: datetime


class WeatherCache:
    def __init__(self, max_entries: int = MAX_ENTRIES) -> None:
        self._lock = threading.Lock()
        self._entries: dict[str, CachedWeather] = {}
        self._max_entries = max_entries

    def get(self, key: str) -> CachedWeather | None:
        with self._lock:
            return self._entries.get(key)

    def set(self, key: str, entry: CachedWeather) -> None:
        with self._lock:
            if key not in self._entries and len(self._entries) >= self._max_entries:
                oldest_key = min(
                    self._entries,
                    key=lambda existing: self._entries[existing].retrieved_at,
                )
                del self._entries[oldest_key]
            self._entries[key] = entry

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()


_CACHE = WeatherCache()

# Location keys are case-insensitive so "Rajkot,India" and "rajkot,india" share
# one cache entry.
def cache_key(location: str) -> str:
    return " ".join(location.lower().split())


def get_weather_cache() -> WeatherCache:
    return _CACHE


def reset_weather_cache() -> None:
    _CACHE.clear()
