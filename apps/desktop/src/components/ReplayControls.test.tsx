import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { I18nProvider } from "../i18n/I18nProvider";
import {
  buildReplayPlan,
  enterReplay,
  jumpToEnd,
  seekReplay,
  startPlayback,
  type ReplayPlan,
  type ReplayState,
} from "../lib/replay";
import type { SeriesRecord } from "../lib/waterQualitySeries";
import ReplayControls, { type ReplayHandlers } from "./ReplayControls";

function record(timestamp: string, overrides: Partial<SeriesRecord> = {}): SeriesRecord {
  return {
    timestamp,
    dissolved_oxygen_mg_l: 5,
    ph: 8.1,
    temperature_c: 25,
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
  record("2026-01-30 23:30:00"),
  record("2026-01-30 23:45:00"),
  record("2026-01-31 00:00:00"),
  record("2026-01-31 00:15:00"),
];

const PLAN = buildReplayPlan(RECORDS);

function handlers(): ReplayHandlers {
  return {
    onEnter: vi.fn(),
    onExit: vi.fn(),
    onPlay: vi.fn(),
    onPause: vi.fn(),
    onPrevious: vi.fn(),
    onNext: vi.fn(),
    onStart: vi.fn(),
    onEnd: vi.fn(),
    onSeek: vi.fn(),
  };
}

function render(plan: ReplayPlan, state: ReplayState, total: number): string {
  return renderToStaticMarkup(
    <I18nProvider storage={null}>
      <ReplayControls
        plan={plan}
        state={state}
        totalRecords={total}
        handlers={handlers()}
      />
    </I18nProvider>,
  );
}

function tagForTestId(html: string, testId: string): string {
  const index = html.indexOf(`data-testid="${testId}"`);
  if (index === -1) {
    return "";
  }
  return html.slice(html.lastIndexOf("<", index), html.indexOf(">", index) + 1);
}

function isDisabled(html: string, testId: string): boolean {
  return /\bdisabled(="")?/.test(tagForTestId(html, testId));
}

function attribute(html: string, testId: string, name: string): string | null {
  const match = tagForTestId(html, testId).match(new RegExp(`\\b${name}="([^"]*)"`));
  return match?.[1] ?? null;
}

describe("ReplayControls", () => {
  it("offers entry only, paused, when replay is not active", () => {
    const html = render(PLAN, { active: false, stepIndex: 0, playing: false }, RECORDS.length);

    expect(html).toContain('data-testid="replay-controls"');
    expect(html).toContain('data-testid="replay-enter"');
    expect(html).toContain("Enter historical replay");
    expect(html).not.toContain('data-testid="replay-mode-banner"');
    expect(html).not.toContain('data-testid="replay-slider"');
    expect(html).not.toContain('data-testid="replay-play"');
  });

  it("starts at the beginning with the exact source timestamp and record count", () => {
    const html = render(PLAN, enterReplay(PLAN), RECORDS.length);

    expect(html).toContain('data-testid="replay-mode-banner"');
    expect(html).toContain("HISTORICAL REPLAY — NOT LIVE");
    expect(html).toContain('data-testid="replay-cursor-timestamp">2026-01-30 23:30:00<');
    expect(html).toContain('data-testid="replay-records-included">1 of 4 records<');
    expect(html).toContain('data-testid="replay-step-label">Step 1 of 4<');
    expect(html).toContain("IST, timezone unverified");
    expect(html).toContain("Replay is paused. Press Play to move through recorded timestamps.");

    // Start-of-series boundaries.
    expect(isDisabled(html, "replay-start")).toBe(true);
    expect(isDisabled(html, "replay-prev")).toBe(true);
    expect(isDisabled(html, "replay-next")).toBe(false);
    expect(isDisabled(html, "replay-end")).toBe(false);
    expect(isDisabled(html, "replay-play")).toBe(false);
    expect(isDisabled(html, "replay-pause")).toBe(true);
  });

  it("disables forward controls at the end and enables backward controls", () => {
    const html = render(PLAN, jumpToEnd(enterReplay(PLAN), PLAN), RECORDS.length);

    expect(html).toContain('data-testid="replay-cursor-timestamp">2026-01-31 00:15:00<');
    expect(html).toContain('data-testid="replay-records-included">4 of 4 records<');
    expect(isDisabled(html, "replay-play")).toBe(true);
    expect(isDisabled(html, "replay-next")).toBe(true);
    expect(isDisabled(html, "replay-end")).toBe(true);
    expect(isDisabled(html, "replay-prev")).toBe(false);
    expect(isDisabled(html, "replay-start")).toBe(false);
  });

  it("shows the running state and disables Play while playing", () => {
    const playing = startPlayback(seekReplay(enterReplay(PLAN), PLAN, 1), PLAN);
    const html = render(PLAN, playing, RECORDS.length);

    expect(html).toContain("Replay is running through recorded timestamps.");
    expect(isDisabled(html, "replay-play")).toBe(true);
    expect(isDisabled(html, "replay-pause")).toBe(false);
  });

  it("gives the slider an accessible label, bounds and value text", () => {
    const html = render(PLAN, seekReplay(enterReplay(PLAN), PLAN, 2), RECORDS.length);
    const slider = tagForTestId(html, "replay-slider");

    expect(slider).toContain('type="range"');
    expect(slider).toContain('min="0"');
    expect(slider).toContain('max="3"');
    expect(slider).toContain('value="2"');
    expect(slider).toContain("aria-valuetext=\"Selected timestamp 2026-01-31 00:00:00");
    expect(html).toContain("Replay cursor: recorded timestamps");
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Historical replay playback controls"');
  });

  it("reports how many records share the selected timestamp", () => {
    const records = [
      record("2026-01-30 23:30:00"),
      record("2026-01-30 23:30:00"),
      record("2026-01-30 23:45:00"),
    ];
    const plan = buildReplayPlan(records);
    const html = render(plan, enterReplay(plan), records.length);

    expect(html).toContain('data-testid="replay-step-record-count">2<');
    expect(html).toContain('data-testid="replay-records-included">2 of 3 records<');
    expect(html).toContain('data-testid="replay-step-label">Step 1 of 2<');
  });

  it("explains an unavailable timeline and offers no controls", () => {
    const plan = buildReplayPlan([record("30/01/2026 23:45")]);
    const html = render(plan, { active: false, stepIndex: 0, playing: false }, 1);

    expect(html).toContain('data-testid="replay-unavailable"');
    expect(html).toContain("Historical replay is unavailable for this series.");
    expect(html).toContain(
      "At least one source timestamp is not a valid YYYY-MM-DD HH:MM:SS value.",
    );
    expect(html).toContain("Source records were not changed.");
    expect(html).not.toContain('data-testid="replay-enter"');
    expect(html).not.toContain('data-testid="replay-play"');
  });

  it("states that playback is not a real-time clock", () => {
    const html = render(PLAN, enterReplay(PLAN), RECORDS.length);

    expect(html).toContain('data-testid="replay-cadence-note"');
    expect(html).toContain("It is not a real-time clock");
    expect(html).toContain('data-testid="replay-duplicate-note"');
    expect(attribute(html, "replay-exit", "aria-pressed")).toBe("true");
  });
});
