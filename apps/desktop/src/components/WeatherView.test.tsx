import type React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "../i18n/I18nProvider";
import type { WeatherResponse } from "../lib/weather";
import type { WeatherViewState } from "../hooks/useWeather";
import { WeatherView } from "./WeatherView";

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

function render(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <I18nProvider storage={createMemoryStorage()}>{node}</I18nProvider>,
  );
}

const LIVE: WeatherResponse = {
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

const DEMO: WeatherResponse = {
  ...LIVE,
  location: {
    requested: "Rajkot, Gujarat, India",
    resolved_name: null,
    region: null,
    country: null,
    latitude: null,
    longitude: null,
    timezone: null,
    provider_local_time: null,
  },
  current: { ...LIVE.current, observed_at: null },
  data_mode: "simulated_demo",
  data_status: "demo",
  is_live: false,
  is_simulated: true,
  provider_configured: false,
  fallback_reason: "provider_not_configured",
  message: "WeatherAPI.com is not configured. Simulated demo weather is shown.",
  retrieved_at: null,
  cache: {
    served_from_cache: false,
    cache_age_seconds: null,
    cache_ttl_seconds: 600,
    stale: false,
  },
  limitations: [
    "Simulated demo weather is shown. It is not a WeatherAPI.com observation.",
  ],
};

function state(data: WeatherResponse | null, error: string | null = null): WeatherViewState {
  if (data === null) {
    return error === null
      ? { status: "loading", data: null, error: null }
      : { status: "error", data: null, error };
  }
  return error === null
    ? { status: "ok", data, error: null }
    : { status: "error", data, error };
}

describe("WeatherView", () => {
  it("labels genuine provider data as live weather", () => {
    const html = render(<WeatherView state={state(LIVE)} />);
    expect(html).toContain('data-testid="weather-panel"');
    expect(html).toContain("LIVE WEATHER DATA");
    expect(html).not.toContain("SIMULATED / DEMO WEATHER");
    expect(html).toContain("WeatherAPI.com");
    expect(html).toContain("Rajkot, Gujarat, India");
  });

  it("shows units, observation time and retrieval time separately", () => {
    const html = render(<WeatherView state={state(LIVE)} />);
    expect(html).toContain("29.4");
    expect(html).toContain("°C");
    expect(html).toContain("km/h");
    expect(html).toContain("2026-12-23T06:00:00Z");
    expect(html).toContain("2026-12-23T06:00:05Z");
    expect(html).toContain('data-testid="weather-forecast-day"');
    expect(html).toContain("2026-12-24");
  });

  it("labels demo data as simulated and never as live", () => {
    const html = render(<WeatherView state={state(DEMO)} />);
    expect(html).toContain("SIMULATED / DEMO WEATHER");
    expect(html).not.toContain("LIVE WEATHER DATA");
    expect(html).toContain("No WeatherAPI.com API key is configured on the backend.");
    expect(html).toContain("Not available for demo data");
    expect(html).not.toContain("2026-12-23T06:00:00Z");
  });

  it("marks a stale cached payload as stale, never as fresh live data", () => {
    const stale: WeatherResponse = {
      ...LIVE,
      data_status: "stale",
      fallback_reason: "timeout",
      message:
        "Cached weather data from WeatherAPI.com. The provider is not reachable now.",
      cache: {
        served_from_cache: true,
        cache_age_seconds: 1200,
        cache_ttl_seconds: 600,
        stale: true,
      },
    };
    const html = render(<WeatherView state={state(stale)} />);
    expect(html).toContain("LIVE WEATHER DATA — STALE");
    expect(html).toContain("The provider did not respond in time.");
    expect(html).toContain("Cached response, 1200s old");
  });

  it("shows a loading state before any weather is known", () => {
    const html = render(<WeatherView state={state(null)} />);
    expect(html).toContain('data-testid="weather-loading"');
    expect(html).toContain("Loading weather context");
    expect(html).not.toContain("LIVE WEATHER DATA");
    expect(html).not.toContain("SIMULATED / DEMO WEATHER");
  });

  it("shows an unavailable error state when the backend fails", () => {
    const html = render(
      <WeatherView state={state(null, "Local API returned HTTP 503.")} />,
    );
    expect(html).toContain('data-testid="weather-error"');
    expect(html).toContain("WEATHER DATA UNAVAILABLE");
    expect(html).toContain("Local API returned HTTP 503.");
    expect(html).not.toContain("LIVE WEATHER DATA");
  });

  it("keeps weather separate from pond monitoring data", () => {
    const html = render(<WeatherView state={state(LIVE)} />);
    expect(html).toContain("Weather is not pond monitoring data");
    expect(html).toContain(
      "Weather stays separate from the live pond timeline and the historical FWI archive.",
    );
    expect(html).toContain("Air temperature is not pond water temperature.");
    expect(html).toContain('data-testid="weather-separation"');
    expect(html).not.toContain("dissolved oxygen");
    expect(html).not.toContain("mg/L");
  });
});
