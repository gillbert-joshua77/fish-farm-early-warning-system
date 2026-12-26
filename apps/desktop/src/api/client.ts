import {
  parseHistoricalPreviewResponse,
  type HistoricalPreviewResponse,
} from "../lib/alertsContract";
import {
  buildExportFilename,
  EVIDENCE_INVALID_JSON,
  EVIDENCE_UNEXPECTED_RESPONSE,
  EvidenceApiError,
  extractEvidenceErrorDetail,
  parseAmendment,
  parseAttachment,
  parseContentDispositionFilename,
  parseEvidenceListResponse,
  parseEvidenceRecordDetail,
  sanitiseDownloadFilename,
  validateAttachmentUploadRequest,
  type Amendment,
  type AmendmentCreateRequest,
  type Attachment,
  type AttachmentMissingRequest,
  type AttachmentUploadRequest,
  type DownloadedFile,
  type EvidenceListResponse,
  type EvidenceQueryFilters,
  type EvidenceRecordCreateRequest,
  type EvidenceRecordDetail,
} from "../lib/evidence";
import { parseHealthResponse, type HealthResponse } from "../lib/health";
import { parseForecasts, type ForecastResponse } from "../lib/forecasts";
import {
  parseDemoHistoryPonds,
  parseLiveReadings,
  type DemoHistoryPondsResponse,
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

/**
 * Return the demo-store ponds that already have stored readings.
 *
 * The route exists only in explicit demo mode, so normal mode keeps its
 * existing pond list. A null result means "not available here".
 */
export async function fetchDemoHistoryPonds(
  signal?: AbortSignal,
): Promise<DemoHistoryPondsResponse | null> {
  const response = await fetch(`${API_BASE_URL}/api/v1/live/demo-history/ponds`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    return null;
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return null;
  }

  return parseDemoHistoryPonds(payload);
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

async function throwEvidenceHttpError(response: Response): Promise<never> {
  let detail = "";
  try {
    const payload: unknown = await response.json();
    detail = extractEvidenceErrorDetail(payload) ?? "";
  } catch {
    // Use the status-only fallback when the error body is not JSON.
  }
  throw new EvidenceApiError(response.status, detail);
}

async function readEvidenceJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new Error(EVIDENCE_INVALID_JSON);
  }
}

function buildEvidenceQueryUrl(
  path: string,
  pondId: string,
  filters?: EvidenceQueryFilters,
): string {
  const url = new URL(`${API_BASE_URL}${path}`);
  url.searchParams.set("pond_id", pondId.trim());
  if (filters?.fromTimestamp !== undefined && filters.fromTimestamp !== null && filters.fromTimestamp.length > 0) {
    url.searchParams.set("from_timestamp", filters.fromTimestamp);
  }
  if (filters?.toTimestamp !== undefined && filters.toTimestamp !== null && filters.toTimestamp.length > 0) {
    url.searchParams.set("to_timestamp", filters.toTimestamp);
  }
  return url.toString();
}

export async function fetchEvidenceRecords(
  pondId: string,
  filters?: EvidenceQueryFilters,
  signal?: AbortSignal,
): Promise<EvidenceListResponse> {
  const response = await fetch(
    buildEvidenceQueryUrl("/api/v1/evidence/records", pondId, filters),
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
  );
  if (!response.ok) {
    await throwEvidenceHttpError(response);
  }
  const payload = await readEvidenceJson(response);
  const list = parseEvidenceListResponse(payload);
  if (list === null) {
    throw new Error(EVIDENCE_UNEXPECTED_RESPONSE);
  }
  return list;
}

export async function fetchEvidenceRecord(
  evidenceId: string,
  signal?: AbortSignal,
): Promise<EvidenceRecordDetail> {
  const response = await fetch(
    `${API_BASE_URL}/api/v1/evidence/records/${encodeURIComponent(evidenceId)}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    },
  );
  if (!response.ok) {
    await throwEvidenceHttpError(response);
  }
  const payload = await readEvidenceJson(response);
  const detail = parseEvidenceRecordDetail(payload);
  if (detail === null) {
    throw new Error(EVIDENCE_UNEXPECTED_RESPONSE);
  }
  return detail;
}

export async function createEvidenceRecord(
  request: EvidenceRecordCreateRequest,
  signal?: AbortSignal,
): Promise<EvidenceRecordDetail> {
  const response = await fetch(`${API_BASE_URL}/api/v1/evidence/records`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
    signal,
  });
  if (!response.ok) {
    await throwEvidenceHttpError(response);
  }
  const payload = await readEvidenceJson(response);
  const detail = parseEvidenceRecordDetail(payload);
  if (detail === null) {
    throw new Error(EVIDENCE_UNEXPECTED_RESPONSE);
  }
  return detail;
}

export async function addEvidenceAmendment(
  evidenceId: string,
  request: AmendmentCreateRequest,
  signal?: AbortSignal,
): Promise<Amendment> {
  const response = await fetch(
    `${API_BASE_URL}/api/v1/evidence/records/${encodeURIComponent(evidenceId)}/amendments`,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
      signal,
    },
  );
  if (!response.ok) {
    await throwEvidenceHttpError(response);
  }
  const payload = await readEvidenceJson(response);
  const amendment = parseAmendment(payload);
  if (amendment === null) {
    throw new Error(EVIDENCE_UNEXPECTED_RESPONSE);
  }
  return amendment;
}

export async function uploadEvidenceAttachment(
  evidenceId: string,
  request: AttachmentUploadRequest,
  signal?: AbortSignal,
): Promise<Attachment> {
  const precheck = validateAttachmentUploadRequest(request);
  if (precheck === "too-large" || precheck === "request-too-large") {
    throw new EvidenceApiError(413, "Attachment request exceeds the documented size limit.");
  }
  if (precheck === "invalid-base64") {
    throw new EvidenceApiError(422, "Attachment content must be strict base64.");
  }
  const response = await fetch(
    `${API_BASE_URL}/api/v1/evidence/records/${encodeURIComponent(evidenceId)}/attachments`,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
      signal,
    },
  );
  if (!response.ok) {
    await throwEvidenceHttpError(response);
  }
  const payload = await readEvidenceJson(response);
  const attachment = parseAttachment(payload);
  if (attachment === null) {
    throw new Error(EVIDENCE_UNEXPECTED_RESPONSE);
  }
  return attachment;
}

export async function declareMissingEvidenceAttachment(
  evidenceId: string,
  request: AttachmentMissingRequest,
  signal?: AbortSignal,
): Promise<Attachment> {
  const response = await fetch(
    `${API_BASE_URL}/api/v1/evidence/records/${encodeURIComponent(evidenceId)}/attachments/missing`,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
      signal,
    },
  );
  if (!response.ok) {
    await throwEvidenceHttpError(response);
  }
  const payload = await readEvidenceJson(response);
  const attachment = parseAttachment(payload);
  if (attachment === null) {
    throw new Error(EVIDENCE_UNEXPECTED_RESPONSE);
  }
  return attachment;
}

export async function downloadEvidenceAttachment(
  evidenceId: string,
  attachmentId: string,
  signal?: AbortSignal,
): Promise<DownloadedFile> {
  const response = await fetch(
    `${API_BASE_URL}/api/v1/evidence/records/${encodeURIComponent(evidenceId)}/attachments/${encodeURIComponent(attachmentId)}`,
    {
      method: "GET",
      headers: { Accept: "application/octet-stream" },
      signal,
    },
  );
  if (!response.ok) {
    await throwEvidenceHttpError(response);
  }
  const blob = await response.blob();
  const parsedFilename = parseContentDispositionFilename(
    response.headers.get("Content-Disposition"),
  );
  return {
    blob,
    filename: sanitiseDownloadFilename(parsedFilename, `attachment-${attachmentId}`),
    contentType: response.headers.get("Content-Type"),
  };
}

async function fetchEvidenceExport(
  pondId: string,
  filters: EvidenceQueryFilters | undefined,
  format: "json" | "html",
  signal?: AbortSignal,
): Promise<DownloadedFile> {
  const response = await fetch(
    buildEvidenceQueryUrl(`/api/v1/evidence/export/${format}`, pondId, filters),
    {
      method: "GET",
      headers: {
        Accept: format === "json" ? "application/json" : "text/html",
      },
      signal,
    },
  );
  if (!response.ok) {
    await throwEvidenceHttpError(response);
  }
  const blob = await response.blob();
  const fallback = buildExportFilename(pondId, format);
  const parsedFilename = parseContentDispositionFilename(
    response.headers.get("Content-Disposition"),
  );
  return {
    blob,
    filename:
      parsedFilename !== null
        ? sanitiseDownloadFilename(parsedFilename, fallback)
        : fallback,
    contentType: response.headers.get("Content-Type"),
  };
}

export async function exportEvidenceJson(
  pondId: string,
  filters?: EvidenceQueryFilters,
  signal?: AbortSignal,
): Promise<DownloadedFile> {
  return fetchEvidenceExport(pondId, filters, "json", signal);
}

export async function exportEvidenceHtml(
  pondId: string,
  filters?: EvidenceQueryFilters,
  signal?: AbortSignal,
): Promise<DownloadedFile> {
  return fetchEvidenceExport(pondId, filters, "html", signal);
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
