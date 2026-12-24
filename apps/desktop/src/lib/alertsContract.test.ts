import { describe, expect, it } from "vitest";

import {
  ALERT_STATES,
  HISTORICAL_PREVIEW_WARNING,
  parseHistoricalPreviewResponse,
  type AlertState,
  type QCDataQualitySummary,
} from "./alertsContract";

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

function makeQcSummary(
  overrides: Record<string, unknown> = {},
): QCDataQualitySummary {
  return {
    qc_status_counts: {
      PASS: 1,
      NO_FLAG_RECORDED: 2,
      WARNING: 3,
      FAIL: 4,
      MISSING: 5,
    },
    no_flag_recorded_count: 2,
    warning_count: 3,
    fail_count: 4,
    pass_count: 1,
    missing_status_count: 5,
    qc_caution_records: 2,
    data_quality_notes: [
      "The data source recorded no QC flag for this measurement. The reading is used with caution and is not QC-confirmed.",
      "dissolved_oxygen_mg_l QC status is WARNING.",
    ],
    ...overrides,
  } as QCDataQualitySummary;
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

function withoutField(key: string): unknown {
  const payload = makePayload() as Record<string, unknown>;
  delete payload[key];
  return payload;
}

describe("parseHistoricalPreviewResponse", () => {
  it("accepts a valid summary-only historical preview response", () => {
    const payload = makePayload();

    expect(parseHistoricalPreviewResponse(payload)).toEqual(payload);
  });

  it("accepts all six approved alert states", () => {
    for (const state of ALERT_STATES) {
      const payload = makePayload({
        overall_preview_state: state,
        state_counts: makeStateCounts({ [state]: 1 }),
      });
      const parsed = parseHistoricalPreviewResponse(payload);

      expect(parsed).not.toBeNull();
      expect(parsed?.overall_preview_state).toBe(state);
      expect(parsed?.state_counts[state]).toBe(1);
    }
  });

  it("rejects unknown alert states", () => {
    expect(
      parseHistoricalPreviewResponse(
        makePayload({ overall_preview_state: "BOGUS" }),
      ),
    ).toBeNull();

    expect(
      parseHistoricalPreviewResponse(
        makePayload({
          state_counts: { ...makeStateCounts(), BOGUS: 1 },
        }),
      ),
    ).toBeNull();
  });

  it("rejects missing fields and incorrect types", () => {
    const malformed: Array<[string, unknown]> = [
      ["null", null],
      ["array", []],
      ["missing pond_id", withoutField("pond_id")],
      ["missing qc summary", withoutField("qc_data_quality")],
      ["non-string pond_id", makePayload({ pond_id: 10 })],
      ["empty parameter", makePayload({ parameter: "" })],
      ["string record count", makePayload({ total_records_analysed: "2" })],
      ["negative state count", makePayload({ state_counts: makeStateCounts({ NORMAL: -1 }) })],
      [
        "non-integer state count",
        makePayload({ state_counts: makeStateCounts({ NORMAL: 1.5 }) }),
      ],
      [
        "non-array data-quality notes",
        makePayload({
          qc_data_quality: makeQcSummary({ data_quality_notes: "not an array" }),
        }),
      ],
      [
        "negative QC count",
        makePayload({
          qc_data_quality: makeQcSummary({ no_flag_recorded_count: -1 }),
        }),
      ],
      ["non-string warning", makePayload({ warning: 123 })],
    ];

    for (const [, payload] of malformed) {
      expect(parseHistoricalPreviewResponse(payload)).toBeNull();
    }
  });

  it("rejects unexpected top-level fields and private evidence fields", () => {
    for (const key of [
      "records",
      "proof",
      "signature",
      "sha256",
      "hash",
      "traceback",
      "secret",
    ]) {
      expect(parseHistoricalPreviewResponse(makePayload({ [key]: "private" }))).toBeNull();
    }
  });

  it("rejects unexpected QC summary fields", () => {
    const qcDataQuality = { ...makeQcSummary(), signature: "private" };

    expect(
      parseHistoricalPreviewResponse(makePayload({ qc_data_quality: qcDataQuality })),
    ).toBeNull();
  });

  it("rejects incorrect data mode", () => {
    expect(
      parseHistoricalPreviewResponse(
        makePayload({ data_mode: "real_sensor" }),
      ),
    ).toBeNull();
  });

  it("rejects confirmed responses", () => {
    expect(parseHistoricalPreviewResponse(makePayload({ is_confirmed: true }))).toBeNull();
  });

  it("rejects incorrect threshold status", () => {
    expect(
      parseHistoricalPreviewResponse(
        makePayload({ thresholds_status: "NORMAL" }),
      ),
    ).toBeNull();
  });

  it("rejects missing or non-explicit warning text", () => {
    expect(parseHistoricalPreviewResponse(makePayload({ warning: "Live data" }))).toBeNull();
    expect(parseHistoricalPreviewResponse(withoutField("warning"))).toBeNull();
  });

  it("preserves aggregate counts and QC caution counts", () => {
    const qcDataQuality = makeQcSummary({
      qc_status_counts: {
        PASS: 7,
        NO_FLAG_RECORDED: 2,
        WARNING: 3,
        FAIL: 1,
        MISSING: 4,
      },
      no_flag_recorded_count: 2,
      warning_count: 3,
      fail_count: 1,
      pass_count: 7,
      missing_status_count: 4,
      qc_caution_records: 2,
    });
    const parsed = parseHistoricalPreviewResponse(
      makePayload({
        total_records_analysed: 17,
        state_counts: makeStateCounts({
          WARNING: 3,
          UNRELIABLE_DATA: 4,
          THRESHOLD_NOT_CONFIGURED: 10,
        }),
        overall_preview_state: "UNRELIABLE_DATA",
        qc_data_quality: qcDataQuality,
      }),
    );

    expect(parsed?.total_records_analysed).toBe(17);
    expect(parsed?.state_counts).toEqual({
      NORMAL: 0,
      WARNING: 3,
      CRITICAL: 0,
      MISSING_DATA: 0,
      UNRELIABLE_DATA: 4,
      THRESHOLD_NOT_CONFIGURED: 10,
    });
    expect(parsed?.qc_data_quality).toEqual(qcDataQuality);
    expect(parsed?.qc_data_quality.no_flag_recorded_count).toBe(2);
    expect(parsed?.qc_data_quality.qc_caution_records).toBe(2);
  });
});
