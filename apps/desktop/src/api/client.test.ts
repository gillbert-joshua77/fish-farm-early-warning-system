import { afterEach, describe, expect, it, vi } from "vitest";

import {
  API_BASE_URL,
  fetchHistoricalPreview,
  fetchWaterQualitySeries,
} from "./client";
import {
  HISTORICAL_PREVIEW_WARNING,
  type AlertState,
  type QCDataQualitySummary,
} from "../lib/alertsContract";

const EXPECTED_URL = `${API_BASE_URL}/api/v1/alerts/historical-preview`;
const SERIES_URL = `${API_BASE_URL}/api/v1/water-quality/historical-series`;

function makeStateCounts(
  overrides: Partial<Record<AlertState, number>> = {},
): Record<AlertState, number> {
  return {
    NORMAL: 0,
    WARNING: 0,
    CRITICAL: 0,
    MISSING_DATA: 0,
    UNRELIABLE_DATA: 0,
    THRESHOLD_NOT_CONFIGURED: 0,
    ...overrides,
  };
}

function makeQcSummary(): QCDataQualitySummary {
  return {
    qc_status_counts: {
      PASS: 1,
      NO_FLAG_RECORDED: 2,
      WARNING: 3,
    },
    no_flag_recorded_count: 2,
    warning_count: 3,
    fail_count: 0,
    pass_count: 1,
    missing_status_count: 0,
    qc_caution_records: 2,
    data_quality_notes: [
      "The data source recorded no QC flag for this measurement. The reading is used with caution and is not QC-confirmed.",
    ],
  };
}

function makePayload(overrides: Record<string, unknown> = {}): unknown {
  return {
    pond_id: "ara2_a",
    parameter: "dissolved_oxygen_mg_l",
    data_mode: "historical_replay",
    is_confirmed: false,
    total_records_analysed: 2,
    state_counts: makeStateCounts({ THRESHOLD_NOT_CONFIGURED: 2 }),
    overall_preview_state: "THRESHOLD_NOT_CONFIGURED",
    qc_data_quality: makeQcSummary(),
    thresholds_status: "THRESHOLD_NOT_CONFIGURED",
    warning: HISTORICAL_PREVIEW_WARNING,
    ...overrides,
  };
}

function stubFetch(response: Pick<Response, "ok" | "status" | "json">) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) => {
      void _input;
      void _init;
      return response as Response;
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchHistoricalPreview", () => {
  it("parses a valid A4.3 response", async () => {
    const payload = makePayload();
    const fetchMock = stubFetch({
      ok: true,
      status: 200,
      json: async () => payload,
    });

    await expect(
      fetchHistoricalPreview("ara2_a", "dissolved_oxygen_mg_l"),
    ).resolves.toEqual(payload);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends only encoded pond_id and parameter query parameters", async () => {
    const fetchMock = stubFetch({
      ok: true,
      status: 200,
      json: async () => makePayload(),
    });
    const controller = new AbortController();

    await fetchHistoricalPreview("pond A/1", "pH & DO", controller.signal);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0];
    const url = String(input);

    expect(url.startsWith(`${EXPECTED_URL}?`)).toBe(true);
    expect(url).toContain("pond_id=pond+A%2F1");
    expect(url).toContain("parameter=pH+%26+DO");

    const parsedUrl = new URL(url);
    expect(Array.from(parsedUrl.searchParams.keys())).toEqual([
      "pond_id",
      "parameter",
    ]);
    expect(parsedUrl.searchParams.get("pond_id")).toBe("pond A/1");
    expect(parsedUrl.searchParams.get("parameter")).toBe("pH & DO");
    expect(init?.method).toBe("GET");
    expect(init?.headers).toEqual({ Accept: "application/json" });
    expect(init?.signal).toBe(controller.signal);
  });

  it("throws on HTTP failure", async () => {
    stubFetch({
      ok: false,
      status: 503,
      json: async () => ({ detail: "evidence unavailable" }),
    });

    await expect(
      fetchHistoricalPreview("ara2_a", "ph"),
    ).rejects.toThrow("Local API returned HTTP 503.");
  });

  it("throws on malformed JSON", async () => {
    stubFetch({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("bad json");
      },
    });

    await expect(
      fetchHistoricalPreview("ara2_a", "ph"),
    ).rejects.toThrow("Local API returned invalid JSON.");
  });

  it("throws on a malformed response contract", async () => {
    stubFetch({
      ok: true,
      status: 200,
      json: async () => makePayload({ is_confirmed: true }),
    });

    await expect(
      fetchHistoricalPreview("ara2_a", "ph"),
    ).rejects.toThrow("Local API returned an unexpected historical preview response.");
  });
});

function makeSeriesLatest(parameter: string, label: string, unit: string) {
  return {
    parameter,
    label,
    unit,
    status: "usable",
    value: 5.5,
    qc_status: "PASS",
    qc_reason: "Final QC status is PASS.",
    timestamp: "2026-01-30 23:45:00",
    tied_values: [],
  };
}

function makeSeriesPayload(overrides: Record<string, unknown> = {}): unknown {
  return {
    pond_id: "ara2_a",
    data_mode: "historical_replay",
    is_live: false,
    source: {
      dataset: "FWI Continuous Water Quality Campaign",
      pinned_commit: "4cfa138e725db541e7ae14b89170909bef7dafb1",
      attribution: "Data source: Fish Welfare Initiative.",
      licence_note: "No formal licence file was found.",
    },
    timestamp_clock: { label: "IST", timezone_status: "unverified" },
    available_pond_count: 17,
    record_count: 2,
    latest: [
      makeSeriesLatest("dissolved_oxygen_mg_l", "Dissolved oxygen (DO)", "mg/L"),
      makeSeriesLatest("ph", "pH", "pH units"),
      makeSeriesLatest("temperature_c", "Temperature", "°C"),
    ],
    records: [
      {
        timestamp: "2026-01-30 23:30:00",
        dissolved_oxygen_mg_l: 5.4,
        ph: 8.1,
        temperature_c: 25.1,
        qc_do_status: "NO_FLAG_RECORDED",
        qc_ph_status: "PASS",
        qc_datetime_status: "PASS",
        qc_do_raw: "",
        qc_ph_raw: "",
        qc_datetime_raw: "",
      },
      {
        timestamp: "2026-01-30 23:45:00",
        dissolved_oxygen_mg_l: 5.5,
        ph: 8.1,
        temperature_c: 25.2,
        qc_do_status: "PASS",
        qc_ph_status: "PASS",
        qc_datetime_status: "PASS",
        qc_do_raw: "",
        qc_ph_raw: "",
        qc_datetime_raw: "",
      },
    ],
    ...overrides,
  };
}

describe("fetchWaterQualitySeries", () => {
  it("parses a valid historical series and preserves timestamps and order", async () => {
    const payload = makeSeriesPayload();
    stubFetch({ ok: true, status: 200, json: async () => payload });

    const result = await fetchWaterQualitySeries("ara2_a");

    expect(result).toEqual(payload);
    expect(result.records.map((record) => record.timestamp)).toEqual([
      "2026-01-30 23:30:00",
      "2026-01-30 23:45:00",
    ]);
  });

  it("sends only an encoded pond_id query parameter and passes the signal", async () => {
    const fetchMock = stubFetch({
      ok: true,
      status: 200,
      json: async () => makeSeriesPayload(),
    });
    const controller = new AbortController();

    await fetchWaterQualitySeries("pond A/1", controller.signal);

    const [input, init] = fetchMock.mock.calls[0];
    const url = new URL(String(input));
    expect(url.origin + url.pathname).toBe(SERIES_URL);
    expect(Array.from(url.searchParams.keys())).toEqual(["pond_id"]);
    expect(url.searchParams.get("pond_id")).toBe("pond A/1");
    expect(init?.method).toBe("GET");
    expect(init?.headers).toEqual({ Accept: "application/json" });
    expect(init?.signal).toBe(controller.signal);
  });

  it("throws on HTTP failure", async () => {
    stubFetch({
      ok: false,
      status: 404,
      json: async () => ({ detail: "Pond not found." }),
    });

    await expect(fetchWaterQualitySeries("ara2_a")).rejects.toThrow(
      "Local API returned HTTP 404.",
    );
  });

  it("throws on malformed JSON", async () => {
    stubFetch({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("bad json");
      },
    });

    await expect(fetchWaterQualitySeries("ara2_a")).rejects.toThrow(
      "Local API returned invalid JSON.",
    );
  });

  it("throws on a contract mismatch", async () => {
    stubFetch({
      ok: true,
      status: 200,
      json: async () => makeSeriesPayload({ is_live: true }),
    });

    await expect(fetchWaterQualitySeries("ara2_a")).rejects.toThrow(
      "Local API returned an unexpected historical water-quality response.",
    );
  });
});
