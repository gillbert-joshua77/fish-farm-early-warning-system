import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import { renderToStaticMarkup as renderRaw } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchWaterQualitySeries } from "../api/client";
import { I18nProvider } from "../i18n/I18nProvider";
import type {
  LatestParameterValue,
  SeriesRecord,
  WaterQualitySeriesResponse,
} from "../lib/waterQualitySeries";
import WaterQualityPanel, {
  SeriesStatus,
  TrendChart,
  WaterQualityResults,
  submitWaterQualitySeries,
} from "./WaterQualityPanel";

vi.mock("../api/client", () => ({
  fetchWaterQualitySeries: vi.fn(),
  fetchDemoHistoryPonds: vi.fn(async () => null),
}));

const mockedFetch = vi.mocked(fetchWaterQualitySeries);

// Existing assertions stay in English; wrap rendered components in the provider.
function renderToStaticMarkup(node: ReactNode): string {
  return renderRaw(<I18nProvider storage={null}>{node}</I18nProvider>);
}

function makeRecord(overrides: Partial<SeriesRecord> = {}): SeriesRecord {
  return {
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
    ...overrides,
  };
}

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
    record_count: 3,
    latest: [
      makeLatest(),
      makeLatest({
        parameter: "ph",
        label: "pH",
        unit: "pH units",
        status: "unusable",
        value: null,
        qc_status: "NO_FLAG_RECORDED",
        qc_reason: "The newest reading has final QC status NO_FLAG_RECORDED.",
      }),
      makeLatest({
        parameter: "temperature_c",
        label: "Temperature",
        unit: "°C",
        status: "tie",
        value: null,
        qc_status: null,
        qc_reason: "2 readings share the newest timestamp. No value is selected.",
        tied_values: [
          { value: 25.1, qc_status: "PASS", timestamp: "2026-01-30 23:45:00" },
          { value: 25.4, qc_status: "WARNING", timestamp: "2026-01-30 23:45:00" },
        ],
      }),
    ],
    records: [
      makeRecord(),
      makeRecord({
        timestamp: "2026-01-30 23:45:00",
        dissolved_oxygen_mg_l: 5.5,
        qc_do_status: "PASS",
      }),
      makeRecord({
        timestamp: "2026-01-31 00:00:00",
        dissolved_oxygen_mg_l: null,
        qc_do_status: "MISSING",
      }),
    ],
    ...overrides,
  };
}

function attributeForTestId(
  html: string,
  testId: string,
  attribute: string,
): string | null {
  const markerIndex = html.indexOf(`data-testid="${testId}"`);
  if (markerIndex === -1) {
    return null;
  }
  const tagStart = html.lastIndexOf("<", markerIndex);
  const tagEnd = html.indexOf(">", markerIndex);
  const tag = html.slice(tagStart, tagEnd + 1);
  const match = tag.match(new RegExp(`\\b${attribute}="([^"]*)"`));
  return match?.[1] ?? null;
}

function tagForTestId(html: string, testId: string): string {
  const markerIndex = html.indexOf(`data-testid="${testId}"`);
  if (markerIndex === -1) {
    return "";
  }
  const tagStart = html.lastIndexOf("<", markerIndex);
  const tagEnd = html.indexOf(">", markerIndex);
  return html
    .slice(tagStart + 1, tagEnd)
    .trim()
    .split(/\s/)[0];
}

function numericAxisLabels(html: string): string[] {
  return Array.from(html.matchAll(/<text x="4" y="(\d+)"[^>]*>([^<]+)<\/text>/g))
    .filter((match) => Number(match[1]) <= 204)
    .map((match) => match[2]);
}

function markerX(html: string, testId: string): number {
  const shape = attributeForTestId(html, testId, "d");
  const match = shape?.match(/^M([\d.]+),/);
  return match ? Number(match[1]) : Number.NaN;
}

function attrFromTag(tag: string, attribute: string): string | null {
  const match = tag.match(new RegExp(`\\b${attribute}="([^"]*)"`));
  return match?.[1] ?? null;
}

function parseOptionalNumber(value: string | undefined): number | null {
  const trimmed = (value ?? "").trim();
  if (trimmed === "") {
    return null;
  }
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : null;
}

function loadPondRecords(pondId: string): SeriesRecord[] {
  const csvPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../../../data/raw/fwi-continuous-water-quality/csv",
    `${pondId}.csv`,
  );
  const lines = readFileSync(csvPath, "utf8")
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/);

  return lines.slice(1).map((line) => {
    const [timestamp, doValue, phValue, tempValue, qcDateTime, qcDo, qcPh] =
      line.split(",");
    const ph = parseOptionalNumber(phValue);
    const phRaw = (qcPh ?? "").trim();

    return makeRecord({
      timestamp: timestamp.trim(),
      dissolved_oxygen_mg_l: parseOptionalNumber(doValue),
      ph,
      temperature_c: parseOptionalNumber(tempValue),
      qc_do_status: "NO_FLAG_RECORDED",
      qc_ph_status: ph === 0 ? "WARNING" : phRaw.length > 0 ? "WARNING" : "NO_FLAG_RECORDED",
      qc_datetime_status: "PASS",
      qc_do_raw: qcDo ?? "",
      qc_ph_raw: qcPh ?? "",
      qc_datetime_raw: qcDateTime ?? "",
    });
  });
}

function expectedX(index: number, recordCount: number): number {
  return Number((48 + (index / (recordCount - 1)) * 656).toFixed(1));
}

function makeCallbacks() {
  return {
    onLoading: vi.fn(),
    onLoaded: vi.fn(),
    onFailure: vi.fn(),
  };
}

beforeEach(() => {
  mockedFetch.mockReset();
});

describe("WaterQualityPanel", () => {
  it("renders the form and empty state without fetching", () => {
    const html = renderToStaticMarkup(<WaterQualityPanel />);

    expect(html).toContain('data-testid="historical-series-card"');
    expect(html).toContain('data-testid="pond-id-input"');
    expect(html).toContain("Load historical readings");
    expect(html).toContain('data-testid="empty-state"');
    expect(html).not.toContain("HISTORICAL REPLAY — NOT LIVE");
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  it("submits the trimmed pond ID with the supplied signal", async () => {
    const payload = makePayload();
    mockedFetch.mockResolvedValue(payload);
    const controller = new AbortController();
    const callbacks = makeCallbacks();

    await submitWaterQualitySeries("  ara2_a  ", callbacks, controller.signal);

    expect(mockedFetch).toHaveBeenCalledWith("ara2_a", controller.signal);
    expect(callbacks.onLoading).toHaveBeenCalledTimes(1);
    expect(callbacks.onLoaded).toHaveBeenCalledWith(payload);
    expect(callbacks.onFailure).not.toHaveBeenCalled();
  });

  it("rejects a blank pond ID before calling the client", async () => {
    const callbacks = makeCallbacks();

    await submitWaterQualitySeries("   ", callbacks);

    expect(mockedFetch).not.toHaveBeenCalled();
    expect(callbacks.onLoading).not.toHaveBeenCalled();
    expect(callbacks.onFailure).toHaveBeenCalledWith({
      phase: "validation-error",
      message: "Enter a pond ID before loading historical readings.",
    });
  });

  it("classifies request and validation failures", async () => {
    const validationCallbacks = makeCallbacks();
    mockedFetch.mockRejectedValueOnce(new Error("Local API returned invalid JSON."));
    await submitWaterQualitySeries("ara2_a", validationCallbacks);
    expect(validationCallbacks.onFailure).toHaveBeenCalledWith({
      phase: "validation-error",
      message: "Local API returned invalid JSON.",
    });

    const requestCallbacks = makeCallbacks();
    mockedFetch.mockRejectedValueOnce(new Error("Local API returned HTTP 503."));
    await submitWaterQualitySeries("ara2_a", requestCallbacks);
    expect(requestCallbacks.onFailure).toHaveBeenCalledWith({
      phase: "request-error",
      message: "Local API returned HTTP 503.",
    });
  });

  it("renders loading, request-error and validation-error states distinctly", () => {
    const loading = renderToStaticMarkup(<SeriesStatus status={{ phase: "loading" }} />);
    const requestError = renderToStaticMarkup(
      <SeriesStatus
        status={{ phase: "request-error", message: "Local API returned HTTP 404." }}
      />,
    );
    const validationError = renderToStaticMarkup(
      <SeriesStatus
        status={{
          phase: "validation-error",
          message: "Local API returned an unexpected historical water-quality response.",
        }}
      />,
    );

    expect(loading).toContain('data-testid="loading-state"');
    expect(loading).toContain("Loading historical readings…");
    expect(requestError).toContain('data-testid="request-error"');
    expect(requestError).toContain("Request failed");
    expect(requestError).toContain("Local API returned HTTP 404.");
    expect(validationError).toContain('data-testid="validation-error"');
    expect(validationError).toContain("Response rejected");
    expect(validationError).toContain(
      "Local API returned an unexpected historical water-quality response.",
    );
    expect(requestError).not.toContain("Response rejected");
    expect(validationError).not.toContain("Request failed");
  });
});

describe("WaterQualityResults", () => {
  it("shows the non-live banner, data mode, record count and source labels", () => {
    const html = renderToStaticMarkup(<WaterQualityResults data={makePayload()} />);

    expect(html).toContain('data-testid="series-nonlive-banner"');
    expect(html).toContain("HISTORICAL REPLAY — NOT LIVE");
    expect(html).toContain("historical_replay");
    expect(html).toContain('data-testid="series-record-count"');
    expect(html).toContain("FWI Continuous Water Quality Campaign");
    expect(html).toContain("Data source: Fish Welfare Initiative.");
    expect(html).toContain("No formal licence file was found.");
    expect(html).toContain("IST");
    expect(html).toContain("unverified");
    expect(html).not.toContain("stale");
  });

  it("renders units, values, unusable and tie states with exact QC labels", () => {
    const html = renderToStaticMarkup(<WaterQualityResults data={makePayload()} />);

    expect(html).toContain("Dissolved oxygen (DO)");
    expect(html).toContain("mg/L");
    expect(html).toContain("pH units");
    expect(html).toContain("°C");
    expect(html).toContain("5.5");

    expect(html).toContain('data-testid="latest-unusable-ph"');
    expect(html).toContain("No usable latest value");
    expect(
      attributeForTestId(html, "latest-qc-ph", "class"),
    ).toContain("qcNoFlag");
    expect(html).toContain(">NO_FLAG_RECORDED<");

    expect(html).toContain('data-testid="latest-tie-temperature_c"');
    expect(html).toContain("Tie at the latest timestamp");
    expect(html).toContain("25.1");
    expect(html).toContain("25.4");
    expect(html).toContain("WARNING");
  });

  it("preserves original recorded timestamps and does not reformat them", () => {
    const payload = makePayload();
    const html = renderToStaticMarkup(<WaterQualityResults data={payload} />);

    expect(html).toContain("2026-01-30 23:45:00");
    expect(html).toContain('data-testid="chart-axis-start">2026-01-30 23:30:00<');
    expect(html).toContain('data-testid="chart-axis-end">2026-01-31 00:00:00<');
    expect(html).not.toContain("T23:30:00");
    expect(html).not.toContain("2026-01-30T");
  });

  it("draws one chart point per recorded value and keeps QC distinctions", () => {
    const html = renderToStaticMarkup(<WaterQualityResults data={makePayload()} />);

    expect(html).toContain('data-testid="series-chart"');
    expect(html).toContain('data-testid="chart-point-0"');
    expect(html).toContain('data-testid="chart-point-1"');
    // Third record has no DO value, so no point is drawn for it.
    expect(html).not.toContain('data-testid="chart-point-2"');

    expect(attributeForTestId(html, "chart-point-0", "data-qc-status")).toBe(
      "NO_FLAG_RECORDED",
    );
    expect(attributeForTestId(html, "chart-point-1", "data-qc-status")).toBe("PASS");
    expect(html).toContain("NO_FLAG_RECORDED");
    expect(html).toContain("FAIL");
  });

  it("shows an explicit message when a parameter has no chartable values", () => {
    const payload = makePayload({
      records: [
        makeRecord({ dissolved_oxygen_mg_l: null }),
        makeRecord({
          timestamp: "2026-01-30 23:45:00",
          dissolved_oxygen_mg_l: null,
        }),
      ],
      record_count: 2,
    });
    const html = renderToStaticMarkup(<WaterQualityResults data={payload} />);

    expect(html).toContain('data-testid="chart-empty"');
    expect(html).toContain("No recorded Dissolved oxygen (DO) values");
  });
});

function chartPointCount(html: string): number {
  return (html.match(/data-testid="chart-point-/g) ?? []).length;
}

describe("TrendChart pH zero-value lane", () => {
  it("moves a pH zero to the labelled lane, keeps all records and breaks the line", () => {
    const records = [
      makeRecord({ timestamp: "2026-01-09 08:00:00", ph: 8.4, qc_ph_status: "PASS" }),
      makeRecord({ timestamp: "2026-01-09 08:15:00", ph: 8.5, qc_ph_status: "WARNING" }),
      makeRecord({ timestamp: "2026-01-09 08:30:00", ph: 0, qc_ph_status: "WARNING" }),
      makeRecord({
        timestamp: "2026-01-09 08:45:00",
        ph: 8.6,
        qc_ph_status: "NO_FLAG_RECORDED",
      }),
      makeRecord({ timestamp: "2026-01-09 09:00:00", ph: null, qc_ph_status: "MISSING" }),
    ];
    const html = renderToStaticMarkup(<TrendChart records={records} parameter="ph" />);

    // Every non-null record is represented exactly once; the null record is not.
    expect(chartPointCount(html)).toBe(4);
    expect(html).toContain('data-testid="zero-lane"');
    expect(html).not.toContain('data-testid="chart-point-4"');

    // The zero keeps its timeline position and has its own warning marker.
    expect(attributeForTestId(html, "chart-point-2", "data-zero")).toBe("true");
    expect(attributeForTestId(html, "chart-point-2", "data-qc-status")).toBe("WARNING");
    expect(attributeForTestId(html, "chart-point-2", "data-marker")).toBe("triangle");
    expect(tagForTestId(html, "chart-point-2")).toBe("path");
    expect(markerX(html, "chart-point-2")).toBe(376);

    // Normal values stay in the numeric plot.
    expect(attributeForTestId(html, "chart-point-0", "data-zero")).toBe("false");
    expect(attributeForTestId(html, "chart-point-0", "data-marker")).toBe("circle");
    expect(attributeForTestId(html, "chart-point-1", "data-marker")).toBe("triangle");

    // The line breaks at the zero: two separate segments, no lane-height segment.
    const line = attributeForTestId(html, "chart-line", "d") ?? "";
    expect((line.match(/M/g) ?? []).length).toBe(2);
    expect(line).not.toContain(",232");

    expect(html).toContain('data-testid="chart-axis-note"');
    expect(html).toContain("excludes zero-valued observations");
    expect(html).toContain("All 5 records are retained");
    expect(html).toContain('data-testid="zero-lane-note"');
    expect(html).toContain("0 — documented equipment artifact");
    expect(html).toContain("source QC WARNING");
    expect(html).toContain("1 zero-valued observation");

    // The numeric axis uses non-zero values with padding, never 0.
    const labels = numericAxisLabels(html);
    expect(labels).toHaveLength(2);
    expect(Number(labels[0])).toBeGreaterThan(8.6);
    expect(Number(labels[1])).toBeLessThan(8.4);
    expect(labels[1]).not.toBe("0");
  });

  it("keeps multiple pH zeros visible at their own timeline positions", () => {
    const records = [
      makeRecord({ ph: 0, qc_ph_status: "WARNING" }),
      makeRecord({ ph: 8.5, qc_ph_status: "PASS" }),
      makeRecord({ ph: 0, qc_ph_status: "WARNING" }),
      makeRecord({ ph: 0, qc_ph_status: "WARNING" }),
      makeRecord({ ph: 8.6, qc_ph_status: "NO_FLAG_RECORDED" }),
    ];
    const html = renderToStaticMarkup(<TrendChart records={records} parameter="ph" />);

    expect(chartPointCount(html)).toBe(5);
    for (const index of [0, 2, 3]) {
      expect(attributeForTestId(html, `chart-point-${index}`, "data-zero")).toBe("true");
    }
    expect(html).toContain("3 zero-valued observations");

    const xs = [0, 2, 3].map((index) => markerX(html, `chart-point-${index}`));
    expect(xs).toEqual([48, 376, 540]);
    expect(xs[0]).toBeLessThan(xs[1]);
    expect(xs[1]).toBeLessThan(xs[2]);
  });

  it("pads the pH numeric axis around non-zero values", () => {
    const records = [
      makeRecord({ ph: 8.4, qc_ph_status: "PASS" }),
      makeRecord({ ph: 8.7, qc_ph_status: "PASS" }),
    ];
    const html = renderToStaticMarkup(<TrendChart records={records} parameter="ph" />);

    const labels = numericAxisLabels(html);
    expect(labels).toHaveLength(2);
    expect(Number(labels[0])).toBeGreaterThan(8.7);
    expect(Number(labels[1])).toBeLessThan(8.4);
    expect(Number(labels[0]) - Number(labels[1])).toBeGreaterThan(0.3);
    expect(html).not.toContain('data-testid="zero-lane"');
  });

  it("gives a non-zero height axis when every pH value is the same", () => {
    const records = [
      makeRecord({ ph: 8.5, qc_ph_status: "PASS" }),
      makeRecord({ ph: 8.5, qc_ph_status: "PASS" }),
    ];
    const html = renderToStaticMarkup(<TrendChart records={records} parameter="ph" />);

    const labels = numericAxisLabels(html);
    expect(labels).toHaveLength(2);
    expect(Number(labels[0])).toBeGreaterThan(8.5);
    expect(Number(labels[1])).toBeLessThan(8.5);
    expect(Number(labels[0]) - Number(labels[1])).toBeGreaterThan(0.1);
  });

  it("uses a safe fallback axis when every pH value is zero and still shows every zero", () => {
    const records = [
      makeRecord({ ph: 0, qc_ph_status: "WARNING" }),
      makeRecord({ ph: 0, qc_ph_status: "WARNING" }),
      makeRecord({ ph: 0, qc_ph_status: "WARNING" }),
    ];
    const html = renderToStaticMarkup(<TrendChart records={records} parameter="ph" />);

    expect(html).toContain("viewBox=\"0 0 720 264\"");
    expect(numericAxisLabels(html)).toEqual(["1", "0"]);
    expect(html).toContain('data-testid="chart-fallback-axis-note"');
    expect(html).toContain("safe 0–1 fallback");
    expect(chartPointCount(html)).toBe(3);
    expect(html).not.toContain('data-testid="chart-line"');
    for (const index of [0, 1, 2]) {
      expect(attributeForTestId(html, `chart-point-${index}`, "data-zero")).toBe("true");
    }
  });

  it("distinguishes WARNING and FAIL shapes without colour", () => {
    const records = [
      makeRecord({ ph: 8.5, qc_ph_status: "WARNING" }),
      makeRecord({ ph: 8.6, qc_ph_status: "FAIL" }),
      makeRecord({ ph: 8.7, qc_ph_status: "PASS" }),
    ];
    const html = renderToStaticMarkup(<TrendChart records={records} parameter="ph" />);

    expect(tagForTestId(html, "chart-point-0")).toBe("path");
    expect(attributeForTestId(html, "chart-point-0", "data-marker")).toBe("triangle");
    expect(tagForTestId(html, "chart-point-1")).toBe("rect");
    expect(attributeForTestId(html, "chart-point-1", "data-marker")).toBe("square");
    expect(tagForTestId(html, "chart-point-2")).toBe("circle");
    expect((html.match(/data-marker="triangle"/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect((html.match(/data-marker="square"/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("keeps DO zero and axis behaviour unchanged", () => {
    const records = [
      makeRecord({ dissolved_oxygen_mg_l: 0, qc_do_status: "WARNING" }),
      makeRecord({ dissolved_oxygen_mg_l: 5, qc_do_status: "PASS" }),
      makeRecord({ dissolved_oxygen_mg_l: null, qc_do_status: "MISSING" }),
    ];
    const html = renderToStaticMarkup(
      <TrendChart records={records} parameter="dissolved_oxygen_mg_l" />,
    );

    expect(html).toContain("viewBox=\"0 0 720 240\"");
    expect(numericAxisLabels(html)).toEqual(["5", "0"]);
    expect(html).not.toContain('data-testid="zero-lane"');
    expect(html).not.toContain('data-testid="chart-axis-note"');
    expect(attributeForTestId(html, "chart-point-0", "data-zero")).toBe("false");
    expect(attributeForTestId(html, "chart-point-0", "data-marker")).toBe("triangle");
    expect(html).not.toContain('data-testid="chart-point-2"');
  });

  it("keeps temperature zero and axis behaviour unchanged", () => {
    const records = [
      makeRecord({ temperature_c: 0, qc_datetime_status: "WARNING" }),
      makeRecord({ temperature_c: 25, qc_datetime_status: "PASS" }),
    ];
    const html = renderToStaticMarkup(<TrendChart records={records} parameter="temperature_c" />);

    expect(numericAxisLabels(html)).toEqual(["25", "0"]);
    expect(html).not.toContain('data-testid="zero-lane"');
    expect(attributeForTestId(html, "chart-point-0", "data-zero")).toBe("false");
  });

  it("keeps nulls as gaps and never converts them to zero", () => {
    const records = [
      makeRecord({ ph: 8.4, qc_ph_status: "PASS" }),
      makeRecord({ ph: null, qc_ph_status: "MISSING" }),
      makeRecord({ ph: 8.6, qc_ph_status: "PASS" }),
    ];
    const html = renderToStaticMarkup(<TrendChart records={records} parameter="ph" />);

    expect(chartPointCount(html)).toBe(2);
    expect(html).not.toContain('data-testid="chart-point-1"');
    expect(html).not.toContain('data-testid="zero-lane"');
    const line = attributeForTestId(html, "chart-line", "d") ?? "";
    expect((line.match(/M/g) ?? []).length).toBe(2);
  });
});

describe("Dense pH zero-lane regression fixtures", () => {
  it("keeps the single pH zero of ara2_0677080b clean and individually inspectable", () => {
    const records = loadPondRecords("ara2_0677080b");
    expect(records).toHaveLength(3042);
    const zeroIndices = records.flatMap((record, index) =>
      record.ph === 0 ? [index] : [],
    );
    expect(zeroIndices).toEqual([1719]);

    const html = renderToStaticMarkup(<TrendChart records={records} parameter="ph" />);
    const zero = records[1719];

    expect(chartPointCount(html)).toBe(3042);
    expect((html.match(/data-zero="true"/g) ?? []).length).toBe(1);
    expect(html).toContain('viewBox="0 0 720 264"');
    expect(html).not.toContain('data-testid="zero-detail-list"');
    expect(html).not.toContain('data-testid="zero-lane-dense-note"');

    expect(attributeForTestId(html, "chart-point-1719", "data-zero")).toBe("true");
    expect(attributeForTestId(html, "chart-point-1719", "data-qc-status")).toBe("WARNING");
    expect(attributeForTestId(html, "chart-point-1719", "data-marker")).toBe("triangle");
    expect(attributeForTestId(html, "chart-point-1719", "data-timestamp")).toBe(
      zero.timestamp,
    );
    expect(attributeForTestId(html, "chart-point-1719", "data-lane-row")).toBe("0");
    expect(markerX(html, "chart-point-1719")).toBe(expectedX(1719, 3042));

    const aria = attributeForTestId(html, "chart-point-1719", "aria-label") ?? "";
    expect(aria).toContain(zero.timestamp);
    expect(aria).toContain("QC WARNING");
    expect(html).toContain("1 zero-valued observation");
    expect(html).toContain("individually retained");
    expect(html).toContain("Vertical spacing is for visibility only");
    expect(html).toContain("not a water-quality measurement");
    expect(numericAxisLabels(html)).toHaveLength(2);
  });

  it("retains all 495 pH zeros of ara2_ca187575 as separate stacked markers and detail rows", () => {
    const records = loadPondRecords("ara2_ca187575");
    expect(records).toHaveLength(4206);
    const zeroIndices = records.flatMap((record, index) =>
      record.ph === 0 ? [index] : [],
    );
    expect(zeroIndices).toHaveLength(495);
    expect(zeroIndices[0]).toBe(3711);
    expect(zeroIndices[zeroIndices.length - 1]).toBe(4205);

    const html = renderToStaticMarkup(<TrendChart records={records} parameter="ph" />);

    expect(chartPointCount(html)).toBe(4206);
    expect((html.match(/data-zero="true"/g) ?? []).length).toBe(495);

    const markerTags = Array.from(
      html.matchAll(/<(?:path|rect|circle)\b[^>]*data-testid="chart-point-[^"]+"[^>]*>/g),
    ).map((match) => match[0]);
    expect(markerTags).toHaveLength(4206);

    const zeroTags = markerTags.filter(
      (tag) => attrFromTag(tag, "data-zero") === "true",
    );
    expect(zeroTags).toHaveLength(495);
    const zeroByIndex = new Map(
      zeroTags.map((tag) => [
        Number((attrFromTag(tag, "data-testid") ?? "").replace("chart-point-", "")),
        tag,
      ]),
    );
    expect([...zeroByIndex.keys()].sort((a, b) => a - b)).toEqual(zeroIndices);

    const detailTags = Array.from(
      html.matchAll(/<li\b[^>]*data-testid="zero-detail-[^"]+"[^>]*>/g),
    ).map((match) => match[0]);
    expect(detailTags).toHaveLength(495);
    const detailByIndex = new Map(
      detailTags.map((tag) => [
        Number((attrFromTag(tag, "data-testid") ?? "").replace("zero-detail-", "")),
        tag,
      ]),
    );
    expect([...detailByIndex.keys()].sort((a, b) => a - b)).toEqual(zeroIndices);

    const chartHeight = Number(html.match(/viewBox="0 0 720 (\d+)"/)?.[1]);
    expect(chartHeight).toBeGreaterThan(264);

    const rows = new Map<number, number[]>();
    let maxBottom = 0;
    let markerWidth = 0;

    for (const index of zeroIndices) {
      const tag = zeroByIndex.get(index);
      const detail = detailByIndex.get(index);
      expect(tag, `zero marker ${index}`).toBeDefined();
      expect(detail, `zero detail ${index}`).toBeDefined();
      if (!tag || !detail) {
        continue;
      }
      const record = records[index];

      expect(attrFromTag(tag, "data-qc-status")).toBe("WARNING");
      expect(attrFromTag(tag, "data-marker")).toBe("triangle");
      expect(attrFromTag(tag, "data-timestamp")).toBe(record.timestamp);
      expect(attrFromTag(detail, "data-timestamp")).toBe(record.timestamp);
      expect(attrFromTag(detail, "data-qc-status")).toBe("WARNING");
      expect(attrFromTag(tag, "data-lane-row")).toBe(
        attrFromTag(detail, "data-lane-row"),
      );

      const aria = attrFromTag(tag, "aria-label") ?? "";
      expect(aria).toContain(record.timestamp);
      expect(aria).toContain("QC WARNING");

      const numbers = (attrFromTag(tag, "d")?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(
        Number,
      );
      expect(numbers).toHaveLength(6);
      const [x, yTop, xLeft, yBottom, xRight] = numbers;
      expect(x).toBe(expectedX(index, 4206));
      expect(xLeft).toBeGreaterThanOrEqual(0);
      expect(xRight).toBeLessThanOrEqual(720);
      expect(yTop).toBeGreaterThan(214);
      expect(yBottom).toBeLessThanOrEqual(chartHeight - 1);
      maxBottom = Math.max(maxBottom, yBottom);
      markerWidth = xRight - xLeft;

      const laneRow = Number(attrFromTag(tag, "data-lane-row"));
      const rowXs = rows.get(laneRow) ?? [];
      rowXs.push(x);
      rows.set(laneRow, rowXs);
    }

    expect(rows.size).toBeGreaterThan(1);
    for (const rowXs of rows.values()) {
      const sorted = [...rowXs].sort((a, b) => a - b);
      for (let position = 1; position < sorted.length; position += 1) {
        expect(sorted[position] - sorted[position - 1]).toBeGreaterThan(markerWidth);
      }
    }
    expect(chartHeight).toBeGreaterThanOrEqual(maxBottom);
    expect(chartHeight).toBeLessThanOrEqual(maxBottom + 13);

    expect(html).toContain('data-testid="zero-lane-note"');
    expect(html).toContain("495 zero-valued observations");
    expect(html).toContain("individually retained");
    expect(html).toContain("Vertical spacing is for visibility only");
    expect(html).toContain("not a water-quality measurement");
    expect(html).toContain('data-testid="zero-lane-dense-note"');
    expect(html).toContain("display rows at their exact timeline x positions");
    expect(html).toContain("raw flags: pH_out_of_range");
    expect(numericAxisLabels(html)).toHaveLength(2);
  });

  it("keeps DO and temperature views of ara2_ca187575 free of the zero lane", () => {
    const records = loadPondRecords("ara2_ca187575");

    for (const parameter of ["dissolved_oxygen_mg_l", "temperature_c"] as const) {
      const html = renderToStaticMarkup(
        <TrendChart records={records} parameter={parameter} />,
      );
      expect(html).toContain('data-testid="series-chart"');
      expect(html).toContain('viewBox="0 0 720 240"');
      expect(html).not.toContain('data-testid="zero-lane"');
      expect(html).not.toContain('data-testid="zero-detail-list"');
      expect(html).not.toContain('data-testid="zero-lane-note"');
    }
  });
});
