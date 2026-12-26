import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";

import {
  addEvidenceAmendment,
  createEvidenceRecord,
  declareMissingEvidenceAttachment,
  downloadEvidenceAttachment,
  exportEvidenceHtml,
  exportEvidenceJson,
  fetchEvidenceRecord,
  fetchEvidenceRecords,
  uploadEvidenceAttachment,
} from "../../api/client";
import type { TranslationKey } from "../../i18n/types";
import { useTranslation } from "../../i18n/useTranslation";
import {
  buildEvidenceQueryFilters,
  classifyEvidenceError,
  EVIDENCE_DISCLAIMER,
  formatFileSize,
  jsOffsetToUtcOffsetString,
  isValidPondId,
  MAX_ATTACHMENT_BYTES,
  prepareAttachmentUpload,
  saveDownloadedFile,
  validateAmendmentForm,
  validateCreateRecordForm,
  validateMissingAttachmentForm,
  type Amendment,
  type AmendmentCreateRequest,
  type Attachment,
  type AttachmentIntegrity,
  type AttachmentMissingRequest,
  type AttachmentStatus,
  type AttachmentUploadRequest,
  type ContextReference,
  type CreateRecordErrorCode,
  type DataMode,
  type EvidenceFailure,
  type EvidenceListResponse,
  type EvidenceQueryFilters,
  type EvidenceRecordCreateRequest,
  type EvidenceRecordDetail,
  type EvidenceRecordType,
} from "../../lib/evidence";
import { HISTORICAL_PONDS } from "../../lib/historicalPonds";
import { PageScaffold } from "./PageScaffold";
import styles from "./EvidenceLogPage.module.css";

const DEMO_POND_ID = "demo_active_pond_01";

export const EVIDENCE_POND_SUGGESTIONS: readonly { id: string; label: string }[] = [
  ...HISTORICAL_PONDS.map((pond) => ({ id: pond.pondId, label: pond.pondId })),
  { id: DEMO_POND_ID, label: `${DEMO_POND_ID} (simulated demo pond)` },
];

export type TimelineState =
  | { phase: "empty" }
  | { phase: "loading" }
  | { phase: "error"; failure: EvidenceFailure }
  | { phase: "loaded"; data: EvidenceListResponse };

export type DetailState =
  | { phase: "none" }
  | { phase: "loading"; evidenceId: string }
  | { phase: "error"; evidenceId: string; failure: EvidenceFailure }
  | { phase: "loaded"; record: EvidenceRecordDetail };

export type EvidenceFeedback = { tone: "success" | "error"; message: string } | null;

const RECORD_TYPE_KEYS: Record<EvidenceRecordType, TranslationKey> = {
  incident: "evidence.record.type.incident",
  farmer_note: "evidence.record.type.farmer_note",
  farmer_action: "evidence.record.type.farmer_action",
};

const RECORD_TYPE_FALLBACK_KEY: TranslationKey = "evidence.record.unknownType";

const ATTACHMENT_STATUS_KEYS: Record<AttachmentStatus, TranslationKey> = {
  stored: "evidence.attachment.status.stored",
  missing: "evidence.attachment.status.missing",
};

const ATTACHMENT_INTEGRITY_KEYS: Record<AttachmentIntegrity, TranslationKey> = {
  verified: "evidence.attachment.integrity.verified",
  hash_mismatch: "evidence.attachment.integrity.hash_mismatch",
  file_missing: "evidence.attachment.integrity.file_missing",
  declared_missing: "evidence.attachment.integrity.declared_missing",
  not_checked: "evidence.attachment.integrity.not_checked",
};

export function recordTypeLabelKey(recordType: string): TranslationKey {
  return RECORD_TYPE_KEYS[recordType as EvidenceRecordType] ?? RECORD_TYPE_FALLBACK_KEY;
}

/**
 * Friendly, distinct source-state labels. Raw context_type and data_mode values
 * are also shown in the detail metadata so no meaning is hidden.
 */
export function provenanceLabelKey(reference: ContextReference): TranslationKey {
  if (reference.data_mode === "unavailable") {
    return "evidence.provenance.unavailable";
  }
  if (reference.context_type === "pond_reading") {
    if (reference.data_mode === "physical_measurement") {
      return "evidence.provenance.physicalMeasurement";
    }
    if (reference.data_mode === "simulated_demo") {
      return "evidence.provenance.simulatedSensor";
    }
    if (reference.data_mode === "historical_replay") {
      return "evidence.provenance.historicalObservation";
    }
  }
  if (reference.context_type === "weather") {
    if (reference.data_mode === "external_weather") {
      return "evidence.provenance.externalWeather";
    }
    if (reference.data_mode === "simulated_demo") {
      return "evidence.provenance.simulatedWeather";
    }
  }
  if (reference.context_type === "alert") {
    if (reference.data_mode === "historical_replay") {
      return "evidence.provenance.alertReplay";
    }
    if (reference.data_mode === "simulated_demo") {
      return "evidence.provenance.alertSimulated";
    }
  }
  if (
    reference.context_type === "forecast" &&
    reference.data_mode === "experimental_forecast"
  ) {
    return "evidence.provenance.experimentalForecast";
  }
  if (
    reference.context_type === "scenario_context" &&
    reference.data_mode === "scenario_context"
  ) {
    return "evidence.provenance.scenarioContext";
  }
  if (
    reference.context_type === "historical_context" &&
    reference.data_mode === "historical_replay"
  ) {
    return "evidence.provenance.historicalContext";
  }
  return "evidence.provenance.unknown";
}

export function parameterLabel(
  reference: ContextReference,
  t: (key: TranslationKey, values?: Record<string, string | number>) => string,
): string | null {
  if (reference.parameter === null) {
    return null;
  }
  if (reference.context_type === "weather") {
    return reference.parameter === "air_temperature_c"
      ? `${t("evidence.parameter.airTemperature")} (${reference.parameter})`
      : t("evidence.parameter.other", { parameter: reference.parameter });
  }
  if (reference.parameter === "dissolved_oxygen_mg_l") {
    return `${t("evidence.parameter.dissolvedOxygen")} (${reference.parameter})`;
  }
  if (reference.parameter === "ph") {
    return `${t("evidence.parameter.ph")} (${reference.parameter})`;
  }
  if (reference.parameter === "temperature_c") {
    return reference.context_type === "pond_reading"
      ? `${t("evidence.parameter.waterTemperature")} (${reference.parameter})`
      : t("evidence.parameter.other", { parameter: reference.parameter });
  }
  if (reference.parameter === "air_temperature_c") {
    return `${t("evidence.parameter.airTemperature")} (${reference.parameter})`;
  }
  return t("evidence.parameter.other", { parameter: reference.parameter });
}

export function evidenceFailureMessage(
  failure: EvidenceFailure,
  t: (key: TranslationKey, values?: Record<string, string | number>) => string,
): string {
  switch (failure.kind) {
    case "too-large":
      return t("evidence.error.tooLarge");
    case "unavailable-store":
      return t("evidence.error.unavailableStore");
    case "not-found":
      return t("evidence.error.notFound");
    case "integrity":
      return t("evidence.error.integrity");
    case "network":
      return t("evidence.error.network");
    case "invalid-response":
      return t("evidence.error.invalidResponse");
    case "validation":
      return failure.detail.length > 0
        ? t("evidence.error.validation", { detail: failure.detail })
        : t("evidence.error.validationGeneric");
    default:
      return failure.detail.length > 0 ? failure.detail : t("evidence.error.unknown");
  }
}

function optionalTextOrState(
  value: string | null,
  dataMode: DataMode,
  t: (key: TranslationKey) => string,
): string {
  if (value !== null && value.length > 0) {
    return value;
  }
  return dataMode === "unavailable" ? t("evidence.unavailable") : t("evidence.notProvided");
}

function contextSourceTime(
  reference: ContextReference,
  t: (key: TranslationKey) => string,
): string {
  if (reference.source_timestamp === null) {
    return reference.data_mode === "unavailable"
      ? t("evidence.unavailable")
      : t("evidence.notProvided");
  }
  return reference.source_timezone === null
    ? reference.source_timestamp
    : `${reference.source_timestamp} (${reference.source_timezone})`;
}

function contextValueText(
  reference: ContextReference,
  t: (key: TranslationKey) => string,
): string {
  if (reference.value === null) {
    return reference.data_mode === "unavailable"
      ? t("evidence.unavailable")
      : t("evidence.notProvided");
  }
  return reference.unit === null
    ? String(reference.value)
    : `${reference.value} ${reference.unit}`;
}

function createErrorText(
  code: CreateRecordErrorCode,
  t: (key: TranslationKey, values?: Record<string, string | number>) => string,
): string {
  switch (code) {
    case "pondRequired":
      return t("evidence.create.pondRequired");
    case "pondInvalid":
      return t("evidence.create.pondInvalid");
    case "typeRequired":
      return t("evidence.create.typeRequired");
    case "descriptionRequired":
      return t("evidence.create.descriptionRequired");
    case "descriptionTooLong":
      return t("evidence.create.descriptionTooLong");
    case "eventAtRequired":
      return t("evidence.create.eventAtRequired");
    case "eventAtInvalid":
      return t("evidence.create.eventAtInvalid");
  }
}

function attachmentCanDownload(attachment: Attachment): boolean {
  return (
    attachment.status === "stored" &&
    attachment.file_available !== false &&
    attachment.integrity !== "hash_mismatch" &&
    attachment.integrity !== "file_missing" &&
    attachment.integrity !== "declared_missing"
  );
}

export function ContextReferenceCard({ reference }: { reference: ContextReference }) {
  const { t } = useTranslation();
  const label = provenanceLabelKey(reference);
  return (
    <article
      className={styles.contextCard}
      data-testid={`evidence-context-${reference.reference_id}`}
      data-context-type={reference.context_type}
      data-data-mode={reference.data_mode}
    >
      <p className={styles.provenanceBadge}>{t(label)}</p>
      <dl className={styles.metaGrid}>
        <div>
          <dt>{t("evidence.context.typeLabel")}</dt>
          <dd>{reference.context_type}</dd>
        </div>
        <div>
          <dt>{t("evidence.context.dataModeLabel")}</dt>
          <dd>{reference.data_mode}</dd>
        </div>
        <div>
          <dt>{t("evidence.context.sourceLabel")}</dt>
          <dd>{reference.source_identity}</dd>
        </div>
        <div>
          <dt>{t("evidence.context.sourceTimeLabel")}</dt>
          <dd>{contextSourceTime(reference, t)}</dd>
        </div>
        <div>
          <dt>{t("evidence.context.provenanceLabel")}</dt>
          <dd>{reference.provenance}</dd>
        </div>
        <div>
          <dt>{t("evidence.context.parameterLabel")}</dt>
          <dd>{parameterLabel(reference, t) ?? t("evidence.notProvided")}</dd>
        </div>
        <div>
          <dt>{t("evidence.context.valueLabel")}</dt>
          <dd>{contextValueText(reference, t)}</dd>
        </div>
        <div>
          <dt>{t("evidence.context.qualityLabel")}</dt>
          <dd>
            {optionalTextOrState(reference.quality_status, reference.data_mode, t)}
          </dd>
        </div>
        <div>
          <dt>{t("evidence.context.summaryLabel")}</dt>
          <dd>{optionalTextOrState(reference.summary, reference.data_mode, t)}</dd>
        </div>
        <div>
          <dt>{t("evidence.context.noteLabel")}</dt>
          <dd>{optionalTextOrState(reference.note, reference.data_mode, t)}</dd>
        </div>
      </dl>
    </article>
  );
}

export function EvidenceTimeline({
  state,
  activePond,
  onOpenRecord,
}: {
  state: TimelineState;
  activePond: string;
  onOpenRecord?: (evidenceId: string) => void;
}) {
  const { t } = useTranslation();

  if (state.phase === "empty") {
    return (
      <section className={styles.card} data-testid="evidence-timeline">
        <h2 className={styles.sectionTitle}>{t("evidence.timeline.title")}</h2>
        <div className={styles.stateBox} data-testid="evidence-empty-state">
          <p className={styles.stateTitle}>{t("evidence.timeline.emptyTitle")}</p>
          <p className={styles.stateBody}>{t("evidence.timeline.emptyBody")}</p>
        </div>
      </section>
    );
  }

  if (state.phase === "loading") {
    return (
      <section className={styles.card} data-testid="evidence-timeline">
        <h2 className={styles.sectionTitle}>{t("evidence.timeline.title")}</h2>
        <div
          className={styles.stateBox}
          data-testid="evidence-loading-state"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <span className={styles.spinner} aria-hidden="true" />
          <p className={styles.stateBody}>{t("evidence.timeline.loading")}</p>
        </div>
      </section>
    );
  }

  if (state.phase === "error") {
    const failure = state.failure;
    let title = t("evidence.timeline.errorTitle");
    let description = evidenceFailureMessage(failure, t);
    if (failure.kind === "validation") {
      title = t("evidence.timeline.validationTitle");
      description = failure.detail;
    } else if (failure.kind === "unavailable-store") {
      title = t("evidence.timeline.unavailableTitle");
      description = `${t("evidence.timeline.unavailableBody")} ${evidenceFailureMessage(failure, t)}`;
    } else if (failure.kind === "network") {
      title = t("evidence.timeline.networkTitle");
      description = t("evidence.timeline.networkBody");
    } else if (failure.kind === "invalid-response") {
      title = t("evidence.timeline.invalidTitle");
      description = t("evidence.timeline.invalidBody");
    }
    return (
      <section className={styles.card} data-testid="evidence-timeline">
        <h2 className={styles.sectionTitle}>{t("evidence.timeline.title")}</h2>
        <p className={styles.activePondLine} data-testid="evidence-active-pond">
          {t("evidence.activePond")}: <strong>{activePond}</strong>
        </p>
        <div
          className={`${styles.stateBox} ${styles.stateError}`}
          data-testid="evidence-error-state"
          data-error-kind={failure.kind}
          role="alert"
        >
          <p className={styles.stateTitle}>{title}</p>
          <p className={styles.stateBody}>{description}</p>
        </div>
      </section>
    );
  }

  const { data } = state;
  if (data.records.length === 0) {
    return (
      <section className={styles.card} data-testid="evidence-timeline">
        <h2 className={styles.sectionTitle}>{t("evidence.timeline.title")}</h2>
        <div className={styles.activePondLine} data-testid="evidence-active-pond">
          {t("evidence.activePond")}: <strong>{data.pond_id}</strong>
        </div>
        <div className={styles.stateBox} data-testid="evidence-no-records-state">
          <p className={styles.stateTitle}>{t("evidence.timeline.noRecordsTitle")}</p>
          <p className={styles.stateBody}>
            {t("evidence.timeline.noRecordsBody", { pond: data.pond_id })}
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.card} data-testid="evidence-timeline">
      <div className={styles.sectionHeader}>
        <div>
          <h2 className={styles.sectionTitle}>{t("evidence.timeline.title")}</h2>
          <p className={styles.activePondLine} data-testid="evidence-active-pond">
            {t("evidence.activePond")}: <strong>{data.pond_id}</strong>
          </p>
        </div>
        <span className={styles.countBadge} data-testid="evidence-count">
          {t("evidence.timeline.count", { count: data.count, pond: data.pond_id })}
        </span>
      </div>
      <ol className={styles.timelineList} data-testid="evidence-records-list">
        {data.records.map((record) => (
          <li
            key={record.evidence_id}
            className={styles.timelineItem}
            data-testid={`evidence-item-${record.evidence_id}`}
            data-record-type={record.record_type}
          >
            <div className={styles.itemHeader}>
              <span className={styles.recordBadge}>
                {t(recordTypeLabelKey(record.record_type))}
              </span>
              <span className={styles.pondTag}>{record.pond_id}</span>
            </div>
            <p className={styles.itemDescription}>{record.description}</p>
            <dl className={styles.metaGrid}>
              <div>
                <dt>{t("evidence.record.eventTime")}</dt>
                <dd>{record.event_at}</dd>
              </div>
              <div>
                <dt>{t("evidence.record.eventTimeUtc")}</dt>
                <dd>{record.event_at_utc}</dd>
              </div>
              <div>
                <dt>{t("evidence.record.recordedTime")}</dt>
                <dd>
                  {record.recorded_at} ({record.recorded_timezone})
                </dd>
              </div>
              <div>
                <dt>{t("evidence.record.amendments")}</dt>
                <dd>{record.amendment_count}</dd>
              </div>
              <div>
                <dt>{t("evidence.record.attachments")}</dt>
                <dd>{record.attachment_count}</dd>
              </div>
            </dl>
            {record.context_references.length > 0 ? (
              <ul
                className={styles.provenanceList}
                aria-label={t("evidence.provenance.label")}
              >
                {record.context_references.map((reference) => (
                  <li
                    key={reference.reference_id}
                    className={styles.provenanceBadge}
                    data-context-type={reference.context_type}
                    data-data-mode={reference.data_mode}
                  >
                    {t(provenanceLabelKey(reference))}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.mutedNote}>{t("evidence.record.noContext")}</p>
            )}
            <div className={styles.itemActions}>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => onOpenRecord?.(record.evidence_id)}
                data-testid={`evidence-open-${record.evidence_id}`}
              >
                {t("evidence.record.open")}
              </button>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function EvidenceRecordSummary({
  record,
  onClose,
  onDownloadAttachment,
  downloadingAttachmentId,
}: {
  record: EvidenceRecordDetail;
  onClose?: () => void;
  onDownloadAttachment?: (attachment: Attachment) => void;
  downloadingAttachmentId?: string | null;
}) {
  const { t } = useTranslation();
  const amendments = [...record.amendments].sort(
    (left, right) => left.amendment_seq - right.amendment_seq,
  );

  return (
    <section
      className={styles.card}
      data-testid="evidence-detail"
      data-evidence-id={record.evidence_id}
    >
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>{t("evidence.detail.title")}</h2>
        {onClose !== undefined && (
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={onClose}
            data-testid="evidence-detail-close"
          >
            {t("evidence.detail.close")}
          </button>
        )}
      </div>

      <section className={styles.originalBlock} data-testid="evidence-original-record">
        <p className={styles.eyebrow}>{t("evidence.detail.original")}</p>
        <p className={styles.mutedNote}>{t("evidence.detail.originalNote")}</p>
        <span className={styles.recordBadge}>
          {t(recordTypeLabelKey(record.record_type))}
        </span>
        <dl className={styles.metaGrid}>
          <div>
            <dt>{t("evidence.detail.pond")}</dt>
            <dd>{record.pond_id}</dd>
          </div>
          <div>
            <dt>{t("evidence.detail.eventTime")}</dt>
            <dd>
              {record.event_at} ({record.event_timezone})
            </dd>
          </div>
          <div>
            <dt>{t("evidence.record.eventTimeUtc")}</dt>
            <dd>{record.event_at_utc}</dd>
          </div>
          <div>
            <dt>{t("evidence.detail.recordedTime")}</dt>
            <dd>
              {record.recorded_at} ({record.recorded_timezone})
            </dd>
          </div>
        </dl>
        <div className={styles.descriptionBlock}>
          <p className={styles.fieldLabel}>{t("evidence.detail.description")}</p>
          <p className={styles.descriptionText} data-testid="evidence-original-description">
            {record.description}
          </p>
        </div>
      </section>

      <section className={styles.subSection} data-testid="evidence-context-references">
        <h3 className={styles.subTitle}>{t("evidence.detail.context")}</h3>
        {record.context_references.length === 0 ? (
          <p className={styles.mutedNote}>{t("evidence.detail.noContext")}</p>
        ) : (
          <div className={styles.contextList}>
            {record.context_references.map((reference) => (
              <ContextReferenceCard key={reference.reference_id} reference={reference} />
            ))}
          </div>
        )}
      </section>

      <section className={styles.subSection} data-testid="evidence-amendments">
        <h3 className={styles.subTitle}>{t("evidence.detail.amendmentsTitle")}</h3>
        {amendments.length === 0 ? (
          <p className={styles.mutedNote}>{t("evidence.detail.noAmendments")}</p>
        ) : (
          <ol className={styles.amendmentList}>
            {amendments.map((amendment) => (
              <li
                key={amendment.amendment_id}
                className={styles.amendmentCard}
                data-testid={`evidence-amendment-${amendment.amendment_seq}`}
              >
                <div className={styles.itemHeader}>
                  <strong>
                    {t("evidence.detail.amendmentLabel", { seq: amendment.amendment_seq })}
                  </strong>
                  <span className={styles.mutedNote}>
                    {t("evidence.detail.amendmentRecorded", {
                      time: `${amendment.recorded_at} (${amendment.recorded_timezone})`,
                    })}
                  </span>
                </div>
                <p className={styles.descriptionText}>{amendment.correction_text}</p>
                {amendment.reason !== null && (
                  <p className={styles.mutedNote}>
                    {t("evidence.detail.amendmentReason")}: {amendment.reason}
                  </p>
                )}
                <p className={styles.preservedNote}>
                  {t("evidence.detail.originalPreserved")}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className={styles.subSection} data-testid="evidence-attachments">
        <h3 className={styles.subTitle}>{t("evidence.detail.attachmentsTitle")}</h3>
        {record.attachments.length === 0 ? (
          <p className={styles.mutedNote}>{t("evidence.detail.noAttachments")}</p>
        ) : (
          <ul className={styles.attachmentList}>
            {record.attachments.map((attachment) => {
              const canDownload = attachmentCanDownload(attachment);
              const sizeText = formatFileSize(attachment.size_bytes);
              return (
                <li
                  key={attachment.attachment_id}
                  className={styles.attachmentCard}
                  data-testid={`evidence-attachment-${attachment.attachment_id}`}
                  data-attachment-status={attachment.status}
                  data-attachment-integrity={attachment.integrity}
                >
                  <div className={styles.itemHeader}>
                    <strong className={styles.filename}>{attachment.original_filename}</strong>
                    <span className={styles.statusBadge}>
                      {t(ATTACHMENT_STATUS_KEYS[attachment.status])}
                    </span>
                  </div>
                  <dl className={styles.metaGrid}>
                    <div>
                      <dt>{t("evidence.detail.attachmentFilename")}</dt>
                      <dd>{attachment.original_filename}</dd>
                    </div>
                    <div>
                      <dt>{t("evidence.detail.attachmentSize")}</dt>
                      <dd>{sizeText ?? t("evidence.notProvided")}</dd>
                    </div>
                    <div>
                      <dt>{t("evidence.detail.attachmentType")}</dt>
                      <dd>{attachment.media_type ?? t("evidence.notProvided")}</dd>
                    </div>
                    <div>
                      <dt>{t("evidence.detail.attachmentStatus")}</dt>
                      <dd>{t(ATTACHMENT_STATUS_KEYS[attachment.status])}</dd>
                    </div>
                    <div>
                      <dt>{t("evidence.detail.attachmentIntegrity")}</dt>
                      <dd>{t(ATTACHMENT_INTEGRITY_KEYS[attachment.integrity])}</dd>
                    </div>
                    <div>
                      <dt>{t("evidence.detail.attachmentAvailable")}</dt>
                      <dd>
                        {attachment.file_available === null
                          ? t("evidence.notProvided")
                          : attachment.file_available
                            ? t("evidence.yes")
                            : t("evidence.no")}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("evidence.detail.attachmentRecorded")}</dt>
                      <dd>
                        {attachment.recorded_at} ({attachment.recorded_timezone})
                      </dd>
                    </div>
                    <div>
                      <dt>{t("evidence.detail.attachmentSha")}</dt>
                      <dd className={styles.hashValue}>
                        {attachment.sha256 ?? t("evidence.notProvided")}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("evidence.detail.attachmentNote")}</dt>
                      <dd>{attachment.note ?? t("evidence.notProvided")}</dd>
                    </div>
                  </dl>
                  {attachment.integrity === "hash_mismatch" ? (
                    <p className={styles.errorText} data-testid="evidence-attachment-blocked">
                      {t("evidence.attachment.downloadBlocked")}
                    </p>
                  ) : canDownload ? (
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      disabled={downloadingAttachmentId === attachment.attachment_id}
                      aria-busy={downloadingAttachmentId === attachment.attachment_id}
                      onClick={() => onDownloadAttachment?.(attachment)}
                      data-testid={`evidence-download-${attachment.attachment_id}`}
                    >
                      {downloadingAttachmentId === attachment.attachment_id
                        ? t("evidence.detail.attachmentDownloading")
                        : t("evidence.detail.attachmentDownload")}
                    </button>
                  ) : (
                    <p className={styles.mutedNote}>{t("evidence.attachment.notAvailable")}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </section>
  );
}

export function CreateRecordForm({
  pondId,
  jsOffsetMinutes,
  onSave,
}: {
  pondId: string;
  jsOffsetMinutes: number;
  onSave: (request: EvidenceRecordCreateRequest) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [recordType, setRecordType] = useState<string>("incident");
  const [description, setDescription] = useState("");
  const [eventAtLocal, setEventAtLocal] = useState("");
  const [errors, setErrors] = useState<Partial<Record<string, CreateRecordErrorCode>>>({});
  const [busy, setBusy] = useState(false);
  const offsetLabel = `UTC${jsOffsetToUtcOffsetString(jsOffsetMinutes)}`;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) {
      return;
    }
    const validation = validateCreateRecordForm({
      pondId,
      recordType,
      description,
      eventAtLocal,
      jsOffsetMinutes,
    });
    if (!validation.ok || validation.request === null) {
      setErrors(validation.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const saved = await onSave(validation.request);
      if (saved) {
        setDescription("");
        setEventAtLocal("");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.card} data-testid="evidence-create-form">
      <h2 className={styles.sectionTitle}>{t("evidence.create.title")}</h2>
      <p className={styles.mutedNote}>{t("evidence.create.description")}</p>
      <p className={styles.activePondLine} data-testid="evidence-create-pond">
        {t("evidence.create.pondFixed", {
          pond: pondId.trim().length > 0 ? pondId.trim() : t("evidence.noPondSelected"),
        })}
      </p>
      <form className={styles.form} onSubmit={(event) => void handleSubmit(event)}>
        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor={`${id}-type`}>
            {t("evidence.create.recordType")}
          </label>
          <select
            id={`${id}-type`}
            className={styles.control}
            value={recordType}
            onChange={(event: ChangeEvent<HTMLSelectElement>) => setRecordType(event.target.value)}
            data-testid="evidence-create-type"
          >
            <option value="incident">{t("evidence.record.type.incident")}</option>
            <option value="farmer_note">{t("evidence.record.type.farmer_note")}</option>
            <option value="farmer_action">{t("evidence.record.type.farmer_action")}</option>
          </select>
          {errors.recordType !== undefined && (
            <p className={styles.errorText} data-testid="evidence-create-error-recordType">
              {createErrorText(errors.recordType, t)}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor={`${id}-description`}>
            {t("evidence.create.descriptionLabel")}
          </label>
          <textarea
            id={`${id}-description`}
            className={styles.textarea}
            rows={4}
            value={description}
            onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
              setDescription(event.target.value)
            }
            placeholder={t("evidence.create.descriptionPlaceholder")}
            aria-invalid={errors.description !== undefined}
            data-testid="evidence-create-description"
          />
          {errors.description !== undefined && (
            <p className={styles.errorText} data-testid="evidence-create-error-description">
              {createErrorText(errors.description, t)}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor={`${id}-event-at`}>
            {t("evidence.create.eventAt")}
          </label>
          <input
            id={`${id}-event-at`}
            className={styles.control}
            type="datetime-local"
            step={1}
            value={eventAtLocal}
            onChange={(event: ChangeEvent<HTMLInputElement>) =>
              setEventAtLocal(event.target.value)
            }
            aria-invalid={errors.eventAt !== undefined}
            data-testid="evidence-create-event-at"
          />
          <p className={styles.helpText}>
            {t("evidence.create.eventAtHelp", { offset: offsetLabel })}
          </p>
          {errors.eventAt !== undefined && (
            <p className={styles.errorText} data-testid="evidence-create-error-eventAt">
              {createErrorText(errors.eventAt, t)}
            </p>
          )}
        </div>

        {errors.pondId !== undefined && (
          <p className={styles.errorText} data-testid="evidence-create-error-pondId">
            {createErrorText(errors.pondId, t)}
          </p>
        )}

        <button
          type="submit"
          className={styles.primaryButton}
          disabled={busy}
          aria-busy={busy}
          data-testid="evidence-create-submit"
        >
          {busy ? t("evidence.create.saving") : t("evidence.create.save")}
        </button>
      </form>
    </section>
  );
}

export function AmendmentForm({
  evidenceId,
  onAmend,
}: {
  evidenceId: string;
  onAmend: (request: AmendmentCreateRequest) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [correctionText, setCorrectionText] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{
    correction?: "required" | "tooLong";
    reason?: "tooLong";
  }>({});
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) {
      return;
    }
    const validation = validateAmendmentForm(correctionText, reason);
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const saved = await onAmend(validation.request);
      if (saved) {
        setCorrectionText("");
        setReason("");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.card} data-testid="evidence-amend-form">
      <h3 className={styles.subTitle}>{t("evidence.detail.amendFormTitle")}</h3>
      <p className={styles.mutedNote}>{t("evidence.detail.amendFormDescription")}</p>
      <form
        className={styles.form}
        onSubmit={(event) => void handleSubmit(event)}
        data-evidence-id={evidenceId}
      >
        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor={`${id}-correction`}>
            {t("evidence.detail.correctionLabel")}
          </label>
          <textarea
            id={`${id}-correction`}
            className={styles.textarea}
            rows={3}
            value={correctionText}
            onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
              setCorrectionText(event.target.value)
            }
            placeholder={t("evidence.detail.correctionPlaceholder")}
            aria-invalid={errors.correction !== undefined}
            data-testid="evidence-amend-correction"
          />
          {errors.correction !== undefined && (
            <p className={styles.errorText} data-testid="evidence-amend-error-correction">
              {errors.correction === "required"
                ? t("evidence.detail.correctionRequired")
                : t("evidence.detail.correctionTooLong")}
            </p>
          )}
        </div>
        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor={`${id}-reason`}>
            {t("evidence.detail.reasonLabel")}
          </label>
          <input
            id={`${id}-reason`}
            className={styles.control}
            value={reason}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setReason(event.target.value)}
            placeholder={t("evidence.detail.reasonPlaceholder")}
            aria-invalid={errors.reason !== undefined}
            data-testid="evidence-amend-reason"
          />
          {errors.reason !== undefined && (
            <p className={styles.errorText} data-testid="evidence-amend-error-reason">
              {t("evidence.detail.reasonTooLong")}
            </p>
          )}
        </div>
        <button
          type="submit"
          className={styles.primaryButton}
          disabled={busy}
          aria-busy={busy}
          data-testid="evidence-amend-submit"
        >
          {busy ? t("evidence.detail.addingCorrection") : t("evidence.detail.addCorrection")}
        </button>
      </form>
    </section>
  );
}

function preparationErrorText(error: string, t: (key: TranslationKey) => string): string {
  switch (error) {
    case "filename-required":
      return t("evidence.attachment.filenameRequired");
    case "filename-too-long":
      return t("evidence.attachment.filenameTooLong");
    case "filename-unsafe":
      return t("evidence.attachment.badFilename");
    case "request-too-large":
      return t("evidence.attachment.requestTooLarge");
    default:
      return t("evidence.attachment.tooLarge");
  }
}

export function AttachmentUploadForm({
  evidenceId,
  onUpload,
  onError,
}: {
  evidenceId: string;
  onUpload: (request: AttachmentUploadRequest) => Promise<boolean>;
  onError: (message: string) => void;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    setLocalError(null);
    if (file !== null && file.size > MAX_ATTACHMENT_BYTES) {
      setLocalError(t("evidence.attachment.tooLarge"));
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) {
      return;
    }
    if (selectedFile === null) {
      setLocalError(t("evidence.attachment.fileRequired"));
      return;
    }
    if (selectedFile.size > MAX_ATTACHMENT_BYTES) {
      setLocalError(t("evidence.attachment.tooLarge"));
      return;
    }
    try {
      const bytes = new Uint8Array(await selectedFile.arrayBuffer());
      const prepared = prepareAttachmentUpload(selectedFile.name, selectedFile.type, bytes);
      if (!prepared.ok) {
        setLocalError(preparationErrorText(prepared.error, t));
        return;
      }
      setLocalError(null);
      setBusy(true);
      try {
        const uploaded = await onUpload(prepared.request);
        if (uploaded) {
          setSelectedFile(null);
          if (inputRef.current !== null) {
            inputRef.current.value = "";
          }
        }
      } finally {
        setBusy(false);
      }
    } catch {
      onError(t("evidence.feedback.uploadFailed"));
    }
  };

  const selectedSize = selectedFile === null ? "" : (formatFileSize(selectedFile.size) ?? `${selectedFile.size} B`);

  return (
    <section className={styles.card} data-testid="evidence-upload-form">
      <h3 className={styles.subTitle}>{t("evidence.attachment.uploadTitle")}</h3>
      <p className={styles.mutedNote}>{t("evidence.attachment.uploadHelp")}</p>
      <form
        className={styles.form}
        onSubmit={(event) => void handleSubmit(event)}
        data-evidence-id={evidenceId}
      >
        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor={`${evidenceId}-file`}>
            {t("evidence.attachment.fileInput")}
          </label>
          <input
            ref={inputRef}
            id={`${evidenceId}-file`}
            className={styles.control}
            type="file"
            onChange={handleFileChange}
            data-testid="evidence-upload-file"
          />
          {selectedFile === null ? (
            <p className={styles.mutedNote}>{t("evidence.attachment.noFileSelected")}</p>
          ) : (
            <p className={styles.mutedNote} data-testid="evidence-upload-selected">
              {t("evidence.attachment.selected", {
                name: selectedFile.name,
                size: selectedSize,
                type: selectedFile.type.length > 0 ? selectedFile.type : t("evidence.notProvided"),
              })}
            </p>
          )}
          {localError !== null && (
            <p className={styles.errorText} role="alert" data-testid="evidence-upload-error">
              {localError}
            </p>
          )}
        </div>
        <button
          type="submit"
          className={styles.primaryButton}
          disabled={busy || selectedFile === null}
          aria-busy={busy}
          data-testid="evidence-upload-submit"
        >
          {busy ? t("evidence.attachment.uploading") : t("evidence.attachment.upload")}
        </button>
      </form>
    </section>
  );
}

export function MissingAttachmentForm({
  evidenceId,
  onDeclare,
}: {
  evidenceId: string;
  onDeclare: (request: AttachmentMissingRequest) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [filename, setFilename] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{
    filename?: "required" | "tooLong" | "unsafe";
    note?: "tooLong";
  }>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) {
      return;
    }
    const validation = validateMissingAttachmentForm(filename, note);
    if (!validation.ok) {
      setErrors(validation.errors);
      setConfirming(false);
      return;
    }
    setErrors({});
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    try {
      const saved = await onDeclare(validation.request);
      if (saved) {
        setFilename("");
        setNote("");
        setConfirming(false);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.card} data-testid="evidence-missing-form">
      <h3 className={styles.subTitle}>{t("evidence.attachment.missingTitle")}</h3>
      <p className={styles.mutedNote}>{t("evidence.attachment.missingHelp")}</p>
      <form
        className={styles.form}
        onSubmit={(event) => void handleSubmit(event)}
        data-evidence-id={evidenceId}
      >
        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor={`${id}-missing-filename`}>
            {t("evidence.attachment.missingFilename")}
          </label>
          <input
            id={`${id}-missing-filename`}
            className={styles.control}
            value={filename}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setFilename(event.target.value);
              setConfirming(false);
            }}
            aria-invalid={errors.filename !== undefined}
            data-testid="evidence-missing-filename"
          />
          {errors.filename !== undefined && (
            <p className={styles.errorText} data-testid="evidence-missing-error-filename">
              {errors.filename === "required"
                ? t("evidence.attachment.missingFilenameRequired")
                : errors.filename === "tooLong"
                  ? t("evidence.attachment.filenameTooLong")
                  : t("evidence.attachment.badFilename")}
            </p>
          )}
        </div>
        <div className={styles.field}>
          <label className={styles.fieldLabel} htmlFor={`${id}-missing-note`}>
            {t("evidence.attachment.missingNote")}
          </label>
          <input
            id={`${id}-missing-note`}
            className={styles.control}
            value={note}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              setNote(event.target.value);
              setConfirming(false);
            }}
            placeholder={t("evidence.attachment.missingNotePlaceholder")}
            aria-invalid={errors.note !== undefined}
            data-testid="evidence-missing-note"
          />
          {errors.note !== undefined && (
            <p className={styles.errorText} data-testid="evidence-missing-error-note">
              {t("evidence.attachment.missingNoteTooLong")}
            </p>
          )}
        </div>
        {confirming && (
          <div className={styles.confirmBox} data-testid="evidence-missing-confirm">
            <p>{t("evidence.attachment.missingConfirm")}</p>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => setConfirming(false)}
              disabled={busy}
              data-testid="evidence-missing-cancel"
            >
              {t("evidence.attachment.cancel")}
            </button>
          </div>
        )}
        <button
          type="submit"
          className={styles.primaryButton}
          disabled={busy}
          aria-busy={busy}
          data-testid="evidence-missing-submit"
        >
          {busy
            ? t("evidence.attachment.declaring")
            : confirming
              ? t("evidence.attachment.confirmMissing")
              : t("evidence.attachment.declareMissing")}
        </button>
      </form>
    </section>
  );
}

export default function EvidenceLogPage() {
  const { t } = useTranslation();
  const jsOffsetMinutes = new Date().getTimezoneOffset();
  const offsetLabel = `UTC${jsOffsetToUtcOffsetString(jsOffsetMinutes)}`;
  const pondListId = useId();

  const [pondId, setPondId] = useState("");
  const [fromLocal, setFromLocal] = useState("");
  const [toLocal, setToLocal] = useState("");
  const [filterError, setFilterError] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<TimelineState>({ phase: "empty" });
  const [activeFilters, setActiveFilters] = useState<EvidenceQueryFilters | undefined>(undefined);
  const [detail, setDetail] = useState<DetailState>({ phase: "none" });
  const [feedback, setFeedback] = useState<EvidenceFeedback>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [downloadingAttachmentId, setDownloadingAttachmentId] = useState<string | null>(null);
  const [exporting, setExporting] = useState<"json" | "html" | null>(null);

  const listRequestRef = useRef(0);
  const detailRequestRef = useRef(0);
  const listAbortRef = useRef<AbortController | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      listAbortRef.current?.abort();
      detailAbortRef.current?.abort();
    };
  }, []);

  const trimmedPond = pondId.trim();
  const activePondLabel = trimmedPond.length > 0 ? trimmedPond : t("evidence.noPondSelected");

  const handlePondChange = (value: string) => {
    listAbortRef.current?.abort();
    listRequestRef.current += 1;
    detailAbortRef.current?.abort();
    detailRequestRef.current += 1;
    setPondId(value);
    setTimeline({ phase: "empty" });
    setActiveFilters(undefined);
    setDetail({ phase: "none" });
    setOpeningId(null);
    setFeedback(null);
    setFilterError(null);
  };

  const handleLoad = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (timeline.phase === "loading") {
      return;
    }
    if (trimmedPond.length === 0) {
      setTimeline({
        phase: "error",
        failure: { kind: "validation", detail: t("evidence.create.pondRequired"), status: null },
      });
      return;
    }
    if (!isValidPondId(trimmedPond)) {
      setTimeline({
        phase: "error",
        failure: { kind: "validation", detail: t("evidence.create.pondInvalid"), status: null },
      });
      return;
    }
    const filtersResult = buildEvidenceQueryFilters(fromLocal, toLocal, jsOffsetMinutes);
    if (!filtersResult.ok) {
      setFilterError(
        filtersResult.reason === "range"
          ? t("evidence.filters.range")
          : t("evidence.filters.invalid"),
      );
      return;
    }
    setFilterError(null);
    setActiveFilters(filtersResult.filters);

    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    const requestId = ++listRequestRef.current;
    setTimeline({ phase: "loading" });
    try {
      const data = await fetchEvidenceRecords(trimmedPond, filtersResult.filters, controller.signal);
      if (requestId !== listRequestRef.current || controller.signal.aborted) {
        return;
      }
      setTimeline({ phase: "loaded", data });
      setFeedback({
        tone: "success",
        message: t("evidence.feedback.loaded", { count: data.count, pond: data.pond_id }),
      });
    } catch (error: unknown) {
      if (controller.signal.aborted || requestId !== listRequestRef.current) {
        return;
      }
      const failure = classifyEvidenceError(error);
      setTimeline({ phase: "error", failure });
      setFeedback({
        tone: "error",
        message: `${t("evidence.feedback.loadFailed")} ${evidenceFailureMessage(failure, t)}`,
      });
    }
  };

  const handleOpenRecord = async (evidenceId: string) => {
    if (detail.phase === "loading" && detail.evidenceId === evidenceId) {
      return;
    }
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    const requestId = ++detailRequestRef.current;
    setOpeningId(evidenceId);
    setDetail({ phase: "loading", evidenceId });
    try {
      const record = await fetchEvidenceRecord(evidenceId, controller.signal);
      if (requestId !== detailRequestRef.current || controller.signal.aborted) {
        return;
      }
      setDetail({ phase: "loaded", record });
    } catch (error: unknown) {
      if (controller.signal.aborted || requestId !== detailRequestRef.current) {
        return;
      }
      const failure = classifyEvidenceError(error);
      setDetail({ phase: "error", evidenceId, failure });
      setFeedback({
        tone: "error",
        message: `${t("evidence.detail.openError")} ${evidenceFailureMessage(failure, t)}`,
      });
    } finally {
      if (requestId === detailRequestRef.current) {
        setOpeningId(null);
      }
    }
  };

  const handleCloseDetail = () => {
    detailAbortRef.current?.abort();
    detailRequestRef.current += 1;
    setDetail({ phase: "none" });
    setOpeningId(null);
  };

  const handleSaveRecord = async (request: EvidenceRecordCreateRequest): Promise<boolean> => {
    try {
      const created = await createEvidenceRecord(request);
      setFeedback({
        tone: "success",
        message: t("evidence.feedback.created", { pond: created.pond_id }),
      });
      setDetail({ phase: "loaded", record: created });
      if (timeline.phase === "loaded" && timeline.data.pond_id === created.pond_id) {
        try {
          const refreshed = await fetchEvidenceRecords(created.pond_id, activeFilters);
          setTimeline({ phase: "loaded", data: refreshed });
        } catch {
          // The new record is confirmed by the server; keep the current list
          // unchanged instead of hiding the successful creation.
        }
      }
      return true;
    } catch (error: unknown) {
      const failure = classifyEvidenceError(error);
      setFeedback({
        tone: "error",
        message: `${t("evidence.feedback.createFailed")} ${evidenceFailureMessage(failure, t)}`,
      });
      return false;
    }
  };

  const handleAmend = async (
    evidenceId: string,
    request: AmendmentCreateRequest,
  ): Promise<boolean> => {
    try {
      const amendment: Amendment = await addEvidenceAmendment(evidenceId, request);
      setDetail((previous) => {
        if (previous.phase !== "loaded" || previous.record.evidence_id !== evidenceId) {
          return previous;
        }
        return {
          phase: "loaded",
          record: {
            ...previous.record,
            amendment_count: previous.record.amendment_count + 1,
            amendments: [...previous.record.amendments, amendment].sort(
              (left, right) => left.amendment_seq - right.amendment_seq,
            ),
          },
        };
      });
      setTimeline((previous) => {
        if (previous.phase !== "loaded") {
          return previous;
        }
        return {
          ...previous,
          data: {
            ...previous.data,
            records: previous.data.records.map((record) =>
              record.evidence_id === evidenceId
                ? { ...record, amendment_count: record.amendment_count + 1 }
                : record,
            ),
          },
        };
      });
      setFeedback({
        tone: "success",
        message: t("evidence.feedback.amended", { seq: amendment.amendment_seq }),
      });
      return true;
    } catch (error: unknown) {
      const failure = classifyEvidenceError(error);
      setFeedback({
        tone: "error",
        message: `${t("evidence.feedback.amendFailed")} ${evidenceFailureMessage(failure, t)}`,
      });
      return false;
    }
  };

  const handleUpload = async (
    evidenceId: string,
    request: AttachmentUploadRequest,
  ): Promise<boolean> => {
    try {
      const attachment: Attachment = await uploadEvidenceAttachment(evidenceId, request);
      setDetail((previous) => {
        if (previous.phase !== "loaded" || previous.record.evidence_id !== evidenceId) {
          return previous;
        }
        return {
          phase: "loaded",
          record: {
            ...previous.record,
            attachment_count: previous.record.attachment_count + 1,
            attachments: [...previous.record.attachments, attachment],
          },
        };
      });
      setTimeline((previous) => {
        if (previous.phase !== "loaded") {
          return previous;
        }
        return {
          ...previous,
          data: {
            ...previous.data,
            records: previous.data.records.map((record) =>
              record.evidence_id === evidenceId
                ? { ...record, attachment_count: record.attachment_count + 1 }
                : record,
            ),
          },
        };
      });
      setFeedback({
        tone: "success",
        message: t("evidence.feedback.uploaded", { filename: attachment.original_filename }),
      });
      return true;
    } catch (error: unknown) {
      const failure = classifyEvidenceError(error);
      setFeedback({
        tone: "error",
        message: `${t("evidence.feedback.uploadFailed")} ${evidenceFailureMessage(failure, t)}`,
      });
      return false;
    }
  };

  const handleDeclareMissing = async (
    evidenceId: string,
    request: AttachmentMissingRequest,
  ): Promise<boolean> => {
    try {
      const attachment: Attachment = await declareMissingEvidenceAttachment(evidenceId, request);
      setDetail((previous) => {
        if (previous.phase !== "loaded" || previous.record.evidence_id !== evidenceId) {
          return previous;
        }
        return {
          phase: "loaded",
          record: {
            ...previous.record,
            attachment_count: previous.record.attachment_count + 1,
            attachments: [...previous.record.attachments, attachment],
          },
        };
      });
      setTimeline((previous) => {
        if (previous.phase !== "loaded") {
          return previous;
        }
        return {
          ...previous,
          data: {
            ...previous.data,
            records: previous.data.records.map((record) =>
              record.evidence_id === evidenceId
                ? { ...record, attachment_count: record.attachment_count + 1 }
                : record,
            ),
          },
        };
      });
      setFeedback({
        tone: "success",
        message: t("evidence.feedback.missingDeclared", {
          filename: attachment.original_filename,
        }),
      });
      return true;
    } catch (error: unknown) {
      const failure = classifyEvidenceError(error);
      setFeedback({
        tone: "error",
        message: `${t("evidence.feedback.missingFailed")} ${evidenceFailureMessage(failure, t)}`,
      });
      return false;
    }
  };

  const handleDownloadAttachment = async (record: EvidenceRecordDetail, attachment: Attachment) => {
    if (downloadingAttachmentId !== null) {
      return;
    }
    setDownloadingAttachmentId(attachment.attachment_id);
    try {
      const file = await downloadEvidenceAttachment(record.evidence_id, attachment.attachment_id);
      saveDownloadedFile(file);
      setFeedback({
        tone: "success",
        message: t("evidence.feedback.downloaded", { filename: file.filename }),
      });
    } catch (error: unknown) {
      const failure = classifyEvidenceError(error);
      if (failure.kind === "not-found" && failure.detail === "Attachment is not available.") {
        setDetail((previous) => {
          if (previous.phase !== "loaded" || previous.record.evidence_id !== record.evidence_id) {
            return previous;
          }
          return {
            phase: "loaded",
            record: {
              ...previous.record,
              attachments: previous.record.attachments.map((item) =>
                item.attachment_id === attachment.attachment_id
                  ? {
                      ...item,
                      file_available: false,
                      integrity:
                        item.integrity === "declared_missing" ? "declared_missing" : "file_missing",
                    }
                  : item,
              ),
            },
          };
        });
        setFeedback({ tone: "error", message: t("evidence.attachment.downloadUnavailable") });
      } else if (failure.kind === "not-found") {
        setFeedback({
          tone: "error",
          message: `${t("evidence.feedback.downloadFailed")} ${t("evidence.error.notFound")}`,
        });
      } else if (failure.kind === "integrity") {
        setDetail((previous) => {
          if (previous.phase !== "loaded" || previous.record.evidence_id !== record.evidence_id) {
            return previous;
          }
          return {
            phase: "loaded",
            record: {
              ...previous.record,
              attachments: previous.record.attachments.map((item) =>
                item.attachment_id === attachment.attachment_id
                  ? { ...item, integrity: "hash_mismatch" }
                  : item,
              ),
            },
          };
        });
        setFeedback({ tone: "error", message: t("evidence.attachment.downloadIntegrity") });
      } else {
        setFeedback({
          tone: "error",
          message: `${t("evidence.feedback.downloadFailed")} ${evidenceFailureMessage(failure, t)}`,
        });
      }
    } finally {
      setDownloadingAttachmentId(null);
    }
  };

  const handleExport = async (format: "json" | "html") => {
    if (exporting !== null) {
      return;
    }
    if (trimmedPond.length === 0) {
      setFeedback({ tone: "error", message: t("evidence.export.requiresPond") });
      return;
    }
    if (!isValidPondId(trimmedPond)) {
      setFeedback({ tone: "error", message: t("evidence.create.pondInvalid") });
      return;
    }
    const filtersResult = buildEvidenceQueryFilters(fromLocal, toLocal, jsOffsetMinutes);
    if (!filtersResult.ok) {
      setFilterError(
        filtersResult.reason === "range"
          ? t("evidence.filters.range")
          : t("evidence.filters.invalid"),
      );
      return;
    }
    setFilterError(null);
    setExporting(format);
    try {
      const file =
        format === "json"
          ? await exportEvidenceJson(trimmedPond, filtersResult.filters)
          : await exportEvidenceHtml(trimmedPond, filtersResult.filters);
      saveDownloadedFile(file);
      setFeedback({
        tone: "success",
        message: t("evidence.export.success", { filename: file.filename }),
      });
    } catch (error: unknown) {
      const failure = classifyEvidenceError(error);
      setFeedback({
        tone: "error",
        message: `${t("evidence.export.error")} ${evidenceFailureMessage(failure, t)}`,
      });
    } finally {
      setExporting(null);
    }
  };

  const detailRecord = detail.phase === "loaded" ? detail.record : null;

  return (
    <PageScaffold
      testId="page-evidence"
      eyebrow={t("evidence.kicker")}
      title={t("page.evidence.title")}
      description={t("page.evidence.description")}
    >
      <section className={styles.noticeCard} data-testid="evidence-disclaimer-block">
        <p className={styles.disclaimerText}>
          <strong>{t("evidence.disclaimerLabel")}:</strong> {EVIDENCE_DISCLAIMER}
        </p>
        <p className={styles.mutedNote}>{t("evidence.safetyNote")}</p>
      </section>

      <section className={styles.card} data-testid="evidence-controls">
        <div className={styles.sectionHeader}>
          <div>
            <h2 className={styles.sectionTitle}>{t("evidence.timeline.title")}</h2>
            <p className={styles.activePondLine} data-testid="evidence-active-pond">
              {t("evidence.activePond")}: <strong>{activePondLabel}</strong>
            </p>
          </div>
        </div>
        <form className={styles.controlsForm} onSubmit={(event) => void handleLoad(event)}>
          <div className={`${styles.field} ${styles.pondField}`}>
            <label className={styles.fieldLabel} htmlFor={`${pondListId}-pond`}>
              {t("evidence.pondIdLabel")}
            </label>
            <input
              id={`${pondListId}-pond`}
              className={styles.control}
              list={`${pondListId}-ponds`}
              value={pondId}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                handlePondChange(event.target.value)
              }
              placeholder={t("evidence.pondIdPlaceholder")}
              autoComplete="off"
              data-testid="evidence-pond-input"
            />
            <datalist id={`${pondListId}-ponds`}>
              {EVIDENCE_POND_SUGGESTIONS.map((pond) => (
                <option key={pond.id} value={pond.id}>
                  {pond.label}
                </option>
              ))}
            </datalist>
            <p className={styles.helpText}>{t("evidence.pondIdHelp")}</p>
          </div>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor={`${pondListId}-from`}>
              {t("evidence.fromLabel")}
            </label>
            <input
              id={`${pondListId}-from`}
              className={styles.control}
              type="datetime-local"
              step={1}
              value={fromLocal}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                setFromLocal(event.target.value)
              }
              data-testid="evidence-from-input"
            />
          </div>
          <div className={styles.field}>
            <label className={styles.fieldLabel} htmlFor={`${pondListId}-to`}>
              {t("evidence.toLabel")}
            </label>
            <input
              id={`${pondListId}-to`}
              className={styles.control}
              type="datetime-local"
              step={1}
              value={toLocal}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setToLocal(event.target.value)}
              data-testid="evidence-to-input"
            />
          </div>
          <div className={`${styles.field} ${styles.loadField}`}>
            <button
              type="submit"
              className={styles.primaryButton}
              disabled={timeline.phase === "loading"}
              aria-busy={timeline.phase === "loading"}
              data-testid="evidence-load-button"
            >
              {timeline.phase === "loading"
                ? t("evidence.loadingButton")
                : t("evidence.load")}
            </button>
          </div>
        </form>
        <p className={styles.helpText}>
          {t("evidence.timezoneNote", { offset: offsetLabel })}
        </p>
        {filterError !== null && (
          <p className={styles.errorText} role="alert" data-testid="evidence-filter-error">
            {filterError}
          </p>
        )}
      </section>

      {feedback !== null && (
        <div
          className={
            feedback.tone === "error"
              ? `${styles.feedback} ${styles.feedbackError}`
              : `${styles.feedback} ${styles.feedbackSuccess}`
          }
          role={feedback.tone === "error" ? "alert" : "status"}
          aria-live="polite"
          data-testid="evidence-feedback"
          data-tone={feedback.tone}
        >
          {feedback.message}
        </div>
      )}

      <div className={styles.workspaceGrid}>
        <div className={styles.column}>
          <EvidenceTimeline
            state={timeline}
            activePond={activePondLabel}
            onOpenRecord={(evidenceId) => void handleOpenRecord(evidenceId)}
          />
          <CreateRecordForm
            pondId={trimmedPond}
            jsOffsetMinutes={jsOffsetMinutes}
            onSave={handleSaveRecord}
          />
          <section className={styles.card} data-testid="evidence-export">
            <h2 className={styles.sectionTitle}>{t("evidence.export.title")}</h2>
            <p className={styles.mutedNote}>{t("evidence.export.help")}</p>
            <p className={styles.disclaimerText}>{EVIDENCE_DISCLAIMER}</p>
            <div className={styles.buttonRow}>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => void handleExport("json")}
                disabled={exporting !== null}
                aria-busy={exporting === "json"}
                data-testid="evidence-export-json"
              >
                {exporting === "json"
                  ? t("evidence.export.exporting")
                  : t("evidence.export.json")}
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => void handleExport("html")}
                disabled={exporting !== null}
                aria-busy={exporting === "html"}
                data-testid="evidence-export-html"
              >
                {exporting === "html"
                  ? t("evidence.export.exporting")
                  : t("evidence.export.html")}
              </button>
            </div>
          </section>
        </div>

        <div className={styles.column}>
          {detail.phase === "none" && (
            <section className={styles.card} data-testid="evidence-detail-prompt">
              <h2 className={styles.sectionTitle}>{t("evidence.detail.title")}</h2>
              <p className={styles.mutedNote}>{t("evidence.detail.selectPrompt")}</p>
            </section>
          )}
          {detail.phase === "loading" && (
            <section className={styles.card} data-testid="evidence-detail-loading">
              <h2 className={styles.sectionTitle}>{t("evidence.detail.title")}</h2>
              <div className={styles.stateBox} role="status" aria-live="polite" aria-busy="true">
                <span className={styles.spinner} aria-hidden="true" />
                <p className={styles.stateBody}>{t("evidence.detail.openLoading")}</p>
              </div>
            </section>
          )}
          {detail.phase === "error" && (
            <section className={styles.card} data-testid="evidence-detail-error" role="alert">
              <div className={styles.sectionHeader}>
                <h2 className={styles.sectionTitle}>{t("evidence.detail.openError")}</h2>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={handleCloseDetail}
                  data-testid="evidence-detail-close"
                >
                  {t("evidence.detail.close")}
                </button>
              </div>
              <p className={styles.errorText}>{evidenceFailureMessage(detail.failure, t)}</p>
            </section>
          )}
          {detailRecord !== null && (
            <>
              <EvidenceRecordSummary
                record={detailRecord}
                onClose={handleCloseDetail}
                onDownloadAttachment={(attachment) =>
                  void handleDownloadAttachment(detailRecord, attachment)
                }
                downloadingAttachmentId={downloadingAttachmentId}
              />
              <AmendmentForm
                evidenceId={detailRecord.evidence_id}
                onAmend={(request) => handleAmend(detailRecord.evidence_id, request)}
              />
              <AttachmentUploadForm
                evidenceId={detailRecord.evidence_id}
                onUpload={(request) => handleUpload(detailRecord.evidence_id, request)}
                onError={(message) => setFeedback({ tone: "error", message })}
              />
              <MissingAttachmentForm
                evidenceId={detailRecord.evidence_id}
                onDeclare={(request) =>
                  handleDeclareMissing(detailRecord.evidence_id, request)
                }
              />
            </>
          )}
          {openingId !== null && detail.phase === "loading" && (
            <p className={styles.mutedNote} data-testid="evidence-opening-id">
              {openingId}
            </p>
          )}
        </div>
      </div>
    </PageScaffold>
  );
}
