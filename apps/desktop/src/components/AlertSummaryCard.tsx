import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { fetchHistoricalPreview } from "../api/client";
import { localizeKnownMessage, type TranslationKey } from "../i18n/types";
import { useTranslation } from "../i18n/useTranslation";
import {
  ALERT_STATES,
  type AlertState,
  type HistoricalPreviewResponse,
} from "../lib/alertsContract";
import { HISTORICAL_PONDS } from "../lib/historicalPonds";
import styles from "./AlertSummaryCard.module.css";

// Exact canonical identifiers from apps/api/app/alerts/models.py PARAMETERS.
// Labels and units are copied from PARAMETER_LABELS / PARAMETER_UNITS there.
const PARAMETERS = [
  { value: "dissolved_oxygen_mg_l", label: "Dissolved oxygen (DO)", unit: "mg/L" },
  { value: "ph", label: "pH", unit: "pH units" },
  { value: "temperature_c", label: "Temperature", unit: "°C" },
] as const;

export type PreviewParameter = (typeof PARAMETERS)[number]["value"];

const PARAMETER_LABEL_KEYS: Record<PreviewParameter, TranslationKey> = {
  dissolved_oxygen_mg_l: "parameter.dissolvedOxygen",
  ph: "parameter.ph",
  temperature_c: "parameter.temperature",
};

type ViewState =
  | { phase: "empty" }
  | { phase: "loading" }
  | { phase: "request-error"; message: string }
  | { phase: "validation-error"; message: string }
  | { phase: "loaded"; data: HistoricalPreviewResponse };

export type PreviewFailureState = Extract<
  ViewState,
  { phase: "request-error" | "validation-error" }
>;

export interface PreviewSubmitCallbacks {
  onLoading: () => void;
  onLoaded: (data: HistoricalPreviewResponse) => void;
  onFailure: (status: PreviewFailureState) => void;
}

const VALIDATION_ERROR_MESSAGES: ReadonlySet<string> = new Set([
  "Local API returned invalid JSON.",
  "Local API returned an unexpected historical preview response.",
]);

function classifyError(error: unknown): PreviewFailureState {
  const message =
    error instanceof Error && error.message.length > 0
      ? error.message
      : "The historical summary could not be loaded.";

  return VALIDATION_ERROR_MESSAGES.has(message)
    ? { phase: "validation-error", message }
    : { phase: "request-error", message };
}

/**
 * Shared submit workflow used by the production form handler and its test.
 * The form's onSubmit remains the only UI trigger for a preview request.
 */
export async function submitHistoricalPreview(
  pondId: string,
  parameter: PreviewParameter,
  callbacks: PreviewSubmitCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  const trimmedPondId = pondId.trim();
  if (trimmedPondId.length === 0) {
    callbacks.onFailure({
      phase: "validation-error",
      message: "Enter a pond ID before loading a historical summary.",
    });
    return;
  }

  callbacks.onLoading();
  try {
    const data = await fetchHistoricalPreview(trimmedPondId, parameter, signal);
    callbacks.onLoaded(data);
  } catch (error: unknown) {
    callbacks.onFailure(classifyError(error));
  }
}

/** Presentational status states, exported for dependency-free static tests. */
export function PreviewStatus({ status }: { status: Exclude<ViewState, { phase: "loaded" }> }) {
  const { t } = useTranslation();
  if (status.phase === "loading") {
    return (
      <div
        className={`${styles.status} ${styles.statusLoading}`}
        data-testid="loading-state"
        role="status"
        aria-live="polite"
      >
        {t("alert.loading")}
      </div>
    );
  }

  if (status.phase === "empty") {
    return (
      <div className={`${styles.status} ${styles.statusEmpty}`} data-testid="empty-state">
        {t("alert.empty")}
      </div>
    );
  }

  const isValidation = status.phase === "validation-error";
  return (
    <div
      className={`${styles.status} ${isValidation ? styles.statusValidation : styles.statusError}`}
      data-testid={isValidation ? "validation-error" : "request-error"}
      role="alert"
    >
      <strong>
        {isValidation ? t("alert.responseRejected") : t("alert.requestFailed")}
      </strong>
      <p>{localizeKnownMessage(status.message, t)}</p>
      {isValidation && (
        <p className={styles.safeNote}>{t("alert.validationSafeNote")}</p>
      )}
    </div>
  );
}

/** Presentational results body, exported for dependency-free static tests. */
export function HistoricalPreviewResults({
  data,
}: {
  data: HistoricalPreviewResponse;
}) {
  const { t, formatCount } = useTranslation();
  const qc = data.qc_data_quality;

  return (
    <div className={styles.results} data-testid="historical-results">
      <p className={styles.meta} data-testid="total-records-analysed">
        {t("alert.totalRecords")}{" "}
        <strong className={styles.countValue}>
          {formatCount(data.total_records_analysed)}
        </strong>
      </p>
      <p className={styles.meta}>
        {t("alert.meta.pond")} {data.pond_id} · {t("alert.meta.parameter")}{" "}
        {data.parameter} · {t("alert.meta.dataMode")} {data.data_mode}
      </p>

      {data.total_records_analysed === 0 && (
        <p className={styles.statusEmpty} data-testid="zero-count-state">
          {t("alert.zeroCount")}
        </p>
      )}

      <div className={styles.threshold} data-testid="threshold-status">
        {t("alert.thresholdsLabel")} <strong>{data.thresholds_status}</strong>.{" "}
        {t("alert.thresholdDisclaimer")}
      </div>

      <p className={styles.warningText} data-testid="api-warning">
        {data.warning}
      </p>

      <h4 className={styles.sectionTitle}>{t("alert.section.stateCounts")}</h4>
      <ul className={styles.counts}>
        {ALERT_STATES.map((state: AlertState) => (
          <li key={state} className={styles.countItem} data-testid={`state-count-${state}`}>
            <span className={styles.countName}>{state}</span>
            <strong className={styles.countValue}>
              {formatCount(data.state_counts[state])}
            </strong>
          </li>
        ))}
      </ul>

      <h4 className={styles.sectionTitle}>{t("alert.section.qcSummary")}</h4>
      <dl className={styles.qcCounts}>
        {Object.entries(qc.qc_status_counts).map(([label, count]) => (
          <div key={label} className={styles.qcItem} data-testid={`qc-count-${label}`}>
            <dt>{label}</dt>
            <dd>{formatCount(count)}</dd>
          </div>
        ))}
      </dl>
      <ul className={styles.counts}>
        <li className={styles.countItem} data-testid="no-flag-count">
          <span className={styles.countName}>{t("alert.count.noFlag")}</span>
          <strong className={styles.countValue}>
            {formatCount(qc.no_flag_recorded_count)}
          </strong>
        </li>
        <li className={styles.countItem} data-testid="warning-count">
          <span className={styles.countName}>{t("alert.count.warning")}</span>
          <strong className={styles.countValue}>{formatCount(qc.warning_count)}</strong>
        </li>
        <li className={styles.countItem} data-testid="fail-count">
          <span className={styles.countName}>{t("alert.count.fail")}</span>
          <strong className={styles.countValue}>{formatCount(qc.fail_count)}</strong>
        </li>
        <li className={styles.countItem} data-testid="pass-count">
          <span className={styles.countName}>{t("alert.count.passOnly")}</span>
          <strong className={styles.countValue}>{formatCount(qc.pass_count)}</strong>
        </li>
        <li className={styles.countItem} data-testid="missing-status-count">
          <span className={styles.countName}>{t("alert.count.missing")}</span>
          <strong className={styles.countValue}>
            {formatCount(qc.missing_status_count)}
          </strong>
        </li>
        <li className={styles.countItem} data-testid="qc-caution-count">
          <span className={styles.countName}>{t("alert.count.caution")}</span>
          <strong className={styles.countValue}>
            {formatCount(qc.qc_caution_records)}
          </strong>
        </li>
      </ul>

      <h4 className={styles.sectionTitle}>{t("alert.section.qualityNotes")}</h4>
      {qc.data_quality_notes.length === 0 ? (
        <p className={styles.safeNote}>{t("alert.noQualityNotes")}</p>
      ) : (
        <ul className={styles.notes}>
          {qc.data_quality_notes.map((note, index) => (
            <li key={`${note}-${index}`} className={styles.note} data-testid={`note-${index}`}>
              {note}
            </li>
          ))}
        </ul>
      )}

      <p className={styles.safeNote}>{t("alert.safeNote")}</p>
    </div>
  );
}

export default function AlertSummaryCard() {
  const [pondId, setPondId] = useState("");
  const [parameter, setParameter] = useState<PreviewParameter>(PARAMETERS[0].value);
  const [status, setStatus] = useState<ViewState>({ phase: "empty" });
  const requestIdRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const headingId = useId();
  const { t } = useTranslation();

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
    };
  }, []);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const requestId = ++requestIdRef.current;

    void submitHistoricalPreview(
      pondId,
      parameter,
      {
        onLoading: () => {
          if (requestId === requestIdRef.current) {
            setStatus({ phase: "loading" });
          }
        },
        onLoaded: (data) => {
          if (requestId === requestIdRef.current) {
            setStatus({ phase: "loaded", data });
          }
        },
        onFailure: (nextStatus) => {
          if (requestId === requestIdRef.current && !controller.signal.aborted) {
            setStatus(nextStatus);
          }
        },
      },
      controller.signal,
    );
  };

  return (
    <section
      className={styles.card}
      aria-labelledby={headingId}
      data-testid="historical-summary-card"
    >
      <div className={styles.header}>
        <div>
          <p className={styles.kicker}>{t("alert.kicker")}</p>
          <h3 id={headingId} className={styles.title}>
            {t("alert.title")}
          </h3>
        </div>
      </div>

      <p className={styles.banner} data-testid="historical-nonlive-banner">
        {t("alert.banner")}
      </p>

      <form className={styles.controls} onSubmit={handleSubmit}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${headingId}-pond`}>
            {t("alert.pondIdLabel")}
          </label>
          <select
            id={`${headingId}-pond`}
            className={styles.select}
            data-testid="pond-id-input"
            value={pondId}
            onChange={(event) => setPondId(event.target.value)}
          >
            <option value="">{t("alert.selectPond")}</option>
            {HISTORICAL_PONDS.map((pond) => (
              <option key={pond.pondId} value={pond.pondId}>
                {pond.label}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${headingId}-parameter`}>
            {t("alert.parameterLabel")}
          </label>
          <select
            id={`${headingId}-parameter`}
            className={styles.select}
            data-testid="parameter-select"
            value={parameter}
            onChange={(event) => setParameter(event.target.value as PreviewParameter)}
          >
            {PARAMETERS.map((item) => (
              <option key={item.value} value={item.value}>
                {t(PARAMETER_LABEL_KEYS[item.value])} — {item.unit}
              </option>
            ))}
          </select>
        </div>

        <button
          className={styles.button}
          data-testid="load-summary-button"
          type="submit"
          disabled={status.phase === "loading"}
          aria-busy={status.phase === "loading"}
        >
          {status.phase === "loading" ? t("alert.loadingButton") : t("alert.load")}
        </button>
      </form>

      {status.phase === "loaded" ? (
        <HistoricalPreviewResults data={status.data} />
      ) : (
        <PreviewStatus status={status} />
      )}
    </section>
  );
}
