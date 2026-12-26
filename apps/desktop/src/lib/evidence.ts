/**
 * A6 Insurance Evidence Log contract helpers and strict response parsers.
 *
 * The API handoff in docs/architecture/insurance-evidence-log-api.md is the
 * source of truth for every enum, field, limit and error status in this file.
 */

export const EVIDENCE_DISCLAIMER =
  "Supporting evidence record only. This report does not guarantee insurance eligibility, claim acceptance or settlement, and does not replace insurer assessment or official inspection.";

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENT_REQUEST_BYTES = 14_112_088;

export const EVIDENCE_RECORD_TYPES = ["incident", "farmer_note", "farmer_action"] as const;
export type EvidenceRecordType = (typeof EVIDENCE_RECORD_TYPES)[number];

export const CONTEXT_TYPES = [
  "pond_reading",
  "weather",
  "alert",
  "forecast",
  "historical_context",
  "scenario_context",
] as const;
export type ContextType = (typeof CONTEXT_TYPES)[number];

export const DATA_MODES = [
  "physical_measurement",
  "simulated_demo",
  "historical_replay",
  "unavailable",
  "external_weather",
  "experimental_forecast",
  "scenario_context",
] as const;
export type DataMode = (typeof DATA_MODES)[number];

export const ALLOWED_DATA_MODES: Record<ContextType, readonly DataMode[]> = {
  pond_reading: ["physical_measurement", "simulated_demo", "historical_replay", "unavailable"],
  weather: ["external_weather", "simulated_demo", "unavailable"],
  alert: ["historical_replay", "simulated_demo", "unavailable"],
  forecast: ["experimental_forecast", "unavailable"],
  historical_context: ["historical_replay", "unavailable"],
  scenario_context: ["scenario_context", "unavailable"],
};

export const ATTACHMENT_STATUSES = ["stored", "missing"] as const;
export type AttachmentStatus = (typeof ATTACHMENT_STATUSES)[number];

export const ATTACHMENT_INTEGRITIES = [
  "verified",
  "hash_mismatch",
  "file_missing",
  "declared_missing",
  "not_checked",
] as const;
export type AttachmentIntegrity = (typeof ATTACHMENT_INTEGRITIES)[number];

export const EVIDENCE_INVALID_JSON = "Local API returned invalid JSON.";
export const EVIDENCE_UNEXPECTED_RESPONSE =
  "Local API returned an unexpected evidence response.";

const POND_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const MEDIA_TYPE_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

export interface ContextReference {
  reference_id: string;
  context_type: ContextType;
  source_identity: string;
  source_timestamp: string | null;
  source_timezone: string | null;
  data_mode: DataMode;
  provenance: string;
  parameter: string | null;
  value: number | null;
  unit: string | null;
  quality_status: string | null;
  summary: string | null;
  note: string | null;
}

export interface EvidenceRecord {
  evidence_id: string;
  pond_id: string;
  record_type: EvidenceRecordType;
  description: string;
  event_at: string;
  event_at_utc: string;
  event_timezone: string;
  recorded_at: string;
  recorded_timezone: string;
  context_references: ContextReference[];
  amendment_count: number;
  attachment_count: number;
}

export interface Amendment {
  amendment_id: string;
  evidence_id: string;
  pond_id: string;
  amendment_seq: number;
  recorded_at: string;
  recorded_timezone: string;
  correction_text: string;
  reason: string | null;
  preserves_original_record: true;
}

export interface Attachment {
  attachment_id: string;
  evidence_id: string;
  pond_id: string;
  status: AttachmentStatus;
  original_filename: string;
  storage_name: string | null;
  sha256: string | null;
  size_bytes: number | null;
  media_type: string | null;
  recorded_at: string;
  recorded_timezone: string;
  note: string | null;
  file_available: boolean | null;
  integrity: AttachmentIntegrity;
}

export interface EvidenceRecordDetail extends EvidenceRecord {
  amendments: Amendment[];
  attachments: Attachment[];
}

export interface EvidenceListResponse {
  pond_id: string;
  from_timestamp: string | null;
  to_timestamp: string | null;
  order: "chronological";
  count: number;
  records: EvidenceRecord[];
}

export interface EvidenceRecordCreateRequest {
  pond_id: string;
  record_type: EvidenceRecordType;
  description: string;
  event_at: string;
  context_references: [];
}

export interface AmendmentCreateRequest {
  correction_text: string;
  reason?: string;
}

export interface AttachmentUploadRequest {
  filename: string;
  media_type: string;
  content_base64: string;
}

export interface AttachmentMissingRequest {
  filename: string;
  note?: string;
}

export interface EvidenceQueryFilters {
  fromTimestamp?: string | null;
  toTimestamp?: string | null;
}

export interface DownloadedFile {
  blob: Blob;
  filename: string;
  contentType: string | null;
}

export class EvidenceApiError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(status: number, detail: string) {
    const normalized = detail.trim();
    super(normalized.length > 0 ? normalized : `Local API returned HTTP ${status}.`);
    this.name = "EvidenceApiError";
    this.status = status;
    this.detail = normalized;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isUuid(value: unknown): value is string {
  return isString(value) && UUID_PATTERN.test(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isRecordType(value: unknown): value is EvidenceRecordType {
  return isString(value) && (EVIDENCE_RECORD_TYPES as readonly string[]).includes(value);
}

function isContextType(value: unknown): value is ContextType {
  return isString(value) && (CONTEXT_TYPES as readonly string[]).includes(value);
}

function isDataMode(value: unknown): value is DataMode {
  return isString(value) && (DATA_MODES as readonly string[]).includes(value);
}

function isAllowedDataMode(contextType: ContextType, dataMode: DataMode): boolean {
  return ALLOWED_DATA_MODES[contextType].includes(dataMode);
}

function isAttachmentStatus(value: unknown): value is AttachmentStatus {
  return isString(value) && (ATTACHMENT_STATUSES as readonly string[]).includes(value);
}

function isAttachmentIntegrity(value: unknown): value is AttachmentIntegrity {
  return isString(value) && (ATTACHMENT_INTEGRITIES as readonly string[]).includes(value);
}

function optionalStringField(
  record: Record<string, unknown>,
  key: string,
): { valid: boolean; value: string | null } {
  const value = record[key];
  if (value === undefined || value === null) {
    return { valid: true, value: null };
  }
  return isString(value) ? { valid: true, value } : { valid: false, value: null };
}

function optionalNumberField(
  record: Record<string, unknown>,
  key: string,
): { valid: boolean; value: number | null } {
  const value = record[key];
  if (value === undefined || value === null) {
    return { valid: true, value: null };
  }
  return isFiniteNumber(value) ? { valid: true, value } : { valid: false, value: null };
}

function optionalBooleanField(
  record: Record<string, unknown>,
  key: string,
): { valid: boolean; value: boolean | null } {
  const value = record[key];
  if (value === undefined || value === null) {
    return { valid: true, value: null };
  }
  return typeof value === "boolean" ? { valid: true, value } : { valid: false, value: null };
}

function optionalIntegerField(
  record: Record<string, unknown>,
  key: string,
): { valid: boolean; value: number | null } {
  const value = record[key];
  if (value === undefined || value === null) {
    return { valid: true, value: null };
  }
  return isNonNegativeInteger(value) ? { valid: true, value } : { valid: false, value: null };
}

export function parseContextReference(value: unknown): ContextReference | null {
  if (!isRecord(value)) {
    return null;
  }
  if (!isUuid(value.reference_id)) {
    return null;
  }
  if (!isContextType(value.context_type) || !isDataMode(value.data_mode)) {
    return null;
  }
  if (!isAllowedDataMode(value.context_type, value.data_mode)) {
    return null;
  }
  if (!isString(value.source_identity) || !isString(value.provenance)) {
    return null;
  }

  const sourceTimestamp = optionalStringField(value, "source_timestamp");
  const sourceTimezone = optionalStringField(value, "source_timezone");
  const parameter = optionalStringField(value, "parameter");
  const numericValue = optionalNumberField(value, "value");
  const unit = optionalStringField(value, "unit");
  const qualityStatus = optionalStringField(value, "quality_status");
  const summary = optionalStringField(value, "summary");
  const note = optionalStringField(value, "note");
  if (
    !sourceTimestamp.valid ||
    !sourceTimezone.valid ||
    !parameter.valid ||
    !numericValue.valid ||
    !unit.valid ||
    !qualityStatus.valid ||
    !summary.valid ||
    !note.valid
  ) {
    return null;
  }

  if (
    value.context_type === "pond_reading" &&
    parameter.value !== null &&
    !["dissolved_oxygen_mg_l", "ph", "temperature_c"].includes(parameter.value)
  ) {
    return null;
  }

  return {
    reference_id: value.reference_id,
    context_type: value.context_type,
    source_identity: value.source_identity,
    source_timestamp: sourceTimestamp.value,
    source_timezone: sourceTimezone.value,
    data_mode: value.data_mode,
    provenance: value.provenance,
    parameter: parameter.value,
    value: numericValue.value,
    unit: unit.value,
    quality_status: qualityStatus.value,
    summary: summary.value,
    note: note.value,
  };
}

export function parseEvidenceRecord(value: unknown): EvidenceRecord | null {
  if (!isRecord(value)) {
    return null;
  }
  if (
    !isUuid(value.evidence_id) ||
    !isString(value.pond_id) ||
    !isRecordType(value.record_type) ||
    !isString(value.description) ||
    !isString(value.event_at) ||
    !isString(value.event_at_utc) ||
    !isString(value.event_timezone) ||
    !isString(value.recorded_at) ||
    !isString(value.recorded_timezone) ||
    !isNonNegativeInteger(value.amendment_count) ||
    !isNonNegativeInteger(value.attachment_count) ||
    !Array.isArray(value.context_references)
  ) {
    return null;
  }

  const contextReferences: ContextReference[] = [];
  for (const reference of value.context_references) {
    const parsed = parseContextReference(reference);
    if (parsed === null) {
      return null;
    }
    contextReferences.push(parsed);
  }

  return {
    evidence_id: value.evidence_id,
    pond_id: value.pond_id,
    record_type: value.record_type,
    description: value.description,
    event_at: value.event_at,
    event_at_utc: value.event_at_utc,
    event_timezone: value.event_timezone,
    recorded_at: value.recorded_at,
    recorded_timezone: value.recorded_timezone,
    context_references: contextReferences,
    amendment_count: value.amendment_count,
    attachment_count: value.attachment_count,
  };
}

export function parseAmendment(value: unknown): Amendment | null {
  if (!isRecord(value)) {
    return null;
  }
  if (
    !isUuid(value.amendment_id) ||
    !isUuid(value.evidence_id) ||
    !isString(value.pond_id) ||
    !isNonNegativeInteger(value.amendment_seq) ||
    value.amendment_seq < 1 ||
    !isString(value.recorded_at) ||
    !isString(value.recorded_timezone) ||
    !isString(value.correction_text) ||
    value.preserves_original_record !== true
  ) {
    return null;
  }
  const reason = optionalStringField(value, "reason");
  if (!reason.valid) {
    return null;
  }
  return {
    amendment_id: value.amendment_id,
    evidence_id: value.evidence_id,
    pond_id: value.pond_id,
    amendment_seq: value.amendment_seq,
    recorded_at: value.recorded_at,
    recorded_timezone: value.recorded_timezone,
    correction_text: value.correction_text,
    reason: reason.value,
    preserves_original_record: true,
  };
}

export function parseAttachment(value: unknown): Attachment | null {
  if (!isRecord(value)) {
    return null;
  }
  if (
    !isUuid(value.attachment_id) ||
    !isUuid(value.evidence_id) ||
    !isString(value.pond_id) ||
    !isAttachmentStatus(value.status) ||
    !isString(value.original_filename) ||
    !isString(value.recorded_at) ||
    !isString(value.recorded_timezone) ||
    !isAttachmentIntegrity(value.integrity)
  ) {
    return null;
  }

  const storageName = optionalStringField(value, "storage_name");
  const sha256 = optionalStringField(value, "sha256");
  const sizeBytes = optionalIntegerField(value, "size_bytes");
  const mediaType = optionalStringField(value, "media_type");
  const note = optionalStringField(value, "note");
  const fileAvailable = optionalBooleanField(value, "file_available");
  if (
    !storageName.valid ||
    !sha256.valid ||
    !sizeBytes.valid ||
    !mediaType.valid ||
    !note.valid ||
    !fileAvailable.valid
  ) {
    return null;
  }
  if (sha256.value !== null && !SHA256_PATTERN.test(sha256.value)) {
    return null;
  }

  return {
    attachment_id: value.attachment_id,
    evidence_id: value.evidence_id,
    pond_id: value.pond_id,
    status: value.status,
    original_filename: value.original_filename,
    storage_name: storageName.value,
    sha256: sha256.value,
    size_bytes: sizeBytes.value,
    media_type: mediaType.value,
    recorded_at: value.recorded_at,
    recorded_timezone: value.recorded_timezone,
    note: note.value,
    file_available: fileAvailable.value,
    integrity: value.integrity,
  };
}

export function parseEvidenceRecordDetail(value: unknown): EvidenceRecordDetail | null {
  const record = parseEvidenceRecord(value);
  if (record === null || !isRecord(value)) {
    return null;
  }
  if (!Array.isArray(value.amendments) || !Array.isArray(value.attachments)) {
    return null;
  }
  const amendments: Amendment[] = [];
  for (const item of value.amendments) {
    const parsed = parseAmendment(item);
    if (parsed === null) {
      return null;
    }
    amendments.push(parsed);
  }
  const attachments: Attachment[] = [];
  for (const item of value.attachments) {
    const parsed = parseAttachment(item);
    if (parsed === null) {
      return null;
    }
    attachments.push(parsed);
  }
  if (
    record.amendment_count !== amendments.length ||
    record.attachment_count !== attachments.length
  ) {
    return null;
  }
  return { ...record, amendments, attachments };
}

export function parseEvidenceListResponse(value: unknown): EvidenceListResponse | null {
  if (!isRecord(value)) {
    return null;
  }
  if (
    !isString(value.pond_id) ||
    value.order !== "chronological" ||
    !isNonNegativeInteger(value.count) ||
    !Array.isArray(value.records)
  ) {
    return null;
  }
  const fromTimestamp = optionalStringField(value, "from_timestamp");
  const toTimestamp = optionalStringField(value, "to_timestamp");
  if (!fromTimestamp.valid || !toTimestamp.valid) {
    return null;
  }
  const records: EvidenceRecord[] = [];
  for (const item of value.records) {
    const parsed = parseEvidenceRecord(item);
    if (parsed === null) {
      return null;
    }
    records.push(parsed);
  }
  if (records.length !== value.count) {
    return null;
  }
  return {
    pond_id: value.pond_id,
    from_timestamp: fromTimestamp.value,
    to_timestamp: toTimestamp.value,
    order: "chronological",
    count: value.count,
    records,
  };
}

export function extractEvidenceErrorDetail(payload: unknown): string | null {
  if (!isRecord(payload)) {
    return null;
  }
  const detail = payload.detail;
  if (isString(detail) && detail.trim().length > 0) {
    return detail.trim();
  }
  if (Array.isArray(detail)) {
    const messages: string[] = [];
    for (const item of detail) {
      if (!isRecord(item) || !isString(item.msg) || item.msg.trim().length === 0) {
        continue;
      }
      const location = Array.isArray(item.loc)
        ? item.loc
            .filter((part): part is string => isString(part) && part !== "body")
            .join(".")
        : "";
      messages.push(location.length > 0 ? `${location}: ${item.msg.trim()}` : item.msg.trim());
    }
    if (messages.length > 0) {
      return messages.join(" ");
    }
  }
  return null;
}

export type EvidenceFailureKind =
  | "too-large"
  | "validation"
  | "unavailable-store"
  | "not-found"
  | "integrity"
  | "network"
  | "invalid-response"
  | "unknown";

export interface EvidenceFailure {
  kind: EvidenceFailureKind;
  detail: string;
  status: number | null;
}

export function classifyEvidenceError(error: unknown): EvidenceFailure {
  if (error instanceof EvidenceApiError) {
    const kind: EvidenceFailureKind =
      error.status === 413
        ? "too-large"
        : error.status === 422
          ? "validation"
          : error.status === 404
            ? "not-found"
            : error.status === 409
              ? "integrity"
              : error.status === 503
                ? "unavailable-store"
                : "unknown";
    return { kind, detail: error.detail, status: error.status };
  }
  if (error instanceof Error) {
    if (
      error.message === EVIDENCE_INVALID_JSON ||
      error.message === EVIDENCE_UNEXPECTED_RESPONSE
    ) {
      return { kind: "invalid-response", detail: error.message, status: null };
    }
    if (error instanceof TypeError) {
      return { kind: "network", detail: error.message, status: null };
    }
    return { kind: "unknown", detail: error.message, status: null };
  }
  return { kind: "unknown", detail: "", status: null };
}

export function isValidPondId(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.length >= 1 &&
    trimmed.length <= 64 &&
    POND_ID_PATTERN.test(trimmed) &&
    !trimmed.includes("..")
  );
}

export function isValidRecordType(value: string): value is EvidenceRecordType {
  return (EVIDENCE_RECORD_TYPES as readonly string[]).includes(value);
}

const LOCAL_DATETIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

export function isValidLocalDateTimeValue(value: string): boolean {
  const match = LOCAL_DATETIME_PATTERN.exec(value);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) {
    return false;
  }
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][
    month - 1
  ];
  return day >= 1 && day <= (daysInMonth ?? 0);
}

export function formatUtcOffset(offsetMinutesFromUtc: number): string {
  const rounded = Math.trunc(offsetMinutesFromUtc);
  const sign = rounded >= 0 ? "+" : "-";
  const absolute = Math.abs(rounded);
  const hours = Math.floor(absolute / 60);
  const minutes = absolute % 60;
  return `${sign}${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/**
 * Convert JavaScript Date#getTimezoneOffset() minutes (UTC minus local) into
 * an ISO 8601 UTC offset string (local minus UTC), e.g. -330 -> "+05:30".
 */
export function jsOffsetToUtcOffsetString(jsOffsetMinutes: number): string {
  return formatUtcOffset(-jsOffsetMinutes);
}

export function buildAwareTimestamp(
  localValue: string,
  jsOffsetMinutes: number,
): { ok: true; value: string } | { ok: false; reason: "required" | "invalid" } {
  const value = localValue.trim();
  if (value.length === 0) {
    return { ok: false, reason: "required" };
  }
  if (
    !Number.isFinite(jsOffsetMinutes) ||
    Math.abs(jsOffsetMinutes) > 14 * 60 ||
    !Number.isInteger(jsOffsetMinutes) ||
    !isValidLocalDateTimeValue(value)
  ) {
    return { ok: false, reason: "invalid" };
  }
  const withSeconds = value.length === 16 ? `${value}:00` : value;
  return {
    ok: true,
    value: `${withSeconds}${jsOffsetToUtcOffsetString(jsOffsetMinutes)}`,
  };
}

export function buildEvidenceQueryFilters(
  fromLocal: string,
  toLocal: string,
  jsOffsetMinutes: number,
):
  | { ok: true; filters: EvidenceQueryFilters }
  | { ok: false; field: "from" | "to" | "range"; reason: "invalid" | "range" } {
  let fromTimestamp: string | null = null;
  if (fromLocal.trim().length > 0) {
    const result = buildAwareTimestamp(fromLocal, jsOffsetMinutes);
    if (!result.ok) {
      return { ok: false, field: "from", reason: "invalid" };
    }
    fromTimestamp = result.value;
  }
  let toTimestamp: string | null = null;
  if (toLocal.trim().length > 0) {
    const result = buildAwareTimestamp(toLocal, jsOffsetMinutes);
    if (!result.ok) {
      return { ok: false, field: "to", reason: "invalid" };
    }
    toTimestamp = result.value;
  }
  if (
    fromTimestamp !== null &&
    toTimestamp !== null &&
    new Date(toTimestamp).getTime() < new Date(fromTimestamp).getTime()
  ) {
    return { ok: false, field: "range", reason: "range" };
  }
  return { ok: true, filters: { fromTimestamp, toTimestamp } };
}

export type CreateRecordField = "pondId" | "recordType" | "description" | "eventAt";
export type CreateRecordErrorCode =
  | "pondRequired"
  | "pondInvalid"
  | "typeRequired"
  | "descriptionRequired"
  | "descriptionTooLong"
  | "eventAtRequired"
  | "eventAtInvalid";

export interface CreateRecordFormValues {
  pondId: string;
  recordType: string;
  description: string;
  eventAtLocal: string;
  jsOffsetMinutes: number;
}

export interface CreateRecordValidation {
  ok: boolean;
  errors: Partial<Record<CreateRecordField, CreateRecordErrorCode>>;
  request: EvidenceRecordCreateRequest | null;
  eventAt: string | null;
}

export function validateCreateRecordForm(
  values: CreateRecordFormValues,
): CreateRecordValidation {
  const errors: Partial<Record<CreateRecordField, CreateRecordErrorCode>> = {};
  const pondId = values.pondId.trim();
  if (pondId.length === 0) {
    errors.pondId = "pondRequired";
  } else if (!isValidPondId(pondId)) {
    errors.pondId = "pondInvalid";
  }
  if (!isValidRecordType(values.recordType)) {
    errors.recordType = "typeRequired";
  }
  if (values.description.trim().length === 0) {
    errors.description = "descriptionRequired";
  } else if (values.description.length > 4000) {
    errors.description = "descriptionTooLong";
  }
  const eventAt = buildAwareTimestamp(values.eventAtLocal, values.jsOffsetMinutes);
  if (!eventAt.ok) {
    errors.eventAt = eventAt.reason === "required" ? "eventAtRequired" : "eventAtInvalid";
  }
  const ok = Object.keys(errors).length === 0;
  if (!ok || !eventAt.ok || !isValidRecordType(values.recordType)) {
    return { ok: false, errors, request: null, eventAt: eventAt.ok ? eventAt.value : null };
  }
  return {
    ok: true,
    errors: {},
    request: {
      pond_id: pondId,
      record_type: values.recordType,
      description: values.description,
      event_at: eventAt.value,
      context_references: [],
    },
    eventAt: eventAt.value,
  };
}

export function validateAmendmentForm(
  correctionText: string,
  reason: string,
):
  | { ok: true; request: AmendmentCreateRequest }
  | { ok: false; errors: { correction?: "required" | "tooLong"; reason?: "tooLong" } } {
  const errors: { correction?: "required" | "tooLong"; reason?: "tooLong" } = {};
  if (correctionText.trim().length === 0) {
    errors.correction = "required";
  } else if (correctionText.length > 4000) {
    errors.correction = "tooLong";
  }
  if (reason.trim().length > 0 && reason.length > 500) {
    errors.reason = "tooLong";
  }
  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  const request: AmendmentCreateRequest = { correction_text: correctionText };
  if (reason.trim().length > 0) {
    request.reason = reason;
  }
  return { ok: true, request };
}

export type AttachmentFilenameError = "required" | "tooLong" | "unsafe";

export function getAttachmentFilenameError(filename: string): AttachmentFilenameError | null {
  const value = filename.trim();
  if (value.length === 0) {
    return "required";
  }
  if (filename.length > 255) {
    return "tooLong";
  }
  if (
    filename.includes("..") ||
    /[\\/:*?"<>|]/.test(filename) ||
    /[\u0000-\u001f\u007f]/.test(filename) ||
    filename.endsWith(".") ||
    filename.endsWith(" ")
  ) {
    return "unsafe";
  }
  const base = filename.split(".")[0]?.toUpperCase() ?? "";
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/.test(base)) {
    return "unsafe";
  }
  return null;
}

export function normalizeMediaType(mediaType: string): string {
  const normalized = mediaType.trim().toLowerCase();
  return MEDIA_TYPE_PATTERN.test(normalized) && normalized.length <= 127
    ? normalized
    : "application/octet-stream";
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, index + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export type AttachmentPreparationError =
  | "filename-required"
  | "filename-too-long"
  | "filename-unsafe"
  | "too-large"
  | "request-too-large";

export function prepareAttachmentUpload(
  filename: string,
  mediaType: string,
  bytes: Uint8Array,
):
  | { ok: true; request: AttachmentUploadRequest }
  | { ok: false; error: AttachmentPreparationError } {
  const filenameError = getAttachmentFilenameError(filename);
  if (filenameError !== null) {
    return {
      ok: false,
      error:
        filenameError === "required"
          ? "filename-required"
          : filenameError === "tooLong"
            ? "filename-too-long"
            : "filename-unsafe",
    };
  }
  if (bytes.length > MAX_ATTACHMENT_BYTES) {
    return { ok: false, error: "too-large" };
  }
  const request: AttachmentUploadRequest = {
    filename,
    media_type: normalizeMediaType(mediaType),
    content_base64: bytesToBase64(bytes),
  };
  const rawBytes = new TextEncoder().encode(JSON.stringify(request)).length;
  if (rawBytes > MAX_ATTACHMENT_REQUEST_BYTES) {
    return { ok: false, error: "request-too-large" };
  }
  return { ok: true, request };
}

const STRICT_BASE64_PATTERN =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export function validateAttachmentUploadRequest(
  request: AttachmentUploadRequest,
): "too-large" | "request-too-large" | "invalid-base64" | null {
  const rawBytes = new TextEncoder().encode(JSON.stringify(request)).length;
  if (rawBytes > MAX_ATTACHMENT_REQUEST_BYTES) {
    return "request-too-large";
  }
  const base64 = request.content_base64;
  if (base64.length % 4 !== 0 || !STRICT_BASE64_PATTERN.test(base64)) {
    return "invalid-base64";
  }
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const decodedBytes = (base64.length / 4) * 3 - padding;
  if (decodedBytes > MAX_ATTACHMENT_BYTES) {
    return "too-large";
  }
  return null;
}

export function validateMissingAttachmentForm(
  filename: string,
  note: string,
):
  | { ok: true; request: AttachmentMissingRequest }
  | { ok: false; errors: { filename?: AttachmentFilenameError; note?: "tooLong" } } {
  const errors: { filename?: AttachmentFilenameError; note?: "tooLong" } = {};
  const trimmedFilename = filename.trim();
  const filenameError = getAttachmentFilenameError(trimmedFilename);
  if (filenameError !== null) {
    errors.filename = filenameError;
  }
  if (note.trim().length > 0 && note.length > 500) {
    errors.note = "tooLong";
  }
  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  const request: AttachmentMissingRequest = { filename: trimmedFilename };
  if (note.trim().length > 0) {
    request.note = note;
  }
  return { ok: true, request };
}

export function parseContentDispositionFilename(header: string | null | undefined): string | null {
  if (header === null || header === undefined || header.trim().length === 0) {
    return null;
  }
  const extended = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (extended !== null) {
    try {
      const decoded = decodeURIComponent(extended[1].trim().replace(/^"|"$/g, ""));
      if (decoded.trim().length > 0) {
        return decoded;
      }
    } catch {
      // Fall back to the ASCII filename parameter when percent-encoding is bad.
    }
  }
  const quoted = /filename\s*=\s*"((?:\\.|[^"\\])*)"/i.exec(header);
  if (quoted !== null) {
    const value = quoted[1].replace(/\\(.)/g, "$1");
    return value.trim().length > 0 ? value : null;
  }
  const bare = /filename\s*=\s*([^;]+)/i.exec(header);
  if (bare !== null) {
    const value = bare[1].trim();
    return value.length > 0 ? value : null;
  }
  return null;
}

function cleanFilenameCandidate(raw: string): string | null {
  const withoutPaths = raw.replace(/\\/g, "/").split("/").pop() ?? "";
  const cleaned = withoutPaths
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[<>:"|?*]/g, "_")
    .trim()
    .replace(/[. ]+$/g, "");
  if (cleaned.length === 0 || cleaned === "." || cleaned === "..") {
    return null;
  }
  const limited = cleaned.slice(0, 255).replace(/[. ]+$/g, "");
  if (limited.length === 0) {
    return null;
  }
  const base = limited.split(".")[0]?.toUpperCase() ?? "";
  return /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/.test(base) ? `_${limited}` : limited;
}

export function sanitiseDownloadFilename(
  candidate: string | null | undefined,
  fallback: string,
): string {
  const cleanedFallback = cleanFilenameCandidate(fallback) ?? "download";
  if (candidate === null || candidate === undefined) {
    return cleanedFallback;
  }
  return cleanFilenameCandidate(candidate) ?? cleanedFallback;
}

export function buildExportFilename(
  pondId: string,
  extension: "json" | "html",
  now: Date = new Date(),
): string {
  const safePond =
    pondId
      .trim()
      .replace(/[^A-Za-z0-9_.-]+/g, "_")
      .replace(/^[.-]+|[.-]+$/g, "")
      .slice(0, 64) || "pond";
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
  return `finora-evidence-${safePond}-${stamp}.${extension}`;
}

export function formatFileSize(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) {
    return null;
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export function saveDownloadedFile(file: DownloadedFile): void {
  if (
    typeof document === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    throw new Error("File download is not available in this environment.");
  }
  const objectUrl = URL.createObjectURL(file.blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = sanitiseDownloadFilename(file.filename, "download");
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
