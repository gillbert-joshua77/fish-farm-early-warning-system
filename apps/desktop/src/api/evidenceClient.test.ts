import { afterEach, describe, expect, it, vi } from "vitest";

import {
  addEvidenceAmendment,
  API_BASE_URL,
  createEvidenceRecord,
  declareMissingEvidenceAttachment,
  downloadEvidenceAttachment,
  exportEvidenceHtml,
  exportEvidenceJson,
  fetchEvidenceRecord,
  fetchEvidenceRecords,
  uploadEvidenceAttachment,
} from "./client";
import {
  EVIDENCE_INVALID_JSON,
  EVIDENCE_UNEXPECTED_RESPONSE,
  EvidenceApiError,
  MAX_ATTACHMENT_REQUEST_BYTES,
  prepareAttachmentUpload,
  type AttachmentUploadRequest,
} from "../lib/evidence";
import {
  ATTACHMENT_ID,
  EVIDENCE_ID,
  makeAmendment,
  makeAttachment,
  makeDetail,
  makeEvidenceRecord,
  makeList,
  MISSING_ATTACHMENT_ID,
  SAMPLE_SHA256,
} from "../lib/evidence.fixtures";

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "Content-Type": "application/json" }),
    json: async () => body,
  } as unknown as Response;
}

function blobResponse(
  blob: Blob,
  headers: Record<string, string> = {},
  status = 200,
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    blob: async () => blob,
    json: async () => ({}),
  } as unknown as Response;
}

function getFetchCall(fetchMock: ReturnType<typeof vi.fn>, index = 0) {
  const call = fetchMock.mock.calls[index];
  if (call === undefined) {
    throw new Error(`Missing fetch call ${index}`);
  }
  return { url: call[0] as string, init: call[1] as RequestInit };
}

describe("evidence API client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends pond-scoped list requests with aware filters and parses the response", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const list = makeList([makeEvidenceRecord()]);
    fetchMock.mockResolvedValueOnce(jsonResponse(list));

    const result = await fetchEvidenceRecords(" ara2_0677080b ", {
      fromTimestamp: "2027-01-01T00:00:00+05:30",
      toTimestamp: "2027-01-31T23:59:59+05:30",
    });

    expect(result).toEqual(list);
    const { url, init } = getFetchCall(fetchMock);
    const parsed = new URL(url);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(
      `${API_BASE_URL}/api/v1/evidence/records`,
    );
    expect(parsed.searchParams.get("pond_id")).toBe("ara2_0677080b");
    expect(parsed.searchParams.get("from_timestamp")).toBe("2027-01-01T00:00:00+05:30");
    expect(parsed.searchParams.get("to_timestamp")).toBe("2027-01-31T23:59:59+05:30");
    expect(init).toMatchObject({ method: "GET", headers: { Accept: "application/json" } });
  });

  it("omits empty filters and reads a record detail by evidence ID", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const detail = makeDetail();
    fetchMock.mockResolvedValueOnce(jsonResponse(detail));

    const result = await fetchEvidenceRecord(EVIDENCE_ID);
    expect(result).toEqual(detail);
    const { url, init } = getFetchCall(fetchMock);
    expect(url).toBe(`${API_BASE_URL}/api/v1/evidence/records/${EVIDENCE_ID}`);
    expect(init).toMatchObject({ method: "GET" });
  });

  it("creates a record only through an explicit POST with the documented body", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const request = {
      pond_id: "ara2_0677080b",
      record_type: "incident" as const,
      description: "Saw fish near the inlet.",
      event_at: "2027-01-05T08:15:00+05:30",
      context_references: [] as [],
    };
    const created = makeDetail({
      amendments: [],
      attachments: [],
      amendment_count: 0,
      attachment_count: 0,
    });
    fetchMock.mockResolvedValueOnce(jsonResponse(created, 201));

    const result = await createEvidenceRecord(request);
    expect(result).toEqual(created);
    const { url, init } = getFetchCall(fetchMock);
    expect(url).toBe(`${API_BASE_URL}/api/v1/evidence/records`);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      Accept: "application/json",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(init.body))).toEqual(request);
  });

  it("adds an amendment without altering the original record payload", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const amendment = makeAmendment();
    fetchMock.mockResolvedValueOnce(jsonResponse(amendment, 201));

    const result = await addEvidenceAmendment(EVIDENCE_ID, {
      correction_text: "Corrected time wording: the observation was near noon.",
      reason: "Typo in original description",
    });
    expect(result).toEqual(amendment);
    const { url, init } = getFetchCall(fetchMock);
    expect(url).toBe(`${API_BASE_URL}/api/v1/evidence/records/${EVIDENCE_ID}/amendments`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      correction_text: "Corrected time wording: the observation was near noon.",
      reason: "Typo in original description",
    });
  });

  it("uploads an attachment with exact base64 encoding and a bounded JSON body", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const bytes = new TextEncoder().encode("hello evidence");
    const prepared = prepareAttachmentUpload("note.txt", "TEXT/PLAIN", bytes);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      throw new Error("fixture preparation failed");
    }
    const stored = makeAttachment({
      attachment_id: ATTACHMENT_ID,
      original_filename: "note.txt",
      media_type: "text/plain",
      size_bytes: bytes.length,
      sha256: SAMPLE_SHA256,
      integrity: "verified",
      file_available: true,
    });
    fetchMock.mockResolvedValueOnce(jsonResponse(stored, 201));

    const result = await uploadEvidenceAttachment(EVIDENCE_ID, prepared.request);
    expect(result).toEqual(stored);
    const { url, init } = getFetchCall(fetchMock);
    expect(url).toBe(`${API_BASE_URL}/api/v1/evidence/records/${EVIDENCE_ID}/attachments`);
    expect(init.method).toBe("POST");
    const body = JSON.parse(String(init.body)) as AttachmentUploadRequest;
    expect(body).toEqual({
      filename: "note.txt",
      media_type: "text/plain",
      content_base64: "aGVsbG8gZXZpZGVuY2U=",
    });
    expect(new TextEncoder().encode(String(init.body)).length).toBeLessThanOrEqual(
      MAX_ATTACHMENT_REQUEST_BYTES,
    );
  });

  it("rejects uploads before fetch for invalid base64, oversized requests and maps 413", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      uploadEvidenceAttachment(EVIDENCE_ID, {
        filename: "bad.txt",
        media_type: "text/plain",
        content_base64: "not-base64",
      }),
    ).rejects.toMatchObject({ status: 422 });
    expect(fetchMock).not.toHaveBeenCalled();

    const prepared = prepareAttachmentUpload("note.txt", "text/plain", new Uint8Array([1, 2, 3]));
    if (!prepared.ok) {
      throw new Error("fixture preparation failed");
    }
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Attachment request body exceeds the raw request limit." }, 413),
    );
    await expect(uploadEvidenceAttachment(EVIDENCE_ID, prepared.request)).rejects.toMatchObject({
      name: "EvidenceApiError",
      status: 413,
      detail: "Attachment request body exceeds the raw request limit.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("declares a missing attachment without placeholder bytes", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const missing = makeAttachment({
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
    fetchMock.mockResolvedValueOnce(jsonResponse(missing, 201));

    const result = await declareMissingEvidenceAttachment(EVIDENCE_ID, {
      filename: "damaged-net-photo.jpg",
      note: "Photo was on a phone that no longer works.",
    });
    expect(result).toEqual(missing);
    const { url, init } = getFetchCall(fetchMock);
    expect(url).toBe(
      `${API_BASE_URL}/api/v1/evidence/records/${EVIDENCE_ID}/attachments/missing`,
    );
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      filename: "damaged-net-photo.jpg",
      note: "Photo was on a phone that no longer works.",
    });
    expect(String(init.body)).not.toContain("content_base64");
  });

  it("downloads an attachment as a blob with a safe server filename", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const blob = new Blob(["%PDF-1.4"], { type: "application/pdf" });
    fetchMock.mockResolvedValueOnce(
      blobResponse(blob, {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          "attachment; filename=\"fallback.pdf\"; filename*=UTF-8''..%2F..%2Fform%20scan.pdf",
      }),
    );

    const result = await downloadEvidenceAttachment(EVIDENCE_ID, ATTACHMENT_ID);
    expect(result.blob).toBe(blob);
    expect(result.filename).toBe("form scan.pdf");
    expect(result.contentType).toBe("application/pdf");
    const { url, init } = getFetchCall(fetchMock);
    expect(url).toBe(
      `${API_BASE_URL}/api/v1/evidence/records/${EVIDENCE_ID}/attachments/${ATTACHMENT_ID}`,
    );
    expect(init.method).toBe("GET");
  });

  it("uses a safe fallback download filename when no header is present", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const blob = new Blob(["data"], { type: "application/octet-stream" });
    fetchMock.mockResolvedValueOnce(blobResponse(blob, { "Content-Type": "application/octet-stream" }));
    const result = await downloadEvidenceAttachment(EVIDENCE_ID, ATTACHMENT_ID);
    expect(result.filename).toBe(`attachment-${ATTACHMENT_ID}`);
  });

  it("surfaces 404 missing, 409 integrity and 404 message details on download", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Attachment is not available." }, 404),
    );
    await expect(downloadEvidenceAttachment(EVIDENCE_ID, ATTACHMENT_ID)).rejects.toMatchObject({
      status: 404,
      detail: "Attachment is not available.",
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Attachment integrity check failed." }, 409),
    );
    await expect(downloadEvidenceAttachment(EVIDENCE_ID, ATTACHMENT_ID)).rejects.toMatchObject({
      status: 409,
      detail: "Attachment integrity check failed.",
    });
  });

  it("downloads JSON and HTML exports as blobs with clear filenames", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const jsonBlob = new Blob(["{\"export_version\":\"1.0\"}"], { type: "application/json" });
    const htmlBlob = new Blob(["<!doctype html><p>report</p>"], { type: "text/html" });
    fetchMock.mockResolvedValueOnce(blobResponse(jsonBlob, { "Content-Type": "application/json" }));
    fetchMock.mockResolvedValueOnce(
      blobResponse(htmlBlob, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Disposition": "attachment; filename=\"../../report.html\"",
      }),
    );

    const json = await exportEvidenceJson("ara2_0677080b", {
      fromTimestamp: "2027-01-01T00:00:00+05:30",
    });
    expect(json.blob).toBe(jsonBlob);
    expect(json.filename).toMatch(/^finora-evidence-ara2_0677080b-\d{8}T\d{6}Z\.json$/);
    expect(json.contentType).toBe("application/json");

    const jsonCall = getFetchCall(fetchMock, 0);
    const jsonUrl = new URL(jsonCall.url);
    expect(jsonUrl.pathname).toBe("/api/v1/evidence/export/json");
    expect(jsonUrl.searchParams.get("pond_id")).toBe("ara2_0677080b");
    expect(jsonUrl.searchParams.get("from_timestamp")).toBe("2027-01-01T00:00:00+05:30");
    expect(jsonCall.init).toMatchObject({
      method: "GET",
      headers: { Accept: "application/json" },
    });

    const html = await exportEvidenceHtml("ara2_0677080b");
    expect(html.blob).toBe(htmlBlob);
    expect(html.filename).toBe("report.html");
    expect(html.contentType).toBe("text/html; charset=utf-8");
    const htmlCall = getFetchCall(fetchMock, 1);
    const htmlUrl = new URL(htmlCall.url);
    expect(htmlUrl.pathname).toBe("/api/v1/evidence/export/html");
    expect(htmlUrl.searchParams.get("pond_id")).toBe("ara2_0677080b");
    expect(htmlUrl.searchParams.get("from_timestamp")).toBeNull();
    expect(htmlCall.init).toMatchObject({
      method: "GET",
      headers: { Accept: "text/html" },
    });
  });

  it("reports store unavailable, validation, invalid JSON and unexpected responses safely", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Evidence store is unavailable." }, 503),
    );
    await expect(fetchEvidenceRecords("ara2_0677080b")).rejects.toMatchObject({
      status: 503,
      detail: "Evidence store is unavailable.",
    });

    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          detail: [
            {
              type: "string_too_short",
              loc: ["body", "description"],
              msg: "String should have at least 1 character",
              input: "",
            },
          ],
        },
        422,
      ),
    );
    const validationError = await fetchEvidenceRecords("ara2_0677080b").catch((error: unknown) => error);
    expect(validationError).toBeInstanceOf(EvidenceApiError);
    expect((validationError as EvidenceApiError).status).toBe(422);
    expect((validationError as EvidenceApiError).detail).toBe(
      "description: String should have at least 1 character",
    );

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => {
        throw new Error("invalid json");
      },
    } as unknown as Response);
    await expect(fetchEvidenceRecords("ara2_0677080b")).rejects.toThrow(EVIDENCE_INVALID_JSON);

    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: "unexpected" }));
    await expect(fetchEvidenceRecords("ara2_0677080b")).rejects.toThrow(
      EVIDENCE_UNEXPECTED_RESPONSE,
    );
  });
});
