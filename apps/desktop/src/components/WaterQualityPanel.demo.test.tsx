import type { ReactNode } from "react";
import { renderToStaticMarkup as renderRaw } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "../i18n/I18nProvider";
import type {
  LatestParameterValue,
  SeriesRecord,
  WaterQualitySeriesResponse,
} from "../lib/waterQualitySeries";
import { WaterQualityResults } from "./WaterQualityPanel";

function renderToStaticMarkup(node: ReactNode): string {
  return renderRaw(<I18nProvider storage={null}>{node}</I18nProvider>);
}

const RECORD: SeriesRecord = {
  timestamp: "2026-12-25 07:52:38",
  dissolved_oxygen_mg_l: 6.16,
  ph: 7.51,
  temperature_c: 27.99,
  qc_do_status: "PASS",
  qc_ph_status: "PASS",
  qc_datetime_status: "PASS",
  qc_do_raw: "ok",
  qc_ph_raw: "ok",
  qc_datetime_raw: "ok",
};

function latest(
  parameter: LatestParameterValue["parameter"],
  label: string,
  unit: string,
  value: number,
): LatestParameterValue {
  return {
    parameter,
    label,
    unit,
    status: "usable",
    value,
    qc_status: "PASS",
    qc_reason: "Newest stored demo reading with demo store quality ok.",
    timestamp: "2026-12-25 07:52:38",
    tied_values: [],
  };
}

function demoPayload(): WaterQualitySeriesResponse {
  return {
    pond_id: "demo_active_pond_01",
    data_mode: "historical_replay",
    is_live: false,
    source: {
      dataset: "FINORA isolated demo store (SIMULATED DEMO HISTORY)",
      pinned_commit: "not_applicable_isolated_demo_store",
      attribution: "SIMULATED DEMO HISTORY.",
      licence_note: "Internal FINORA demo data.",
    },
    timestamp_clock: { label: "UTC", timezone_status: "verified_utc" },
    available_pond_count: 1,
    record_count: 1,
    latest: [
      latest("dissolved_oxygen_mg_l", "Dissolved oxygen (DO)", "mg/L", 6.16),
      latest("ph", "pH", "pH", 7.51),
      latest("temperature_c", "Temperature", "°C", 27.99),
    ],
    records: [RECORD],
  };
}

describe("WaterQualityResults demo history labels", () => {
  it("labels stored demo records as simulated and states the UTC clock", () => {
    const html = renderToStaticMarkup(<WaterQualityResults data={demoPayload()} />);

    expect(html).toContain("SIMULATED DEMO HISTORY");
    expect(html).toContain("SIMULATED DEMO HISTORY — STORED RECORDS, NOT LIVE");
    expect(html).toContain("Recorded at (UTC, verified demo store clock)");
    expect(html).toContain("Demo ponds with stored readings:");
    expect(html).toContain("FINORA isolated demo store");
    expect(html).toContain("2026-12-25 07:52:38");
    expect(html).toContain("6.16");
  });

  it("keeps the pinned archive wording for the IST clock", () => {
    const payload = demoPayload();
    const html = renderToStaticMarkup(
      <WaterQualityResults
        data={{
          ...payload,
          timestamp_clock: { label: "IST", timezone_status: "unverified" },
        }}
      />,
    );

    expect(html).toContain("HISTORICAL REPLAY — NOT LIVE");
    expect(html).toContain("Recorded at (IST, timezone unverified)");
    expect(html).toContain("Verified ponds:");
  });
});
