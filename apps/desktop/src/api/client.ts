import {
  parseHistoricalPreviewResponse,
  type HistoricalPreviewResponse,
} from "../lib/alertsContract";
import { parseHealthResponse, type HealthResponse } from "../lib/health";
import { parseForecasts, type ForecastResponse } from "../lib/forecasts";
import {
  parseLiveReadings,
  type LiveReadingsResponse,
} from "../lib/liveMonitoring";
import {
  parseWaterQualitySeries,
  type WaterQualitySeriesResponse,
} from "../lib/waterQualitySeries";
import { parseWeather, type WeatherResponse } from "../lib/weather";

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000"
).replace(/\/$/, "");

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(`${API_BASE_URL}/api/v1/health`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Local API returned HTTP ${response.status}.`);
  }

  const payload: unknown = await response.json();
  const health = parseHealthResponse(payload);

  if (health === null) {
    throw new Error("Local API returned an unexpected health response.");
  }

  return health;
}

export async function fetchHistoricalPreview(
  pondId: string,
  parameter: string,
  signal?: AbortSignal,
): Promise<HistoricalPreviewResponse> {
  const url = new URL(`${API_BASE_URL}/api/v1/alerts/historical-preview`);
  url.searchParams.set("pond_id", pondId);
  url.searchParams.set("parameter", parameter);

  const response = await fetch(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Local API returned HTTP ${response.status}.`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Local API returned invalid JSON.");
  }

  const preview = parseHistoricalPreviewResponse(payload);
  if (preview === null) {
    throw new Error("Local API returned an unexpected historical preview response.");
  }

  return preview;
}

export async function fetchLiveReadings(
  signal?: AbortSignal,
): Promise<LiveReadingsResponse> {
  const response = await fetch(`${API_BASE_URL}/api/v1/live/readings`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Local API returned HTTP ${response.status}.`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Local API returned invalid JSON.");
  }

  const live = parseLiveReadings(payload);
  if (live === null) {
    throw new Error("Local API returned an unexpected live monitoring response.");
  }

  return live;
}

export async function fetchLiveForecasts(
  horizonHours: number,
  signal?: AbortSignal,
): Promise<ForecastResponse> {
  const url = new URL(`${API_BASE_URL}/api/v1/forecast/live`);
  url.searchParams.set("horizon_hours", String(horizonHours));

  const response = await fetch(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Local API returned HTTP ${response.status}.`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Local API returned invalid JSON.");
  }

  const forecasts = parseForecasts(payload);
  if (forecasts === null) {
    throw new Error("Local API returned an unexpected forecast response.");
  }

  return forecasts;
}

export async function fetchWeather(
  location?: string,
  signal?: AbortSignal,
): Promise<WeatherResponse> {
  const url = new URL(`${API_BASE_URL}/api/v1/weather/current`);
  if (location !== undefined && location.length > 0) {
    url.searchParams.set("location", location);
  }

  const response = await fetch(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Local API returned HTTP ${response.status}.`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Local API returned invalid JSON.");
  }

  const weather = parseWeather(payload);
  if (weather === null) {
    throw new Error("Local API returned an unexpected weather response.");
  }

  return weather;
}

export async function fetchWaterQualitySeries(
  pondId: string,
  signal?: AbortSignal,
): Promise<WaterQualitySeriesResponse> {
  const url = new URL(`${API_BASE_URL}/api/v1/water-quality/historical-series`);
  url.searchParams.set("pond_id", pondId);

  const response = await fetch(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Local API returned HTTP ${response.status}.`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Local API returned invalid JSON.");
  }

  const series = parseWaterQualitySeries(payload);
  if (series === null) {
    throw new Error(
      "Local API returned an unexpected historical water-quality response.",
    );
  }

  return series;
}
