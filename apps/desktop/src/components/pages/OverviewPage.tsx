import { useEffect, useId, useMemo, useRef, useState } from "react";

import { ArrowUpRight, Clock, RefreshCw, TriangleAlert } from "lucide-react";

import {
  fetchDemoHistoryPonds,
  fetchHistoricalPreview,
  fetchWaterQualitySeries,
} from "../../api/client";
import { localizeKnownMessage, type TranslationKey } from "../../i18n/types";
import { useTranslation } from "../../i18n/useTranslation";
import { useLiveReadings, type LiveViewState } from "../../hooks/useLiveReadings";
import {
  ALERT_STATES,
  type AlertState,
  type HistoricalPreviewResponse,
} from "../../lib/alertsContract";
import { HISTORICAL_PONDS } from "../../lib/historicalPonds";
import type {
  DemoHistoryPond,
  LiveParameterState,
  LiveReadingsResponse,
} from "../../lib/liveMonitoring";
import {
  SERIES_PARAMETERS,
  type SeriesParameter,
  type SeriesRecord,
  type WaterQualitySeriesResponse,
} from "../../lib/waterQualitySeries";
import type { AppPageId } from "../shell/navigation";
import styles from "./OverviewPage.module.css";

const LIVE_PARAMETER_LABELS: Record<LiveParameterState["parameter"], TranslationKey> = {
  dissolved_oxygen_mg_l: "parameter.dissolvedOxygen",
  ph: "parameter.ph",
  temperature_c: "parameter.temperature",
};

const LIVE_QUALITY_LABELS: Record<LiveParameterState["quality"], TranslationKey> = {
  ok: "live.quality.ok",
  missing: "live.quality.missing",
  unreliable: "live.quality.unreliable",
  invalid: "live.quality.invalid",
};

const LIVE_FRESHNESS_LABELS: Record<LiveReadingsResponse["stream"]["data_freshness"], TranslationKey> = {
  fresh: "live.freshness.fresh",
  stale: "live.freshness.stale",
  no_data: "live.freshness.no_data",
};

const SERIES_LABELS: Record<SeriesParameter, TranslationKey> = {
  dissolved_oxygen_mg_l: "parameter.dissolvedOxygen",
  ph: "parameter.ph",
  temperature_c: "parameter.temperature",
};

const SERIES_FIELDS: Record<
  SeriesParameter,
  "dissolved_oxygen_mg_l" | "ph" | "temperature_c"
> = {
  dissolved_oxygen_mg_l: "dissolved_oxygen_mg_l",
  ph: "ph",
  temperature_c: "temperature_c",
};

const SERIES_QC_FIELDS: Record<
  SeriesParameter,
  "qc_do_status" | "qc_ph_status" | "qc_datetime_status"
> = {
  dissolved_oxygen_mg_l: "qc_do_status",
  ph: "qc_ph_status",
  temperature_c: "qc_datetime_status",
};

const SERIES_UNITS: Record<SeriesParameter, string> = {
  dissolved_oxygen_mg_l: "mg/L",
  ph: "pH units",
  temperature_c: "°C",
};

const ALERT_STATE_LABELS: Record<AlertState, TranslationKey> = {
  NORMAL: "overview.historical.state.normal",
  WARNING: "overview.historical.state.warning",
  CRITICAL: "overview.historical.state.critical",
  MISSING_DATA: "overview.historical.state.missingData",
  UNRELIABLE_DATA: "overview.historical.state.unreliableData",
  THRESHOLD_NOT_CONFIGURED: "overview.historical.state.notConfigured",
};

const STRICT_ISO_INSTANT_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Display confirmed UTC instants in IST; never parse unverified source strings. */
function formatUtcInstantAsIst(isoInstant: string): string {
  if (!STRICT_ISO_INSTANT_PATTERN.test(isoInstant)) {
    return isoInstant;
  }
  const date = new Date(isoInstant);
  if (Number.isNaN(date.getTime())) {
    return isoInstant;
  }
  try {
    return `${new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(date)} IST`;
  } catch {
    return isoInstant;
  }
}

function formatAxisNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

interface OverviewTrendPoint {
  index: number;
  x: number;
  y: number;
  value: number;
  qcStatus: string;
  timestamp: string;
}

const TREND_WIDTH = 640;
const TREND_LEFT = 46;
const TREND_RIGHT = 12;
const TREND_TOP = 16;
const TREND_PLOT_HEIGHT = 120;
const TREND_BOTTOM = TREND_TOP + TREND_PLOT_HEIGHT;
const TREND_INNER_WIDTH = TREND_WIDTH - TREND_LEFT - TREND_RIGHT;

function OverviewTrend({ records, parameter }: { records: SeriesRecord[]; parameter: SeriesParameter }) {
  const { t } = useTranslation();
  const field = SERIES_FIELDS[parameter];
  const qcField = SERIES_QC_FIELDS[parameter];
  const unit = SERIES_UNITS[parameter];
  const label = t(SERIES_LABELS[parameter]);

  const points = useMemo(() => {
    const numeric = records
      .map((record) => record[field])
      .filter((value): value is number => value !== null);
    if (numeric.length === 0) {
      return null;
    }
    const min = Math.min(...numeric);
    const max = Math.max(...numeric);
    const low = min === max ? min - (Math.abs(min) * 0.05 || 0.5) : min;
    const high = min === max ? max + (Math.abs(max) * 0.05 || 0.5) : max;
    const xFor = (index: number): number =>
      records.length <= 1
        ? TREND_LEFT + TREND_INNER_WIDTH / 2
        : TREND_LEFT + (index / (records.length - 1)) * TREND_INNER_WIDTH;
    const yFor = (value: number): number =>
      TREND_BOTTOM - ((value - low) / (high - low)) * TREND_PLOT_HEIGHT;

    const all: OverviewTrendPoint[] = [];
    records.forEach((record, index) => {
      const value = record[field];
      if (value === null) {
        return;
      }
      all.push({
        index,
        x: xFor(index),
        y: yFor(value),
        value,
        qcStatus: record[qcField],
        timestamp: record.timestamp,
      });
    });

    // Thin out routine markers only. Warning and fail points are always kept.
    const stride = Math.max(1, Math.ceil(all.length / 60));
    const shown = all.filter(
      (point) =>
        point.qcStatus === "WARNING" ||
        point.qcStatus === "FAIL" ||
        point.index % stride === 0 ||
        point.index === all.length - 1,
    );

    let path = "";
    let penDown = false;
    all.forEach((point) => {
      path += `${penDown ? "L" : "M"}${point.x.toFixed(1)},${point.y.toFixed(1)} `;
      penDown = true;
    });

    return { all, shown, path: path.trim(), low, high };
  }, [records, field, qcField]);

  if (points === null) {
    return <p className={styles.statusEmpty}>{t("wq.chart.empty", { parameter: label })}</p>;
  }

  return (
    <div className={styles.trendBlock} data-testid="overview-trend">
      <svg
        className={styles.trendSvg}
        viewBox={`0 0 ${TREND_WIDTH} ${TREND_BOTTOM + 8}`}
        role="img"
        aria-label={t("wq.chart.ariaLabel", { parameter: label })}
        data-chart-parameter={parameter}
      >
        <title>{`${label} (${unit})`}</title>
        <line x1={TREND_LEFT} y1={TREND_TOP} x2={TREND_LEFT} y2={TREND_BOTTOM} className={styles.trendAxis} />
        <line x1={TREND_LEFT} y1={TREND_BOTTOM} x2={TREND_WIDTH - TREND_RIGHT} y2={TREND_BOTTOM} className={styles.trendAxis} />
        <text x={4} y={TREND_TOP + 4} className={styles.trendAxisLabel}>
          {formatAxisNumber(points.high)}
        </text>
        <text x={4} y={TREND_BOTTOM} className={styles.trendAxisLabel}>
          {formatAxisNumber(points.low)}
        </text>
        <text x={TREND_LEFT + 6} y={TREND_TOP - 3} className={styles.trendUnitLabel}>
          {unit}
        </text>
        {points.path !== "" && <path d={points.path} className={styles.trendLine} />}
        {points.shown.map((point) => {
          const caution =
            point.qcStatus === "WARNING" || point.qcStatus === "FAIL";
          const tooltip = `${point.timestamp} · ${formatAxisNumber(point.value)} ${unit} · ${t(
            "wq.chart.qcStatus",
            { status: point.qcStatus },
          )}`;
          return caution ? (
            <path
              key={point.index}
              d={`M${point.x.toFixed(1)},${(point.y - 5).toFixed(1)} L${(
                point.x - 5
              ).toFixed(1)},${(point.y + 4).toFixed(1)} L${(point.x + 5).toFixed(
                1,
              )},${(point.y + 4).toFixed(1)} Z`}
              className={styles.trendWarningPoint}
              data-qc-status={point.qcStatus}
              data-keep-caution="true"
            >
              <title>{tooltip}</title>
            </path>
          ) : (
            <circle
              key={point.index}
              cx={point.x}
              cy={point.y}
              r={2.6}
              className={styles.trendPoint}
              data-qc-status={point.qcStatus}
            >
              <title>{tooltip}</title>
            </circle>
          );
        })}
      </svg>
      <div className={styles.axisRow}>
        <span>{records[0]?.timestamp ?? ""}</span>
        <span>{records[records.length - 1]?.timestamp ?? ""}</span>
      </div>
      <p className={styles.clockNote}>{t("overview.historical.clockNote")}</p>
    </div>
  );
}

export function SimulatedReadingsView({
  state,
  onRetry,
}: {
  state: LiveViewState;
  onRetry: () => void;
}) {
  const { t, formatMeasurement, formatCount } = useTranslation();
  const data = state.data;
  const freshness = data?.stream.data_freshness ?? null;
  const isStale = freshness === "stale";
  const observedAt = data?.latest?.observed_at ?? data?.stream.last_ingested_at ?? null;

  return (
    <section
      className={styles.section}
      aria-label={t("overview.live.title")}
      data-testid="overview-live-section"
      data-source="simulated"
    >
      <div className={styles.sectionHeader}>
        <div className={styles.sectionHeading}>
          <h2 className={styles.sectionTitle}>{t("overview.live.title")}</h2>
          <span className={`${styles.badge} ${styles.simulatedBadge}`} data-testid="overview-simulated-badge">
            {t("overview.live.badge")}
          </span>
        </div>
        {freshness !== null ? (
          <span
            className={`${styles.freshnessPill} ${
              isStale
                ? styles.freshnessStale
                : freshness === "no_data"
                  ? styles.freshnessNoData
                  : ""
            }`}
            data-testid="overview-live-freshness"
            data-freshness={freshness}
          >
            <Clock size={13} aria-hidden="true" />
            {t("overview.live.freshnessLabel")}: {t(LIVE_FRESHNESS_LABELS[freshness])}
          </span>
        ) : null}
      </div>

      {state.status === "error" ? (
        <div className={styles.errorBanner} role="alert" data-testid="overview-live-error">
          <span>{localizeKnownMessage(state.error, t)}</span>
          <button type="button" className={styles.retryButton} onClick={onRetry}>
            <RefreshCw size={13} aria-hidden="true" />
            {t("overview.live.retry")}
          </button>
        </div>
      ) : null}

      {state.status === "loading" && data === null ? (
        <p className={styles.statusEmpty} data-testid="overview-live-loading">
          {t("overview.live.loading")}
        </p>
      ) : null}

      {isStale ? (
        <div className={styles.staleBanner} role="note" data-testid="overview-live-stale">
          <TriangleAlert size={16} aria-hidden="true" />
          <div>
            <p className={styles.bannerTitle}>{t("overview.live.stale")}</p>
            <p className={styles.bannerDetail}>{t("overview.live.staleDetail")}</p>
          </div>
        </div>
      ) : null}

      {data !== null ? (
        <>
          <div className={styles.metaRow}>
            <span className={styles.metaItem}>
              <span className={styles.metaLabel}>{t("overview.historical.pondLabel")}</span>
              <span className={styles.metaValue}>{data.pond_id}</span>
            </span>
            {observedAt !== null ? (
              <span className={styles.metaItem}>
                <span className={styles.metaLabel}>{t("overview.live.observedAt")}</span>
                <span className={styles.metaValue} title={observedAt}>
                  {formatUtcInstantAsIst(observedAt)}
                </span>
              </span>
            ) : null}
            {data.stream.stored_reading_count > 0 ? (
              <span className={styles.metaItem}>
                <span className={styles.metaLabel}>{t("alert.totalRecords")}</span>
                <span className={styles.metaValue}>
                  {formatCount(data.stream.stored_reading_count)}
                </span>
              </span>
            ) : null}
          </div>

          {data.latest_by_parameter.length === 0 || freshness === "no_data" ? (
            <p className={styles.statusEmpty} data-testid="overview-live-no-data">
              {t("overview.live.noData")}
            </p>
          ) : (
            <div className={styles.metricGrid} data-testid="overview-live-metrics">
              {data.latest_by_parameter.map((item) => {
                const hasValue = item.quality === "ok" && item.value !== null;
                return (
                  <article
                    key={item.parameter}
                    className={styles.metricCard}
                    data-stale={isStale ? "true" : "false"}
                    data-testid={`overview-live-${item.parameter}`}
                  >
                    <p className={styles.metricLabel}>
                      {t(LIVE_PARAMETER_LABELS[item.parameter])}
                    </p>
                    {hasValue ? (
                      <p className={styles.metricValue}>
                        {item.value !== null ? formatMeasurement(item.value) : ""}{" "}
                        <span className={styles.metricUnit}>{item.unit}</span>
                      </p>
                    ) : (
                      <p className={styles.metricState}>
                        {t(LIVE_QUALITY_LABELS[item.quality])}
                      </p>
                    )}
                    <p className={styles.metricNote}>
                      {isStale
                        ? t("overview.live.notCurrent")
                        : t(LIVE_QUALITY_LABELS[item.quality])}
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}

function SimulatedReadingsSection({ onRetry }: { onRetry: () => void }) {
  const state = useLiveReadings();
  return <SimulatedReadingsView state={state} onRetry={onRetry} />;
}

export type HistoricalState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "demo-empty" }
  | {
      phase: "demo-unavailable";
      series: WaterQualitySeriesResponse;
    }
  | {
      phase: "loaded";
      series: WaterQualitySeriesResponse;
      preview: HistoricalPreviewResponse;
    };

export function HistoricalSummaryView({
  state,
  pondId,
  parameter,
  pondSelectId,
  trendSelectId,
  ponds = HISTORICAL_PONDS,
  isDemoMode = false,
  onPondChange,
  onParameterChange,
  onRetry,
  onOpenAnalytics,
}: {
  state: HistoricalState;
  pondId: string;
  parameter: SeriesParameter;
  pondSelectId: string;
  trendSelectId: string;
  ponds?: Array<{ pondId: string; label: string }>;
  isDemoMode?: boolean;
  onPondChange: (pondId: string) => void;
  onParameterChange: (parameter: SeriesParameter) => void;
  onRetry: () => void;
  onOpenAnalytics?: () => void;
}) {
  const { t, formatCount } = useTranslation();

  const dateRange = useMemo(() => {
    if (state.phase !== "loaded" && state.phase !== "demo-unavailable") {
      return null;
    }
    const records = state.series.records;
    if (records.length === 0) {
      return t("overview.historical.rangeUnavailable");
    }
    return `${records[0].timestamp} – ${records[records.length - 1].timestamp}`;
  }, [state, t]);

  return (
    <section
      className={`${styles.section} ${styles.historicalSection}`}
      aria-label={t("overview.historical.title")}
      data-testid="overview-historical-section"
      data-source="historical"
    >
      <div className={styles.sectionHeader}>
        <div className={styles.sectionHeading}>
          <h2 className={styles.sectionTitle}>{t("overview.historical.title")}</h2>
          <span
            className={`${styles.badge} ${isDemoMode ? styles.simulatedBadge : styles.historicalBadge}`}
            data-testid="overview-historical-badge"
          >
            {isDemoMode ? t("overview.live.badge") : t("overview.historical.badge")}
          </span>
        </div>
        {onOpenAnalytics !== undefined ? (
          <button type="button" className={styles.linkButton} onClick={onOpenAnalytics}>
            {t("overview.historical.openAnalytics")}
            <ArrowUpRight size={13} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <p className={styles.sectionSubtitle} data-testid="overview-historical-subtitle">
        {t("overview.historical.subtitle")}
      </p>

      <div className={styles.controls}>
        <div className={styles.field}>
          <label htmlFor={pondSelectId} className={styles.label}>
            {t("overview.historical.pondLabel")}
          </label>
          <select
            id={pondSelectId}
            className={styles.select}
            data-testid="overview-historical-pond"
            value={pondId}
            onChange={(event) => onPondChange(event.target.value)}
          >
            {ponds.map((pond) => (
              <option key={pond.pondId} value={pond.pondId}>
                {pond.label}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.contextStrip} data-testid="overview-historical-meta">
          <span className={styles.metaItem}>
            <span className={styles.metaLabel}>{t("overview.historical.pondLabel")}</span>
            <span className={styles.metaValue}>
              {state.phase === "loaded" ? state.series.pond_id : pondId}
            </span>
          </span>
          <span className={styles.metaItem}>
            <span className={styles.metaLabel}>{t("overview.historical.rangeLabel")}</span>
            <span className={styles.metaValue} data-testid="overview-historical-range">
              {dateRange ?? t("overview.historical.loading")}
            </span>
          </span>
        </div>
      </div>

      {state.phase === "loading" ? (
        <p className={styles.statusEmpty} data-testid="overview-historical-loading">
          {t("overview.historical.loading")}
        </p>
      ) : null}

      {state.phase === "error" ? (
        <div className={styles.errorBanner} role="alert" data-testid="overview-historical-error">
          <span>
            {t("overview.historical.error")} · {localizeKnownMessage(state.message, t)}
          </span>
          <button type="button" className={styles.retryButton} onClick={onRetry}>
            <RefreshCw size={13} aria-hidden="true" />
            {t("overview.historical.retry")}
          </button>
        </div>
      ) : null}

      {state.phase === "demo-empty" ? (
        <div className={styles.errorBanner} role="status" data-testid="overview-historical-demo-empty">
          <span>{t("overview.historical.demoNoData")}</span>
          <button type="button" className={styles.retryButton} onClick={onRetry}>
            <RefreshCw size={13} aria-hidden="true" />
            {t("overview.historical.retry")}
          </button>
        </div>
      ) : null}

      {state.phase === "loaded" || state.phase === "demo-unavailable" ? (
        <>
          <div className={styles.panels}>
            <div className={styles.panel} data-testid="overview-historical-trend">
              <div className={styles.panelHeader}>
                <h3 className={styles.panelTitle}>{t("overview.historical.trendTitle")}</h3>
                <div className={styles.field}>
                  <label htmlFor={trendSelectId} className={styles.label}>
                    {t("wq.chart.parameterLabel")}
                  </label>
                  <select
                    id={trendSelectId}
                    className={styles.select}
                    value={parameter}
                    onChange={(event) => onParameterChange(event.target.value as SeriesParameter)}
                  >
                    {SERIES_PARAMETERS.map((option) => (
                      <option key={option} value={option}>
                        {t(SERIES_LABELS[option])}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <OverviewTrend records={state.series.records} parameter={parameter} />
            </div>

            <div className={styles.panel} data-testid="overview-historical-alerts">
              <div className={styles.panelHeader}>
                <h3 className={styles.panelTitle}>{t("overview.historical.alertTitle")}</h3>
                <span className={styles.neutralPill} data-testid="overview-historical-threshold">
                  {t("overview.historical.thresholdLabel")}: {t("overview.historical.notConfigured")}
                </span>
              </div>

              {state.phase === "demo-unavailable" ? (
                <p
                  className={styles.thresholdNote}
                  data-testid="overview-historical-demo-unavailable"
                >
                  {t("overview.historical.demoUnavailable")}
                </p>
              ) : (
                <>
                  <div className={styles.thresholdBox}>
                    <p className={styles.thresholdNote}>{t("overview.historical.thresholdNote")}</p>
                    <p className={styles.thresholdNote}>
                      {t("alert.totalRecords")}{" "}
                      <strong>{formatCount(state.preview.total_records_analysed)}</strong>
                    </p>
                  </div>

                  <h4 className={styles.metricLabel}>{t("overview.historical.stateCountsTitle")}</h4>
                  <ul className={styles.counts}>
                    {ALERT_STATES.map((alertState) => (
                      <li
                        key={alertState}
                        className={styles.countItem}
                        data-testid={`overview-state-count-${alertState}`}
                      >
                        <span className={styles.countName}>
                          {t(ALERT_STATE_LABELS[alertState])}
                        </span>
                        <strong className={styles.countValue}>
                          {formatCount(state.preview.state_counts[alertState])}
                        </strong>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </div>

          <p className={styles.safeNote}>{t("overview.historical.safeNote")}</p>
        </>
      ) : null}
    </section>
  );
}

function HistoricalSection({
  onOpenAnalytics,
  isDemoMode,
}: {
  onOpenAnalytics?: () => void;
  isDemoMode?: boolean;
}) {
  const [pondId, setPondId] = useState<string>("");
  const [demoPonds, setDemoPonds] = useState<DemoHistoryPond[] | null>(null);
  const [parameter, setParameter] = useState<SeriesParameter>("dissolved_oxygen_mg_l");
  const [state, setState] = useState<HistoricalState>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);
  const requestIdRef = useRef(0);
  const pondSelectId = useId();
  const trendSelectId = useId();

  const pondOptions =
    isDemoMode && demoPonds && demoPonds.length > 0
      ? demoPonds.map((pond) => ({ pondId: pond.pond_id, label: pond.pond_id }))
      : HISTORICAL_PONDS;

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    const controller = new AbortController();

    // Wait for the backend health check to resolve before choosing a mode.
    // Otherwise the first render would issue normal-mode requests in demo mode.
    if (isDemoMode === undefined) {
      return () => controller.abort();
    }

    if (isDemoMode === true) {
      // In demo mode, discover the ponds that actually exist in the isolated
      // demo store before requesting any series. Archive ponds are never used.
      if (pondId === "") {
        fetchDemoHistoryPonds(controller.signal)
          .then((response) => {
            if (requestId !== requestIdRef.current || controller.signal.aborted) {
              return;
            }
            const ponds =
              response !== null && response.ponds.length > 0
                ? response.ponds
                : response !== null && response.configured_pond_id
                  ? [
                      {
                        pond_id: response.configured_pond_id,
                        record_count: 0,
                        first_observed_at: "",
                        last_observed_at: "",
                      },
                    ]
                  : [];
            setDemoPonds(ponds);
            if (ponds.length === 0) {
              setState({ phase: "demo-empty" });
              return;
            }
            setPondId(ponds[0].pond_id);
          })
          .catch(() => {
            if (requestId !== requestIdRef.current || controller.signal.aborted) {
              return;
            }
            setDemoPonds([]);
            setState({ phase: "demo-empty" });
          });

        return () => {
          controller.abort();
        };
      }

      // Demo pond selected: fetch only the demo-compatible series. The
      // primary-database historical alert preview is skipped.
      fetchWaterQualitySeries(pondId, controller.signal)
        .then((series) => {
          if (requestId === requestIdRef.current) {
            setState({ phase: "demo-unavailable", series });
          }
        })
        .catch((error: unknown) => {
          if (requestId !== requestIdRef.current || controller.signal.aborted) {
            return;
          }
          setState({
            phase: "error",
            message:
              error instanceof Error && error.message.length > 0
                ? error.message
                : "The local API could not be reached.",
          });
        });

      return () => {
        controller.abort();
      };
    }

    if (pondId === "") {
      setPondId(HISTORICAL_PONDS[0].pondId);
      return () => controller.abort();
    }

    Promise.all([
      fetchWaterQualitySeries(pondId, controller.signal),
      fetchHistoricalPreview(pondId, "dissolved_oxygen_mg_l", controller.signal),
    ])
      .then(([series, preview]) => {
        if (requestId === requestIdRef.current) {
          setState({ phase: "loaded", series, preview });
        }
      })
      .catch((error: unknown) => {
        if (requestId !== requestIdRef.current || controller.signal.aborted) {
          return;
        }
        setState({
          phase: "error",
          message:
            error instanceof Error && error.message.length > 0
              ? error.message
              : "The local API could not be reached.",
        });
      });

    return () => {
      controller.abort();
    };
  }, [pondId, attempt, isDemoMode]);

  return (
    <HistoricalSummaryView
      state={state}
      pondId={pondId}
      parameter={parameter}
      pondSelectId={pondSelectId}
      trendSelectId={trendSelectId}
      ponds={pondOptions}
      isDemoMode={isDemoMode}
      onPondChange={(nextPondId) => {
        setState({ phase: "loading" });
        setPondId(nextPondId);
      }}
      onParameterChange={setParameter}
      onRetry={() => {
        setState({ phase: "loading" });
        if (isDemoMode === true) {
          setDemoPonds(null);
          setPondId("");
        }
        setAttempt((value) => value + 1);
      }}
      onOpenAnalytics={onOpenAnalytics}
    />
  );
}

export default function OverviewPage({
  onNavigate,
  isDemoMode,
}: {
  onNavigate?: (page: AppPageId) => void;
  isDemoMode?: boolean;
}) {
  const { t } = useTranslation();
  const [liveRetryKey, setLiveRetryKey] = useState(0);

  return (
    <div className={styles.page} data-testid="page-overview">
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <h1 className={styles.title}>{t("page.overview.title")}</h1>
          <p className={styles.description}>{t("overview.description")}</p>
        </div>
      </div>

      <SimulatedReadingsSection key={liveRetryKey} onRetry={() => setLiveRetryKey((k) => k + 1)} />
      <HistoricalSection
        onOpenAnalytics={
          onNavigate !== undefined ? () => onNavigate("historical") : undefined
        }
        isDemoMode={isDemoMode}
      />
    </div>
  );
}
