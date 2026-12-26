import { describe, expect, it } from "vitest";

import {
  parseWaterQualitySeries,
  SERIES_PARAMETERS,
  type LatestParameterValue,
  type SeriesRecord,
  type WaterQualitySeriesResponse,
} from "./waterQualitySeries";

function makeLatest(
  overrides: Partial<LatestParameterValue> = {},
): LatestParameterValue {
  return {
    parameter: "dissolved_oxygen_mg_l",
    label: "Dissolved oxygen (DO)",
    unit: "mg/L",
    status: "usable",
    value: 5.5,
    qc_status: "PASS",
    qc_reason: "Final QC status is PASS.",
    timestamp: "2026-01-30 23:45:00",
    tied_values: [],
    ...overrides,
  };
}

function makePayload(
  overrides: Partial<WaterQualitySeriesResponse> = {},
): WaterQualitySeriesResponse {
  const records: SeriesRecord[] = [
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
  ];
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
      makeLatest(),
      makeLatest({
        parameter: "ph",
        label: "pH",
        unit: "pH units",
        value: 8.1,
      }),
      makeLatest({
        parameter: "temperature_c",
        label: "Temperature",
        unit: "°C",
        value: 25.2,
      }),
    ],
    records,
    ...overrides,
  };
}

describe("parseWaterQualitySeries", () => {
  it("accepts a valid historical series response", () => {
    const payload = makePayload();

    expect(parseWaterQualitySeries(payload)).toEqual(payload);
  });

  it("preserves record order and original timestamp text", () => {
    const parsed = parseWaterQualitySeries(makePayload());

    expect(parsed?.records.map((record) => record.timestamp)).toEqual([
      "2026-01-30 23:30:00",
      "2026-01-30 23:45:00",
    ]);
    expect(parsed?.timestamp_clock.label).toBe("IST");
  });

  it("rejects extra top-level and nested keys", () => {
    expect(parseWaterQualitySeries({ ...makePayload(), proof: "x" })).toBeNull();

    const payload = makePayload();
    expect(
      parseWaterQualitySeries({
        ...payload,
        source: { ...payload.source, archive_path: "C:/data/raw/x.zip" },
      }),
    ).toBeNull();
    expect(
      parseWaterQualitySeries({
        ...payload,
        records: [{ ...payload.records[0], hash: "abc" }],
      }),
    ).toBeNull();
  });

  it("rejects wrong types and missing fields", () => {
    expect(parseWaterQualitySeries({ ...makePayload(), pond_id: 7 })).toBeNull();
    expect(parseWaterQualitySeries({ ...makePayload(), record_count: "2" })).toBeNull();

    const payload = makePayload() as unknown as Record<string, unknown>;
    const withoutSource = { ...payload };
    delete withoutSource.source;
    expect(parseWaterQualitySeries(withoutSource)).toBeNull();
  });

  it("rejects a non-historical mode or a live claim", () => {
    expect(
      parseWaterQualitySeries({ ...makePayload(), data_mode: "real_sensor" }),
    ).toBeNull();
    expect(parseWaterQualitySeries({ ...makePayload(), is_live: true })).toBeNull();
  });

  it("rejects a usable latest value that is not PASS or has no value", () => {
    const payload = makePayload();

    expect(
      parseWaterQualitySeries({
        ...payload,
        latest: [
          makeLatest({ qc_status: "NO_FLAG_RECORDED" }),
          payload.latest[1],
          payload.latest[2],
        ],
      }),
    ).toBeNull();
    expect(
      parseWaterQualitySeries({
        ...payload,
        latest: [
          makeLatest({ value: null }),
          payload.latest[1],
          payload.latest[2],
        ],
      }),
    ).toBeNull();
  });

  it("rejects latest entries outside the fixed parameter order", () => {
    const payload = makePayload();

    expect(
      parseWaterQualitySeries({
        ...payload,
        latest: [payload.latest[1], payload.latest[0], payload.latest[2]],
      }),
    ).toBeNull();
  });

  it("accepts a tie only with at least two readings and no chosen value", () => {
    const payload = makePayload();
    const tiedValues = [
      { value: 5.4, qc_status: "PASS", timestamp: "2026-01-30 23:45:00" },
      { value: 5.5, qc_status: "PASS", timestamp: "2026-01-30 23:45:00" },
    ];
    const tie = makeLatest({
      status: "tie",
      value: null,
      qc_status: null,
      qc_reason: "2 readings share the newest timestamp. No value is selected.",
      tied_values: tiedValues,
    });

    expect(
      parseWaterQualitySeries({
        ...payload,
        latest: [tie, payload.latest[1], payload.latest[2]],
      }),
    ).not.toBeNull();

    expect(
      parseWaterQualitySeries({
        ...payload,
        latest: [
          { ...tie, value: 5.5 },
          payload.latest[1],
          payload.latest[2],
        ],
      }),
    ).toBeNull();
    expect(
      parseWaterQualitySeries({
        ...payload,
        latest: [
          { ...tie, tied_values: [tiedValues[0]] },
          payload.latest[1],
          payload.latest[2],
        ],
      }),
    ).toBeNull();
  });

  it("rejects a record count that does not match the records", () => {
    expect(parseWaterQualitySeries({ ...makePayload(), record_count: 3 })).toBeNull();
  });

  it("rejects reformatted timestamps", () => {
    const payload = makePayload();
    const records = [
      { ...payload.records[0], timestamp: "2026-01-30T23:30:00Z" },
      payload.records[1],
    ];

    expect(parseWaterQualitySeries({ ...payload, records })).toBeNull();
  });

  it("accepts the verified UTC clock used by the isolated demo store", () => {
    const payload = makePayload({
      timestamp_clock: { label: "UTC", timezone_status: "verified_utc" },
    });

    const parsed = parseWaterQualitySeries(payload);

    expect(parsed?.timestamp_clock).toEqual({
      label: "UTC",
      timezone_status: "verified_utc",
    });
    expect(parsed?.records.map((record) => record.timestamp)).toEqual([
      "2026-01-30 23:30:00",
      "2026-01-30 23:45:00",
    ]);
  });

  it("rejects clock pairs outside the two supported descriptions", () => {
    expect(
      parseWaterQualitySeries({
        ...makePayload(),
        timestamp_clock: { label: "UTC", timezone_status: "unverified" },
      }),
    ).toBeNull();
    expect(
      parseWaterQualitySeries({
        ...makePayload(),
        timestamp_clock: { label: "IST", timezone_status: "verified_utc" },
      }),
    ).toBeNull();
    expect(
      parseWaterQualitySeries({
        ...makePayload(),
        timestamp_clock: { label: "CET", timezone_status: "verified_utc" },
      }),
    ).toBeNull();
  });

  it("keeps the fixed parameter list stable", () => {
    expect(SERIES_PARAMETERS).toEqual([
      "dissolved_oxygen_mg_l",
      "ph",
      "temperature_c",
    ]);
  });
});
