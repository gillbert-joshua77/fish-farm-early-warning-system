import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildAwareTimestamp,
  buildEvidenceQueryFilters,
  buildExportFilename,
  bytesToBase64,
  classifyEvidenceError,
  EVIDENCE_DISCLAIMER,
  EVIDENCE_INVALID_JSON,
  EvidenceApiError,
  formatFileSize,
  formatUtcOffset,
  getAttachmentFilenameError,
  isValidLocalDateTimeValue,
  isValidPondId,
  jsOffsetToUtcOffsetString,
  MAX_ATTACHMENT_BYTES,
  normalizeMediaType,
  parseAmendment,
  parseAttachment,
  parseContentDispositionFilename,
  parseContextReference,
  parseEvidenceListResponse,
  parseEvidenceRecordDetail,
  prepareAttachmentUpload,
  sanitiseDownloadFilename,
  saveDownloadedFile,
  validateAmendmentForm,
  validateAttachmentUploadRequest,
  validateCreateRecordForm,
  validateMissingAttachmentForm,
} from "./evidence";
import {
  AMENDMENT_ID,
  ATTACHMENT_ID,
  EVIDENCE_ID,
  makeAmendment,
  makeAttachment,
  makeContextReference,
  makeDetail,
  makeEvidenceRecord,
  makeList,
  MISSING_ATTACHMENT_ID,
  SAMPLE_SHA256,
  SECOND_EVIDENCE_ID,
} from "./evidence.fixtures";

describe("evidence contract helpers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("pins the exact disclaimer text", () => {
    expect(EVIDENCE_DISCLAIMER).toBe(
      "Supporting evidence record only. This report does not guarantee insurance eligibility, claim acceptance or settlement, and does not replace insurer assessment or official inspection.",
    );
  });

  it("parses valid list and detail payloads strictly", () => {
    const second = makeEvidenceRecord({
      evidence_id: SECOND_EVIDENCE_ID,
      record_type: "farmer_note",
      description: "Checked the inlet screen after dawn.",
      event_at: "2027-01-05T09:00:00+05:30",
      event_at_utc: "2027-01-05T03:30:00Z",
      context_references: [],
    });
    const list = makeList([makeEvidenceRecord(), second]);
    expect(parseEvidenceListResponse(list)).toEqual(list);
    expect(parseEvidenceListResponse({ ...list, count: 5 })).toBeNull();
    expect(parseEvidenceListResponse({ ...list, order: "reverse" })).toBeNull();

    const badRecord = makeEvidenceRecord({ record_type: "unknown" as never });
    expect(
      parseEvidenceListResponse({ ...list, records: [badRecord], count: 1 }),
    ).toBeNull();

    const detail = makeDetail();
    const parsed = parseEvidenceRecordDetail(detail);
    expect(parsed).toEqual(detail);
    expect(parsed?.description).toBe("Observed fish gathering near the pond inlet at dawn.");
    expect(parsed?.amendments).toHaveLength(1);
    expect(parsed?.attachments).toHaveLength(1);
    expect(
      parseEvidenceRecordDetail({ ...detail, amendment_count: detail.amendment_count + 1 }),
    ).toBeNull();
  });

  it("parses context references and keeps weather air temperature separate", () => {
    expect(parseContextReference(makeContextReference())).not.toBeNull();
    expect(
      parseContextReference(
        makeContextReference({
          context_type: "weather",
          data_mode: "external_weather",
          source_identity: "External weather provider",
          provenance: "WeatherAPI.com current weather",
          parameter: "air_temperature_c",
          value: 28.4,
          unit: "°C",
          quality_status: "provider",
        }),
      ),
    ).not.toBeNull();
    expect(
      parseContextReference(makeContextReference({ parameter: "air_temperature_c" })),
    ).toBeNull();
    expect(
      parseContextReference(
        makeContextReference({ context_type: "weather", data_mode: "external_weather" }),
      ),
    ).not.toBeNull();
    expect(
      parseContextReference(
        makeContextReference({ data_mode: "external_weather" }),
      ),
    ).toBeNull();
  });

  it("parses amendment and attachment records and rejects invalid integrity", () => {
    expect(parseAmendment(makeAmendment())).toEqual(makeAmendment());
    expect(
      parseAmendment({ ...makeAmendment(), preserves_original_record: false as never }),
    ).toBeNull();
    expect(parseAttachment(makeAttachment())).toEqual(makeAttachment());
    expect(
      parseAttachment({ ...makeAttachment(), integrity: "unknown" as never }),
    ).toBeNull();
    const missing = makeAttachment({
      attachment_id: MISSING_ATTACHMENT_ID,
      status: "missing",
      storage_name: null,
      sha256: null,
      size_bytes: null,
      media_type: null,
      note: "Photo was on a phone that no longer works.",
      file_available: false,
      integrity: "declared_missing",
    });
    expect(parseAttachment(missing)).toEqual(missing);
  });

  it("classifies store, validation, size, integrity and network failures", () => {
    expect(classifyEvidenceError(new EvidenceApiError(413, "Too big"))).toMatchObject({
      kind: "too-large",
      status: 413,
    });
    expect(classifyEvidenceError(new EvidenceApiError(422, "Bad field"))).toMatchObject({
      kind: "validation",
      status: 422,
      detail: "Bad field",
    });
    expect(classifyEvidenceError(new EvidenceApiError(404, "Missing"))).toMatchObject({
      kind: "not-found",
      status: 404,
    });
    expect(classifyEvidenceError(new EvidenceApiError(409, "Hash failed"))).toMatchObject({
      kind: "integrity",
      status: 409,
    });
    expect(classifyEvidenceError(new EvidenceApiError(503, "Store down"))).toMatchObject({
      kind: "unavailable-store",
      status: 503,
    });
    expect(classifyEvidenceError(new Error(EVIDENCE_INVALID_JSON)).kind).toBe(
      "invalid-response",
    );
    expect(classifyEvidenceError(new TypeError("Failed to fetch")).kind).toBe("network");
    expect(classifyEvidenceError(new Error("other")).kind).toBe("unknown");
  });

  it("validates pond IDs with the documented pattern", () => {
    expect(isValidPondId("ara2_0677080b")).toBe(true);
    expect(isValidPondId("pond-alpha.01")).toBe(true);
    expect(isValidPondId("")).toBe(false);
    expect(isValidPondId("bad pond")).toBe(false);
    expect(isValidPondId("..hidden")).toBe(false);
    expect(isValidPondId("a".repeat(65))).toBe(false);
  });

  it("builds timezone-aware event timestamps and query filters", () => {
    expect(jsOffsetToUtcOffsetString(-330)).toBe("+05:30");
    expect(formatUtcOffset(330)).toBe("+05:30");
    expect(formatUtcOffset(-240)).toBe("-04:00");
    expect(isValidLocalDateTimeValue("2027-01-05T08:15")).toBe(true);
    expect(isValidLocalDateTimeValue("2027-02-30T08:15")).toBe(false);
    expect(buildAwareTimestamp("2027-01-05T08:15", -330)).toEqual({
      ok: true,
      value: "2027-01-05T08:15:00+05:30",
    });
    expect(buildAwareTimestamp("2027-01-05T08:15:30", 0)).toEqual({
      ok: true,
      value: "2027-01-05T08:15:30+00:00",
    });
    expect(buildAwareTimestamp("", -330)).toEqual({ ok: false, reason: "required" });
    expect(buildAwareTimestamp("not-a-time", -330)).toEqual({
      ok: false,
      reason: "invalid",
    });

    expect(buildEvidenceQueryFilters("", "", -330)).toEqual({
      ok: true,
      filters: { fromTimestamp: null, toTimestamp: null },
    });
    expect(
      buildEvidenceQueryFilters("2027-01-01T00:00", "2027-01-31T23:59", -330),
    ).toEqual({
      ok: true,
      filters: {
        fromTimestamp: "2027-01-01T00:00:00+05:30",
        toTimestamp: "2027-01-31T23:59:00+05:30",
      },
    });
    expect(
      buildEvidenceQueryFilters("2027-02-01T00:00", "2027-01-31T23:59", -330),
    ).toEqual({ ok: false, field: "range", reason: "range" });
    expect(buildEvidenceQueryFilters("bad", "", -330)).toEqual({
      ok: false,
      field: "from",
      reason: "invalid",
    });
  });

  it("validates create forms, preserves wording and builds the exact request", () => {
    const invalid = validateCreateRecordForm({
      pondId: "",
      recordType: "incident",
      description: "   ",
      eventAtLocal: "",
      jsOffsetMinutes: -330,
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors).toMatchObject({
      pondId: "pondRequired",
      description: "descriptionRequired",
      eventAt: "eventAtRequired",
    });
    expect(invalid.request).toBeNull();

    const wording = "  Saw fish near the inlet.\nCalled the technician.  ";
    const valid = validateCreateRecordForm({
      pondId: " ara2_0677080b ",
      recordType: "farmer_action",
      description: wording,
      eventAtLocal: "2027-01-05T08:15",
      jsOffsetMinutes: -330,
    });
    expect(valid.ok).toBe(true);
    expect(valid.request).toEqual({
      pond_id: "ara2_0677080b",
      record_type: "farmer_action",
      description: wording,
      event_at: "2027-01-05T08:15:00+05:30",
      context_references: [],
    });

    expect(
      validateCreateRecordForm({
        pondId: "ara2_0677080b",
        recordType: "incident",
        description: "x".repeat(4001),
        eventAtLocal: "2027-01-05T08:15",
        jsOffsetMinutes: -330,
      }).errors.description,
    ).toBe("descriptionTooLong");
  });

  it("validates amendments and missing attachment declarations", () => {
    expect(validateAmendmentForm("  ", "")).toEqual({
      ok: false,
      errors: { correction: "required" },
    });
    expect(validateAmendmentForm("Corrected wording", "  ")).toEqual({
      ok: true,
      request: { correction_text: "Corrected wording" },
    });
    expect(validateAmendmentForm("Corrected wording", "Typo")).toEqual({
      ok: true,
      request: { correction_text: "Corrected wording", reason: "Typo" },
    });
    expect(validateAmendmentForm("x".repeat(4001), "r".repeat(501)).ok).toBe(false);

    expect(validateMissingAttachmentForm("", "")).toEqual({
      ok: false,
      errors: { filename: "required" },
    });
    expect(validateMissingAttachmentForm("damaged-net-photo.jpg", "Phone failed")).toEqual({
      ok: true,
      request: { filename: "damaged-net-photo.jpg", note: "Phone failed" },
    });
    expect(validateMissingAttachmentForm("CON.jpg", "")).toEqual({
      ok: false,
      errors: { filename: "unsafe" },
    });
  });

  it("enforces attachment filename, size and strict base64 encoding rules", () => {
    expect(getAttachmentFilenameError("Insurance Form (signed).PDF")).toBeNull();
    expect(getAttachmentFilenameError("   ")).toBe("required");
    expect(getAttachmentFilenameError("x".repeat(256))).toBe("tooLong");
    expect(getAttachmentFilenameError("../evil.jpg")).toBe("unsafe");
    expect(getAttachmentFilenameError("folder\\evil.jpg")).toBe("unsafe");
    expect(getAttachmentFilenameError("report.jpg.")).toBe("unsafe");
    expect(getAttachmentFilenameError("NUL.txt")).toBe("unsafe");

    expect(normalizeMediaType("IMAGE/PNG")).toBe("image/png");
    expect(normalizeMediaType("")).toBe("application/octet-stream");
    expect(normalizeMediaType("not a mime")).toBe("application/octet-stream");

    const bytes = new TextEncoder().encode("hello");
    expect(bytesToBase64(bytes)).toBe("aGVsbG8=");
    const prepared = prepareAttachmentUpload("note.txt", "TEXT/PLAIN", bytes);
    expect(prepared).toEqual({
      ok: true,
      request: {
        filename: "note.txt",
        media_type: "text/plain",
        content_base64: "aGVsbG8=",
      },
    });
    expect(prepareAttachmentUpload("../note.txt", "text/plain", bytes)).toEqual({
      ok: false,
      error: "filename-unsafe",
    });
    expect(
      prepareAttachmentUpload("big.bin", "application/octet-stream", new Uint8Array(MAX_ATTACHMENT_BYTES + 1)),
    ).toEqual({ ok: false, error: "too-large" });

    expect(
      validateAttachmentUploadRequest({
        filename: "note.txt",
        media_type: "text/plain",
        content_base64: "aGVsbG8=",
      }),
    ).toBeNull();
    expect(
      validateAttachmentUploadRequest({
        filename: "note.txt",
        media_type: "text/plain",
        content_base64: "not-base64",
      }),
    ).toBe("invalid-base64");
    expect(
      validateAttachmentUploadRequest({
        filename: "note.txt",
        media_type: "text/plain",
        content_base64: "A".repeat(14_112_100),
      }),
    ).toBe("request-too-large");
  });

  it("parses server download filenames and sanitises local save names", () => {
    expect(
      parseContentDispositionFilename(
        "attachment; filename=\"fallback.pdf\"; filename*=UTF-8''%E0%AA%AB%E0%AB%87%E0%AA%B2.pdf",
      ),
    ).toBe("ફેલ.pdf");
    expect(
      parseContentDispositionFilename('attachment; filename="fallback file.pdf"'),
    ).toBe("fallback file.pdf");
    expect(parseContentDispositionFilename(null)).toBeNull();
    expect(parseContentDispositionFilename("attachment")).toBeNull();

    expect(sanitiseDownloadFilename("../../evil.html", "download.bin")).toBe("evil.html");
    expect(sanitiseDownloadFilename("C:\\temp\\photo.jpg", "download.bin")).toBe("photo.jpg");
    expect(sanitiseDownloadFilename("CON.txt", "download.bin")).toBe("_CON.txt");
    expect(sanitiseDownloadFilename("   ", "fallback.pdf")).toBe("fallback.pdf");
    expect(sanitiseDownloadFilename("../..", "fallback.pdf")).toBe("fallback.pdf");
    expect(buildExportFilename("ara2_0677080b", "json", new Date("2026-12-24T10:10:00Z"))).toBe(
      "finora-evidence-ara2_0677080b-20261224T101000Z.json",
    );
    expect(buildExportFilename("pond alpha/1", "html", new Date("2026-12-24T10:10:00Z"))).toBe(
      "finora-evidence-pond_alpha_1-20261224T101000Z.html",
    );
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(34)).toBe("34 B");
    expect(formatFileSize(2048)).toBe("2.0 KiB");
    expect(formatFileSize(null)).toBeNull();
  });

  it("saves a downloaded blob with a safe filename and revokes the URL", () => {
    const createdAnchor: { href?: string; download?: string; rel?: string; click: () => void; remove: () => void } = {
      click: vi.fn(),
      remove: vi.fn(),
    };
    const appendChild = vi.fn();
    vi.stubGlobal("document", {
      createElement: vi.fn(() => createdAnchor),
      body: { appendChild },
    });
    const createObjectURL = vi.fn(() => "blob:test");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

    saveDownloadedFile({
      blob: {} as Blob,
      filename: "../../safe.pdf",
      contentType: "application/pdf",
    });

    expect(createdAnchor.href).toBe("blob:test");
    expect(createdAnchor.download).toBe("safe.pdf");
    expect(createdAnchor.rel).toBe("noopener");
    expect(createdAnchor.click).toHaveBeenCalledTimes(1);
    expect(createdAnchor.remove).toHaveBeenCalledTimes(1);
    expect(appendChild).toHaveBeenCalledWith(createdAnchor);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test");
  });

  it("keeps fixture identifiers stable for client and UI tests", () => {
    expect(AMENDMENT_ID).toHaveLength(36);
    expect(ATTACHMENT_ID).toHaveLength(36);
    expect(MISSING_ATTACHMENT_ID).toHaveLength(36);
    expect(EVIDENCE_ID).toHaveLength(36);
    expect(SAMPLE_SHA256).toHaveLength(64);
  });
});
