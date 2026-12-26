/**
 * Pure historical replay logic for the verified historical pond series.
 *
 * The source timestamp format is the fixed-width `YYYY-MM-DD HH:MM:SS` string
 * returned by the existing historical-series endpoint. Because the format is
 * fixed width and big-endian, plain string comparison gives the same order as
 * chronological comparison. This module therefore never builds a `Date` and
 * never applies a timezone. Original timestamp strings are kept byte-for-byte.
 *
 * Replay is read-only: no record is sorted, deduplicated, interpolated or
 * merged. If the source order is not safe, replay is disabled instead.
 */

import type { SeriesRecord } from "./waterQualitySeries";

/** One recorded timestamp step of the replay timeline. */
export const REPLAY_STEP_MS = 900;

export const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

export type ReplayUnavailableReason =
  | "empty"
  | "malformed_timestamp"
  | "out_of_order";

export interface ReplayStep {
  /** Exact original source timestamp string for this step. */
  timestamp: string;
  /** Index of the first source record with this timestamp. */
  startIndex: number;
  /** Index of the last source record with this timestamp. */
  endIndex: number;
  /** Number of records that share this source timestamp. */
  recordCount: number;
  /** Number of records in the visible prefix at this step. */
  recordsIncluded: number;
}

export type ReplayPlan =
  | { ok: true; steps: ReplayStep[]; totalRecords: number }
  | { ok: false; reason: ReplayUnavailableReason };

export interface ReplayState {
  active: boolean;
  stepIndex: number;
  playing: boolean;
}

export const IDLE_REPLAY_STATE: ReplayState = Object.freeze({
  active: false,
  stepIndex: 0,
  playing: false,
});

/**
 * Strict support check for a source timestamp string.
 *
 * The pattern is required, and the calendar fields must be in range. No value
 * is converted, shifted or relabelled.
 */
export function isSupportedSourceTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !TIMESTAMP_PATTERN.test(value)) {
    return false;
  }
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const hour = Number(value.slice(11, 13));
  const minute = Number(value.slice(14, 16));
  const second = Number(value.slice(17, 19));
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= 31 &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59
  );
}

/**
 * Compare two supported source timestamps without timezone semantics.
 * Negative when `a` is earlier, zero when the strings are identical.
 */
export function compareSourceTimestamps(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

/**
 * Build the replay timeline from the source records in their original order.
 * Equal adjacent timestamps form one step and keep every record.
 */
export function buildReplayPlan(records: readonly SeriesRecord[]): ReplayPlan {
  if (records.length === 0) {
    return { ok: false, reason: "empty" };
  }

  for (const record of records) {
    if (!isSupportedSourceTimestamp(record.timestamp)) {
      return { ok: false, reason: "malformed_timestamp" };
    }
  }

  for (let index = 1; index < records.length; index += 1) {
    if (compareSourceTimestamps(records[index].timestamp, records[index - 1].timestamp) < 0) {
      return { ok: false, reason: "out_of_order" };
    }
  }

  const steps: ReplayStep[] = [];
  for (let index = 0; index < records.length; index += 1) {
    const timestamp = records[index].timestamp;
    const current = steps[steps.length - 1];
    if (current !== undefined && current.timestamp === timestamp) {
      current.endIndex = index;
      current.recordCount += 1;
      current.recordsIncluded = index + 1;
      continue;
    }
    steps.push({
      timestamp,
      startIndex: index,
      endIndex: index,
      recordCount: 1,
      recordsIncluded: index + 1,
    });
  }

  return { ok: true, steps, totalRecords: records.length };
}

export function replayStepAt(plan: ReplayPlan, stepIndex: number): ReplayStep | null {
  if (!plan.ok) {
    return null;
  }
  const step = plan.steps[stepIndex];
  return step ?? null;
}

export function clampReplayStep(plan: ReplayPlan, stepIndex: number): number {
  if (!plan.ok || plan.steps.length === 0) {
    return 0;
  }
  if (!Number.isFinite(stepIndex)) {
    return 0;
  }
  return Math.min(Math.max(Math.trunc(stepIndex), 0), plan.steps.length - 1);
}

/** Records visible at the cursor: everything at or before the selected timestamp. */
export function recordsThroughStep(
  records: readonly SeriesRecord[],
  plan: ReplayPlan,
  stepIndex: number,
): SeriesRecord[] {
  if (!plan.ok) {
    return [];
  }
  const step = replayStepAt(plan, clampReplayStep(plan, stepIndex));
  if (step === null) {
    return [];
  }
  return records.slice(0, step.endIndex + 1);
}

export function isAtStart(state: ReplayState): boolean {
  return state.stepIndex === 0;
}

export function isAtEnd(state: ReplayState, plan: ReplayPlan): boolean {
  return plan.ok && state.stepIndex >= plan.steps.length - 1;
}

/** Enter replay paused at the first recorded timestamp. */
export function enterReplay(plan: ReplayPlan): ReplayState {
  if (!plan.ok) {
    return IDLE_REPLAY_STATE;
  }
  return { active: true, stepIndex: 0, playing: false };
}

export function exitReplay(): ReplayState {
  return IDLE_REPLAY_STATE;
}

export function seekReplay(
  state: ReplayState,
  plan: ReplayPlan,
  stepIndex: number,
): ReplayState {
  if (!state.active || !plan.ok) {
    return state;
  }
  return { ...state, stepIndex: clampReplayStep(plan, stepIndex) };
}

export function stepReplayBackward(state: ReplayState, plan: ReplayPlan): ReplayState {
  if (!state.active || !plan.ok) {
    return state;
  }
  return {
    ...state,
    playing: false,
    stepIndex: clampReplayStep(plan, state.stepIndex - 1),
  };
}

export function stepReplayForward(state: ReplayState, plan: ReplayPlan): ReplayState {
  if (!state.active || !plan.ok) {
    return state;
  }
  return {
    ...state,
    playing: false,
    stepIndex: clampReplayStep(plan, state.stepIndex + 1),
  };
}

export function jumpToStart(state: ReplayState): ReplayState {
  if (!state.active) {
    return state;
  }
  return { ...state, playing: false, stepIndex: 0 };
}

export function jumpToEnd(state: ReplayState, plan: ReplayPlan): ReplayState {
  if (!state.active || !plan.ok) {
    return state;
  }
  return {
    ...state,
    playing: false,
    stepIndex: plan.steps.length - 1,
  };
}

export function startPlayback(state: ReplayState, plan: ReplayPlan): ReplayState {
  if (!state.active || !plan.ok || isAtEnd(state, plan)) {
    return state;
  }
  return { ...state, playing: true };
}

export function pausePlayback(state: ReplayState): ReplayState {
  if (!state.playing) {
    return state;
  }
  return { ...state, playing: false };
}

/**
 * One deterministic playback tick. It moves to the next recorded timestamp and
 * stops at the last one. It never changes a timestamp value.
 */
export function advanceReplay(state: ReplayState, plan: ReplayPlan): ReplayState {
  if (!state.active || !plan.ok || !state.playing) {
    return state;
  }
  if (isAtEnd(state, plan)) {
    return { ...state, playing: false };
  }
  const nextIndex = clampReplayStep(plan, state.stepIndex + 1);
  return {
    ...state,
    stepIndex: nextIndex,
    playing: nextIndex < plan.steps.length - 1,
  };
}
