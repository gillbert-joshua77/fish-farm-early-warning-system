import { describe, expect, it } from "vitest";

import {
  LIVE_SOURCE_LABEL,
  parseLiveReadings,
  type LiveParameter,
  type LiveParameterState,
  type LiveReadingsResponse,
} from "./liveMonitoring";

function makeReading(overrides: Record<string, unknown> = {}) {
  return {
    event_id: "demo-demo_active_pond_01-000001",
    pond_id: "demo_active_pond_01",
    source: "finora_demo_json_stream",
    source_mode: "simulated_demo_stream",
    source_label: LIVE_SOURCE_LABEL,
    is_simulated: true,
    observed_at: "2026-12-23T10:00:00Z",
    ingested_at: "2026-12-23T10:00:01Z",
    dissolved_oxygen_mg_l: 6.25,
    do_unit: "mg/L",
    do_quality: "ok",
    do_reason: null,
    ph: 7.42,
    ph_unit: "pH",
    ph_quality: "ok",
    ph_reason: null,
    temperature_c: 27.6,
    temperature_unit: "°C",
    temperature_quality: "ok",
    temperature_reason: null,
    ...overrides,
  };
}

function makeParameter(
  parameter: LiveParameter,
  overrides: Partial<LiveParameterState> = {},
): LiveParameterState {
  const unit =
    parameter === "dissolved_oxygen_mg_l" ? "mg/L" : parameter === "ph" ? "pH" : "°C";
  return {
    parameter,
    unit,
    quality: "ok",
    value: 1,
    reason: null,
    observed_at: "2026-12-23T10:00:00Z",
    ...overrides,
  };
}

function makePayload(overrides: Partial<LiveReadingsResponse> = {}): LiveReadingsResponse {
  return {
    pond_id: "demo_active_pond_01",
    data_mode: "simulated_demo_stream",
    is_simulated: true,
    is_physical_sensor: false,
    source: {
      source: "finora_demo_json_stream",
      source_mode: "simulated_demo_stream",
      source_label: LIVE_SOURCE_LABEL,
      is_simulated: true,
    },
    latest: makeReading() as LiveReadingsResponse["latest"],
    latest_by_parameter: [
      makeParameter("dissolved_oxygen_mg_l", { value: 6.25 }),
      makeParameter("ph", { value: 7.42 }),
      makeParameter("temperature_c", { value: 27.6 }),
    ],
    readings: [makeReading()] as LiveReadingsResponse["readings"],
    stream: {
      state: "running",
      pond_id: "demo_active_pond_01",
      source: "finora_demo_json_stream",
      source_mode: "simulated_demo_stream",
      source_label: LIVE_SOURCE_LABEL,
      is_simulated: true,
      interval_seconds: 5,
      started_at: "2026-12-23T09:59:00Z",
      stopped_at: null,
      last_error: null,
      last_error_at: null,
      accepted_count: 1,
      duplicate_count: 0,
      rejected_count: 0,
      stored_reading_count: 1,
      last_ingested_at: "2026-12-23T10:00:01Z",
      data_freshness: "fresh",
      stale_after_seconds: 15,
      note:
        "Demo JSON stream status only. This is not a physical sensor connection or sensor health check.",
    },
    ...overrides,
  };
}

import liveExample from "./fixtures/live_readings_example.json";

describe("parseLiveReadings", () => {
  it("accepts a payload captured from the real local API", () => {
    const parsed = parseLiveReadings(liveExample);
    expect(parsed).not.toBeNull();
    expect(parsed?.pond_id).toBe("demo_active_pond_01");
    expect(parsed?.is_simulated).toBe(true);
    expect(parsed?.stream.state).toBe("stopped");
  });

  it("accepts a valid simulated live response", () => {
    const payload = makePayload();
    expect(parseLiveReadings(payload)).toEqual(payload);
  });

  it("rejects a payload that is not labelled simulated", () => {
    const payload = makePayload();
    expect(
      parseLiveReadings({ ...payload, is_simulated: false }),
    ).toBeNull();
    expect(
      parseLiveReadings({ ...payload, data_mode: "live_sensor" }),
    ).toBeNull();
    expect(
      parseLiveReadings({ ...payload, is_physical_sensor: true }),
    ).toBeNull();
  });

  it("rejects a source label that hides the simulation", () => {
    const payload = makePayload();
    expect(
      parseLiveReadings({
        ...payload,
        source: { ...payload.source, source_label: "Physical sensor" },
      }),
    ).toBeNull();
    const reading = makeReading({ source_label: "Live sensor" });
    expect(
      parseLiveReadings({ ...payload, readings: [reading] }),
    ).toBeNull();
  });

  it("rejects a value that is shown while the quality is not ok", () => {
    const payload = makePayload();
    const parameter = makeParameter("ph", { quality: "unreliable", value: 7.1 });
    expect(
      parseLiveReadings({
        ...payload,
        latest_by_parameter: [
          makeParameter("dissolved_oxygen_mg_l"),
          parameter,
          makeParameter("temperature_c"),
        ],
      }),
    ).toBeNull();
  });

  it("rejects unknown or missing fields", () => {
    const payload = makePayload() as unknown as Record<string, unknown>;
    expect(parseLiveReadings({ ...payload, extra: 1 })).toBeNull();
    expect(parseLiveReadings({ ...payload, pond_id: "" })).toBeNull();
    expect(parseLiveReadings(null)).toBeNull();
  });

  it("accepts zero values and null latest", () => {
    const payload = makePayload();
    const zero = makeParameter("ph", { value: 0 });
    const parsed = parseLiveReadings({
      ...payload,
      latest_by_parameter: [
        makeParameter("dissolved_oxygen_mg_l"),
        zero,
        makeParameter("temperature_c"),
      ],
      readings: [makeReading({ ph: 0 })],
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.latest_by_parameter[1].value).toBe(0);

    const empty = makePayload({
      latest: null,
      latest_by_parameter: [],
      readings: [],
      stream: { ...makePayload().stream, data_freshness: "no_data", stored_reading_count: 0 },
    });
    expect(parseLiveReadings(empty)).not.toBeNull();
  });
});
