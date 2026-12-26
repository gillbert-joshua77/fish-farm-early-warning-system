import type React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "../i18n/I18nProvider";
import type { ForecastResponse, ParameterForecast } from "../lib/forecasts";
import type { ForecastViewState } from "../hooks/useLiveForecasts";
import { ForecastView } from "./ForecastPanel";

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => { data.delete(key); },
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

function render(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <I18nProvider storage={createMemoryStorage()}>{node}</I18nProvider>,
  );
}

function makeForecast(overrides: Partial<ParameterForecast> = {}): ParameterForecast {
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

function makeData(overrides: Partial<ForecastResponse> = {}): ForecastResponse {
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
      makeForecast({ parameter: "ph", unit: "pH", value: 7.42 }),
      makeForecast({ parameter: "temperature_c", unit: "°C", value: 27.6 }),
    ],
    limitations: ["Experimental forecast from an approved simple baseline."],
    note: "Experimental baseline forecast.",
    ...overrides,
  };
}

const okState: ForecastViewState = { status: "ok", data: makeData(), error: null };
const noop = () => {};

describe("ForecastView", () => {
  it("labels the forecast as experimental and separate from measurements", () => {
    const html = render(
      <ForecastView state={okState} horizonHours={12} onHorizonChange={noop} />,
    );
    expect(html).toContain('data-testid="forecast-panel"');
    expect(html).toContain("EXPERIMENTAL FORECAST — NOT A MEASUREMENT");
    expect(html).toContain("Forecast value, not a measured reading");
    expect(html).toContain("selected on validation data only");
    expect(html).toContain("demo_active_pond_01");
    expect(html).toContain("Persistence baseline");
  });

  it("shows the three parameter forecasts with units", () => {
    const html = render(
      <ForecastView state={okState} horizonHours={12} onHorizonChange={noop} />,
    );
    expect(html).toContain('data-testid="forecast-do"');
    expect(html).toContain('data-testid="forecast-ph"');
    expect(html).toContain('data-testid="forecast-temperature"');
    expect(html).toContain("6.25");
    expect(html).toContain("7.42");
    expect(html).toContain("27.6");
  });

  it("never shows a number for an unavailable forecast", () => {
    const data = makeData();
    data.forecasts[0] = makeForecast({
      status: "unavailable",
      value: null,
      unavailable_reason: "input_stale",
      target_time: null,
    });
    const html = render(
      <ForecastView
        state={{ status: "ok", data, error: null }}
        horizonHours={12}
        onHorizonChange={noop}
      />,
    );
    const card = html.slice(
      html.indexOf('data-testid="forecast-do"'),
      html.indexOf('data-testid="forecast-ph"'),
    );
    expect(card).toContain("Unavailable");
    expect(card).toContain("older than the allowed input age");
    expect(card).not.toContain("6.25");
  });

  it("shows a request error state", () => {
    const html = render(
      <ForecastView
        state={{ status: "error", data: null, error: "The local API could not be reached." }}
        horizonHours={12}
        onHorizonChange={noop}
      />,
    );
    expect(html).toContain('data-testid="forecast-error"');
    expect(html).toContain("Forecast request failed");
  });

  it("shows the loading state without inventing values", () => {
    const html = render(
      <ForecastView
        state={{ status: "loading", data: null, error: null }}
        horizonHours={12}
        onHorizonChange={noop}
      />,
    );
    expect(html).toContain("Loading experimental forecast…");
    expect(html).not.toContain("mg/L");
  });
});
