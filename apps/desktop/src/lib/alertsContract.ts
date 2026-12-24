/**
 * Strict desktop-side parser for the A4.3 historical-preview response.
 *
 * This mirrors the exact backend response model in
 * `apps/api/app/schemas/alerts.py`. It deliberately accepts no extra fields,
 * no new alert states, and no live/confirmed interpretation.
 */

export const ALERT_STATES = [
  "NORMAL",
  "WARNING",
  "CRITICAL",
  "MISSING_DATA",
  "UNRELIABLE_DATA",
  "THRESHOLD_NOT_CONFIGURED",
] as const;

export type AlertState = (typeof ALERT_STATES)[number];

export const HISTORICAL_PREVIEW_DATA_MODE = "historical_replay" as const;
export const HISTORICAL_PREVIEW_THRESHOLDS_STATUS =
  "THRESHOLD_NOT_CONFIGURED" as const;
export const HISTORICAL_PREVIEW_WARNING =
  "Historical preview only. This summary describes verified replayed records from the past. It does not show the pond's current or live condition and is not real-time monitoring." as const;

export interface QCDataQualitySummary {
  qc_status_counts: Record<string, number>;
  no_flag_recorded_count: number;
  warning_count: number;
  fail_count: number;
  pass_count: number;
  missing_status_count: number;
  qc_caution_records: number;
  data_quality_notes: string[];
}

export interface HistoricalPreviewResponse {
  pond_id: string;
  parameter: string;
  data_mode: typeof HISTORICAL_PREVIEW_DATA_MODE;
  is_confirmed: false;
  total_records_analysed: number;
  state_counts: Record<AlertState, number>;
  overall_preview_state: AlertState;
  qc_data_quality: QCDataQualitySummary;
  thresholds_status: typeof HISTORICAL_PREVIEW_THRESHOLDS_STATUS;
  warning: typeof HISTORICAL_PREVIEW_WARNING;
}

const ALERT_STATE_SET: ReadonlySet<string> = new Set<string>(ALERT_STATES);

const TOP_LEVEL_KEYS: ReadonlySet<string> = new Set<string>([
  "pond_id",
  "parameter",
  "data_mode",
  "is_confirmed",
  "total_records_analysed",
  "state_counts",
  "overall_preview_state",
  "qc_data_quality",
  "thresholds_status",
  "warning",
]);

const QC_KEYS: ReadonlySet<string> = new Set<string>([
  "qc_status_counts",
  "no_flag_recorded_count",
  "warning_count",
  "fail_count",
  "pass_count",
  "missing_status_count",
  "qc_caution_records",
  "data_quality_notes",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(
  value: Record<string, unknown>,
  expected: ReadonlySet<string>,
): boolean {
  const keys = Object.keys(value);
  return keys.length === expected.size && keys.every((key) => expected.has(key));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isAlertState(value: unknown): value is AlertState {
  return typeof value === "string" && ALERT_STATE_SET.has(value);
}

function parseCountMap(value: unknown): Record<string, number> | null {
  if (!isRecord(value)) {
    return null;
  }

  const result: Record<string, number> = {};
  for (const [key, count] of Object.entries(value)) {
    if (!isNonEmptyString(key) || !isCount(count)) {
      return null;
    }
    result[key] = count;
  }
  return result;
}

function parseStateCounts(value: unknown): Record<AlertState, number> | null {
  if (!isRecord(value) || !hasExactKeys(value, ALERT_STATE_SET)) {
    return null;
  }

  const result = {} as Record<AlertState, number>;
  for (const state of ALERT_STATES) {
    const count = value[state];
    if (!isCount(count)) {
      return null;
    }
    result[state] = count;
  }
  return result;
}

function parseQcDataQuality(
  value: unknown,
): QCDataQualitySummary | null {
  if (!isRecord(value) || !hasExactKeys(value, QC_KEYS)) {
    return null;
  }

  const qcStatusCounts = parseCountMap(value.qc_status_counts);
  const dataQualityNotes = value.data_quality_notes;
  if (
    qcStatusCounts === null ||
    !Array.isArray(dataQualityNotes) ||
    !dataQualityNotes.every(isNonEmptyString)
  ) {
    return null;
  }

  const countFields = [
    value.no_flag_recorded_count,
    value.warning_count,
    value.fail_count,
    value.pass_count,
    value.missing_status_count,
    value.qc_caution_records,
  ];
  if (!countFields.every(isCount)) {
    return null;
  }

  return {
    qc_status_counts: qcStatusCounts,
    no_flag_recorded_count: value.no_flag_recorded_count as number,
    warning_count: value.warning_count as number,
    fail_count: value.fail_count as number,
    pass_count: value.pass_count as number,
    missing_status_count: value.missing_status_count as number,
    qc_caution_records: value.qc_caution_records as number,
    data_quality_notes: [...dataQualityNotes],
  };
}

/**
 * Return a validated historical-preview response, or null for any payload
 * that does not match the approved A4.3 summary-only contract.
 */
export function parseHistoricalPreviewResponse(
  value: unknown,
): HistoricalPreviewResponse | null {
  if (!isRecord(value) || !hasExactKeys(value, TOP_LEVEL_KEYS)) {
    return null;
  }

  if (
    !isNonEmptyString(value.pond_id) ||
    !isNonEmptyString(value.parameter) ||
    value.data_mode !== HISTORICAL_PREVIEW_DATA_MODE ||
    value.is_confirmed !== false ||
    !isCount(value.total_records_analysed)
  ) {
    return null;
  }

  const stateCounts = parseStateCounts(value.state_counts);
  if (stateCounts === null || !isAlertState(value.overall_preview_state)) {
    return null;
  }

  const qcDataQuality = parseQcDataQuality(value.qc_data_quality);
  if (qcDataQuality === null) {
    return null;
  }

  if (
    value.thresholds_status !== HISTORICAL_PREVIEW_THRESHOLDS_STATUS ||
    value.warning !== HISTORICAL_PREVIEW_WARNING
  ) {
    return null;
  }

  return {
    pond_id: value.pond_id,
    parameter: value.parameter,
    data_mode: HISTORICAL_PREVIEW_DATA_MODE,
    is_confirmed: false,
    total_records_analysed: value.total_records_analysed,
    state_counts: stateCounts,
    overall_preview_state: value.overall_preview_state,
    qc_data_quality: qcDataQuality,
    thresholds_status: HISTORICAL_PREVIEW_THRESHOLDS_STATUS,
    warning: HISTORICAL_PREVIEW_WARNING,
  };
}
