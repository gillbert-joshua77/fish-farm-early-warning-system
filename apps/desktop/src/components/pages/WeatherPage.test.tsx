import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { I18nProvider } from "../../i18n/I18nProvider";
import type { WeatherResponse } from "../../lib/weather";
import type { WeatherViewState } from "../../hooks/useWeather";

const mockWeather = vi.hoisted(() => ({
  state: null as unknown,
}));

vi.mock("../../hooks/useWeather", () => ({
  useWeather: () => mockWeather.state,
}));

import WeatherPage from "./WeatherPage";

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

function render(): string {
  return renderToStaticMarkup(
    <I18nProvider storage={createMemoryStorage()}>
      <WeatherPage />
    </I18nProvider>,
  );
}

function count(html: string, text: string): number {
  return html.split(text).length - 1;
}

const DATA: WeatherResponse = {
  provider: {
    name: "WeatherAPI.com",
    docs_url: "https://www.weatherapi.com/docs/",
    attribution: "Weather data by WeatherAPI.com",
  },
  location: {
    requested: "Rajkot, Gujarat, India",
    resolved_name: "Rajkot",
    region: "Gujarat",
    country: "India",
    latitude: 22.3,
    longitude: 70.8,
    timezone: "Asia/Kolkata",
    provider_local_time: "2026-12-23 11:30",
  },
  current: {
    observed_at: "2026-12-23T06:00:00Z",
    condition_text: "Partly cloudy",
    condition_code: 1003,
    is_day: true,
    air_temperature_c: 29.4,
    feels_like_c: 31.2,
    humidity_percent: 64,
    wind_kph: 12,
    wind_direction: "SW",
    wind_degree: 225,
    pressure_mb: 1012,
    precipitation_mm: 0,
    cloud_percent: 40,
    uv_index: 6,
  },
  forecast: [
    {
      date: "2026-12-24",
      condition_text: "Sunny",
      condition_code: 1000,
      max_temperature_c: 31.2,
      min_temperature_c: 19.8,
      avg_temperature_c: 25.4,
      chance_of_rain_percent: 10,
      total_precipitation_mm: 0,
    },
  ],
  units: {
    temperature: "°C",
    wind_speed: "km/h",
    pressure: "mb",
    precipitation: "mm",
    humidity: "%",
  },
  data_mode: "live_provider",
  data_status: "live",
  is_live: true,
  is_simulated: false,
  is_pond_measurement: false,
  provider_configured: true,
  fallback_reason: null,
  message: "Live weather data from WeatherAPI.com.",
  retrieved_at: "2026-12-23T06:00:05Z",
  cache: {
    served_from_cache: false,
    cache_age_seconds: 0,
    cache_ttl_seconds: 600,
    stale: false,
  },
  limitations: [
    "Weather is external context data. It is not a pond sensor measurement.",
  ],
  note: "Weather data is external context only.",
  separation_note:
    "Weather stays separate from the live pond timeline and the historical FWI archive.",
};

const OK: WeatherViewState = { status: "ok", data: DATA, error: null };
const LOADING: WeatherViewState = { status: "loading", data: null, error: null };
const ERROR: WeatherViewState = {
  status: "error",
  data: null,
  error: "Local API returned HTTP 503.",
};

describe("WeatherPage", () => {
  beforeEach(() => {
    mockWeather.state = OK;
  });

  it("renders each weather section exactly once", () => {
    const html = render();

    expect(count(html, 'data-testid="weather-meta-card"')).toBe(1);
    expect(count(html, 'data-testid="weather-current"')).toBe(1);
    expect(count(html, 'data-testid="weather-forecast"')).toBe(1);
    expect(count(html, 'data-testid="weather-separation"')).toBe(1);
    expect(count(html, "Weather source and timing")).toBe(1);
    expect(count(html, "Current conditions")).toBe(1);
    expect(count(html, "Weather forecast")).toBe(1);
    expect(count(html, "Weather is not pond monitoring data")).toBe(1);
  });

  it("shows the loading state while weather is pending", () => {
    mockWeather.state = LOADING;
    const html = render();

    expect(html).toContain('data-testid="weather-loading"');
    expect(html).not.toContain('data-testid="weather-panel"');
  });

  it("shows the error state without weather data", () => {
    mockWeather.state = ERROR;
    const html = render();

    expect(html).toContain('data-testid="weather-error"');
    expect(html).toContain("Local API returned HTTP 503.");
    expect(html).not.toContain('data-testid="weather-panel"');
  });

  it("keeps each section once after repeated renders and a data refresh", () => {
    const first = render();
    const second = render();
    mockWeather.state = {
      status: "ok",
      data: { ...DATA, current: { ...DATA.current, air_temperature_c: 30.1 } },
      error: null,
    };
    const refreshed = render();

    for (const html of [first, second, refreshed]) {
      expect(count(html, 'data-testid="weather-meta-card"')).toBe(1);
      expect(count(html, 'data-testid="weather-current"')).toBe(1);
      expect(count(html, 'data-testid="weather-forecast"')).toBe(1);
      expect(count(html, 'data-testid="weather-separation"')).toBe(1);
    }
    expect(refreshed).toContain("30.1");
  });
});
