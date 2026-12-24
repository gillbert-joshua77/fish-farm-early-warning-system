/**
 * Strict desktop parser for the experimental forecast response.
 *
 * This is a desktop-internal contract. It is not part of the Track A–B v1.0.0
 * contract, and it does not change alert logic or thresholds. The parser rejects
 * any payload that is not labelled simulated and experimental, and it rejects
 * any unavailable forecast that carries a number.
 */

export const FORECAST_DATA_MODE = "simulated_demo_stream";
export const FORECAST_SOURCE_LABEL = "SIMULATED DEMO SENSOR STREAM";

export const FORECAST_PARAMETERS = [
  "dissolved_oxygen_mg_l",
  "ph",
  "temperature_c",
] as const;
export type ForecastParameter = (typeof FORECAST_PARAMETERS)[number];

export const FORECAST_METHODS = ["persistence"] as const;
export type ForecastMethod = (typeof FORECAST_METHODS)[number];

export const FORECAST_HORIZONS = [12, 24, 48] as const;
export type ForecastHorizon = (typeof FORECAST_HORIZONS)[number];

export const FORECAST_STATUSES = ["ok", "unavailable"] as const;
export type ForecastStatus = (typeof FORECAST_STATUSES)[number];

export interface ParameterForecast {
  parameter: ForecastParameter;
  unit: string;
  method: ForecastMethod;
  method_label: string;
  model_version: string;
  horizon_hours: ForecastHorizon;
  status: ForecastStatus;
  value: number | null;
  unavailable_reason: string | null;
  forecast_origin: string | null;
  target_time: string | null;
  window_start: string | null;
  window_end: string | null;
  input_observation_count: number;
  excluded_missing: number;
  excluded_unreliable: number;
  excluded_invalid: number;
  used_fallback: boolean;
  fallback_reason: string | null;
  is_experimental: true;
}

export interface ForecastResponse {
  pond_id: string;
  data_mode: typeof FORECAST_DATA_MODE;
  is_simulated: true;
  is_physical_sensor: false;
  source: string;
  source_label: typeof FORECAST_SOURCE_LABEL;
  generated_at: string;
  horizon_hours: ForecastHorizon;
  method: ForecastMethod;
  method_label: string;
  model_version: string;
  max_input_age_minutes: number;
  selected_on_split: "validation";
  is_experimental: true;
  stored_reading_count: number;
  forecasts: ParameterForecast[];
  limitations: string[];
  note: string;
}

const TOP_KEYS: ReadonlySet<string> = new Set([
  "pond_id",
  "data_mode",
  "is_simulated",
  "is_physical_sensor",
  "source",
  "source_label",
  "generated_at",
  "horizon_hours",
  "method",
  "method_label",
  "model_version",
  "max_input_age_minutes",
  "selected_on_split",
  "is_experimental",
  "stored_reading_count",
  "forecasts",
  "limitations",
  "note",
]);

const FORECAST_KEYS: ReadonlySet<string> = new Set([
  "parameter",
  "unit",
  "method",
  "method_label",
  "model_version",
  "horizon_hours",
  "status",
  "value",
  "unavailable_reason",
  "forecast_origin",
  "target_time",
  "window_start",
  "window_end",
  "input_observation_count",
  "excluded_missing",
  "excluded_unreliable",
  "excluded_invalid",
  "used_fallback",
  "fallback_reason",
  "is_experimental",
]);

const HORIZON_SET: ReadonlySet<number> = new Set<number>(FORECAST_HORIZONS);
const METHOD_SET: ReadonlySet<string> = new Set<string>(FORECAST_METHODS);
const STATUS_SET: ReadonlySet<string> = new Set<string>(FORECAST_STATUSES);
const PARAMETER_SET: ReadonlySet<string> = new Set<string>(FORECAST_PARAMETERS);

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

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isTextOrNull(value: unknown): value is string | null {
  return value === null || isText(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function parseParameterForecast(value: unknown): ParameterForecast | null {
  if (!isRecord(value) || !hasExactKeys(value, FORECAST_KEYS)) {
    return null;
  }
  if (
    !isText(value.parameter) ||
    !PARAMETER_SET.has(value.parameter) ||
    !isText(value.unit) ||
    !isText(value.method) ||
    !METHOD_SET.has(value.method) ||
    !isText(value.method_label) ||
    !isText(value.model_version) ||
    typeof value.horizon_hours !== "number" ||
    !HORIZON_SET.has(value.horizon_hours) ||
    !isText(value.status) ||
    !STATUS_SET.has(value.status) ||
    !isTextOrNull(value.unavailable_reason) ||
    !isTextOrNull(value.forecast_origin) ||
    !isTextOrNull(value.target_time) ||
    !isTextOrNull(value.window_start) ||
    !isTextOrNull(value.window_end) ||
    !isCount(value.input_observation_count) ||
    !isCount(value.excluded_missing) ||
    !isCount(value.excluded_unreliable) ||
    !isCount(value.excluded_invalid) ||
    typeof value.used_fallback !== "boolean" ||
    !isTextOrNull(value.fallback_reason) ||
    value.is_experimental !== true
  ) {
    return null;
  }

  if (value.status === "ok") {
    if (!isFiniteNumber(value.value)) {
      return null;
    }
    if (value.unavailable_reason !== null || value.target_time === null) {
      return null;
    }
  } else {
    if (value.value !== null || !isText(value.unavailable_reason)) {
      return null;
    }
  }

  return value as unknown as ParameterForecast;
}

/** Return a validated forecast response, or null for any non-conforming payload. */
export function parseForecasts(value: unknown): ForecastResponse | null {
  if (!isRecord(value) || !hasExactKeys(value, TOP_KEYS)) {
    return null;
  }
  if (
    !isText(value.pond_id) ||
    value.data_mode !== FORECAST_DATA_MODE ||
    value.is_simulated !== true ||
    value.is_physical_sensor !== false ||
    !isText(value.source) ||
    value.source_label !== FORECAST_SOURCE_LABEL ||
    !isText(value.generated_at) ||
    typeof value.horizon_hours !== "number" ||
    !HORIZON_SET.has(value.horizon_hours) ||
    !isText(value.method) ||
    !METHOD_SET.has(value.method) ||
    !isText(value.method_label) ||
    !isText(value.model_version) ||
    !isFiniteNumber(value.max_input_age_minutes) ||
    value.selected_on_split !== "validation" ||
    value.is_experimental !== true ||
    !isCount(value.stored_reading_count) ||
    !Array.isArray(value.forecasts) ||
    !Array.isArray(value.limitations) ||
    !isText(value.note)
  ) {
    return null;
  }

  const limitations: string[] = [];
  for (const item of value.limitations) {
    if (!isText(item)) {
      return null;
    }
    limitations.push(item);
  }

  const forecasts: ParameterForecast[] = [];
  for (const item of value.forecasts) {
    const parsed = parseParameterForecast(item);
    if (parsed === null) {
      return null;
    }
    forecasts.push(parsed);
  }
  if (forecasts.length !== FORECAST_PARAMETERS.length) {
    return null;
  }
  for (let index = 0; index < FORECAST_PARAMETERS.length; index += 1) {
    if (forecasts[index].parameter !== FORECAST_PARAMETERS[index]) {
      return null;
    }
    if (forecasts[index].horizon_hours !== value.horizon_hours) {
      return null;
    }
    if (forecasts[index].method !== value.method) {
      return null;
    }
  }

  return {
    pond_id: value.pond_id,
    data_mode: FORECAST_DATA_MODE,
    is_simulated: true,
    is_physical_sensor: false,
    source: value.source,
    source_label: FORECAST_SOURCE_LABEL,
    generated_at: value.generated_at,
    horizon_hours: value.horizon_hours as ForecastHorizon,
    method: value.method as ForecastMethod,
    method_label: value.method_label,
    model_version: value.model_version,
    max_input_age_minutes: value.max_input_age_minutes,
    selected_on_split: "validation",
    is_experimental: true,
    stored_reading_count: value.stored_reading_count,
    forecasts,
    limitations,
    note: value.note,
  };
}

/** Map a backend unavailable reason to a translation key suffix. */
export const FORECAST_REASONS = [
  "no_input_observations",
  "no_eligible_observations",
  "no_eligible_observation_at_or_before_origin",
  "input_stale",
  "out_of_order_input",
  "baseline_returned_no_prediction",
  "non_finite_prediction",
] as const;
export type ForecastReason = (typeof FORECAST_REASONS)[number];

const REASON_SET: ReadonlySet<string> = new Set<string>(FORECAST_REASONS);

export function isKnownForecastReason(value: string): value is ForecastReason {
  return REASON_SET.has(value);
}
