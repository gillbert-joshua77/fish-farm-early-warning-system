import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "../i18n/I18nProvider";
import { buildReplayPlan, enterReplay, recordsThroughStep, seekReplay } from "../lib/replay";
import type {
  LatestParameterValue,
  SeriesRecord,
  WaterQualitySeriesResponse,
} from "../lib/waterQualitySeries";
import { TrendChart, WaterQualityResults } from "./WaterQualityPanel";

function record(timestamp: string, overrides: Partial<SeriesRecord> = {}): SeriesRecord {
  return {
    timestamp,
    dissolved_oxygen_mg_l: 5.4,
    ph: 8.1,
    temperature_c: 25.1,
    qc_do_status: "NO_FLAG_RECORDED",
    qc_ph_status: "NO_FLAG_RECORDED",
    qc_datetime_status: "PASS",
    qc_do_raw: "",
    qc_ph_raw: "",
    qc_datetime_raw: "",
    ...overrides,
  };
}

const RECORDS: SeriesRecord[] = [
  record("2026-01-30 23:30:00", { dissolved_oxygen_mg_l: 5.4 }),
  record("2026-01-30 23:45:00", { dissolved_oxygen_mg_l: 5.5 }),
  record("2026-01-31 00:00:00", { dissolved_oxygen_mg_l: 9.9 }),
  record("2026-01-31 00:15:00", { dissolved_oxygen_mg_l: null }),
];

function latest(
  parameter: LatestParameterValue["parameter"],
  label: string,
  unit: string,
  value: number | null = 5.5,
): LatestParameterValue {
  return {
    parameter,
    label,
    unit,
    status: value === null ? "unusable" : "usable",
    value,
    qc_status: value === null ? "NO_FLAG_RECORDED" : "PASS",
    qc_reason: "Final QC status is PASS.",
    timestamp: "2026-01-31 00:00:00",
    tied_values: [],
  };
}

function payload(records: SeriesRecord[]): WaterQualitySeriesResponse {
  return {
    pond_id: "ara2_fixture",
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
    record_count: records.length,
    latest: [
      latest("dissolved_oxygen_mg_l", "Dissolved oxygen (DO)", "mg/L"),
      latest("ph", "pH", "pH units", null),
      latest("temperature_c", "Temperature", "°C", 25.2),
    ],
    records,
  };
}

function render(node: ReactNode): string {
  return renderToStaticMarkup(<I18nProvider storage={null}>{node}</I18nProvider>);
}

function chartPointCount(html: string): number {
  return (html.match(/data-testid="chart-point-/g) ?? []).length;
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
  const tag = html.slice(html.lastIndexOf("<", markerIndex), html.indexOf(">", markerIndex) + 1);
  const match = tag.match(new RegExp(`\\b${attribute}="([^"]*)"`));
  return match?.[1] ?? null;
}

function numericAxisLabels(html: string): string[] {
  return Array.from(html.matchAll(/<text x="4" y="(\d+)"[^>]*>([^<]+)<\/text>/g))
    .filter((match) => Number(match[1]) <= 204)
    .map((match) => match[2]);
}

describe("Historical replay integration", () => {
  it("keeps the static archive view when replay is off", () => {
    const html = render(<WaterQualityResults data={payload(RECORDS)} />);

    expect(html).toContain('data-replay-active="false"');
    expect(html).toContain('data-testid="replay-enter"');
    expect(html).not.toContain('data-testid="replay-mode-banner"');
    expect(html).toContain('data-testid="latest-grid"');
    expect(html).toContain('data-testid="latest-card-ph"');
    expect(html).toContain("HISTORICAL REPLAY — NOT LIVE");
    expect(html).not.toContain('data-testid="replay-weather-unavailable"');
    expect(html).not.toContain("WeatherAPI");
  });

  it("explains an empty series and offers no replay", () => {
    const html = render(<WaterQualityResults data={payload([])} />);

    expect(html).toContain('data-testid="replay-unavailable"');
    expect(html).toContain("This series has no records to replay.");
    expect(html).not.toContain('data-testid="replay-enter"');
    expect(html).toContain('data-testid="chart-empty"');
  });

  it("disables replay for unsafe chronology and keeps the source order untouched", () => {
    const unsafe = [
      record("2026-01-31 00:00:00"),
      record("2026-01-30 23:30:00"),
      record("2026-01-30 23:45:00"),
    ];
    const html = render(<WaterQualityResults data={payload(unsafe)} />);

    expect(html).toContain('data-testid="replay-unavailable"');
    expect(html).toContain("Source records are not in chronological order");
    expect(html).not.toContain('data-testid="replay-enter"');

    // Source order is displayed as supplied: the first record is the benchmark.
    expect(html).toContain('data-testid="chart-axis-start">2026-01-31 00:00:00<');
    expect(html).toContain('data-testid="chart-axis-end">2026-01-30 23:45:00<');
    expect(chartPointCount(html)).toBe(3);
    expect(html).toContain('data-testid="latest-card-ph"');
  });

  it("keeps future records out of chart data, domain, counts and labels", () => {
    const plan = buildReplayPlan(RECORDS);
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    const visible = recordsThroughStep(RECORDS, plan, 1);
    const html = render(<TrendChart records={visible} parameter="dissolved_oxygen_mg_l" />);

    expect(visible).toHaveLength(2);
    expect(chartPointCount(html)).toBe(2);
    expect(html).not.toContain("2026-01-31 00:00:00");
    expect(html).not.toContain("2026-01-31 00:15:00");
    expect(html).toContain('data-testid="chart-axis-end">2026-01-30 23:45:00<');

    // The later 9.9 value must not widen the numeric axis: values are 5.4 and 5.5.
    const labels = numericAxisLabels(html).map(Number);
    expect(labels).toHaveLength(2);
    expect(Math.max(...labels)).toBeLessThan(6);
    expect(Math.min(...labels)).toBeGreaterThanOrEqual(5.4);
  });

  it("reveals duplicate timestamps together with every record retained", () => {
    const records = [
      record("2026-01-30 23:30:00", { ph: 8.1 }),
      record("2026-01-30 23:30:00", { ph: 0, qc_ph_status: "WARNING" }),
      record("2026-01-30 23:45:00", { ph: 8.6 }),
    ];
    const plan = buildReplayPlan(records);
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    const visible = recordsThroughStep(records, plan, seekReplay(enterReplay(plan), plan, 0).stepIndex);
    const html = render(<TrendChart records={visible} parameter="ph" />);

    expect(visible).toHaveLength(2);
    expect(chartPointCount(html)).toBe(2);
    expect(attributeForTestId(html, "chart-point-0", "data-timestamp")).toBe(
      "2026-01-30 23:30:00",
    );
    expect(attributeForTestId(html, "chart-point-1", "data-timestamp")).toBe(
      "2026-01-30 23:30:00",
    );
    expect(attributeForTestId(html, "chart-point-1", "data-zero")).toBe("true");
  });

  it("preserves the pH zero lane and does not let a later zero affect an earlier cursor", () => {
    const records = [
      record("2026-01-30 23:30:00", { ph: 8.2 }),
      record("2026-01-30 23:45:00", { ph: 8.4 }),
      record("2026-01-31 00:00:00", { ph: 0, qc_ph_status: "WARNING", qc_ph_raw: "pH_out_of_range" }),
      record("2026-01-31 00:15:00", { ph: 8.6 }),
    ];
    const plan = buildReplayPlan(records);
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }

    const beforeZero = render(
      <TrendChart records={recordsThroughStep(records, plan, 1)} parameter="ph" />,
    );
    expect(beforeZero).not.toContain('data-testid="zero-lane"');
    expect(beforeZero).not.toContain('data-testid="chart-point-2"');
    expect(chartPointCount(beforeZero)).toBe(2);

    const atZero = render(
      <TrendChart records={recordsThroughStep(records, plan, 2)} parameter="ph" />,
    );
    expect(atZero).toContain('data-testid="zero-lane"');
    expect(attributeForTestId(atZero, "chart-point-2", "data-zero")).toBe("true");
    expect(attributeForTestId(atZero, "chart-point-2", "data-marker")).toBe("triangle");
    expect(chartPointCount(atZero)).toBe(3);
    expect(atZero).toContain("1 zero-valued observation");
  });

  it("keeps original timestamp strings and the unverified-IST disclosure", () => {
    const html = render(<WaterQualityResults data={payload(RECORDS)} />);

    expect(html).toContain("2026-01-30 23:30:00");
    expect(html).toContain("2026-01-31 00:15:00");
    expect(html).not.toContain("2026-01-30T23:30:00");
    expect(html).toContain("Clock: IST (unverified)");
    expect(html).toContain("No timezone conversion is applied.");
  });

  it("includes no weather, forecast, alert or live value in the replay pane", () => {
    const html = render(<WaterQualityResults data={payload(RECORDS)} />);

    expect(html).not.toContain("WeatherAPI");
    expect(html).not.toContain("humidity");
    expect(html).not.toContain('data-testid="forecast');
    expect(html).not.toContain("Live now");
    expect(html).toContain("HISTORICAL REPLAY — NOT LIVE");
  });
});
