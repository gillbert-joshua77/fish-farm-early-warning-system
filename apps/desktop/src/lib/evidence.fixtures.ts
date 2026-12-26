/** Shared A6 evidence fixtures for desktop unit/component tests only. */

import type {
  Amendment,
  Attachment,
  ContextReference,
  EvidenceListResponse,
  EvidenceRecord,
  EvidenceRecordDetail,
} from "./evidence";

export const EVIDENCE_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
export const SECOND_EVIDENCE_ID = "8d9e6679-7425-40de-944b-e07fc1f90ae8";
export const AMENDMENT_ID = "b1c2d3e4-0000-4000-8000-000000000001";
export const ATTACHMENT_ID = "d4e5f6a7-0000-4000-8000-000000000002";
export const MISSING_ATTACHMENT_ID = "e5f6a7b8-0000-4000-8000-000000000003";
export const REFERENCE_ID = "a1b2c3d4-0000-4000-8000-000000000004";
export const SAMPLE_SHA256 =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

export function makeContextReference(
  overrides: Partial<ContextReference> = {},
): ContextReference {
  return {
    reference_id: REFERENCE_ID,
    context_type: "pond_reading",
    source_identity: "SIMULATED DEMO SENSOR STREAM",
    source_timestamp: "2027-01-05T08:10:00+05:30",
    source_timezone: "+05:30",
    data_mode: "simulated_demo",
    provenance: "FINORA simulated demo live stream",
    parameter: "dissolved_oxygen_mg_l",
    value: 4.2,
    unit: "mg/L",
    quality_status: "ok",
    summary: null,
    note: null,
    ...overrides,
  };
}

export function makeEvidenceRecord(overrides: Partial<EvidenceRecord> = {}): EvidenceRecord {
  return {
    evidence_id: EVIDENCE_ID,
    pond_id: "ara2_0677080b",
    record_type: "incident",
    description: "Observed fish gathering near the pond inlet at dawn.",
    event_at: "2027-01-05T08:15:00+05:30",
    event_at_utc: "2027-01-05T02:45:00Z",
    event_timezone: "+05:30",
    recorded_at: "2026-12-24T10:00:00Z",
    recorded_timezone: "+00:00",
    context_references: [makeContextReference()],
    amendment_count: 0,
    attachment_count: 0,
    ...overrides,
  };
}

export function makeAmendment(overrides: Partial<Amendment> = {}): Amendment {
  return {
    amendment_id: AMENDMENT_ID,
    evidence_id: EVIDENCE_ID,
    pond_id: "ara2_0677080b",
    amendment_seq: 1,
    recorded_at: "2026-12-24T10:05:00Z",
    recorded_timezone: "+00:00",
    correction_text: "Corrected time wording: the observation was near noon.",
    reason: "Typo in original description",
    preserves_original_record: true,
    ...overrides,
  };
}

export function makeAttachment(overrides: Partial<Attachment> = {}): Attachment {
  return {
    attachment_id: ATTACHMENT_ID,
    evidence_id: EVIDENCE_ID,
    pond_id: "ara2_0677080b",
    status: "stored",
    original_filename: "Insurance Form (signed).PDF",
    storage_name: "d4e5f6a7-0000-4000-8000-000000000002.pdf",
    sha256: SAMPLE_SHA256,
    size_bytes: 34,
    media_type: "application/pdf",
    recorded_at: "2026-12-24T10:07:00Z",
    recorded_timezone: "+00:00",
    note: null,
    file_available: true,
    integrity: "verified",
    ...overrides,
  };
}

export function makeDetail(overrides: Partial<EvidenceRecordDetail> = {}): EvidenceRecordDetail {
  const base = makeEvidenceRecord(overrides);
  const amendments = overrides.amendments ?? [makeAmendment()];
  const attachments = overrides.attachments ?? [makeAttachment()];
  return {
    ...base,
    amendment_count: overrides.amendment_count ?? amendments.length,
    attachment_count: overrides.attachment_count ?? attachments.length,
    amendments,
    attachments,
    ...overrides,
  };
}

export function makeList(
  records: EvidenceRecord[] = [makeEvidenceRecord()],
  overrides: Partial<EvidenceListResponse> = {},
): EvidenceListResponse {
  return {
    pond_id: "ara2_0677080b",
    from_timestamp: null,
    to_timestamp: null,
    order: "chronological",
    count: records.length,
    records,
    ...overrides,
  };
}
