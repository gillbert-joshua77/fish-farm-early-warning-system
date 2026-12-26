/**
 * Strict desktop parser for the live weather context response (Task 7).
 *
 * Weather is external context only. The parser rejects any payload that claims
 * weather is pond data, any live payload without a retrieval time, and any demo
 * payload that carries a provider observation timestamp.
 */

export const WEATHER_DATA_MODES = ["live_provider", "simulated_demo"] as const;
export type WeatherDataMode = (typeof WEATHER_DATA_MODES)[number];

export const WEATHER_DATA_STATUSES = ["live", "cached", "stale", "demo"] as const;
export type WeatherDataStatus = (typeof WEATHER_DATA_STATUSES)[number];

export const WEATHER_FALLBACK_REASONS = [
  "provider_not_configured",
  "invalid_location",
  "rate_limited",
  "unauthorized",
  "timeout",
  "network_error",
  "provider_error",
  "invalid_response",
] as const;
export type WeatherFallbackReason = (typeof WEATHER_FALLBACK_REASONS)[number];

export interface WeatherProviderInfo {
  name: string;
  docs_url: string;
  attribution: string;
}

export interface WeatherLocation {
  requested: string;
  resolved_name: string | null;
  region: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  timezone: string | null;
  provider_local_time: string | null;
}

export interface WeatherCurrent {
  observed_at: string | null;
  condition_text: string | null;
  condition_code: number | null;
  is_day: boolean | null;
  air_temperature_c: number | null;
  feels_like_c: number | null;
  humidity_percent: number | null;
  wind_kph: number | null;
  wind_direction: string | null;
  wind_degree: number | null;
  pressure_mb: number | null;
  precipitation_mm: number | null;
  cloud_percent: number | null;
  uv_index: number | null;
}

export interface WeatherForecastDay {
  date: string;
  condition_text: string | null;
  condition_code: number | null;
  max_temperature_c: number | null;
  min_temperature_c: number | null;
  avg_temperature_c: number | null;
  chance_of_rain_percent: number | null;
  total_precipitation_mm: number | null;
}

export interface WeatherUnits {
  temperature: string;
  wind_speed: string;
  pressure: string;
  precipitation: string;
  humidity: string;
}

export interface WeatherCacheInfo {
  served_from_cache: boolean;
  cache_age_seconds: number | null;
  cache_ttl_seconds: number;
  stale: boolean;
}

export interface WeatherResponse {
  provider: WeatherProviderInfo;
  location: WeatherLocation;
  current: WeatherCurrent;
  forecast: WeatherForecastDay[];
  units: WeatherUnits;
  data_mode: WeatherDataMode;
  data_status: WeatherDataStatus;
  is_live: boolean;
  is_simulated: boolean;
  is_pond_measurement: false;
  provider_configured: boolean;
  fallback_reason: string | null;
  message: string;
  retrieved_at: string | null;
  cache: WeatherCacheInfo;
  limitations: string[];
  note: string;
  separation_note: string;
}

const TOP_KEYS: ReadonlySet<string> = new Set([
  "provider",
  "location",
  "current",
  "forecast",
  "units",
  "data_mode",
  "data_status",
  "is_live",
  "is_simulated",
  "is_pond_measurement",
  "provider_configured",
  "fallback_reason",
  "message",
  "retrieved_at",
  "cache",
  "limitations",
  "note",
  "separation_note",
]);

const PROVIDER_KEYS: ReadonlySet<string> = new Set(["name", "docs_url", "attribution"]);

const LOCATION_KEYS: ReadonlySet<string> = new Set([
  "requested",
  "resolved_name",
  "region",
  "country",
  "latitude",
  "longitude",
  "timezone",
  "provider_local_time",
]);

const CURRENT_KEYS: ReadonlySet<string> = new Set([
  "observed_at",
  "condition_text",
  "condition_code",
  "is_day",
  "air_temperature_c",
  "feels_like_c",
  "humidity_percent",
  "wind_kph",
  "wind_direction",
  "wind_degree",
  "pressure_mb",
  "precipitation_mm",
  "cloud_percent",
  "uv_index",
]);

const FORECAST_KEYS: ReadonlySet<string> = new Set([
  "date",
  "condition_text",
  "condition_code",
  "max_temperature_c",
  "min_temperature_c",
  "avg_temperature_c",
  "chance_of_rain_percent",
  "total_precipitation_mm",
]);

const UNITS_KEYS: ReadonlySet<string> = new Set([
  "temperature",
  "wind_speed",
  "pressure",
  "precipitation",
  "humidity",
]);

const CACHE_KEYS: ReadonlySet<string> = new Set([
  "served_from_cache",
  "cache_age_seconds",
  "cache_ttl_seconds",
  "stale",
]);

const DATA_MODE_SET: ReadonlySet<string> = new Set<string>(WEATHER_DATA_MODES);
const DATA_STATUS_SET: ReadonlySet<string> = new Set<string>(WEATHER_DATA_STATUSES);
const REASON_SET: ReadonlySet<string> = new Set<string>(WEATHER_FALLBACK_REASONS);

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

function isNumberOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isIntegerOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isInteger(value));
}

function isBooleanOrNull(value: unknown): value is boolean | null {
  return value === null || typeof value === "boolean";
}

function parseProvider(value: unknown): WeatherProviderInfo | null {
  if (!isRecord(value) || !hasExactKeys(value, PROVIDER_KEYS)) {
    return null;
  }
  if (!isText(value.name) || !isText(value.docs_url) || !isText(value.attribution)) {
    return null;
  }
  return {
    name: value.name,
    docs_url: value.docs_url,
    attribution: value.attribution,
  };
}

function parseLocation(value: unknown): WeatherLocation | null {
  if (!isRecord(value) || !hasExactKeys(value, LOCATION_KEYS)) {
    return null;
  }
  if (
    !isText(value.requested) ||
    !isTextOrNull(value.resolved_name) ||
    !isTextOrNull(value.region) ||
    !isTextOrNull(value.country) ||
    !isNumberOrNull(value.latitude) ||
    !isNumberOrNull(value.longitude) ||
    !isTextOrNull(value.timezone) ||
    !isTextOrNull(value.provider_local_time)
  ) {
    return null;
  }
  return {
    requested: value.requested,
    resolved_name: value.resolved_name,
    region: value.region,
    country: value.country,
    latitude: value.latitude,
    longitude: value.longitude,
    timezone: value.timezone,
    provider_local_time: value.provider_local_time,
  };
}

function parseCurrent(value: unknown): WeatherCurrent | null {
  if (!isRecord(value) || !hasExactKeys(value, CURRENT_KEYS)) {
    return null;
  }
  if (
    !isTextOrNull(value.observed_at) ||
    !isTextOrNull(value.condition_text) ||
    !isIntegerOrNull(value.condition_code) ||
    !isBooleanOrNull(value.is_day) ||
    !isNumberOrNull(value.air_temperature_c) ||
    !isNumberOrNull(value.feels_like_c) ||
    !isNumberOrNull(value.humidity_percent) ||
    !isNumberOrNull(value.wind_kph) ||
    !isTextOrNull(value.wind_direction) ||
    !isNumberOrNull(value.wind_degree) ||
    !isNumberOrNull(value.pressure_mb) ||
    !isNumberOrNull(value.precipitation_mm) ||
    !isNumberOrNull(value.cloud_percent) ||
    !isNumberOrNull(value.uv_index)
  ) {
    return null;
  }
  return {
    observed_at: value.observed_at,
    condition_text: value.condition_text,
    condition_code: value.condition_code,
    is_day: value.is_day,
    air_temperature_c: value.air_temperature_c,
    feels_like_c: value.feels_like_c,
    humidity_percent: value.humidity_percent,
    wind_kph: value.wind_kph,
    wind_direction: value.wind_direction,
    wind_degree: value.wind_degree,
    pressure_mb: value.pressure_mb,
    precipitation_mm: value.precipitation_mm,
    cloud_percent: value.cloud_percent,
    uv_index: value.uv_index,
  };
}

function parseForecastDay(value: unknown): WeatherForecastDay | null {
  if (!isRecord(value) || !hasExactKeys(value, FORECAST_KEYS)) {
    return null;
  }
  if (
    !isText(value.date) ||
    !isTextOrNull(value.condition_text) ||
    !isIntegerOrNull(value.condition_code) ||
    !isNumberOrNull(value.max_temperature_c) ||
    !isNumberOrNull(value.min_temperature_c) ||
    !isNumberOrNull(value.avg_temperature_c) ||
    !isNumberOrNull(value.chance_of_rain_percent) ||
    !isNumberOrNull(value.total_precipitation_mm)
  ) {
    return null;
  }
  return {
    date: value.date,
    condition_text: value.condition_text,
    condition_code: value.condition_code,
    max_temperature_c: value.max_temperature_c,
    min_temperature_c: value.min_temperature_c,
    avg_temperature_c: value.avg_temperature_c,
    chance_of_rain_percent: value.chance_of_rain_percent,
    total_precipitation_mm: value.total_precipitation_mm,
  };
}

function parseUnits(value: unknown): WeatherUnits | null {
  if (!isRecord(value) || !hasExactKeys(value, UNITS_KEYS)) {
    return null;
  }
  if (
    !isText(value.temperature) ||
    !isText(value.wind_speed) ||
    !isText(value.pressure) ||
    !isText(value.precipitation) ||
    !isText(value.humidity)
  ) {
    return null;
  }
  return {
    temperature: value.temperature,
    wind_speed: value.wind_speed,
    pressure: value.pressure,
    precipitation: value.precipitation,
    humidity: value.humidity,
  };
}

function parseCache(value: unknown): WeatherCacheInfo | null {
  if (!isRecord(value) || !hasExactKeys(value, CACHE_KEYS)) {
    return null;
  }
  const age = value.cache_age_seconds;
  const validAge =
    age === null || (typeof age === "number" && Number.isFinite(age) && age >= 0);
  if (
    typeof value.served_from_cache !== "boolean" ||
    typeof value.stale !== "boolean" ||
    typeof value.cache_ttl_seconds !== "number" ||
    !Number.isFinite(value.cache_ttl_seconds) ||
    value.cache_ttl_seconds < 0 ||
    !validAge
  ) {
    return null;
  }
  return {
    served_from_cache: value.served_from_cache,
    cache_age_seconds: age as number | null,
    cache_ttl_seconds: value.cache_ttl_seconds,
    stale: value.stale,
  };
}

/** Return a validated weather response, or null for any non-conforming payload. */
export function parseWeather(value: unknown): WeatherResponse | null {
  if (!isRecord(value) || !hasExactKeys(value, TOP_KEYS)) {
    return null;
  }
  const provider = parseProvider(value.provider);
  const location = parseLocation(value.location);
  const current = parseCurrent(value.current);
  const units = parseUnits(value.units);
  const cache = parseCache(value.cache);

  if (
    provider === null ||
    location === null ||
    current === null ||
    units === null ||
    cache === null
  ) {
    return null;
  }
  if (
    !isText(value.data_mode) ||
    !DATA_MODE_SET.has(value.data_mode) ||
    !isText(value.data_status) ||
    !DATA_STATUS_SET.has(value.data_status) ||
    typeof value.is_live !== "boolean" ||
    typeof value.is_simulated !== "boolean" ||
    value.is_pond_measurement !== false ||
    typeof value.provider_configured !== "boolean" ||
    !isTextOrNull(value.fallback_reason) ||
    !isText(value.message) ||
    !isTextOrNull(value.retrieved_at) ||
    !Array.isArray(value.forecast) ||
    !Array.isArray(value.limitations) ||
    !isText(value.note) ||
    !isText(value.separation_note)
  ) {
    return null;
  }

  const forecast: WeatherForecastDay[] = [];
  for (const item of value.forecast) {
    const day = parseForecastDay(item);
    if (day === null) {
      return null;
    }
    forecast.push(day);
  }

  const limitations: string[] = [];
  for (const item of value.limitations) {
    if (!isText(item)) {
      return null;
    }
    limitations.push(item);
  }

  const dataMode = value.data_mode as WeatherDataMode;
  const dataStatus = value.data_status as WeatherDataStatus;

  if (dataMode === "simulated_demo") {
    // Demo data must never look like a provider observation.
    if (
      dataStatus !== "demo" ||
      value.is_live !== false ||
      value.is_simulated !== true ||
      current.observed_at !== null ||
      value.retrieved_at !== null ||
      cache.served_from_cache !== false ||
      !isText(value.fallback_reason)
    ) {
      return null;
    }
  } else {
    if (
      value.is_live !== true ||
      value.is_simulated !== false ||
      dataStatus === "demo" ||
      value.retrieved_at === null
    ) {
      return null;
    }
    if (dataStatus === "stale" && cache.stale !== true) {
      return null;
    }
    if (dataStatus === "live" && cache.served_from_cache !== false) {
      return null;
    }
  }

  return {
    provider,
    location,
    current,
    forecast,
    units,
    data_mode: dataMode,
    data_status: dataStatus,
    is_live: value.is_live as boolean,
    is_simulated: value.is_simulated as boolean,
    is_pond_measurement: false,
    provider_configured: value.provider_configured,
    fallback_reason: value.fallback_reason,
    message: value.message,
    retrieved_at: value.retrieved_at,
    cache,
    limitations,
    note: value.note,
    separation_note: value.separation_note,
  };
}

export function isKnownWeatherReason(value: string): value is WeatherFallbackReason {
  return REASON_SET.has(value);
}
