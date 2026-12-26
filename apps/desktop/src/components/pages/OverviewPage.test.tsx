import type React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "../../i18n/I18nProvider";
import {
  HISTORICAL_PREVIEW_WARNING,
  type HistoricalPreviewResponse,
} from "../../lib/alertsContract";
import {
  LIVE_DATA_MODE,
  LIVE_SOURCE_LABEL,
  type LiveFreshness,
  type LiveReadingsResponse,
} from "../../lib/liveMonitoring";
import type { WaterQualitySeriesResponse } from "../../lib/waterQualitySeries";
import {
  HistoricalSummaryView,
  SimulatedReadingsView,
  type HistoricalState,
} from "./OverviewPage";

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

function makeLiveData(freshness: LiveFreshness): LiveReadingsResponse {
  const reading = {
    event_id: "demo-demo_active_pond_01-000001",
    pond_id: "demo_active_pond_01",
    source: "finora_demo_json_stream",
    source_mode: LIVE_DATA_MODE as typeof LIVE_DATA_MODE,
    source_label: LIVE_SOURCE_LABEL as typeof LIVE_SOURCE_LABEL,
    is_simulated: true as const,
    observed_at: "2026-12-23T10:00:00Z",
    ingested_at: "2026-12-23T10:00:01Z",
    dissolved_oxygen_mg_l: 6.25,
    do_unit: "mg/L",
    do_quality: "ok" as const,
    do_reason: null,
    ph: 7.42,
    ph_unit: "pH",
    ph_quality: "ok" as const,
    ph_reason: null,
    temperature_c: 27.6,
    temperature_unit: "°C",
    temperature_quality: "ok" as const,
    temperature_reason: null,
  };
  return {
    pond_id: "demo_active_pond_01",
    data_mode: LIVE_DATA_MODE,
    is_simulated: true,
    is_physical_sensor: false,
    source: {
      source: "finora_demo_json_stream",
      source_mode: LIVE_DATA_MODE as typeof LIVE_DATA_MODE,
      source_label: LIVE_SOURCE_LABEL as typeof LIVE_SOURCE_LABEL,
      is_simulated: true,
    },
    latest: reading,
    latest_by_parameter: [
      { parameter: "dissolved_oxygen_mg_l", unit: "mg/L", quality: "ok", value: 6.25, reason: null, observed_at: reading.observed_at },
      { parameter: "ph", unit: "pH", quality: "ok", value: 7.42, reason: null, observed_at: reading.observed_at },
      { parameter: "temperature_c", unit: "°C", quality: "ok", value: 27.6, reason: null, observed_at: reading.observed_at },
    ],
    readings: [reading],
    stream: {
      state: "running",
      pond_id: "demo_active_pond_01",
      source: "finora_demo_json_stream",
      source_mode: LIVE_DATA_MODE as typeof LIVE_DATA_MODE,
      source_label: LIVE_SOURCE_LABEL as typeof LIVE_SOURCE_LABEL,
      is_simulated: true,
      interval_seconds: 5,
      started_at: "2026-12-23T09:00:00Z",
      stopped_at: null,
      last_error: null,
      last_error_at: null,
      accepted_count: 10,
      duplicate_count: 0,
      rejected_count: 0,
      stored_reading_count: 10,
      last_ingested_at: reading.ingested_at,
      data_freshness: freshness,
      stale_after_seconds: 15,
      note: "Simulated demo stream",
    },
  };
}

function makeSeries(): WaterQualitySeriesResponse {
  return {
    pond_id: "ara2_0677080b",
    data_mode: "historical_replay",
    is_live: false,
    source: {
      dataset: "A2.1",
      pinned_commit: "abc1234",
      attribution: "Historical dataset attribution",
      licence_note: "Research use only",
    },
    timestamp_clock: { label: "IST", timezone_status: "unverified" },
    available_pond_count: 17,
    record_count: 3,
    latest: [],
    records: [
      {
        timestamp: "2026-01-30 23:45:00",
        dissolved_oxygen_mg_l: 4.2,
        ph: 7.1,
        temperature_c: 26.4,
        qc_do_status: "PASS",
        qc_ph_status: "PASS",
        qc_datetime_status: "PASS",
        qc_do_raw: "",
        qc_ph_raw: "",
        qc_datetime_raw: "",
      },
      {
        timestamp: "2026-01-31 00:00:00",
        dissolved_oxygen_mg_l: 3.8,
        ph: 7.2,
        temperature_c: 26.5,
        qc_do_status: "WARNING",
        qc_ph_status: "PASS",
        qc_datetime_status: "PASS",
        qc_do_raw: "low",
        qc_ph_raw: "",
        qc_datetime_raw: "",
      },
      {
        timestamp: "2026-01-31 00:15:00",
        dissolved_oxygen_mg_l: 4.0,
        ph: 7.0,
        temperature_c: 26.6,
        qc_do_status: "PASS",
        qc_ph_status: "PASS",
        qc_datetime_status: "PASS",
        qc_do_raw: "",
        qc_ph_raw: "",
        qc_datetime_raw: "",
      },
    ],
  };
}

function makePreview(): HistoricalPreviewResponse {
  return {
    pond_id: "ara2_0677080b",
    parameter: "dissolved_oxygen_mg_l",
    data_mode: "historical_replay",
    is_confirmed: false,
    total_records_analysed: 3,
    state_counts: {
      NORMAL: 0,
      WARNING: 0,
      CRITICAL: 0,
      MISSING_DATA: 0,
      UNRELIABLE_DATA: 0,
      THRESHOLD_NOT_CONFIGURED: 3,
    },
    overall_preview_state: "THRESHOLD_NOT_CONFIGURED",
    qc_data_quality: {
      qc_status_counts: { PASS: 2, WARNING: 1 },
      no_flag_recorded_count: 0,
      warning_count: 1,
      fail_count: 0,
      pass_count: 2,
      missing_status_count: 0,
      qc_caution_records: 1,
      data_quality_notes: [],
    },
    thresholds_status: "THRESHOLD_NOT_CONFIGURED",
    warning: HISTORICAL_PREVIEW_WARNING,
  };
}

const noop = () => {};

describe("Overview page safety semantics", () => {
  it("labels simulated live readings and converts confirmed UTC to IST", () => {
    const html = render(
      <SimulatedReadingsView
        state={{ status: "ok", data: makeLiveData("fresh"), error: null }}
        onRetry={noop}
      />,
    );
    expect(html).toContain('data-testid="overview-simulated-badge"');
    expect(html).toContain("Simulated");
    expect(html).toContain('data-testid="overview-live-freshness"');
    expect(html).toContain("Fresh");
    expect(html).toContain("15:30:00 IST");
    expect(html).toContain('title="2026-12-23T10:00:00Z"');
    expect(html).toContain("6.25");
    expect(html).not.toContain('data-testid="overview-live-stale"');
  });

  it("says plainly when simulated readings are stale and does not show them as current", () => {
    const html = render(
      <SimulatedReadingsView
        state={{ status: "ok", data: makeLiveData("stale"), error: null }}
        onRetry={noop}
      />,
    );
    expect(html).toContain('data-testid="overview-live-stale"');
    expect(html).toContain("Stale demo readings — not current values");
    expect(html).toContain('data-freshness="stale"');
    expect(html).toContain('data-stale="true"');
    expect(html).toContain("Last recorded (not current)");
  });

  it("shows retry when simulated readings cannot be fetched", () => {
    const html = render(
      <SimulatedReadingsView
        state={{ status: "error", data: null, error: "Local API unreachable" }}
        onRetry={noop}
      />,
    );
    expect(html).toContain('data-testid="overview-live-error"');
    expect(html).toContain("Retry now");
    expect(html).not.toContain('data-testid="overview-live-metrics"');
  });

  it("keeps historical trend and alert summary labelled, scoped to pond and date range", () => {
    const state: HistoricalState = {
      phase: "loaded",
      series: makeSeries(),
      preview: makePreview(),
    };
    const html = render(
      <HistoricalSummaryView
        state={state}
        pondId="ara2_0677080b"
        parameter="dissolved_oxygen_mg_l"
        pondSelectId="pond-select"
        trendSelectId="trend-select"
        onPondChange={noop}
        onParameterChange={noop}
        onRetry={noop}
      />,
    );
    expect(html).toContain('data-testid="overview-historical-badge"');
    expect(html).toContain("Historical");
    expect(html).toContain("Read-only historical replay — not current pond status");
    expect(html).toContain('data-testid="overview-historical-range"');
    expect(html).toContain("2026-01-30 23:45:00 – 2026-01-31 00:15:00");
    expect(html).toContain("IST, timezone unverified");
    expect(html).toContain('data-testid="overview-historical-threshold"');
    expect(html).toContain("Thresholds: Not configured");
    expect(html).toContain("No Safe, Warning or Danger status is shown for this pond.");
    expect(html).toContain('data-testid="overview-state-count-THRESHOLD_NOT_CONFIGURED"');
    expect(html).toContain('data-keep-caution="true"');
    expect(html).not.toContain("THRESHOLD_NOT_CONFIGURED: 3");
    expect(html).not.toContain(">NO_FLAG_RECORDED<");
  });

  it("shows the demo-mode unavailable state for the alert preview", () => {
    const html = render(
      <HistoricalSummaryView
        state={{ phase: "demo-unavailable", series: makeSeries() }}
        pondId="ara2_0677080b"
        parameter="dissolved_oxygen_mg_l"
        pondSelectId="pond-select"
        trendSelectId="trend-select"
        onPondChange={noop}
        onParameterChange={noop}
        onRetry={noop}
      />,
    );
    expect(html).toContain('data-testid="overview-historical-demo-unavailable"');
    expect(html).toContain("Historical alert preview unavailable in demo mode.");
    expect(html).not.toContain('data-testid="overview-state-count-THRESHOLD_NOT_CONFIGURED"');
  });

  it("shows loading, error with retry, and unavailable date range", () => {
    const loading = render(
      <HistoricalSummaryView
        state={{ phase: "loading" }}
        pondId="ara2_0677080b"
        parameter="dissolved_oxygen_mg_l"
        pondSelectId="pond-select"
        trendSelectId="trend-select"
        onPondChange={noop}
        onParameterChange={noop}
        onRetry={noop}
      />,
    );
    expect(loading).toContain('data-testid="overview-historical-loading"');

    const error = render(
      <HistoricalSummaryView
        state={{ phase: "error", message: "HTTP 503" }}
        pondId="ara2_0677080b"
        parameter="dissolved_oxygen_mg_l"
        pondSelectId="pond-select"
        trendSelectId="trend-select"
        onPondChange={noop}
        onParameterChange={noop}
        onRetry={noop}
      />,
    );
    expect(error).toContain('data-testid="overview-historical-error"');
    expect(error).toContain("Retry");

    const empty = render(
      <HistoricalSummaryView
        state={{
          phase: "loaded",
          series: { ...makeSeries(), records: [] },
          preview: makePreview(),
        }}
        pondId="ara2_0677080b"
        parameter="dissolved_oxygen_mg_l"
        pondSelectId="pond-select"
        trendSelectId="trend-select"
        onPondChange={noop}
        onParameterChange={noop}
        onRetry={noop}
      />,
    );
    expect(empty).toContain("Date range unavailable");
  });
});
