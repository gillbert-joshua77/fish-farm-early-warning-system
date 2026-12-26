/**
 * Strict desktop-side parser for the Track A internal historical
 * water-quality series response.
 *
 * This is not part of the approved Track A-B v1.0.0 contract. It mirrors
 * `apps/api/app/schemas/water_quality.py` and accepts no extra fields.
 */

export const LATEST_STATUSES = ["usable", "unusable", "tie", "no_reading"] as const;
export type LatestStatus = (typeof LATEST_STATUSES)[number];

export const SERIES_PARAMETERS = [
  "dissolved_oxygen_mg_l",
  "ph",
  "temperature_c",
] as const;
export type SeriesParameter = (typeof SERIES_PARAMETERS)[number];

export interface SeriesSource {
  dataset: string;
  pinned_commit: string;
  attribution: string;
  licence_note: string;
}

/**
 * Source clock description.
 *
 * The pinned FWI archive has no timezone offset (`IST` / `unverified`). The
 * isolated demo store records verified UTC instants (`UTC` / `verified_utc`).
 * No other pair is accepted.
 */
export type TimestampClock =
  | { label: "IST"; timezone_status: "unverified" }
  | { label: "UTC"; timezone_status: "verified_utc" };

export interface LatestTiedValue {
  value: number | null;
  qc_status: string;
  timestamp: string;
}

export interface LatestParameterValue {
  parameter: SeriesParameter;
  label: string;
  unit: string;
  status: LatestStatus;
  value: number | null;
  qc_status: string | null;
  qc_reason: string | null;
  timestamp: string | null;
  tied_values: LatestTiedValue[];
}

export interface SeriesRecord {
  timestamp: string;
  dissolved_oxygen_mg_l: number | null;
  ph: number | null;
  temperature_c: number | null;
  qc_do_status: string;
  qc_ph_status: string;
  qc_datetime_status: string;
  qc_do_raw: string;
  qc_ph_raw: string;
  qc_datetime_raw: string;
}

export interface WaterQualitySeriesResponse {
  pond_id: string;
  data_mode: "historical_replay";
  is_live: false;
  source: SeriesSource;
  timestamp_clock: TimestampClock;
  available_pond_count: number;
  record_count: number;
  latest: LatestParameterValue[];
  records: SeriesRecord[];
}

const TOP_LEVEL_KEYS: ReadonlySet<string> = new Set([
  "pond_id",
  "data_mode",
  "is_live",
  "source",
  "timestamp_clock",
  "available_pond_count",
  "record_count",
  "latest",
  "records",
]);

const SOURCE_KEYS: ReadonlySet<string> = new Set([
  "dataset",
  "pinned_commit",
  "attribution",
  "licence_note",
]);

const CLOCK_KEYS: ReadonlySet<string> = new Set(["label", "timezone_status"]);

const LATEST_KEYS: ReadonlySet<string> = new Set([
  "parameter",
  "label",
  "unit",
  "status",
  "value",
  "qc_status",
  "qc_reason",
  "timestamp",
  "tied_values",
]);

const TIED_KEYS: ReadonlySet<string> = new Set(["value", "qc_status", "timestamp"]);

const RECORD_KEYS: ReadonlySet<string> = new Set([
  "timestamp",
  "dissolved_oxygen_mg_l",
  "ph",
  "temperature_c",
  "qc_do_status",
  "qc_ph_status",
  "qc_datetime_status",
  "qc_do_raw",
  "qc_ph_raw",
  "qc_datetime_raw",
]);

const PARAMETER_SET: ReadonlySet<string> = new Set<string>(SERIES_PARAMETERS);
const STATUS_SET: ReadonlySet<string> = new Set<string>(LATEST_STATUSES);
const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(
  value: Record<string, unknown>,
  expected: ReadonlySet<string>,
): boolean {
  const keys = Object.keys(value);
  return keys.length === expected.size && keys.every((key) => expected.has(key));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && TIMESTAMP_PATTERN.test(value);
}

function isValueOrNull(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

function parseSource(value: unknown): SeriesSource | null {
  if (!isRecord(value) || !hasExactKeys(value, SOURCE_KEYS)) {
    return null;
  }
  const { dataset, pinned_commit, attribution, licence_note } = value;
  if (
    !isNonEmptyString(dataset) ||
    !isNonEmptyString(pinned_commit) ||
    !isNonEmptyString(attribution) ||
    !isNonEmptyString(licence_note)
  ) {
    return null;
  }
  return { dataset, pinned_commit, attribution, licence_note };
}

function parseClock(value: unknown): TimestampClock | null {
  if (!isRecord(value) || !hasExactKeys(value, CLOCK_KEYS)) {
    return null;
  }
  if (value.label === "IST" && value.timezone_status === "unverified") {
    return { label: "IST", timezone_status: "unverified" };
  }
  if (value.label === "UTC" && value.timezone_status === "verified_utc") {
    return { label: "UTC", timezone_status: "verified_utc" };
  }
  return null;
}

function parseTiedValue(value: unknown): LatestTiedValue | null {
  if (!isRecord(value) || !hasExactKeys(value, TIED_KEYS)) {
    return null;
  }
  if (
    !isValueOrNull(value.value) ||
    !isNonEmptyString(value.qc_status) ||
    !isTimestamp(value.timestamp)
  ) {
    return null;
  }
  return {
    value: value.value,
    qc_status: value.qc_status,
    timestamp: value.timestamp,
  };
}

function parseLatest(value: unknown): LatestParameterValue | null {
  if (!isRecord(value) || !hasExactKeys(value, LATEST_KEYS)) {
    return null;
  }
  const {
    parameter,
    label,
    unit,
    status,
    qc_status,
    qc_reason,
    timestamp,
    tied_values,
  } = value;

  if (
    !isNonEmptyString(parameter) ||
    !PARAMETER_SET.has(parameter) ||
    !isNonEmptyString(label) ||
    !isNonEmptyString(unit) ||
    !isNonEmptyString(status) ||
    !STATUS_SET.has(status) ||
    !isValueOrNull(value.value) ||
    !(qc_status === null || isNonEmptyString(qc_status)) ||
    !(qc_reason === null || isNonEmptyString(qc_reason)) ||
    !(timestamp === null || isTimestamp(timestamp)) ||
    !Array.isArray(tied_values)
  ) {
    return null;
  }

  const tied: LatestTiedValue[] = [];
  for (const item of tied_values) {
    const parsed = parseTiedValue(item);
    if (parsed === null) {
      return null;
    }
    tied.push(parsed);
  }

  if (status === "usable") {
    if (value.value === null || qc_status !== "PASS" || tied.length !== 0) {
      return null;
    }
  } else if (value.value !== null) {
    return null;
  }

  if (status === "tie" && (tied.length < 2 || qc_status !== null)) {
    return null;
  }
  if (status === "unusable" && tied.length !== 0) {
    return null;
  }
  if (status === "no_reading" && (timestamp !== null || tied.length !== 0)) {
    return null;
  }

  return {
    parameter: parameter as SeriesParameter,
    label,
    unit,
    status: status as LatestStatus,
    value: value.value,
    qc_status,
    qc_reason,
    timestamp,
    tied_values: tied,
  };
}

function parseSeriesRecord(value: unknown): SeriesRecord | null {
  if (!isRecord(value) || !hasExactKeys(value, RECORD_KEYS)) {
    return null;
  }
  const {
    timestamp,
    dissolved_oxygen_mg_l,
    ph,
    temperature_c,
    qc_do_status,
    qc_ph_status,
    qc_datetime_status,
    qc_do_raw,
    qc_ph_raw,
    qc_datetime_raw,
  } = value;

  if (
    !isTimestamp(timestamp) ||
    !isValueOrNull(dissolved_oxygen_mg_l) ||
    !isValueOrNull(ph) ||
    !isValueOrNull(temperature_c) ||
    !isNonEmptyString(qc_do_status) ||
    !isNonEmptyString(qc_ph_status) ||
    !isNonEmptyString(qc_datetime_status) ||
    typeof qc_do_raw !== "string" ||
    typeof qc_ph_raw !== "string" ||
    typeof qc_datetime_raw !== "string"
  ) {
    return null;
  }

  return {
    timestamp,
    dissolved_oxygen_mg_l,
    ph,
    temperature_c,
    qc_do_status,
    qc_ph_status,
    qc_datetime_status,
    qc_do_raw,
    qc_ph_raw,
    qc_datetime_raw,
  };
}

/**
 * Return a validated series response, or null for any payload that does not
 * match the approved internal contract.
 */
export function parseWaterQualitySeries(
  value: unknown,
): WaterQualitySeriesResponse | null {
  if (!isRecord(value) || !hasExactKeys(value, TOP_LEVEL_KEYS)) {
    return null;
  }

  if (
    !isNonEmptyString(value.pond_id) ||
    value.data_mode !== "historical_replay" ||
    value.is_live !== false ||
    !isCount(value.available_pond_count) ||
    !isCount(value.record_count) ||
    !Array.isArray(value.latest) ||
    !Array.isArray(value.records)
  ) {
    return null;
  }

  const source = parseSource(value.source);
  const clock = parseClock(value.timestamp_clock);
  if (source === null || clock === null) {
    return null;
  }

  if (value.latest.length !== SERIES_PARAMETERS.length) {
    return null;
  }
  const latest: LatestParameterValue[] = [];
  for (let index = 0; index < value.latest.length; index += 1) {
    const parsed = parseLatest(value.latest[index]);
    if (parsed === null || parsed.parameter !== SERIES_PARAMETERS[index]) {
      return null;
    }
    latest.push(parsed);
  }

  const records: SeriesRecord[] = [];
  for (const item of value.records) {
    const parsed = parseSeriesRecord(item);
    if (parsed === null) {
      return null;
    }
    records.push(parsed);
  }
  if (records.length !== value.record_count) {
    return null;
  }

  return {
    pond_id: value.pond_id,
    data_mode: "historical_replay",
    is_live: false,
    source,
    timestamp_clock: clock,
    available_pond_count: value.available_pond_count,
    record_count: value.record_count,
    latest,
    records,
  };
}
