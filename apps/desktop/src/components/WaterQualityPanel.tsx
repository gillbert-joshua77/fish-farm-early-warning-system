import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";

import { fetchDemoHistoryPonds, fetchWaterQualitySeries } from "../api/client";
import { localizeKnownMessage, type TranslationKey } from "../i18n/types";
import { useTranslation } from "../i18n/useTranslation";
import { HISTORICAL_PONDS } from "../lib/historicalPonds";
import type { DemoHistoryPond } from "../lib/liveMonitoring";
import {
  IDLE_REPLAY_STATE,
  REPLAY_STEP_MS,
  advanceReplay,
  buildReplayPlan,
  enterReplay,
  exitReplay,
  jumpToEnd,
  jumpToStart,
  pausePlayback,
  recordsThroughStep,
  seekReplay,
  startPlayback,
  stepReplayBackward,
  stepReplayForward,
  type ReplayState,
} from "../lib/replay";
import {
  SERIES_PARAMETERS,
  type LatestParameterValue,
  type SeriesParameter,
  type SeriesRecord,
  type WaterQualitySeriesResponse,
} from "../lib/waterQualitySeries";
import ReplayControls, { type ReplayHandlers } from "./ReplayControls";
import replayStyles from "./ReplayPanel.module.css";
import styles from "./WaterQualityPanel.module.css";

const PARAMETER_LABEL_KEYS: Record<SeriesParameter, TranslationKey> = {
  dissolved_oxygen_mg_l: "parameter.dissolvedOxygen",
  ph: "parameter.ph",
  temperature_c: "parameter.temperature",
};

const RECORD_FIELD: Record<
  SeriesParameter,
  "dissolved_oxygen_mg_l" | "ph" | "temperature_c"
> = {
  dissolved_oxygen_mg_l: "dissolved_oxygen_mg_l",
  ph: "ph",
  temperature_c: "temperature_c",
};

const RECORD_QC_FIELD: Record<
  SeriesParameter,
  "qc_do_status" | "qc_ph_status" | "qc_datetime_status"
> = {
  dissolved_oxygen_mg_l: "qc_do_status",
  ph: "qc_ph_status",
  temperature_c: "qc_datetime_status",
};

type ViewState =
  | { phase: "empty" }
  | { phase: "loading" }
  | { phase: "request-error"; message: string }
  | { phase: "validation-error"; message: string }
  | { phase: "loaded"; data: WaterQualitySeriesResponse };

export type SeriesFailureState = Extract<
  ViewState,
  { phase: "request-error" | "validation-error" }
>;

export interface SeriesSubmitCallbacks {
  onLoading: () => void;
  onLoaded: (data: WaterQualitySeriesResponse) => void;
  onFailure: (status: SeriesFailureState) => void;
}

const VALIDATION_ERROR_MESSAGES: ReadonlySet<string> = new Set([
  "Local API returned invalid JSON.",
  "Local API returned an unexpected historical water-quality response.",
]);

function classifyError(error: unknown): SeriesFailureState {
  const message =
    error instanceof Error && error.message.length > 0
      ? error.message
      : "The historical readings could not be loaded.";

  return VALIDATION_ERROR_MESSAGES.has(message)
    ? { phase: "validation-error", message }
    : { phase: "request-error", message };
}

/**
 * Shared submit workflow used by the production form handler and its test.
 * The form's onSubmit remains the only UI trigger for a series request.
 */
export async function submitWaterQualitySeries(
  pondId: string,
  callbacks: SeriesSubmitCallbacks,
  signal?: AbortSignal,
): Promise<void> {
  const trimmedPondId = pondId.trim();
  if (trimmedPondId.length === 0) {
    callbacks.onFailure({
      phase: "validation-error",
      message: "Enter a pond ID before loading historical readings.",
    });
    return;
  }

  callbacks.onLoading();
  try {
    const data = await fetchWaterQualitySeries(trimmedPondId, signal);
    callbacks.onLoaded(data);
  } catch (error: unknown) {
    callbacks.onFailure(classifyError(error));
  }
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function qcClass(status: string): string {
  switch (status) {
    case "PASS":
      return styles.qcPass;
    case "NO_FLAG_RECORDED":
      return styles.qcNoFlag;
    case "WARNING":
      return styles.qcWarning;
    case "FAIL":
      return styles.qcFail;
    default:
      return styles.qcUnknown;
  }
}

export function LatestCard({
  item,
  clock,
}: {
  item: LatestParameterValue;
  clock?: string;
}) {
  const { t, formatMeasurement } = useTranslation();
  const clockText = clock ?? t("wq.clock.istUnverified");
  return (
    <article
      className={styles.latestCard}
      data-testid={`latest-card-${item.parameter}`}
    >
      <p className={styles.cardKicker}>{item.label}</p>
      <p className={styles.cardUnit}>{t("wq.unitPrefix", { unit: item.unit })}</p>

      {item.status === "usable" && item.value !== null && (
        <p className={styles.latestValue}>
          <strong data-testid={`latest-value-${item.parameter}`}>
            {formatMeasurement(item.value)}
          </strong>{" "}
          <span className={styles.unit}>{item.unit}</span>
        </p>
      )}

      {item.status === "unusable" && (
        <p className={styles.noValue} data-testid={`latest-unusable-${item.parameter}`}>
          {t("wq.noUsable")}
        </p>
      )}

      {item.status === "tie" && (
        <div className={styles.tieBox} data-testid={`latest-tie-${item.parameter}`}>
          <p className={styles.noValue}>{t("wq.tie")}</p>
          <ul className={styles.tieList}>
            {item.tied_values.map((tied, index) => (
              <li key={`${tied.timestamp}-${index}`} data-testid={`tie-value-${index}`}>
                {tied.value === null ? t("wq.noValue") : formatMeasurement(tied.value)}{" "}
                {item.unit}
                {" · "}
                {t("wq.qcRaw", { status: tied.qc_status })}
              </li>
            ))}
          </ul>
        </div>
      )}

      {item.status === "no_reading" && (
        <p className={styles.noValue} data-testid={`latest-no-reading-${item.parameter}`}>
          {t("wq.noReading")}
        </p>
      )}

      <dl className={styles.cardMeta}>
        <div>
          <dt>{t("wq.finalQc")}</dt>
          <dd
            className={qcClass(item.qc_status ?? "MISSING")}
            data-testid={`latest-qc-${item.parameter}`}
          >
            {item.qc_status ?? "MISSING"}
          </dd>
        </div>
        <div>
          <dt>{t("wq.recordedAt", { clock: clockText })}</dt>
          <dd data-testid={`latest-timestamp-${item.parameter}`}>
            {item.timestamp ?? "—"}
          </dd>
        </div>
      </dl>

      {item.qc_reason !== null && (
        <p className={styles.reason} data-testid={`latest-reason-${item.parameter}`}>
          {item.qc_reason}
        </p>
      )}
    </article>
  );
}

interface ChartPoint {
  index: number;
  x: number;
  y: number;
  record: SeriesRecord;
  value: number;
  qcStatus: string;
  zero: boolean;
  laneRow?: number;
}

type QcShape = "circle" | "triangle" | "square";

const CHART_WIDTH = 720;
const CHART_HEIGHT = 240;
const CHART_HEIGHT_WITH_ZERO_LANE = 264;
const CHART_LEFT = 48;
const CHART_RIGHT = 16;
const CHART_TOP = 16;
const CHART_PLOT_HEIGHT = 188;
const CHART_PLOT_BOTTOM = CHART_TOP + CHART_PLOT_HEIGHT;
const CHART_ZERO_LANE_Y = 232;
const PH_AXIS_PADDING_RATIO = 0.08;
const ZERO_LANE_ROW_GAP = 1;
const ZERO_LANE_VERTICAL_GAP = 2;
const ZERO_LANE_BOTTOM_PADDING = 12;
const ZERO_LANE_MARKER_SIZE = 4;
const DENSE_ZERO_LANE_MARKER_SIZE = 2.5;

function qcShape(status: string): QcShape {
  if (status === "WARNING") {
    return "triangle";
  }
  if (status === "FAIL") {
    return "square";
  }
  return "circle";
}

function zeroMarkerWidth(size: number): number {
  return 2 * size + 4;
}

function zeroMarkerHeight(size: number): number {
  return 2 * size + 2;
}

/**
 * Assign zero-lane markers to vertical display rows when their exact x
 * positions collide. Plain interval partitioning keeps markers readable
 * without moving any marker horizontally or merging observations. Row
 * placement is display-only and has no water-quality meaning.
 */
function layoutZeroLane(points: ChartPoint[], markerSize: number) {
  const minSeparation = zeroMarkerWidth(markerSize) + ZERO_LANE_ROW_GAP;
  const rowPitch = zeroMarkerHeight(markerSize) + ZERO_LANE_VERTICAL_GAP;
  const rowLastX: number[] = [];
  const ordered = [...points].sort((a, b) => a.x - b.x || a.index - b.index);

  for (const point of ordered) {
    let row = rowLastX.findIndex((lastX) => point.x - lastX >= minSeparation);
    if (row === -1) {
      row = rowLastX.length;
      rowLastX.push(point.x);
    } else {
      rowLastX[row] = point.x;
    }
    point.laneRow = row;
  }

  for (const point of points) {
    point.y = CHART_ZERO_LANE_Y + (point.laneRow ?? 0) * rowPitch;
  }

  return { rows: rowLastX.length, rowPitch };
}

function buildChart(records: SeriesRecord[], parameter: SeriesParameter) {
  const field = RECORD_FIELD[parameter];
  const qcField = RECORD_QC_FIELD[parameter];
  const innerWidth = CHART_WIDTH - CHART_LEFT - CHART_RIGHT;
  const isPh = parameter === "ph";

  const values = records
    .map((record) => record[field])
    .filter((value): value is number => value !== null);

  if (values.length === 0) {
    return null;
  }

  // pH only: exact zero values are documented equipment artifacts. They stay
  // in the data and move to a separate off-scale lane. The numeric axis uses
  // non-zero pH values only. DO and temperature keep their original behaviour.
  const zeroValues = isPh ? values.filter((value) => value === 0) : [];
  const scaledValues = isPh ? values.filter((value) => value !== 0) : values;
  const hasZeroLane = zeroValues.length > 0;
  const fallbackAxis = scaledValues.length === 0;

  let min: number;
  let max: number;
  if (fallbackAxis) {
    min = 0;
    max = 1;
  } else {
    min = Math.min(...scaledValues);
    max = Math.max(...scaledValues);
    if (min === max) {
      const pad = Math.abs(min) * 0.05 || 0.5;
      min -= pad;
      max += pad;
    } else if (isPh) {
      const pad = (max - min) * PH_AXIS_PADDING_RATIO;
      min -= pad;
      max += pad;
    }
  }

  const xFor = (index: number): number =>
    records.length <= 1
      ? CHART_LEFT + innerWidth / 2
      : CHART_LEFT + (index / (records.length - 1)) * innerWidth;
  const yFor = (value: number): number =>
    CHART_PLOT_BOTTOM - ((value - min) / (max - min)) * CHART_PLOT_HEIGHT;

  const numericPoints: ChartPoint[] = [];
  const zeroPoints: ChartPoint[] = [];
  let path = "";
  let penDown = false;

  records.forEach((record, index) => {
    const value = record[field];
    const qcStatus = record[qcField];
    if (value === null) {
      penDown = false;
      return;
    }
    const x = xFor(index);
    if (isPh && value === 0) {
      // Break the line at a zero and draw the marker in the off-scale lane.
      penDown = false;
      zeroPoints.push({
        index,
        x,
        y: CHART_ZERO_LANE_Y,
        record,
        value,
        qcStatus,
        zero: true,
      });
      return;
    }
    const y = yFor(value);
    path += `${penDown ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)} `;
    penDown = true;
    numericPoints.push({ index, x, y, record, value, qcStatus, zero: false });
  });

  let zeroLaneRows = 0;
  let zeroLaneRowPitch = 0;
  let zeroLaneMarkerSize = ZERO_LANE_MARKER_SIZE;

  if (zeroPoints.length > 0) {
    const standard = layoutZeroLane(zeroPoints, ZERO_LANE_MARKER_SIZE);
    zeroLaneRows = standard.rows;
    zeroLaneRowPitch = standard.rowPitch;

    if (standard.rows > 1) {
      // Dense cluster: use compact warning triangles so the display-only
      // vertical stack stays as short as possible while still distinct.
      zeroLaneMarkerSize = DENSE_ZERO_LANE_MARKER_SIZE;
      const dense = layoutZeroLane(zeroPoints, DENSE_ZERO_LANE_MARKER_SIZE);
      zeroLaneRows = dense.rows;
      zeroLaneRowPitch = dense.rowPitch;
    }
  }

  const zeroLaneBottom =
    zeroPoints.length > 0
      ? CHART_ZERO_LANE_Y +
        (zeroLaneRows - 1) * zeroLaneRowPitch +
        zeroLaneMarkerSize +
        ZERO_LANE_BOTTOM_PADDING
      : 0;
  const chartHeight = hasZeroLane
    ? Math.max(CHART_HEIGHT_WITH_ZERO_LANE, Math.ceil(zeroLaneBottom))
    : CHART_HEIGHT;

  return {
    numericPoints,
    zeroPoints,
    path: path.trim(),
    min,
    max,
    axisStart: records[0]?.timestamp ?? "",
    axisEnd: records[records.length - 1]?.timestamp ?? "",
    hasZeroLane,
    fallbackAxis,
    zeroCount: zeroValues.length,
    zeroLaneRows,
    zeroLaneMarkerSize,
    denseZeroLane: zeroLaneRows > 1,
    chartHeight,
  };
}

function QcMarker({ point, size }: { point: ChartPoint; size: number }) {
  const { t } = useTranslation();
  const marker = qcShape(point.qcStatus);
  const className = `${styles.point} ${qcClass(point.qcStatus)}${
    point.zero ? ` ${styles.lanePoint}` : ""
  }`;
  const testId = `chart-point-${point.index}`;
  const titleText = `${point.record.timestamp} · ${formatNumber(point.value)} · ${t(
    "wq.chart.qcStatus",
    { status: point.qcStatus },
  )}${point.zero ? t("wq.chart.markerZeroSuffix") : ""}`;
  const title = <title>{titleText}</title>;
  const accessibilityProps = {
    role: "img",
    "aria-label": titleText,
    "data-timestamp": point.record.timestamp,
    "data-lane-row": point.laneRow,
  };

  if (marker === "triangle") {
    return (
      <path
        d={`M${point.x.toFixed(1)},${(point.y - size - 2).toFixed(1)} L${(
          point.x - size - 2
        ).toFixed(1)},${(point.y + size).toFixed(1)} L${(point.x + size + 2).toFixed(
          1,
        )},${(point.y + size).toFixed(1)} Z`}
        className={className}
        data-testid={testId}
        data-qc-status={point.qcStatus}
        data-marker="triangle"
        data-zero={point.zero ? "true" : "false"}
        {...accessibilityProps}
      >
        {title}
      </path>
    );
  }

  if (marker === "square") {
    return (
      <rect
        x={Number((point.x - size).toFixed(1))}
        y={Number((point.y - size).toFixed(1))}
        width={size * 2}
        height={size * 2}
        className={className}
        data-testid={testId}
        data-qc-status={point.qcStatus}
        data-marker="square"
        data-zero={point.zero ? "true" : "false"}
        {...accessibilityProps}
      >
        {title}
      </rect>
    );
  }

  return (
    <circle
      cx={Number(point.x.toFixed(1))}
      cy={Number(point.y.toFixed(1))}
      r={size}
      className={className}
      data-testid={testId}
      data-qc-status={point.qcStatus}
      data-marker="circle"
      data-zero={point.zero ? "true" : "false"}
      {...accessibilityProps}
    >
      {title}
    </circle>
  );
}

function LegendShape({ status }: { status: string }) {
  const marker = qcShape(status);
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      aria-hidden="true"
      data-marker={marker}
    >
      {marker === "triangle" ? (
        <path d="M6,1.5 L11,10.5 L1,10.5 Z" className={qcClass(status)} />
      ) : marker === "square" ? (
        <rect x="2.5" y="2.5" width="7" height="7" className={qcClass(status)} />
      ) : (
        <circle cx="6" cy="6" r="4" className={qcClass(status)} />
      )}
    </svg>
  );
}

export function TrendChart({
  records,
  parameter,
}: {
  records: SeriesRecord[];
  parameter: SeriesParameter;
}) {
  const { t, formatCount } = useTranslation();
  const chart = buildChart(records, parameter);
  const parameterLabel = t(PARAMETER_LABEL_KEYS[parameter]);

  if (chart === null) {
    return (
      <p className={styles.statusEmpty} data-testid="chart-empty">
        {t("wq.chart.empty", { parameter: parameterLabel })}
      </p>
    );
  }

  return (
    <div className={styles.chartBlock}>
      <svg
        className={styles.chart}
        viewBox={`0 0 ${CHART_WIDTH} ${chart.chartHeight}`}
        role="img"
        aria-label={t("wq.chart.ariaLabel", { parameter: parameterLabel })}
        data-testid="series-chart"
      >
        <line
          x1={CHART_LEFT}
          y1={CHART_TOP}
          x2={CHART_LEFT}
          y2={CHART_PLOT_BOTTOM}
          className={styles.axis}
        />
        <line
          x1={CHART_LEFT}
          y1={CHART_PLOT_BOTTOM}
          x2={CHART_WIDTH - CHART_RIGHT}
          y2={CHART_PLOT_BOTTOM}
          className={styles.axis}
        />
        <text x={4} y={CHART_TOP + 4} className={styles.axisLabel}>
          {formatNumber(chart.max)}
        </text>
        <text x={4} y={CHART_PLOT_BOTTOM} className={styles.axisLabel}>
          {formatNumber(chart.min)}
        </text>
        {chart.path !== "" && (
          <path d={chart.path} className={styles.trendLine} data-testid="chart-line" />
        )}
        {chart.numericPoints.map((point) => (
          <QcMarker key={`numeric-${point.index}`} point={point} size={3} />
        ))}
        {chart.hasZeroLane && (
          <g data-testid="zero-lane">
            <line
              x1={CHART_LEFT}
              y1={CHART_PLOT_BOTTOM + 10}
              x2={CHART_WIDTH - CHART_RIGHT}
              y2={CHART_PLOT_BOTTOM + 10}
              className={styles.zeroLaneLine}
            />
            <text
              x={4}
              y={CHART_ZERO_LANE_Y + 4}
              className={`${styles.axisLabel} ${styles.laneAxisLabel}`}
            >
              0
            </text>
            <text
              x={CHART_LEFT + 8}
              y={CHART_ZERO_LANE_Y - 12}
              className={styles.laneLabel}
            >
              {t("wq.chart.zeroLaneLabel")}
            </text>
            {chart.zeroPoints.map((point) => (
              <QcMarker
                key={`zero-${point.index}`}
                point={point}
                size={chart.zeroLaneMarkerSize}
              />
            ))}
          </g>
        )}
      </svg>
      <div className={styles.axisRow}>
        <span data-testid="chart-axis-start">{chart.axisStart}</span>
        <span data-testid="chart-axis-end">{chart.axisEnd}</span>
      </div>
      {chart.hasZeroLane && (
        <p className={styles.axisNote} data-testid="chart-axis-note">
          {t("wq.chart.axisNote", { records: formatCount(records.length) })}
        </p>
      )}
      {chart.hasZeroLane && (
        <p className={styles.zeroNote} data-testid="zero-lane-note">
          {chart.zeroCount === 1
            ? t("wq.chart.zeroNote.one", { count: formatCount(chart.zeroCount) })
            : t("wq.chart.zeroNote.other", { count: formatCount(chart.zeroCount) })}
        </p>
      )}
      {chart.hasZeroLane && chart.denseZeroLane && (
        <p className={styles.axisNote} data-testid="zero-lane-dense-note">
          {t("wq.chart.denseNote", {
            zeroCount: formatCount(chart.zeroCount),
            rows: formatCount(chart.zeroLaneRows),
          })}
        </p>
      )}
      {chart.hasZeroLane && chart.zeroPoints.length > 1 && (
        <details className={styles.zeroDetails} data-testid="zero-detail-list" open>
          <summary className={styles.zeroDetailsSummary}>
            {t("wq.chart.zeroDetailsSummary", {
              zeroCount: formatCount(chart.zeroCount),
            })}
          </summary>
          <p className={styles.zeroDetailsHint}>{t("wq.chart.zeroDetailsHint")}</p>
          <ol className={styles.zeroDetailList}>
            {chart.zeroPoints.map((point) => (
              <li
                key={`zero-detail-${point.index}`}
                className={styles.zeroDetailItem}
                data-testid={`zero-detail-${point.index}`}
                data-timestamp={point.record.timestamp}
                data-qc-status={point.qcStatus}
                data-lane-row={point.laneRow}
              >
                <span className={styles.zeroDetailTime}>{point.record.timestamp}</span>
                <span className={styles.zeroDetailValue}>
                  {t("wq.chart.zeroDetailValue", { value: formatNumber(point.value) })}
                </span>
                <span className={styles.zeroDetailQc}>
                  {t("wq.chart.zeroDetailQc", { status: point.qcStatus })}
                </span>
                <span className={styles.zeroDetailRaw}>
                  {t("wq.chart.rawFlags", {
                    flags:
                      point.record.qc_ph_raw.length > 0
                        ? point.record.qc_ph_raw
                        : t("wq.chart.rawFlagsNone"),
                  })}
                </span>
              </li>
            ))}
          </ol>
        </details>
      )}
      {chart.fallbackAxis && (
        <p className={styles.axisNote} data-testid="chart-fallback-axis-note">
          {t("wq.chart.fallbackNote")}
        </p>
      )}
      <ul className={styles.legend} aria-label={t("wq.chart.legendAria")}>
        {["PASS", "NO_FLAG_RECORDED", "WARNING", "FAIL", "MISSING"].map((status) => (
          <li key={status} className={styles.legendItem}>
            <LegendShape status={status} />
            {status}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function WaterQualityResults({ data }: { data: WaterQualitySeriesResponse }) {
  const [parameter, setParameter] =
    useState<SeriesParameter>("dissolved_oxygen_mg_l");
  const { t, formatCount } = useTranslation();
  const chartId = useId();

  // The isolated demo store records verified UTC instants. The pinned archive
  // has no timezone offset. Only the clock wording changes; data is unchanged.
  const isDemoHistory = data.timestamp_clock.timezone_status === "verified_utc";
  const clockText = isDemoHistory
    ? t("wq.clock.utcVerified")
    : t("wq.clock.istUnverified");

  // Replay is read-only. The timeline is built once per loaded series and is
  // never sorted, deduplicated or repaired.
  const plan = useMemo(() => buildReplayPlan(data.records), [data.records]);

  // Replay state is tied to the loaded series. A new series derives the idle
  // state at once, so replay always starts off and paused, without an effect.
  const [replayBinding, setReplayBinding] = useState<{
    series: WaterQualitySeriesResponse;
    state: ReplayState;
  }>({ series: data, state: IDLE_REPLAY_STATE });
  const replay: ReplayState =
    replayBinding.series === data ? replayBinding.state : IDLE_REPLAY_STATE;
  const updateReplay = (next: (current: ReplayState) => ReplayState) => {
    setReplayBinding((previous) => ({
      series: data,
      state: next(previous.series === data ? previous.state : IDLE_REPLAY_STATE),
    }));
  };

  // Deterministic cadence: one recorded timestamp step per tick, then stop.
  useEffect(() => {
    if (!replay.active || !replay.playing || !plan.ok) {
      return;
    }
    const timer = window.setTimeout(() => {
      updateReplay((current) => advanceReplay(current, plan));
    }, REPLAY_STEP_MS);
    return () => window.clearTimeout(timer);
    // updateReplay is a local closure over the current series and plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay, plan]);

  const replayActive = replay.active && plan.ok;
  const visibleRecords = replayActive
    ? recordsThroughStep(data.records, plan, replay.stepIndex)
    : data.records;
  const cursorStep = replayActive && plan.ok ? plan.steps[replay.stepIndex] : null;

  const handlers: ReplayHandlers = {
    onEnter: () => updateReplay(() => enterReplay(plan)),
    onExit: () => updateReplay(() => exitReplay()),
    onPlay: () => updateReplay((current) => startPlayback(current, plan)),
    onPause: () => updateReplay((current) => pausePlayback(current)),
    onPrevious: () => updateReplay((current) => stepReplayBackward(current, plan)),
    onNext: () => updateReplay((current) => stepReplayForward(current, plan)),
    onStart: () => updateReplay((current) => jumpToStart(current)),
    onEnd: () => updateReplay((current) => jumpToEnd(current, plan)),
    onSeek: (stepIndex) =>
      updateReplay((current) => seekReplay(current, plan, stepIndex)),
  };

  return (
    <div
      className={styles.results}
      data-testid="series-results"
      data-replay-active={replayActive ? "true" : "false"}
    >
      <p className={styles.banner} data-testid="series-nonlive-banner">
        {isDemoHistory ? t("wq.results.demoBanner") : t("wq.results.banner")}
      </p>

      <p className={styles.meta}>
        {t("wq.meta.pond")} <strong>{data.pond_id}</strong> · {t("wq.meta.dataMode")}{" "}
        <strong>{data.data_mode}</strong> · {t("wq.meta.records")}{" "}
        <strong data-testid="series-record-count">
          {formatCount(data.record_count)}
        </strong>{" "}
        · {isDemoHistory ? t("wq.meta.demoPonds") : t("wq.meta.verifiedPonds")}{" "}
        {formatCount(data.available_pond_count)}
      </p>

      <ReplayControls
        plan={plan}
        state={replay}
        totalRecords={data.records.length}
        handlers={handlers}
        clock={clockText}
      />

      {replayActive ? (
        <p className={replayStyles.latestHidden} data-testid="replay-latest-hidden">
          {t("wq.replay.latestHidden")}
        </p>
      ) : (
        <div className={styles.latestGrid} data-testid="latest-grid">
          {data.latest.map((item) => (
            <LatestCard key={item.parameter} item={item} clock={clockText} />
          ))}
        </div>
      )}

      <div className={styles.chartHeader}>
        <h4 className={styles.sectionTitle}>{t("wq.chart.title")}</h4>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${chartId}-parameter`}>
            {t("wq.chart.parameterLabel")}
          </label>
          <select
            id={`${chartId}-parameter`}
            className={styles.select}
            data-testid="series-chart-parameter"
            value={parameter}
            onChange={(event) => setParameter(event.target.value as SeriesParameter)}
          >
            {SERIES_PARAMETERS.map((item) => (
              <option key={item} value={item}>
                {t(PARAMETER_LABEL_KEYS[item])}
              </option>
            ))}
          </select>
        </div>
      </div>

      <TrendChart records={visibleRecords} parameter={parameter} />

      {replayActive && (
        <>
          <p className={replayStyles.chartNote} data-testid="replay-chart-note">
            {t("wq.replay.chartNote", {
              included: formatCount(visibleRecords.length),
              total: formatCount(data.records.length),
              timestamp: cursorStep?.timestamp ?? "",
            })}
          </p>
          <p className={replayStyles.chartNote} data-testid="replay-weather-unavailable">
            {t("wq.replay.weatherUnavailable")}
          </p>
        </>
      )}

      <div className={styles.sourceBox} data-testid="series-source">
        <p className={styles.sourceLine}>
          <strong>{t("wq.source.label")}</strong> {data.source.dataset} ·{" "}
          {t("wq.source.pinnedCommit")} {data.source.pinned_commit}
        </p>
        <p className={styles.sourceLine} data-testid="series-attribution">
          {data.source.attribution}
        </p>
        <p className={styles.sourceLine} data-testid="series-licence">
          {data.source.licence_note}
        </p>
        <p className={styles.sourceLine}>
          {t("wq.source.timestampDisclosure", {
            label: data.timestamp_clock.label,
            status: data.timestamp_clock.timezone_status,
          })}
        </p>
      </div>

      <p className={styles.safeNote}>{t("wq.safeNote")}</p>
    </div>
  );
}

export function SeriesStatus({
  status,
}: {
  status: Exclude<ViewState, { phase: "loaded" }>;
}) {
  const { t } = useTranslation();
  if (status.phase === "loading") {
    return (
      <div
        className={`${styles.status} ${styles.statusLoading}`}
        data-testid="loading-state"
        role="status"
        aria-live="polite"
      >
        {t("wq.loading")}
      </div>
    );
  }

  if (status.phase === "empty") {
    return (
      <div className={`${styles.status} ${styles.statusEmpty}`} data-testid="empty-state">
        {t("wq.empty")}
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
      <strong>{isValidation ? t("wq.responseRejected") : t("wq.requestFailed")}</strong>
      <p>{localizeKnownMessage(status.message, t)}</p>
    </div>
  );
}

export default function WaterQualityPanel() {
  const [pondId, setPondId] = useState("");
  const [status, setStatus] = useState<ViewState>({ phase: "empty" });
  // Ponds that already have stored readings in the isolated demo store. It
  // stays null outside explicit demo mode, so the archive list is unchanged.
  const [demoPonds, setDemoPonds] = useState<DemoHistoryPond[] | null>(null);
  const requestIdRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const headingId = useId();
  const { t, formatCount } = useTranslation();

  useEffect(() => {
    const controller = new AbortController();

    // The route exists only in explicit demo mode. Any other runtime keeps the
    // existing archive pond list and makes no extra request result visible.
    void fetchDemoHistoryPonds(controller.signal)
      .then((response) => {
        if (controller.signal.aborted || response === null) {
          return;
        }
        const ponds =
          response.ponds.length > 0
            ? response.ponds
            : [
                {
                  pond_id: response.configured_pond_id,
                  record_count: 0,
                  first_observed_at: "",
                  last_observed_at: "",
                },
              ];
        setDemoPonds(ponds);
        setPondId(ponds[0].pond_id);
      })
      .catch(() => {
        // Demo history is unavailable here. Keep the archive pond list.
      });

    return () => {
      controller.abort();
      controllerRef.current?.abort();
    };
  }, []);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const requestId = ++requestIdRef.current;

    void submitWaterQualitySeries(
      pondId,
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
      data-testid="historical-series-card"
    >
      <div className={styles.header}>
        <div>
          <p className={styles.kicker}>{t("wq.kicker")}</p>
          <h3 id={headingId} className={styles.title}>
            {t("wq.title")}
          </h3>
        </div>
        <span className={styles.badge}>{t("wq.badge")}</span>
      </div>

      <form className={styles.controls} onSubmit={handleSubmit}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor={`${headingId}-pond`}>
            {t("wq.pondIdLabel")}
          </label>
          <select
            id={`${headingId}-pond`}
            className={styles.select}
            data-testid="pond-id-input"
            value={pondId}
            onChange={(event) => setPondId(event.target.value)}
          >
            <option value="">{t("wq.selectPond")}</option>
            {demoPonds !== null
              ? demoPonds.map((pond) => (
                  <option key={pond.pond_id} value={pond.pond_id}>
                    {t("wq.demoPondOption", {
                      pond: pond.pond_id,
                      records: formatCount(pond.record_count),
                    })}
                  </option>
                ))
              : HISTORICAL_PONDS.map((pond) => (
                  <option key={pond.pondId} value={pond.pondId}>
                    {pond.label}
                  </option>
                ))}
          </select>
        </div>

        <button
          className={styles.button}
          data-testid="load-series-button"
          type="submit"
          disabled={status.phase === "loading"}
          aria-busy={status.phase === "loading"}
        >
          {status.phase === "loading" ? t("wq.loadingButton") : t("wq.load")}
        </button>
      </form>

      {status.phase === "loaded" ? (
        <WaterQualityResults data={status.data} />
      ) : (
        <SeriesStatus status={status} />
      )}
    </section>
  );
}
