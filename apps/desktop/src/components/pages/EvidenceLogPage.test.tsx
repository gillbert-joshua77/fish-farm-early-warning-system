import type React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { I18nProvider } from "../../i18n/I18nProvider";
import { translate } from "../../i18n/types";
import {
  EVIDENCE_DISCLAIMER,
  EvidenceApiError,
  classifyEvidenceError,
  type ContextReference,
} from "../../lib/evidence";
import {
  ATTACHMENT_ID,
  EVIDENCE_ID,
  makeAttachment,
  makeContextReference,
  makeDetail,
  makeEvidenceRecord,
  makeList,
  MISSING_ATTACHMENT_ID,
  REFERENCE_ID,
  SECOND_EVIDENCE_ID,
} from "../../lib/evidence.fixtures";
import EvidenceLogPage, {
  AttachmentUploadForm,
  AmendmentForm,
  ContextReferenceCard,
  CreateRecordForm,
  EvidenceRecordSummary,
  EvidenceTimeline,
  MissingAttachmentForm,
  evidenceFailureMessage,
  parameterLabel,
  provenanceLabelKey,
} from "./EvidenceLogPage";

function renderNode(node: React.ReactNode): string {
  return renderToStaticMarkup(<I18nProvider>{node}</I18nProvider>);
}

const asyncNoop = async () => true;

describe("Evidence Log page and components", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the page with the exact disclaimer and makes no automatic API calls", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const html = renderNode(<EvidenceLogPage />);

    expect(html).toContain('data-testid="page-evidence"');
    expect(html).toContain('data-testid="evidence-disclaimer-block"');
    expect(html).toContain(EVIDENCE_DISCLAIMER);
    expect(html.split(EVIDENCE_DISCLAIMER).length - 1).toBeGreaterThanOrEqual(2);
    expect(html).toContain("Evidence Log");
    expect(html).toContain('data-testid="evidence-pond-input"');
    expect(html).toContain('data-testid="evidence-load-button"');
    expect(html).toContain('data-testid="evidence-create-form"');
    expect(html).toContain('data-testid="evidence-create-submit"');
    expect(html).toContain('data-testid="evidence-export-json"');
    expect(html).toContain('data-testid="evidence-export-html"');
    expect(html).toContain("Save record");
    expect(html).toContain("No pond selected");
    expect(html).not.toContain('data-testid="evidence-feedback"');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renders explicit empty, loading, error and no-record timeline states", () => {
    const empty = renderNode(<EvidenceTimeline state={{ phase: "empty" }} activePond="" />);
    expect(empty).toContain('data-testid="evidence-empty-state"');
    expect(empty).toContain("No pond selected");

    const loading = renderNode(
      <EvidenceTimeline state={{ phase: "loading" }} activePond="ara2_0677080b" />,
    );
    expect(loading).toContain('data-testid="evidence-loading-state"');
    expect(loading).toContain("Loading evidence records…");
    expect(loading).toContain('aria-busy="true"');

    const unavailable = renderNode(
      <EvidenceTimeline
        state={{
          phase: "error",
          failure: { kind: "unavailable-store", detail: "Store error", status: 503 },
        }}
        activePond="ara2_0677080b"
      />,
    );
    expect(unavailable).toContain('data-testid="evidence-error-state"');
    expect(unavailable).toContain('data-error-kind="unavailable-store"');
    expect(unavailable).toContain("Evidence store unavailable");
    expect(unavailable).toContain("No records are shown.");

    const network = renderNode(
      <EvidenceTimeline
        state={{ phase: "error", failure: { kind: "network", detail: "", status: null } }}
        activePond="ara2_0677080b"
      />,
    );
    expect(network).toContain("Local API could not be reached");
    expect(network).toContain("Check that the local API is running, then try again.");

    const validation = renderNode(
      <EvidenceTimeline
        state={{
          phase: "error",
          failure: { kind: "validation", detail: "Enter a pond ID.", status: null },
        }}
        activePond=""
      />,
    );
    expect(validation).toContain("Check the pond or period");
    expect(validation).toContain("Enter a pond ID.");

    const invalid = renderNode(
      <EvidenceTimeline
        state={{ phase: "error", failure: { kind: "invalid-response", detail: "", status: null } }}
        activePond="ara2_0677080b"
      />,
    );
    expect(invalid).toContain("Response rejected");
    expect(invalid).toContain("No records are shown.");

    const noRecords = renderNode(
      <EvidenceTimeline
        state={{ phase: "loaded", data: makeList([], { pond_id: "ara2_0677080b" }) }}
        activePond="ara2_0677080b"
      />,
    );
    expect(noRecords).toContain('data-testid="evidence-no-records-state"');
    expect(noRecords).toContain("No evidence records exist for ara2_0677080b in this period.");
    expect(noRecords).toContain("No records were invented.");
  });

  it("renders a populated chronological timeline with distinct times and provenance", () => {
    const simulated = makeEvidenceRecord();
    const historical = makeEvidenceRecord({
      evidence_id: SECOND_EVIDENCE_ID,
      record_type: "farmer_action",
      description: "Added a backup aerator check.",
      event_at: "2027-01-05T09:30:00+05:30",
      event_at_utc: "2027-01-05T04:00:00Z",
      recorded_at: "2026-12-24T10:15:00Z",
      amendment_count: 1,
      attachment_count: 2,
      context_references: [
        makeContextReference({
          context_type: "pond_reading",
          data_mode: "historical_replay",
          source_identity: "HISTORICAL POND REPLAY",
          provenance: "FINORA historical replay",
        }),
      ],
    });
    const html = renderNode(
      <EvidenceTimeline
        state={{ phase: "loaded", data: makeList([simulated, historical]) }}
        activePond="ara2_0677080b"
        onOpenRecord={() => undefined}
      />,
    );

    expect(html).toContain('data-testid="evidence-active-pond"');
    expect(html).toContain("ara2_0677080b");
    expect(html).toContain("2 records for ara2_0677080b");
    expect(html).toContain('data-testid="evidence-records-list"');
    expect(html).toContain(`data-testid="evidence-item-${EVIDENCE_ID}"`);
    expect(html).toContain(`data-testid="evidence-item-${SECOND_EVIDENCE_ID}"`);
    expect(html).toContain("Incident");
    expect(html).toContain("Farmer action");
    expect(html).toContain("Observed fish gathering near the pond inlet at dawn.");
    expect(html).toContain("Added a backup aerator check.");
    expect(html).toContain("Event time (original offset)");
    expect(html).toContain("Event time (UTC)");
    expect(html).toContain("Recorded time (server UTC)");
    expect(html).toContain("2027-01-05T08:15:00+05:30");
    expect(html).toContain("2027-01-05T02:45:00Z");
    expect(html).toContain("2026-12-24T10:00:00Z (+00:00)");
    expect(html).toContain("Simulated sensor value (demo stream) — not a physical measurement");
    expect(html).toContain("Historical pond observation (replay)");
    expect(html).toContain(`data-testid="evidence-open-${EVIDENCE_ID}"`);
    expect(html).toContain("Open record");
  });

  it("renders detail with the original record and appended amendments separate", () => {
    const detail = makeDetail();
    const html = renderNode(
      <EvidenceRecordSummary
        record={detail}
        onClose={() => undefined}
        onDownloadAttachment={() => undefined}
      />,
    );

    expect(html).toContain('data-testid="evidence-detail"');
    expect(html).toContain('data-testid="evidence-original-record"');
    expect(html).toContain("Original record (unchanged)");
    expect(html).toContain("Observed fish gathering near the pond inlet at dawn.");
    expect(html).toContain('data-testid="evidence-original-description"');
    expect(html).toContain('data-testid="evidence-amendments"');
    expect(html).toContain("Amendment 1");
    expect(html).toContain("Corrected time wording: the observation was near noon.");
    expect(html).toContain("Typo in original description");
    expect(html).toContain("Original record preserved; this correction is appended separately.");
    expect(html).toContain("The original record is append-only.");

    const originalIndex = html.indexOf('data-testid="evidence-original-record"');
    const amendmentIndex = html.indexOf('data-testid="evidence-amendments"');
    expect(originalIndex).toBeGreaterThan(-1);
    expect(amendmentIndex).toBeGreaterThan(originalIndex);
    expect(html).not.toContain("Edit original");
    expect(html).not.toContain("Delete record");
  });

  it("renders attachment metadata, missing state and hash-mismatch blocking", () => {
    const verified = makeAttachment();
    const declaredMissing = makeAttachment({
      attachment_id: MISSING_ATTACHMENT_ID,
      status: "missing",
      original_filename: "damaged-net-photo.jpg",
      storage_name: null,
      sha256: null,
      size_bytes: null,
      media_type: null,
      note: "Photo was on a phone that no longer works.",
      file_available: false,
      integrity: "declared_missing",
    });
    const mismatched = makeAttachment({
      attachment_id: "f6a7b8c9-0000-4000-8000-000000000005",
      original_filename: "damaged-document.pdf",
      integrity: "hash_mismatch",
    });
    const detail = makeDetail({
      amendments: [],
      amendment_count: 0,
      attachments: [verified, declaredMissing, mismatched],
      attachment_count: 3,
    });
    const html = renderNode(
      <EvidenceRecordSummary
        record={detail}
        onDownloadAttachment={() => undefined}
      />,
    );

    expect(html).toContain('data-testid="evidence-attachments"');
    expect(html).toContain("Insurance Form (signed).PDF");
    expect(html).toContain("damaged-net-photo.jpg");
    expect(html).toContain("damaged-document.pdf");
    expect(html).toContain("34 B");
    expect(html).toContain("application/pdf");
    expect(html).toContain("Verified");
    expect(html).toContain("Declared missing");
    expect(html).toContain("Hash mismatch");
    expect(html).toContain("Photo was on a phone that no longer works.");
    expect(html).toContain("Not provided");
    expect(html).toContain("Download disabled because the stored file integrity check failed.");
    expect(html).toContain("File not available");
    expect(html).toContain(`data-testid="evidence-download-${ATTACHMENT_ID}"`);
    expect(html).not.toContain(
      'data-testid="evidence-download-e5f6a7b8-0000-4000-8000-000000000003"',
    );
    expect(html).not.toContain(
      'data-testid="evidence-download-f6a7b8c9-0000-4000-8000-000000000005"',
    );
    expect(html).toContain('data-attachment-integrity="declared_missing"');
    expect(html).toContain('data-attachment-integrity="hash_mismatch"');
  });

  it("labels provenance modes distinctly, including air temperature and unavailable", () => {
    const cases: ContextReference[] = [
      makeContextReference(),
      makeContextReference({
        reference_id: "10000000-0000-4000-8000-000000000001",
        context_type: "pond_reading",
        data_mode: "historical_replay",
      }),
      makeContextReference({
        reference_id: "10000000-0000-4000-8000-000000000002",
        context_type: "forecast",
        data_mode: "experimental_forecast",
        parameter: "dissolved_oxygen_mg_l",
        provenance: "FINORA experimental baseline forecast",
      }),
      makeContextReference({
        reference_id: "10000000-0000-4000-8000-000000000003",
        context_type: "weather",
        data_mode: "external_weather",
        source_identity: "External weather provider",
        provenance: "WeatherAPI.com current weather",
        parameter: "air_temperature_c",
        value: 28.4,
        unit: "°C",
        quality_status: "provider",
      }),
      makeContextReference({
        reference_id: "10000000-0000-4000-8000-000000000004",
        context_type: "weather",
        data_mode: "simulated_demo",
        parameter: "air_temperature_c",
        provenance: "FINORA simulated weather",
      }),
      makeContextReference({
        reference_id: "10000000-0000-4000-8000-000000000005",
        context_type: "scenario_context",
        data_mode: "scenario_context",
        parameter: null,
        value: null,
        unit: null,
        quality_status: null,
        provenance: "Scenario visual context",
      }),
      makeContextReference({
        reference_id: "10000000-0000-4000-8000-000000000006",
        context_type: "alert",
        data_mode: "historical_replay",
        provenance: "Historical alert preview",
      }),
      makeContextReference({
        reference_id: "10000000-0000-4000-8000-000000000007",
        context_type: "alert",
        data_mode: "simulated_demo",
        provenance: "Simulated alert preview",
      }),
      makeContextReference({
        reference_id: "10000000-0000-4000-8000-000000000008",
        context_type: "pond_reading",
        data_mode: "unavailable",
        source_timestamp: null,
        source_timezone: null,
        provenance: "Sensor unavailable",
        parameter: null,
        value: null,
        unit: null,
        quality_status: null,
        summary: null,
        note: null,
      }),
    ];

    expect(provenanceLabelKey(cases[0])).toBe("evidence.provenance.simulatedSensor");
    expect(provenanceLabelKey(cases[1])).toBe("evidence.provenance.historicalObservation");
    expect(provenanceLabelKey(cases[2])).toBe("evidence.provenance.experimentalForecast");
    expect(provenanceLabelKey(cases[3])).toBe("evidence.provenance.externalWeather");
    expect(provenanceLabelKey(cases[4])).toBe("evidence.provenance.simulatedWeather");
    expect(provenanceLabelKey(cases[5])).toBe("evidence.provenance.scenarioContext");
    expect(provenanceLabelKey(cases[6])).toBe("evidence.provenance.alertReplay");
    expect(provenanceLabelKey(cases[7])).toBe("evidence.provenance.alertSimulated");
    expect(provenanceLabelKey(cases[8])).toBe("evidence.provenance.unavailable");

    const html = renderNode(
      <>
        {cases.map((reference) => (
          <ContextReferenceCard key={reference.reference_id} reference={reference} />
        ))}
      </>,
    );
    expect(html).toContain("Simulated sensor value (demo stream) — not a physical measurement");
    expect(html).toContain("Historical pond observation (replay)");
    expect(html).toContain("Experimental forecast — not a measurement");
    expect(html).toContain("External weather context — not pond water temperature");
    expect(html).toContain("Simulated/demo weather — not pond water temperature");
    expect(html).toContain("Scenario visual context only — not an active warning");
    expect(html).toContain("Alert preview (historical replay) — not a live alert");
    expect(html).toContain("Simulated alert preview — not a live warning");
    expect(html).toContain("Air temperature (not pond water temperature)");
    expect(html).toContain("air_temperature_c");
    expect(html).toContain("28.4 °C");
    expect(html).toContain("Unavailable");
    expect(html).toContain('data-data-mode="unavailable"');
    expect(html).toContain('data-context-type="weather"');
    expect(html).toContain(`data-testid="evidence-context-${REFERENCE_ID}"`);

    const weatherReference = cases[3];
    expect(parameterLabel(weatherReference, (key, values) => translate("en", key, values))).toBe(
      "Air temperature (not pond water temperature) (air_temperature_c)",
    );
    const weatherTemperature = makeContextReference({
      context_type: "weather",
      data_mode: "external_weather",
      parameter: "temperature_c",
      value: 27,
      unit: "°C",
    });
    expect(
      parameterLabel(weatherTemperature, (key, values) => translate("en", key, values)),
    ).toBe("Parameter: temperature_c");
    expect(html).not.toContain("Pond water temperature (temperature_c)");
  });

  it("renders explicit record, amendment, upload and missing-declaration forms", () => {
    const createHtml = renderNode(
      <CreateRecordForm
        pondId="ara2_0677080b"
        jsOffsetMinutes={-330}
        onSave={asyncNoop}
      />,
    );
    expect(createHtml).toContain('data-testid="evidence-create-form"');
    expect(createHtml).toContain("Record will be saved for pond: ara2_0677080b");
    expect(createHtml).toContain("Save record");
    expect(createHtml).toContain("Incident");
    expect(createHtml).toContain("Farmer note");
    expect(createHtml).toContain("Farmer action");
    expect(createHtml).toContain('data-testid="evidence-create-description"');
    expect(createHtml).toContain('type="datetime-local"');
    expect(createHtml).toContain("UTC+05:30");
    expect(createHtml).toContain("Nothing is created automatically");

    const amendmentHtml = renderNode(
      <AmendmentForm evidenceId={EVIDENCE_ID} onAmend={asyncNoop} />,
    );
    expect(amendmentHtml).toContain('data-testid="evidence-amend-form"');
    expect(amendmentHtml).toContain("Add correction");
    expect(amendmentHtml).toContain("does not edit or delete the original record");
    expect(amendmentHtml).toContain('data-testid="evidence-amend-correction"');

    const uploadHtml = renderNode(
      <AttachmentUploadForm
        evidenceId={EVIDENCE_ID}
        onUpload={asyncNoop}
        onError={() => undefined}
      />,
    );
    expect(uploadHtml).toContain('data-testid="evidence-upload-form"');
    expect(uploadHtml).toContain('type="file"');
    expect(uploadHtml).toContain("No file selected.");
    expect(uploadHtml).toContain("Nothing is uploaded until you press Upload attachment.");
    expect(uploadHtml).toMatch(/disabled=""[^>]*data-testid="evidence-upload-submit"/);

    const missingHtml = renderNode(
      <MissingAttachmentForm evidenceId={EVIDENCE_ID} onDeclare={asyncNoop} />,
    );
    expect(missingHtml).toContain('data-testid="evidence-missing-form"');
    expect(missingHtml).toContain("Declare missing");
    expect(missingHtml).toContain("no placeholder bytes are created");
    expect(missingHtml).not.toContain('data-testid="evidence-missing-confirm"');
  });

  it("maps evidence failures to clear action messages", () => {
    const t = (key: Parameters<typeof translate>[1], values?: Parameters<typeof translate>[2]) =>
      translate("en", key, values);
    expect(
      evidenceFailureMessage(classifyEvidenceError(new EvidenceApiError(503, "Store down")), t),
    ).toContain("evidence store is unavailable");
    expect(
      evidenceFailureMessage(classifyEvidenceError(new EvidenceApiError(413, "Too big")), t),
    ).toContain("10 MiB");
    expect(
      evidenceFailureMessage(
        classifyEvidenceError(new EvidenceApiError(422, "description: too short")),
        t,
      ),
    ).toBe("Request rejected: description: too short");
    expect(
      evidenceFailureMessage(classifyEvidenceError(new TypeError("Failed to fetch")), t),
    ).toBe("The local API could not be reached.");
    expect(
      evidenceFailureMessage(classifyEvidenceError(new EvidenceApiError(409, "Hash failed")), t),
    ).toContain("integrity check failed");
  });
});
