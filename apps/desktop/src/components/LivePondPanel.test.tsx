import type React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider } from "../i18n/I18nProvider";
import {
  LIVE_SOURCE_LABEL,
  type LiveParameter,
  type LiveParameterState,
  type LiveReadingsResponse,
} from "../lib/liveMonitoring";
import type { LiveViewState } from "../hooks/useLiveReadings";
import { LiveMonitoringView } from "./LivePondPanel";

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

function makeData(overrides: Partial<LiveReadingsResponse> = {}): LiveReadingsResponse {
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
      makeParameter("ph", { value: 0 }),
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

function loaded(data: LiveReadingsResponse): LiveViewState {
  return { status: "ok", data, error: null };
}

describe("LiveMonitoringView", () => {
  it("shows the simulated label, pond identity, source and mode", () => {
    const html = render(<LiveMonitoringView state={loaded(makeData())} />);
    expect(html).toContain("SIMULATED — DEMO SENSOR STREAM — NOT A PHYSICAL MEASUREMENT");
    expect(html).toContain('data-testid="live-simulated-banner"');
    expect(html).toContain("demo_active_pond_01");
    expect(html).toContain("finora_demo_json_stream");
    expect(html).toContain("simulated_demo_stream");
    expect(html).toContain("2026-12-23T10:00:01Z");
  });

  it("shows values with units and preserves a zero reading", () => {
    const html = render(<LiveMonitoringView state={loaded(makeData())} />);
    expect(html).toContain("6.25");
    expect(html).toContain("mg/L");
    expect(html).toContain("27.6");
    expect(html).toContain("°C");
    const phBlock = html.slice(
      html.indexOf('data-testid="live-metric-ph"'),
      html.indexOf('data-testid="live-metric-temperature"'),
    );
    expect(phBlock).toContain('data-quality="ok"');
    expect(phBlock).toContain("0");
    expect(phBlock).not.toContain("Missing");
  });

  it("never shows a value for missing, unreliable or invalid readings", () => {
    const data = makeData({
      latest_by_parameter: [
        makeParameter("dissolved_oxygen_mg_l", {
          quality: "missing",
          value: null,
          reason: "Source reported a missing reading.",
        }),
        makeParameter("ph", {
          quality: "unreliable",
          value: null,
          reason: "Source flagged the reading as unreliable.",
        }),
        makeParameter("temperature_c", {
          quality: "invalid",
          value: null,
          reason: "Unit mismatch.",
        }),
      ],
    });
    const html = render(<LiveMonitoringView state={loaded(data)} />);
    const doBlock = html.slice(
      html.indexOf('data-testid="live-metric-do"'),
      html.indexOf('data-testid="live-metric-ph"'),
    );
    expect(doBlock).toContain("Missing");
    expect(doBlock).toContain("Source reported a missing reading.");
    expect(doBlock).not.toContain(">6.25<");
    expect(html).toContain("Unreliable");
    expect(html).toContain("Invalid");
  });

  it("shows stale freshness and stopped stream state", () => {
    const data = makeData({
      stream: {
        ...makeData().stream,
        state: "stopped",
        data_freshness: "stale",
        last_error: "connection lost",
      },
    });
    const html = render(<LiveMonitoringView state={loaded(data)} />);
    expect(html).toContain('data-freshness="stale"');
    expect(html).toContain("Stale");
    expect(html).toContain("Stopped");
  });

  it("shows the empty state when no reading exists", () => {
    const data = makeData({
      latest: null,
      latest_by_parameter: [],
      readings: [],
      stream: { ...makeData().stream, data_freshness: "no_data", stored_reading_count: 0 },
    });
    const html = render(<LiveMonitoringView state={loaded(data)} />);
    expect(html).toContain("No demo readings recorded yet");
    expect(html).toContain('data-testid="live-no-data"');
    expect(html).not.toContain('data-testid="live-metrics"');
  });

  it("shows an error state without hiding the last validated data", () => {
    const html = render(
      <LiveMonitoringView
        state={{
          status: "error",
          data: makeData(),
          error: "The local API could not be reached.",
        }}
      />,
    );
    expect(html).toContain('data-testid="live-error"');
    expect(html).toContain("The local API could not be reached.");
    expect(html).toContain("SIMULATED — DEMO SENSOR STREAM — NOT A PHYSICAL MEASUREMENT");
  });

  it("updates when newer data arrives", () => {
    const first = render(<LiveMonitoringView state={loaded(makeData())} />);
    const newer = makeData({
      latest: makeReading({ event_id: "demo-2", dissolved_oxygen_mg_l: 6.75 }) as
        LiveReadingsResponse["latest"],
      latest_by_parameter: [
        makeParameter("dissolved_oxygen_mg_l", { value: 6.75 }),
        makeParameter("ph", { value: 7.5 }),
        makeParameter("temperature_c", { value: 27.8 }),
      ],
      readings: [makeReading({ event_id: "demo-2", dissolved_oxygen_mg_l: 6.75 })] as
        LiveReadingsResponse["readings"],
    });
    const second = render(<LiveMonitoringView state={loaded(newer)} />);
    expect(first).toContain("6.25");
    expect(second).toContain("6.75");
    expect(second).not.toContain("6.25");
  });

  it("shows only the demo pond and no historical FWI pond", () => {
    const html = render(<LiveMonitoringView state={loaded(makeData())} />);
    expect(html).not.toContain("ara2_");
    expect(html).not.toContain("Historical replay");
  });
});
