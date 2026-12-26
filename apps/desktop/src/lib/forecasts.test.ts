import { describe, expect, it } from "vitest";

import { parseForecasts, type ForecastResponse } from "./forecasts";

function makeForecast(overrides: Record<string, unknown> = {}) {
  return {
    parameter: "dissolved_oxygen_mg_l",
    unit: "mg/L",
    method: "persistence",
    method_label: "Persistence baseline",
    model_version: "finora-a3.3-baseline/1.0.0",
    horizon_hours: 12,
    status: "ok",
    value: 6.25,
    unavailable_reason: null,
    forecast_origin: "2026-12-23T05:55:00Z",
    target_time: "2026-12-23T17:55:00Z",
    window_start: "2026-12-23T05:00:00Z",
    window_end: "2026-12-23T05:55:00Z",
    input_observation_count: 12,
    excluded_missing: 0,
    excluded_unreliable: 0,
    excluded_invalid: 0,
    used_fallback: false,
    fallback_reason: null,
    is_experimental: true,
    ...overrides,
  };
}

function makePayload(overrides: Record<string, unknown> = {}) {
  return {
    pond_id: "demo_active_pond_01",
    data_mode: "simulated_demo_stream",
    is_simulated: true,
    is_physical_sensor: false,
    source: "finora_demo_json_stream",
    source_label: "SIMULATED DEMO SENSOR STREAM",
    generated_at: "2026-12-23T06:00:00Z",
    horizon_hours: 12,
    method: "persistence",
    method_label: "Persistence baseline",
    model_version: "finora-a3.3-baseline/1.0.0",
    max_input_age_minutes: 30,
    selected_on_split: "validation",
    is_experimental: true,
    stored_reading_count: 40,
    forecasts: [
      makeForecast(),
      makeForecast({
        parameter: "ph",
        unit: "pH",
        value: 7.42,
      }),
      makeForecast({
        parameter: "temperature_c",
        unit: "°C",
        value: 27.6,
      }),
    ],
    limitations: ["Experimental forecast."],
    note: "Experimental baseline forecast.",
    ...overrides,
  };
}

describe("parseForecasts", () => {
  it("accepts a conforming simulated, experimental forecast response", () => {
    const parsed = parseForecasts(makePayload()) as ForecastResponse | null;
    expect(parsed).not.toBeNull();
    expect(parsed?.pond_id).toBe("demo_active_pond_01");
    expect(parsed?.forecasts).toHaveLength(3);
    expect(parsed?.forecasts[0].value).toBe(6.25);
  });

  it("rejects a payload that is not labelled simulated and experimental", () => {
    expect(parseForecasts(makePayload({ is_simulated: false }))).toBeNull();
    expect(parseForecasts(makePayload({ is_experimental: false }))).toBeNull();
    expect(parseForecasts(makePayload({ is_physical_sensor: true }))).toBeNull();
    expect(parseForecasts(makePayload({ data_mode: "live_sensor" }))).toBeNull();
    expect(parseForecasts(makePayload({ source_label: "REAL SENSOR" }))).toBeNull();
  });

  it("rejects unavailable forecasts that carry a number", () => {
    const payload = makePayload();
    payload.forecasts[0] = makeForecast({
      status: "unavailable",
      value: 6.25,
      unavailable_reason: "input_stale",
      target_time: null,
    });
    expect(parseForecasts(payload)).toBeNull();
  });

  it("accepts an unavailable forecast with a reason and no number", () => {
    const payload = makePayload();
    payload.forecasts[0] = makeForecast({
      status: "unavailable",
      value: null,
      unavailable_reason: "input_stale",
      target_time: null,
    });
    const parsed = parseForecasts(payload);
    expect(parsed).not.toBeNull();
    expect(parsed?.forecasts[0].unavailable_reason).toBe("input_stale");
  });

  it("rejects unknown methods and unapproved horizons", () => {
    expect(parseForecasts(makePayload({ method: "xgboost" }))).toBeNull();
    expect(parseForecasts(makePayload({ horizon_hours: 6 }))).toBeNull();
    expect(parseForecasts(makePayload({ selected_on_split: "test" }))).toBeNull();
  });

  it("rejects parameter order changes and horizon mismatches", () => {
    const reordered = makePayload();
    reordered.forecasts = [makeForecast({ parameter: "ph" }), makeForecast(), makeForecast({ parameter: "temperature_c" })];
    expect(parseForecasts(reordered)).toBeNull();

    const mismatched = makePayload();
    mismatched.forecasts[0] = makeForecast({ horizon_hours: 24 });
    expect(parseForecasts(mismatched)).toBeNull();
  });

  it("rejects unknown extra keys and non-object payloads", () => {
    expect(parseForecasts({ ...makePayload(), extra: 1 })).toBeNull();
    expect(parseForecasts(null)).toBeNull();
    expect(parseForecasts([])).toBeNull();
  });
});
