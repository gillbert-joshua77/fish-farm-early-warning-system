import { describe, expect, it } from "vitest";

import {
  IDLE_REPLAY_STATE,
  advanceReplay,
  buildReplayPlan,
  clampReplayStep,
  compareSourceTimestamps,
  enterReplay,
  exitReplay,
  isAtEnd,
  isAtStart,
  jumpToEnd,
  jumpToStart,
  pausePlayback,
  recordsThroughStep,
  seekReplay,
  startPlayback,
  stepReplayBackward,
  stepReplayForward,
  type ReplayState,
} from "./replay";
import type { SeriesRecord } from "./waterQualitySeries";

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
  record("2026-01-30 23:30:00", { dissolved_oxygen_mg_l: 5.4 }),
  record("2026-01-30 23:45:00", { dissolved_oxygen_mg_l: 5.5 }),
  record("2026-01-31 00:00:00", { dissolved_oxygen_mg_l: null }),
  record("2026-01-31 00:15:00", { dissolved_oxygen_mg_l: 5.9 }),
];

function activeAt(stepIndex: number, records: SeriesRecord[] = RECORDS): ReplayState {
  const plan = buildReplayPlan(records);
  const entered = enterReplay(plan);
  return seekReplay(entered, plan, stepIndex);
}

describe("buildReplayPlan", () => {
  it("builds one step per distinct timestamp in source order", () => {
    const plan = buildReplayPlan(RECORDS);

    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    expect(plan.totalRecords).toBe(4);
    expect(plan.steps.map((step) => step.timestamp)).toEqual([
      "2026-01-30 23:30:00",
      "2026-01-30 23:45:00",
      "2026-01-31 00:00:00",
      "2026-01-31 00:15:00",
    ]);
    expect(plan.steps.map((step) => step.recordsIncluded)).toEqual([1, 2, 3, 4]);
  });

  it("treats equal adjacent timestamps as one step and keeps every record", () => {
    const records = [
      record("2026-01-30 23:30:00", { dissolved_oxygen_mg_l: 5.4 }),
      record("2026-01-30 23:30:00", { dissolved_oxygen_mg_l: 5.6 }),
      record("2026-01-30 23:45:00", { dissolved_oxygen_mg_l: 5.7 }),
    ];
    const plan = buildReplayPlan(records);

    expect(plan.ok).toBe(true);
    if (!plan.ok) {
      return;
    }
    expect(plan.steps).toHaveLength(2);
    expect(plan.steps[0]).toMatchObject({
      timestamp: "2026-01-30 23:30:00",
      startIndex: 0,
      endIndex: 1,
      recordCount: 2,
      recordsIncluded: 2,
    });

    const first = recordsThroughStep(records, plan, 0);
    expect(first).toHaveLength(2);
    expect(first.map((item) => item.dissolved_oxygen_mg_l)).toEqual([5.4, 5.6]);
    expect(first.map((item) => item.timestamp)).toEqual([
      "2026-01-30 23:30:00",
      "2026-01-30 23:30:00",
    ]);
  });

  it("refuses an empty series", () => {
    expect(buildReplayPlan([])).toEqual({ ok: false, reason: "empty" });
  });

  it("refuses malformed timestamps without changing the source order", () => {
    const records = [
      record("2026-01-30 23:30:00"),
      record("30/01/2026 23:45"),
      record("2026-01-30 23:45:00"),
    ];
    const before = records.map((item) => item.timestamp);

    expect(buildReplayPlan(records)).toEqual({
      ok: false,
      reason: "malformed_timestamp",
    });
    expect(records.map((item) => item.timestamp)).toEqual(before);
  });

  it("refuses impossible calendar values and reformatted timestamps", () => {
    for (const timestamp of [
      "2026-13-01 00:00:00",
      "2026-01-32 00:00:00",
      "2026-01-30 24:00:00",
      "2026-01-30 23:60:00",
      "2026-01-30T23:30:00Z",
    ]) {
      expect(buildReplayPlan([record(timestamp)])).toEqual({
        ok: false,
        reason: "malformed_timestamp",
      });
    }
  });

  it("refuses out-of-order records and never sorts them", () => {
    const records = [
      record("2026-01-30 23:30:00"),
      record("2026-01-30 23:15:00"),
    ];
    const before = records.map((item) => item.timestamp);

    expect(buildReplayPlan(records)).toEqual({ ok: false, reason: "out_of_order" });
    expect(records.map((item) => item.timestamp)).toEqual(before);
    expect(compareSourceTimestamps(records[0].timestamp, records[1].timestamp)).toBe(1);
  });
});

describe("replay cursor", () => {
  it("enters replay paused at the beginning", () => {
    const plan = buildReplayPlan(RECORDS);
    const state = enterReplay(plan);

    expect(state).toEqual({ active: true, stepIndex: 0, playing: false });
    expect(isAtStart(state)).toBe(true);
  });

  it("exits replay back to the static view", () => {
    expect(exitReplay()).toEqual(IDLE_REPLAY_STATE);
    expect(IDLE_REPLAY_STATE.active).toBe(false);
    expect(IDLE_REPLAY_STATE.playing).toBe(false);
  });

  it("exposes only records at or before the cursor at every step", () => {
    const plan = buildReplayPlan(RECORDS);

    for (let index = 0; plan.ok && index < plan.steps.length; index += 1) {
      const state = activeAt(index);
      const visible = recordsThroughStep(RECORDS, plan, state.stepIndex);
      const cursor = plan.steps[index].timestamp;

      expect(visible).toHaveLength(plan.steps[index].recordsIncluded);
      for (const item of visible) {
        expect(compareSourceTimestamps(item.timestamp, cursor)).toBeLessThanOrEqual(0);
      }
      expect(visible[visible.length - 1].timestamp).toBe(cursor);
    }
  });

  it("keeps future records out of the visible prefix", () => {
    const plan = buildReplayPlan(RECORDS);
    const visible = recordsThroughStep(RECORDS, plan, 1);

    expect(visible).toHaveLength(2);
    expect(visible.some((item) => item.timestamp === "2026-01-31 00:15:00")).toBe(false);
    expect(visible.map((item) => item.dissolved_oxygen_mg_l)).toEqual([5.4, 5.5]);
  });

  it("steps forward and backward and respects the boundaries", () => {
    const plan = buildReplayPlan(RECORDS);
    const start = enterReplay(plan);

    const previousAtStart = stepReplayBackward(start, plan);
    expect(previousAtStart.stepIndex).toBe(0);

    const forward = stepReplayForward(start, plan);
    expect(forward.stepIndex).toBe(1);
    expect(forward.playing).toBe(false);

    const back = stepReplayBackward(forward, plan);
    expect(back.stepIndex).toBe(0);

    const end = jumpToEnd(start, plan);
    expect(isAtEnd(end, plan)).toBe(true);
    expect(stepReplayForward(end, plan).stepIndex).toBe(plan.ok ? plan.steps.length - 1 : 0);
  });

  it("seeks to the requested recorded timestamp and clamps the index", () => {
    const plan = buildReplayPlan(RECORDS);
    const start = enterReplay(plan);

    expect(seekReplay(start, plan, 2).stepIndex).toBe(2);
    expect(seekReplay(start, plan, 99).stepIndex).toBe(3);
    expect(seekReplay(start, plan, -5).stepIndex).toBe(0);
    expect(clampReplayStep(plan, Number.NaN)).toBe(0);
  });

  it("jumps back to the beginning and pauses", () => {
    const plan = buildReplayPlan(RECORDS);
    const playing = startPlayback(activeAt(2), plan);
    const restarted = jumpToStart(playing);

    expect(restarted.stepIndex).toBe(0);
    expect(restarted.playing).toBe(false);
  });

  it("advances one recorded timestamp per tick and stops at the end", () => {
    const plan = buildReplayPlan(RECORDS);
    const playing = startPlayback(enterReplay(plan), plan);
    expect(playing.playing).toBe(true);

    const tickOne = advanceReplay(playing, plan);
    expect(tickOne.stepIndex).toBe(1);
    expect(tickOne.playing).toBe(true);

    const tickTwo = advanceReplay(tickOne, plan);
    const tickThree = advanceReplay(tickTwo, plan);
    expect(tickThree.stepIndex).toBe(3);
    expect(tickThree.playing).toBe(false);
    expect(advanceReplay(tickThree, plan).stepIndex).toBe(3);
  });

  it("pauses playback and does not advance while paused", () => {
    const plan = buildReplayPlan(RECORDS);
    const playing = startPlayback(enterReplay(plan), plan);
    const paused = pausePlayback(playing);

    expect(paused.playing).toBe(false);
    expect(advanceReplay(paused, plan)).toEqual(paused);
  });

  it("never starts playback at the last timestamp", () => {
    const plan = buildReplayPlan(RECORDS);
    const atEnd = jumpToEnd(enterReplay(plan), plan);

    expect(startPlayback(atEnd, plan).playing).toBe(false);
  });

  it("ignores replay actions when the plan is unavailable or replay is off", () => {
    const unavailable = buildReplayPlan([record("30/01/2026 23:45")]);

    expect(enterReplay(unavailable)).toEqual(IDLE_REPLAY_STATE);
    expect(startPlayback(IDLE_REPLAY_STATE, buildReplayPlan(RECORDS)).playing).toBe(false);
    expect(recordsThroughStep(RECORDS, unavailable, 0)).toEqual([]);
    expect(jumpToEnd(IDLE_REPLAY_STATE, unavailable)).toEqual(IDLE_REPLAY_STATE);
  });

  it("preserves original timestamp text with no timezone change", () => {
    const plan = buildReplayPlan(RECORDS);
    const visible = recordsThroughStep(RECORDS, plan, 2);

    expect(visible.map((item) => item.timestamp)).toEqual([
      "2026-01-30 23:30:00",
      "2026-01-30 23:45:00",
      "2026-01-31 00:00:00",
    ]);
    for (const item of visible) {
      expect(item.timestamp).not.toContain("T");
      expect(item.timestamp).not.toContain("Z");
    }
  });

  it("keeps QC values and every record unchanged in the visible prefix", () => {
    const records = [
      record("2026-01-30 23:30:00", { qc_do_status: "WARNING" }),
      record("2026-01-30 23:45:00", { qc_ph_status: "PASS" }),
      record("2026-01-31 00:00:00", { qc_do_status: "FAIL" }),
    ];
    const plan = buildReplayPlan(records);
    const visible = recordsThroughStep(records, plan, 1);

    expect(visible).toEqual(records.slice(0, 2));
    expect(visible[0].qc_do_status).toBe("WARNING");
  });
});
