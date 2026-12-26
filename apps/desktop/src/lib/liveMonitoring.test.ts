import { describe, expect, it } from "vitest";

import {
  LIVE_SOURCE_LABEL,
  parseDemoHistoryPonds,
  parseLiveReadings,
  type LiveParameter,
  type LiveParameterState,
  type LiveReadingsResponse,
} from "./liveMonitoring";

function makeDemoPonds(overrides: Record<string, unknown> = {}) {
  return {
    data_mode: "simulated_demo_stream",
    is_simulated: true,
    source_label: LIVE_SOURCE_LABEL,
    ponds: [
      {
        pond_id: "demo_active_pond_01",
        record_count: 12,
        first_observed_at: "2026-12-25 07:52:38",
        last_observed_at: "2026-12-25 07:53:33",
      },
    ],
    configured_pond_id: "demo_active_pond_01",
    configured_pond_has_readings: true,
    ...overrides,
  };
}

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

  it("rejects missing or malformed required fields", () => {
    const payload = makePayload() as unknown as Record<string, unknown>;
    expect(parseLiveReadings({ ...payload, extra: 1 })).not.toBeNull();
    expect(parseLiveReadings({ ...payload, pond_id: "" })).toBeNull();
    expect(parseLiveReadings(null)).toBeNull();

    const { pond_id: _omittedPond, ...withoutPond } = payload;
    expect(parseLiveReadings(withoutPond)).toBeNull();

    const { state: _omittedState, ...streamWithoutState } = payload.stream as Record<
      string,
      unknown
    >;
    expect(
      parseLiveReadings({ ...payload, stream: streamWithoutState }),
    ).toBeNull();
    expect(
      parseLiveReadings({
        ...payload,
        stream: { ...makePayload().stream, state: "teleporting" },
      }),
    ).toBeNull();
    expect(
      parseLiveReadings({
        ...payload,
        stream: { ...makePayload().stream, accepted_count: -1 },
      }),
    ).toBeNull();
    expect(
      parseLiveReadings({
        ...payload,
        stream: { ...makePayload().stream, data_freshness: "very_fresh" },
      }),
    ).toBeNull();
    expect(
      parseLiveReadings({ ...payload, readings: [{ ...makeReading(), ph_unit: 5 }] }),
    ).toBeNull();
    expect(parseLiveReadings({ ...payload, latest: makeReading({ event_id: "" }) })).toBeNull();
  });

  it("accepts the current A7-MVP-02 payload with all six diagnostic fields", () => {
    const payload = makePayload({
      stream: {
        ...makePayload().stream,
        last_success_at: "2026-12-23T10:00:01Z",
        error_count: 2,
        consecutive_failures: 0,
        retry_count: 2,
        retry_scheduled: false,
        retry_backoff_seconds: 0,
      },
    });
    const parsed = parseLiveReadings(payload);
    expect(parsed).not.toBeNull();
    expect(parsed).toEqual(payload);
    expect(parsed?.stream.last_success_at).toBe("2026-12-23T10:00:01Z");
    expect(parsed?.stream.error_count).toBe(2);
    expect(parsed?.stream.consecutive_failures).toBe(0);
    expect(parsed?.stream.retry_count).toBe(2);
    expect(parsed?.stream.retry_scheduled).toBe(false);
    expect(parsed?.stream.retry_backoff_seconds).toBe(0);
  });

  it("accepts the current payload while a retry is scheduled", () => {
    const payload = makePayload({
      stream: {
        ...makePayload().stream,
        state: "error",
        last_error: "ingestion failed",
        last_success_at: "2026-12-23T09:59:55Z",
        error_count: 1,
        consecutive_failures: 1,
        retry_count: 1,
        retry_scheduled: true,
        retry_backoff_seconds: 1.5,
      },
    });
    const parsed = parseLiveReadings(payload);
    expect(parsed).not.toBeNull();
    expect(parsed?.stream.retry_scheduled).toBe(true);
    expect(parsed?.stream.retry_backoff_seconds).toBe(1.5);
  });

  it("keeps older payloads without the diagnostic fields compatible", () => {
    const streamWithoutDiagnostics = makePayload().stream as unknown as Record<
      string,
      unknown
    >;
    expect("last_success_at" in streamWithoutDiagnostics).toBe(false);
    expect("error_count" in streamWithoutDiagnostics).toBe(false);
    expect("retry_scheduled" in streamWithoutDiagnostics).toBe(false);
    const parsed = parseLiveReadings(makePayload());
    expect(parsed).not.toBeNull();
    expect(parsed?.stream.state).toBe("running");
    expect(parsed?.stream.error_count).toBeUndefined();
  });

  it("accepts unknown additive fields on the response and stream", () => {
    const payload = makePayload();
    const parsed = parseLiveReadings({
      ...payload,
      future_field: "additive",
      stream: {
        ...payload.stream,
        future_stream_field: 42,
      } as LiveReadingsResponse["stream"],
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.stream.state).toBe("running");
  });

  it("rejects malformed diagnostic field values when present", () => {
    const payload = makePayload();
    expect(
      parseLiveReadings({
        ...payload,
        stream: {
          ...payload.stream,
          error_count: -1,
        },
      }),
    ).toBeNull();
    expect(
      parseLiveReadings({
        ...payload,
        stream: {
          ...payload.stream,
          retry_scheduled: "yes" as unknown as boolean,
        },
      }),
    ).toBeNull();
    expect(
      parseLiveReadings({
        ...payload,
        stream: {
          ...payload.stream,
          retry_backoff_seconds: -1,
        },
      }),
    ).toBeNull();
    expect(
      parseLiveReadings({
        ...payload,
        stream: {
          ...payload.stream,
          last_success_at: 123 as unknown as string,
        },
      }),
    ).toBeNull();
  });

  it("preserves freshness and never promotes stale, missing or no-data states", () => {
    const fresh = makePayload();
    expect(parseLiveReadings(fresh)?.stream.data_freshness).toBe("fresh");

    const stale = makePayload({
      stream: { ...makePayload().stream, data_freshness: "stale" },
    });
    expect(parseLiveReadings(stale)?.stream.data_freshness).toBe("stale");

    const noData = makePayload({
      latest: null,
      latest_by_parameter: [],
      readings: [],
      stream: {
        ...makePayload().stream,
        state: "stopped",
        last_ingested_at: null,
        data_freshness: "no_data",
        stored_reading_count: 0,
      },
    });
    const parsedNoData = parseLiveReadings(noData);
    expect(parsedNoData).not.toBeNull();
    expect(parsedNoData?.stream.data_freshness).toBe("no_data");
    expect(parsedNoData?.latest).toBeNull();

    const missingQuality = makePayload({
      latest_by_parameter: [
        makeParameter("dissolved_oxygen_mg_l", {
          quality: "missing",
          value: null,
          reason: "Source reported a missing reading.",
        }),
        makeParameter("ph", { value: 7.42 }),
        makeParameter("temperature_c", { value: 27.6 }),
      ],
    });
    const parsedMissing = parseLiveReadings(missingQuality);
    expect(parsedMissing).not.toBeNull();
    expect(parsedMissing?.latest_by_parameter[0].quality).toBe("missing");
    expect(parsedMissing?.latest_by_parameter[0].value).toBeNull();

    // An unavailable API response is not a valid payload.
    expect(parseLiveReadings({ detail: "unavailable" })).toBeNull();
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

describe("parseDemoHistoryPonds", () => {
  it("accepts the isolated demo store pond list", () => {
    const parsed = parseDemoHistoryPonds(makeDemoPonds());

    expect(parsed?.ponds).toEqual([
      {
        pond_id: "demo_active_pond_01",
        record_count: 12,
        first_observed_at: "2026-12-25 07:52:38",
        last_observed_at: "2026-12-25 07:53:33",
      },
    ]);
    expect(parsed?.configured_pond_has_readings).toBe(true);
  });

  it("accepts an empty store with a configured pond", () => {
    const parsed = parseDemoHistoryPonds(
      makeDemoPonds({ ponds: [], configured_pond_has_readings: false }),
    );

    expect(parsed?.ponds).toEqual([]);
    expect(parsed?.configured_pond_id).toBe("demo_active_pond_01");
  });

  it("rejects payloads that drop the simulated labels or add keys", () => {
    expect(
      parseDemoHistoryPonds(makeDemoPonds({ is_simulated: false })),
    ).toBeNull();
    expect(
      parseDemoHistoryPonds(makeDemoPonds({ source_label: "REAL SENSOR" })),
    ).toBeNull();
    expect(parseDemoHistoryPonds(makeDemoPonds({ extra: 1 }))).toBeNull();
    expect(
      parseDemoHistoryPonds(
        makeDemoPonds({
          ponds: [{ pond_id: "demo_active_pond_01", record_count: -1 }],
        }),
      ),
    ).toBeNull();
  });
});
