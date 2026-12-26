import { describe, expect, it } from "vitest";

import { isKnownWeatherReason, parseWeather } from "./weather";

function makePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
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
    limitations: ["Weather is external context data."],
    note: "Weather data is external context only.",
    separation_note: "Weather stays separate from the pond timeline.",
    ...overrides,
  };
}

function makeDemoPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const base = makePayload();
  return {
    ...base,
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
    current: { ...(base.current as Record<string, unknown>), observed_at: null },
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
    ...overrides,
  };
}

describe("parseWeather", () => {
  it("accepts a live provider payload with units and separate times", () => {
    const parsed = parseWeather(makePayload());
    expect(parsed).not.toBeNull();
    expect(parsed?.data_mode).toBe("live_provider");
    expect(parsed?.current.observed_at).toBe("2026-12-23T06:00:00Z");
    expect(parsed?.retrieved_at).toBe("2026-12-23T06:00:05Z");
    expect(parsed?.units.temperature).toBe("°C");
    expect(parsed?.units.wind_speed).toBe("km/h");
    expect(parsed?.is_pond_measurement).toBe(false);
  });

  it("accepts a labelled demo payload without a provider observation time", () => {
    const parsed = parseWeather(makeDemoPayload());
    expect(parsed).not.toBeNull();
    expect(parsed?.is_simulated).toBe(true);
    expect(parsed?.current.observed_at).toBeNull();
    expect(parsed?.retrieved_at).toBeNull();
  });

  it("rejects demo data that claims a provider observation time", () => {
    const payload = makeDemoPayload();
    payload.current = { ...(payload.current as Record<string, unknown>), observed_at: "2026-12-23T06:00:00Z" };
    expect(parseWeather(payload)).toBeNull();
  });

  it("rejects demo data that claims to be live", () => {
    expect(
      parseWeather(makeDemoPayload({ is_live: true, data_status: "live" })),
    ).toBeNull();
  });

  it("rejects a live payload without a retrieval time", () => {
    expect(parseWeather(makePayload({ retrieved_at: null }))).toBeNull();
  });

  it("rejects any payload marked as a pond measurement", () => {
    expect(parseWeather(makePayload({ is_pond_measurement: true }))).toBeNull();
  });

  it("rejects an unknown data status or mode", () => {
    expect(parseWeather(makePayload({ data_status: "forecast" }))).toBeNull();
    expect(parseWeather(makePayload({ data_mode: "sensor_stream" }))).toBeNull();
  });

  it("rejects extra top-level keys", () => {
    expect(parseWeather(makePayload({ pond_id: "demo" }))).toBeNull();
  });

  it("rejects a stale payload that is not marked stale in the cache block", () => {
    expect(
      parseWeather(
        makePayload({
          data_status: "stale",
          cache: {
            served_from_cache: true,
            cache_age_seconds: 1200,
            cache_ttl_seconds: 600,
            stale: false,
          },
        }),
      ),
    ).toBeNull();
  });

  it("rejects non-numeric weather values", () => {
    const payload = makePayload();
    payload.current = { ...(payload.current as Record<string, unknown>), air_temperature_c: "warm" };
    expect(parseWeather(payload)).toBeNull();
  });

  it("knows the provider fallback reasons only", () => {
    expect(isKnownWeatherReason("provider_not_configured")).toBe(true);
    expect(isKnownWeatherReason("timeout")).toBe(true);
    expect(isKnownWeatherReason("made_up")).toBe(false);
  });
});
