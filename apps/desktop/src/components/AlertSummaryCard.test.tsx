import type { ReactNode } from "react";
import { renderToStaticMarkup as renderRaw } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchHistoricalPreview } from "../api/client";
import { I18nProvider } from "../i18n/I18nProvider";
import {
  ALERT_STATES,
  type AlertState,
  type HistoricalPreviewResponse,
  type QCDataQualitySummary,
} from "../lib/alertsContract";
import AlertSummaryCard, {
  HistoricalPreviewResults,
  PreviewStatus,
  submitHistoricalPreview,
} from "./AlertSummaryCard";

vi.mock("../api/client", () => ({
  fetchHistoricalPreview: vi.fn(),
}));

const mockedFetch = vi.mocked(fetchHistoricalPreview);

// Existing assertions stay in English; wrap rendered components in the provider.
function renderToStaticMarkup(node: ReactNode): string {
  return renderRaw(<I18nProvider storage={null}>{node}</I18nProvider>);
}

const EXPECTED_WARNING =
  "Historical preview only. This summary describes verified replayed records from the past. It does not show the pond's current or live condition and is not real-time monitoring.";

function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function textForTestId(html: string, testId: string, closingTag = "li"): string {
  const marker = `data-testid="${testId}"`;
  const markerIndex = html.indexOf(marker);
  if (markerIndex === -1) {
    throw new Error(`Missing test id: ${testId}`);
  }

  const openTagEnd = html.indexOf(">", markerIndex);
  const closeTag = `</${closingTag}>`;
  const closeIndex = html.indexOf(closeTag, openTagEnd + 1);
  if (closeIndex === -1) {
    throw new Error(`Missing closing ${closeTag} for ${testId}`);
  }

  return decodeHtmlEntities(
    html
      .slice(openTagEnd + 1, closeIndex)
      .replace(/<[^>]*>/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

function childTextForTestId(
  html: string,
  testId: string,
  childTag: string,
): string {
  const markerIndex = html.indexOf(`data-testid="${testId}"`);
  if (markerIndex === -1) {
    throw new Error(`Missing test id: ${testId}`);
  }

  const childStart = html.indexOf(`<${childTag}`, markerIndex);
  const childTagEnd = html.indexOf(">", childStart);
  const closeTag = `</${childTag}>`;
  const closeIndex = html.indexOf(closeTag, childTagEnd + 1);
  if (childStart === -1 || childTagEnd === -1 || closeIndex === -1) {
    throw new Error(`Missing ${closeTag} for ${testId}`);
  }

  return decodeHtmlEntities(
    html
      .slice(childTagEnd + 1, closeIndex)
      .replace(/<[^>]*>/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

function attributeForTestId(html: string, testId: string, attribute: string): string | null {
  const markerIndex = html.indexOf(`data-testid="${testId}"`);
  if (markerIndex === -1) {
    return null;
  }

  const tagStart = html.lastIndexOf("<", markerIndex);
  const tagEnd = html.indexOf(">", markerIndex);
  const tag = html.slice(tagStart, tagEnd + 1);
  const match = tag.match(new RegExp(`\\b${escapeForRegExp(attribute)}="([^"]*)"`));
  return match?.[1] ?? null;
}

function makeStateCounts(
  overrides: Partial<Record<AlertState, number>> = {},
): Record<AlertState, number> {
  return {
    NORMAL: 0,
    WARNING: 0,
    CRITICAL: 0,
    MISSING_DATA: 0,
    UNRELIABLE_DATA: 0,
    THRESHOLD_NOT_CONFIGURED: 0,
    ...overrides,
  };
}

function makeQcSummary(): QCDataQualitySummary {
  return {
    qc_status_counts: {
      PASS: 7,
      NO_FLAG_RECORDED: 2,
      WARNING: 3,
      FAIL: 1,
      MISSING: 4,
    },
    no_flag_recorded_count: 2,
    warning_count: 3,
    fail_count: 1,
    pass_count: 7,
    missing_status_count: 4,
    qc_caution_records: 2,
    data_quality_notes: [
      "The data source recorded no QC flag for this measurement. The reading is used with caution and is not QC-confirmed.",
      "dissolved_oxygen_mg_l QC status is WARNING.",
    ],
  };
}

function makePayload(
  overrides: Record<string, unknown> = {},
): HistoricalPreviewResponse {
  return {
    pond_id: "ara2_a",
    parameter: "dissolved_oxygen_mg_l",
    data_mode: "historical_replay",
    is_confirmed: false,
    total_records_analysed: 17,
    state_counts: makeStateCounts({
      NORMAL: 1,
      WARNING: 2,
      CRITICAL: 3,
      MISSING_DATA: 4,
      UNRELIABLE_DATA: 5,
      THRESHOLD_NOT_CONFIGURED: 6,
    }),
    overall_preview_state: "UNRELIABLE_DATA",
    qc_data_quality: makeQcSummary(),
    thresholds_status: "THRESHOLD_NOT_CONFIGURED",
    warning: EXPECTED_WARNING,
    ...overrides,
  } as HistoricalPreviewResponse;
}

function makeCallbacks() {
  return {
    onLoading: vi.fn(),
    onLoaded: vi.fn(),
    onFailure: vi.fn(),
  };
}

beforeEach(() => {
  mockedFetch.mockReset();
});

describe("AlertSummaryCard", () => {
  it("renders the non-live label, controls and empty state without fetching", () => {
    const html = renderToStaticMarkup(<AlertSummaryCard />);

    expect(html).toContain("HISTORICAL PREVIEW — NOT LIVE MONITORING");
    expect(html).toContain('data-testid="pond-id-input"');
    expect(html).toContain('data-testid="parameter-select"');
    expect(html).toContain("Load historical summary");
    expect(html).toContain('data-testid="empty-state"');
    expect(html).toContain('value="dissolved_oxygen_mg_l"');
    expect(html).toContain('value="ph"');
    expect(html).toContain('value="temperature_c"');
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  it("submits the trimmed pond ID and selected parameter through the shared workflow with the supplied signal", async () => {
    const payload = makePayload();
    mockedFetch.mockResolvedValue(payload);
    const controller = new AbortController();
    const callbacks = makeCallbacks();

    await submitHistoricalPreview("  pond A/1  ", "ph", callbacks, controller.signal);

    expect(mockedFetch).toHaveBeenCalledTimes(1);
    expect(mockedFetch).toHaveBeenCalledWith("pond A/1", "ph", controller.signal);
    expect(callbacks.onLoading).toHaveBeenCalledTimes(1);
    expect(callbacks.onLoaded).toHaveBeenCalledWith(payload);
    expect(callbacks.onFailure).not.toHaveBeenCalled();
  });

  it("uses an undefined signal when the submit workflow is called without one", async () => {
    mockedFetch.mockResolvedValue(makePayload());
    const callbacks = makeCallbacks();

    await submitHistoricalPreview("pond-b", "temperature_c", callbacks);

    expect(mockedFetch).toHaveBeenCalledWith("pond-b", "temperature_c", undefined);
    expect(callbacks.onLoaded).toHaveBeenCalledTimes(1);
  });

  it("rejects a blank pond ID before calling the existing client", async () => {
    const callbacks = makeCallbacks();

    await submitHistoricalPreview("   ", "ph", callbacks);

    expect(mockedFetch).not.toHaveBeenCalled();
    expect(callbacks.onLoading).not.toHaveBeenCalled();
    expect(callbacks.onFailure).toHaveBeenCalledWith({
      phase: "validation-error",
      message: "Enter a pond ID before loading a historical summary.",
    });
  });

  it("classifies request and validation failures through the shared submit workflow", async () => {
    const validationCallbacks = makeCallbacks();
    mockedFetch.mockRejectedValueOnce(new Error("Local API returned invalid JSON."));

    await submitHistoricalPreview("pond-c", "ph", validationCallbacks);

    expect(validationCallbacks.onFailure).toHaveBeenCalledWith({
      phase: "validation-error",
      message: "Local API returned invalid JSON.",
    });
    expect(validationCallbacks.onLoaded).not.toHaveBeenCalled();

    const requestCallbacks = makeCallbacks();
    mockedFetch.mockRejectedValueOnce(new Error("Local API returned HTTP 503."));

    await submitHistoricalPreview("pond-c", "ph", requestCallbacks);

    expect(requestCallbacks.onFailure).toHaveBeenCalledWith({
      phase: "request-error",
      message: "Local API returned HTTP 503.",
    });
  });

  it("renders loading, request-error and validation-error states with safe messages", () => {
    const loading = renderToStaticMarkup(<PreviewStatus status={{ phase: "loading" }} />);
    const requestError = renderToStaticMarkup(
      <PreviewStatus
        status={{ phase: "request-error", message: "Local API returned HTTP 503." }}
      />,
    );
    const validationError = renderToStaticMarkup(
      <PreviewStatus
        status={{
          phase: "validation-error",
          message: "Local API returned an unexpected historical preview response.",
        }}
      />,
    );

    expect(loading).toContain('data-testid="loading-state"');
    expect(loading).toContain("Loading historical summary…");
    expect(requestError).toContain('data-testid="request-error"');
    expect(requestError).toContain("Request failed");
    expect(requestError).toContain("Local API returned HTTP 503.");
    expect(requestError).not.toContain("did not match the validated A4.3 summary contract");

    expect(validationError).toContain('data-testid="validation-error"');
    expect(validationError).toContain("Response rejected");
    expect(validationError).toContain(
      "Local API returned an unexpected historical preview response.",
    );
    expect(validationError).toContain("did not match the validated A4.3 summary contract");

    for (const html of [requestError, validationError]) {
      for (const unsafeFragment of [
        "Error:",
        "TypeError",
        "ReferenceError",
        "Stack trace",
        "ECONNREFUSED",
        "http://",
        "https://",
      ]) {
        expect(html).not.toContain(unsafeFragment);
      }
    }
  });

  it("displays the exact validated total records count for a non-zero response", () => {
    const html = renderToStaticMarkup(
      <HistoricalPreviewResults data={makePayload()} />,
    );

    expect(html).toContain('data-testid="total-records-analysed"');
    expect(textForTestId(html, "total-records-analysed", "p")).toBe(
      "Total records analysed: 17",
    );
  });

  it("displays the exact validated zero total without duplicate totals", () => {
    const html = renderToStaticMarkup(
      <HistoricalPreviewResults
        data={makePayload({
          total_records_analysed: 0,
          state_counts: makeStateCounts(),
        })}
      />,
    );

    expect(textForTestId(html, "total-records-analysed", "p")).toBe(
      "Total records analysed: 0",
    );
    expect(textForTestId(html, "zero-count-state", "p")).toBe(
      "No verified historical records were analysed for this pond and parameter.",
    );
    expect(html.match(/Total records analysed:/g)).toHaveLength(1);
  });

  it("renders exact numeric values for all six alert states", () => {
    const payload = makePayload();
    const html = renderToStaticMarkup(<HistoricalPreviewResults data={payload} />);

    for (const state of ALERT_STATES) {
      expect(textForTestId(html, `state-count-${state}`, "li")).toBe(
        `${state}${payload.state_counts[state]}`,
      );
    }
  });

  it("renders exact numeric QC status and caution counts without treating NO_FLAG_RECORDED as PASS", () => {
    const html = renderToStaticMarkup(
      <HistoricalPreviewResults data={makePayload()} />,
    );

    expect(childTextForTestId(html, "qc-count-PASS", "dd")).toBe("7");
    expect(childTextForTestId(html, "qc-count-NO_FLAG_RECORDED", "dd")).toBe("2");
    expect(childTextForTestId(html, "qc-count-WARNING", "dd")).toBe("3");
    expect(childTextForTestId(html, "qc-count-FAIL", "dd")).toBe("1");
    expect(childTextForTestId(html, "qc-count-MISSING", "dd")).toBe("4");

    expect(textForTestId(html, "no-flag-count", "li")).toBe(
      "NO_FLAG_RECORDED count (not PASS)2",
    );
    expect(textForTestId(html, "warning-count", "li")).toBe("QC WARNING count3");
    expect(textForTestId(html, "fail-count", "li")).toBe("QC FAIL count1");
    expect(textForTestId(html, "pass-count", "li")).toBe("QC PASS count only7");
    expect(textForTestId(html, "missing-status-count", "li")).toBe(
      "Missing/unknown QC status count4",
    );
    expect(textForTestId(html, "qc-caution-count", "li")).toBe("QC caution records2");
    expect(html).not.toContain("QC PASS count only 9");
  });

  it("renders exact data-quality note text for multiple notes", () => {
    const payload = makePayload();
    const html = renderToStaticMarkup(<HistoricalPreviewResults data={payload} />);

    expect(textForTestId(html, "note-0", "li")).toBe(
      payload.qc_data_quality.data_quality_notes[0],
    );
    expect(textForTestId(html, "note-1", "li")).toBe(
      payload.qc_data_quality.data_quality_notes[1],
    );
  });

  it("renders explicit threshold-not-configured wording and the complete API warning", () => {
    const payload = makePayload();
    const html = renderToStaticMarkup(<HistoricalPreviewResults data={payload} />);
    const threshold = textForTestId(html, "threshold-status", "div");

    expect(threshold).toContain("THRESHOLD_NOT_CONFIGURED");
    expect(threshold).toContain("No numeric thresholds are approved");
    expect(threshold).toContain("This is not a NORMAL, WARNING or CRITICAL alert");
    expect(textForTestId(html, "api-warning", "p")).toBe(payload.warning);
    expect(html).toContain(escapeHtmlText(payload.warning));
  });

  it("does not render fabricated readings, per-record details, diagnosis, forecast or treatment instructions", () => {
    const html = renderToStaticMarkup(
      <HistoricalPreviewResults data={makePayload()} />,
    );

    for (const forbiddenPhrase of [
      "Reading:",
      "Current pond status:",
      "Live status:",
      "Record ID",
      "Timestamp:",
      "Raw value:",
      "Diagnosis:",
      "Forecast:",
      "Treatment:",
      "Dosage:",
      "Administer",
    ]) {
      expect(html).not.toContain(forbiddenPhrase);
    }
  });

  it("associates labels with controls and uses a submit button", () => {
    const html = renderToStaticMarkup(<AlertSummaryCard />);
    const pondInputId = attributeForTestId(html, "pond-id-input", "id");
    const parameterSelectId = attributeForTestId(html, "parameter-select", "id");

    expect(pondInputId).toBeTruthy();
    expect(parameterSelectId).toBeTruthy();
    expect(html).toMatch(
      new RegExp(
        `<label[^>]*for="${escapeForRegExp(pondInputId ?? "")}"[^>]*>Pond ID</label>`,
      ),
    );
    expect(html).toMatch(
      new RegExp(
        `<label[^>]*for="${escapeForRegExp(parameterSelectId ?? "")}"[^>]*>Parameter</label>`,
      ),
    );
    expect(html).toMatch(
      /<button[^>]*data-testid="load-summary-button"[^>]*type="submit"[^>]*>Load historical summary<\/button>/,
    );
  });
});
