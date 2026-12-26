/**
 * Strict desktop parser for the simulated demo live-monitoring response.
 *
 * This is a desktop-internal contract. It is not part of the Track A–B
 * v1.0.0 contract, which stays unchanged. The parser rejects any payload that
 * does not carry the simulated-data labels, so demo data can never be shown
 * as real sensor measurements.
 */

export const LIVE_DATA_MODE = "simulated_demo_stream";
export const LIVE_SOURCE_LABEL = "SIMULATED DEMO SENSOR STREAM";

export const LIVE_PARAMETERS = [
  "dissolved_oxygen_mg_l",
  "ph",
  "temperature_c",
] as const;
export type LiveParameter = (typeof LIVE_PARAMETERS)[number];

export const LIVE_QUALITIES = ["ok", "missing", "unreliable", "invalid"] as const;
export type LiveQuality = (typeof LIVE_QUALITIES)[number];

export const LIVE_STREAM_STATES = [
  "not_configured",
  "starting",
  "running",
  "stopped",
  "error",
] as const;
export type LiveStreamState = (typeof LIVE_STREAM_STATES)[number];

export const LIVE_FRESHNESS = ["fresh", "stale", "no_data"] as const;
export type LiveFreshness = (typeof LIVE_FRESHNESS)[number];

export interface LiveReadingRecord {
  event_id: string;
  pond_id: string;
  source: string;
  source_mode: typeof LIVE_DATA_MODE;
  source_label: typeof LIVE_SOURCE_LABEL;
  is_simulated: true;
  observed_at: string;
  ingested_at: string;
  dissolved_oxygen_mg_l: number | null;
  do_unit: string;
  do_quality: LiveQuality;
  do_reason: string | null;
  ph: number | null;
  ph_unit: string;
  ph_quality: LiveQuality;
  ph_reason: string | null;
  temperature_c: number | null;
  temperature_unit: string;
  temperature_quality: LiveQuality;
  temperature_reason: string | null;
}

export interface LiveParameterState {
  parameter: LiveParameter;
  unit: string;
  quality: LiveQuality;
  value: number | null;
  reason: string | null;
  observed_at: string | null;
}

export interface LiveStreamStatus {
  state: LiveStreamState;
  pond_id: string;
  source: string;
  source_mode: string;
  source_label: string;
  is_simulated: boolean;
  interval_seconds: number;
  started_at: string | null;
  stopped_at: string | null;
  last_error: string | null;
  last_error_at: string | null;
  last_success_at?: string | null;
  error_count?: number;
  consecutive_failures?: number;
  retry_count?: number;
  retry_scheduled?: boolean;
  retry_backoff_seconds?: number;
  accepted_count: number;
  duplicate_count: number;
  rejected_count: number;
  stored_reading_count: number;
  last_ingested_at: string | null;
  data_freshness: LiveFreshness;
  stale_after_seconds: number;
  note: string;
}

export interface LiveSource {
  source: string;
  source_mode: typeof LIVE_DATA_MODE;
  source_label: typeof LIVE_SOURCE_LABEL;
  is_simulated: true;
}

export interface LiveReadingsResponse {
  pond_id: string;
  data_mode: typeof LIVE_DATA_MODE;
  is_simulated: true;
  is_physical_sensor: false;
  source: LiveSource;
  latest: LiveReadingRecord | null;
  latest_by_parameter: LiveParameterState[];
  readings: LiveReadingRecord[];
  stream: LiveStreamStatus;
}

const TOP_KEYS: ReadonlySet<string> = new Set([
  "pond_id",
  "data_mode",
  "is_simulated",
  "is_physical_sensor",
  "source",
  "latest",
  "latest_by_parameter",
  "readings",
  "stream",
]);

const SOURCE_KEYS: ReadonlySet<string> = new Set([
  "source",
  "source_mode",
  "source_label",
  "is_simulated",
]);

const READING_KEYS: ReadonlySet<string> = new Set([
  "event_id",
  "pond_id",
  "source",
  "source_mode",
  "source_label",
  "is_simulated",
  "observed_at",
  "ingested_at",
  "dissolved_oxygen_mg_l",
  "do_unit",
  "do_quality",
  "do_reason",
  "ph",
  "ph_unit",
  "ph_quality",
  "ph_reason",
  "temperature_c",
  "temperature_unit",
  "temperature_quality",
  "temperature_reason",
]);

const PARAMETER_KEYS: ReadonlySet<string> = new Set([
  "parameter",
  "unit",
  "quality",
  "value",
  "reason",
  "observed_at",
]);

const STREAM_KEYS: ReadonlySet<string> = new Set([
  "state",
  "pond_id",
  "source",
  "source_mode",
  "source_label",
  "is_simulated",
  "interval_seconds",
  "started_at",
  "stopped_at",
  "last_error",
  "last_error_at",
  "accepted_count",
  "duplicate_count",
  "rejected_count",
  "stored_reading_count",
  "last_ingested_at",
  "data_freshness",
  "stale_after_seconds",
  "note",
]);

/** One pond that already has stored readings in the isolated demo store. */
export interface DemoHistoryPond {
  pond_id: string;
  record_count: number;
  first_observed_at: string;
  last_observed_at: string;
}

export interface DemoHistoryPondsResponse {
  data_mode: typeof LIVE_DATA_MODE;
  is_simulated: true;
  source_label: typeof LIVE_SOURCE_LABEL;
  ponds: DemoHistoryPond[];
  configured_pond_id: string;
  configured_pond_has_readings: boolean;
}

const DEMO_PONDS_KEYS: ReadonlySet<string> = new Set([
  "data_mode",
  "is_simulated",
  "source_label",
  "ponds",
  "configured_pond_id",
  "configured_pond_has_readings",
]);

const DEMO_POND_KEYS: ReadonlySet<string> = new Set([
  "pond_id",
  "record_count",
  "first_observed_at",
  "last_observed_at",
]);

function hasExactKeys(
  value: Record<string, unknown>,
  expected: ReadonlySet<string>,
): boolean {
  const keys = Object.keys(value);
  return keys.length === expected.size && keys.every((key) => expected.has(key));
}

function parseDemoHistoryPond(value: unknown): DemoHistoryPond | null {
  if (!isRecord(value) || !hasExactKeys(value, DEMO_POND_KEYS)) {
    return null;
  }
  if (
    !isText(value.pond_id) ||
    !isCount(value.record_count) ||
    !isText(value.first_observed_at) ||
    !isText(value.last_observed_at)
  ) {
    return null;
  }
  return {
    pond_id: value.pond_id,
    record_count: value.record_count,
    first_observed_at: value.first_observed_at,
    last_observed_at: value.last_observed_at,
  };
}

/**
 * Return a validated demo-history pond list, or null for any payload that is
 * not the isolated demo store contract. Simulated labels are mandatory, so
 * demo records can never be presented as FWI archive data.
 */
export function parseDemoHistoryPonds(
  value: unknown,
): DemoHistoryPondsResponse | null {
  if (!isRecord(value) || !hasExactKeys(value, DEMO_PONDS_KEYS)) {
    return null;
  }
  if (
    value.data_mode !== LIVE_DATA_MODE ||
    value.is_simulated !== true ||
    value.source_label !== LIVE_SOURCE_LABEL ||
    !Array.isArray(value.ponds) ||
    !isText(value.configured_pond_id) ||
    typeof value.configured_pond_has_readings !== "boolean"
  ) {
    return null;
  }

  const ponds: DemoHistoryPond[] = [];
  for (const item of value.ponds) {
    const parsed = parseDemoHistoryPond(item);
    if (parsed === null) {
      return null;
    }
    ponds.push(parsed);
  }

  return {
    data_mode: LIVE_DATA_MODE,
    is_simulated: true,
    source_label: LIVE_SOURCE_LABEL,
    ponds,
    configured_pond_id: value.configured_pond_id,
    configured_pond_has_readings: value.configured_pond_has_readings,
  };
}

const QUALITY_SET: ReadonlySet<string> = new Set<string>(LIVE_QUALITIES);
const STREAM_STATE_SET: ReadonlySet<string> = new Set<string>(LIVE_STREAM_STATES);
const FRESHNESS_SET: ReadonlySet<string> = new Set<string>(LIVE_FRESHNESS);
const PARAMETER_SET: ReadonlySet<string> = new Set<string>(LIVE_PARAMETERS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

/**
 * Every required key must be present. Additional additive fields are ignored,
 * so a newer backend response can add fields without breaking older clients.
 */
function hasRequiredKeys(
  value: Record<string, unknown>,
  required: ReadonlySet<string>,
): boolean {
  for (const key of required) {
    if (!hasOwn(value, key)) {
      return false;
    }
  }
  return true;
}

function hasValidDiagnostics(value: Record<string, unknown>): boolean {
  if (hasOwn(value, "last_success_at") && !isTextOrNull(value.last_success_at)) {
    return false;
  }
  if (hasOwn(value, "error_count") && !isCount(value.error_count)) {
    return false;
  }
  if (
    hasOwn(value, "consecutive_failures") &&
    !isCount(value.consecutive_failures)
  ) {
    return false;
  }
  if (hasOwn(value, "retry_count") && !isCount(value.retry_count)) {
    return false;
  }
  if (hasOwn(value, "retry_scheduled") && typeof value.retry_scheduled !== "boolean") {
    return false;
  }
  if (
    hasOwn(value, "retry_backoff_seconds") &&
    (!isFiniteNumber(value.retry_backoff_seconds) ||
      (value.retry_backoff_seconds as number) < 0)
  ) {
    return false;
  }
  return true;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || isText(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNumberOrNull(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isQuality(value: unknown): value is LiveQuality {
  return typeof value === "string" && QUALITY_SET.has(value);
}

function parseReading(value: unknown): LiveReadingRecord | null {
  if (!isRecord(value) || !hasRequiredKeys(value, READING_KEYS)) {
    return null;
  }
  if (
    !isText(value.event_id) ||
    !isText(value.pond_id) ||
    !isText(value.source) ||
    value.source_mode !== LIVE_DATA_MODE ||
    value.source_label !== LIVE_SOURCE_LABEL ||
    value.is_simulated !== true ||
    !isText(value.observed_at) ||
    !isText(value.ingested_at) ||
    !isNumberOrNull(value.dissolved_oxygen_mg_l) ||
    !isText(value.do_unit) ||
    !isQuality(value.do_quality) ||
    !isTextOrNull(value.do_reason) ||
    !isNumberOrNull(value.ph) ||
    !isText(value.ph_unit) ||
    !isQuality(value.ph_quality) ||
    !isTextOrNull(value.ph_reason) ||
    !isNumberOrNull(value.temperature_c) ||
    !isText(value.temperature_unit) ||
    !isQuality(value.temperature_quality) ||
    !isTextOrNull(value.temperature_reason)
  ) {
    return null;
  }
  return value as unknown as LiveReadingRecord;
}

function parseParameterState(value: unknown): LiveParameterState | null {
  if (!isRecord(value) || !hasRequiredKeys(value, PARAMETER_KEYS)) {
    return null;
  }
  if (
    !isText(value.parameter) ||
    !PARAMETER_SET.has(value.parameter) ||
    !isText(value.unit) ||
    !isQuality(value.quality) ||
    !isNumberOrNull(value.value) ||
    !isTextOrNull(value.reason) ||
    !isTextOrNull(value.observed_at)
  ) {
    return null;
  }
  if (value.quality !== "ok" && value.value !== null) {
    return null;
  }
  return value as unknown as LiveParameterState;
}

function parseStream(value: unknown): LiveStreamStatus | null {
  if (
    !isRecord(value) ||
    !hasRequiredKeys(value, STREAM_KEYS) ||
    !hasValidDiagnostics(value)
  ) {
    return null;
  }
  if (
    !isText(value.state) ||
    !STREAM_STATE_SET.has(value.state) ||
    !isText(value.pond_id) ||
    !isText(value.source) ||
    !isText(value.source_mode) ||
    !isText(value.source_label) ||
    typeof value.is_simulated !== "boolean" ||
    !isFiniteNumber(value.interval_seconds) ||
    !isTextOrNull(value.started_at) ||
    !isTextOrNull(value.stopped_at) ||
    !isTextOrNull(value.last_error) ||
    !isTextOrNull(value.last_error_at) ||
    !isCount(value.accepted_count) ||
    !isCount(value.duplicate_count) ||
    !isCount(value.rejected_count) ||
    !isCount(value.stored_reading_count) ||
    !isTextOrNull(value.last_ingested_at) ||
    !isText(value.data_freshness) ||
    !FRESHNESS_SET.has(value.data_freshness) ||
    !isFiniteNumber(value.stale_after_seconds) ||
    !isText(value.note)
  ) {
    return null;
  }
  return value as unknown as LiveStreamStatus;
}

function parseSource(value: unknown): LiveSource | null {
  if (!isRecord(value) || !hasRequiredKeys(value, SOURCE_KEYS)) {
    return null;
  }
  if (
    !isText(value.source) ||
    value.source_mode !== LIVE_DATA_MODE ||
    value.source_label !== LIVE_SOURCE_LABEL ||
    value.is_simulated !== true
  ) {
    return null;
  }
  return value as unknown as LiveSource;
}

/** Return a validated live response, or null for any non-conforming payload. */
export function parseLiveReadings(value: unknown): LiveReadingsResponse | null {
  if (!isRecord(value) || !hasRequiredKeys(value, TOP_KEYS)) {
    return null;
  }
  if (
    !isText(value.pond_id) ||
    value.data_mode !== LIVE_DATA_MODE ||
    value.is_simulated !== true ||
    value.is_physical_sensor !== false ||
    !Array.isArray(value.latest_by_parameter) ||
    !Array.isArray(value.readings)
  ) {
    return null;
  }

  const source = parseSource(value.source);
  const stream = parseStream(value.stream);
  if (source === null || stream === null) {
    return null;
  }

  const latest = value.latest === null ? null : parseReading(value.latest);
  if (value.latest !== null && latest === null) {
    return null;
  }

  const readings: LiveReadingRecord[] = [];
  for (const item of value.readings) {
    const parsed = parseReading(item);
    if (parsed === null) {
      return null;
    }
    readings.push(parsed);
  }

  const latestByParameter: LiveParameterState[] = [];
  for (const item of value.latest_by_parameter) {
    const parsed = parseParameterState(item);
    if (parsed === null) {
      return null;
    }
    latestByParameter.push(parsed);
  }
  if (latestByParameter.length !== 0) {
    if (latestByParameter.length !== LIVE_PARAMETERS.length) {
      return null;
    }
    for (let index = 0; index < LIVE_PARAMETERS.length; index += 1) {
      if (latestByParameter[index].parameter !== LIVE_PARAMETERS[index]) {
        return null;
      }
    }
  }

  return {
    pond_id: value.pond_id,
    data_mode: LIVE_DATA_MODE,
    is_simulated: true,
    is_physical_sensor: false,
    source,
    latest,
    latest_by_parameter: latestByParameter,
    readings,
    stream,
  };
}
