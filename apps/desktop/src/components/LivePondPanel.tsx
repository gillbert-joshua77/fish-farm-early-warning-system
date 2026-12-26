import type { TranslationKey } from "../i18n/types";
import { useTranslation } from "../i18n/useTranslation";
import {
  LIVE_PARAMETERS,
  type LiveParameter,
  type LiveParameterState,
  type LiveQuality,
  type LiveReadingsResponse,
  type LiveStreamState,
} from "../lib/liveMonitoring";
import type { LiveViewState } from "../hooks/useLiveReadings";
import { Card, CardContent, CardHeader, EmptyState, ErrorState, LoadingState } from "./ui";
import styles from "./LivePondPanel.module.css";

const PARAMETER_LABEL_KEYS: Record<LiveParameter, TranslationKey> = {
  dissolved_oxygen_mg_l: "parameter.dissolvedOxygen",
  ph: "parameter.ph",
  temperature_c: "parameter.temperature",
};

const QUALITY_LABEL_KEYS: Record<LiveQuality, TranslationKey> = {
  ok: "live.quality.ok",
  missing: "live.quality.missing",
  unreliable: "live.quality.unreliable",
  invalid: "live.quality.invalid",
};

const STREAM_STATE_KEYS: Record<LiveStreamState, TranslationKey> = {
  not_configured: "live.stream.state.notConfigured",
  starting: "live.stream.state.starting",
  running: "live.stream.state.running",
  stopped: "live.stream.state.stopped",
  error: "live.stream.state.error",
};

function recordValue(
  record: LiveReadingsResponse["readings"][number],
  parameter: LiveParameter,
): { value: number | null; quality: LiveQuality } {
  if (parameter === "dissolved_oxygen_mg_l") {
    return { value: record.dissolved_oxygen_mg_l, quality: record.do_quality };
  }
  if (parameter === "ph") {
    return { value: record.ph, quality: record.ph_quality };
  }
  return { value: record.temperature_c, quality: record.temperature_quality };
}

function q(value: number | null, quality: LiveQuality, t: (key: TranslationKey) => string) {
  return quality === "ok" && value !== null
    ? String(value)
    : t(QUALITY_LABEL_KEYS[quality]);
}

function MetricCard({ item }: { item: LiveParameterState }) {
  const { t } = useTranslation();
  const testId =
    item.parameter === "dissolved_oxygen_mg_l"
      ? "live-metric-do"
      : item.parameter === "ph"
        ? "live-metric-ph"
        : "live-metric-temperature";

  return (
    <div
      className={styles.metric}
      data-testid={testId}
      data-quality={item.quality}
      data-parameter={item.parameter}
    >
      <p className={styles.metricLabel}>{t(PARAMETER_LABEL_KEYS[item.parameter])}</p>
      <p className={styles.metricValue}>
        {item.quality === "ok" && item.value !== null ? (
          <>
            <span className={styles.metricNumber}>{item.value}</span>{" "}
            <span className={styles.metricUnit}>{item.unit}</span>
          </>
        ) : (
          <span className={styles.metricState}>{t(QUALITY_LABEL_KEYS[item.quality])}</span>
        )}
      </p>
      <p className={styles.metricMeta}>
        {t("live.quality.label")}: {t(QUALITY_LABEL_KEYS[item.quality])}
      </p>
      {item.reason !== null ? <p className={styles.metricReason}>{item.reason}</p> : null}
    </div>
  );
}

function DataView({ data }: { data: LiveReadingsResponse }) {
  const { t } = useTranslation();
  const latest = data.latest;
  const stream = data.stream;

  return (
    <div className={styles.stack} data-testid="live-pond-panel">
      <p className={styles.banner} data-testid="live-simulated-banner" role="note">
        {t("live.simulatedBanner")}
      </p>

      <Card data-testid="live-stream-card">
        <CardHeader
          title={t("live.title")}
          kicker={t("live.kicker")}
          actions={
            <span className={styles.pondId} data-testid="live-pond-id">
              {data.pond_id}
            </span>
          }
        />
        <CardContent>
          <dl className={styles.metaGrid}>
            <div className={styles.metaItem}>
              <dt>{t("live.source.label")}</dt>
              <dd data-testid="live-source">{data.source.source}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("live.mode.label")}</dt>
              <dd data-testid="live-mode">{data.source.source_mode}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("live.stream.statusLabel")}</dt>
              <dd data-testid="live-stream-status" data-state={stream.state}>
                {t(STREAM_STATE_KEYS[stream.state])}
              </dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("live.stream.freshnessLabel")}</dt>
              <dd data-testid="live-freshness" data-freshness={stream.data_freshness}>
                {t(`live.freshness.${stream.data_freshness}` as TranslationKey)}
              </dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("live.lastUpdateLabel")}</dt>
              <dd data-testid="live-last-update">{stream.last_ingested_at ?? t("live.noValue")}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("live.latestEventLabel")}</dt>
              <dd data-testid="live-latest-event">{latest?.observed_at ?? t("live.noValue")}</dd>
            </div>
          </dl>
          <p className={styles.streamNote}>{stream.note}</p>
        </CardContent>
      </Card>

      {latest === null ? (
        <EmptyState
          data-testid="live-no-data"
          title={t("live.empty.title")}
          description={t("live.empty.body")}
        />
      ) : (
        <div className={styles.metricGrid} data-testid="live-metrics">
          {data.latest_by_parameter.map((item) => (
            <MetricCard key={item.parameter} item={item} />
          ))}
        </div>
      )}

      <Card variant="subtle" data-testid="live-history-card">
        <CardHeader
          title={t("live.history.title")}
          kicker={t("live.history.kicker", { count: lineCount(data) })}
        />
        <CardContent>
          {data.readings.length === 0 ? (
            <p className={styles.emptyHistory}>{t("live.history.empty")}</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <caption className={styles.caption}>{t("live.history.caption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("live.history.time")}</th>
                    {LIVE_PARAMETERS.map((parameter) => {
                      const unit =
                        data.latest_by_parameter.find(
                          (item) => item.parameter === parameter,
                        )?.unit ?? "";
                      return (
                        <th scope="col" key={parameter}>
                          {t(PARAMETER_LABEL_KEYS[parameter])}
                          {unit ? ` (${unit})` : ""}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {data.readings.map((row) => (
                    <tr key={row.event_id} data-testid="live-history-row">
                      <th scope="row">{row.observed_at}</th>
                      {LIVE_PARAMETERS.map((parameter) => {
                        const cell = recordValue(row, parameter);
                        return (
                          <td key={parameter} data-quality={cell.quality}>
                            {q(cell.value, cell.quality, t)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <p className={styles.safeNote}>{t("live.safeNote")}</p>
    </div>
  );
}

function lineCount(data: LiveReadingsResponse): number {
  return data.readings.length;
}

export function LiveMonitoringView({ state }: { state: LiveViewState }) {
  const { t } = useTranslation();

  return (
    <div className={styles.page} data-testid="live-view">
      {state.status === "error" ? (
        <ErrorState
          data-testid="live-error"
          title={t("live.error.title")}
          description={state.error}
        />
      ) : null}

      {state.status === "loading" && state.data === null ? (
        <LoadingState data-testid="live-loading" title={t("live.loading")} />
      ) : null}

      {state.data !== null ? (
        <DataView data={state.data} />
      ) : state.status !== "loading" ? (
        <EmptyState
          data-testid="live-no-data"
          title={t("live.unavailable.title")}
          description={t("live.unavailable.body")}
        />
      ) : null}
    </div>
  );
}

export default LiveMonitoringView;
