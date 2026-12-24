import type { TranslationKey } from "../i18n/types";
import { useTranslation } from "../i18n/useTranslation";
import {
  FORECAST_HORIZONS,
  isKnownForecastReason,
  type ForecastHorizon,
  type ForecastResponse,
  type ParameterForecast,
  type ForecastParameter,
} from "../lib/forecasts";
import type { ForecastViewState } from "../hooks/useLiveForecasts";
import { Card, CardContent, CardHeader, EmptyState, ErrorState, LoadingState } from "./ui";
import styles from "./ForecastPanel.module.css";

const PARAMETER_LABEL_KEYS: Record<ForecastParameter, TranslationKey> = {
  dissolved_oxygen_mg_l: "parameter.dissolvedOxygen",
  ph: "parameter.ph",
  temperature_c: "parameter.temperature",
};

const PARAMETER_TEST_IDS: Record<ForecastParameter, string> = {
  dissolved_oxygen_mg_l: "forecast-do",
  ph: "forecast-ph",
  temperature_c: "forecast-temperature",
};

function reasonText(
  reason: string,
  t: (key: TranslationKey, values?: Record<string, string | number>) => string,
): string {
  if (isKnownForecastReason(reason)) {
    return t(`forecast.reason.${reason}` as TranslationKey);
  }
  return t("forecast.reason.unknown", { reason });
}

function ForecastCard({ item }: { item: ParameterForecast }) {
  const { t } = useTranslation();
  const available = item.status === "ok" && item.value !== null;

  return (
    <div
      className={styles.metric}
      data-testid={PARAMETER_TEST_IDS[item.parameter]}
      data-parameter={item.parameter}
      data-status={item.status}
    >
      <p className={styles.metricLabel}>{t(PARAMETER_LABEL_KEYS[item.parameter])}</p>
      <p className={styles.metricValue} data-testid={`${PARAMETER_TEST_IDS[item.parameter]}-value`}>
        {available ? (
          <>
            <span className={styles.metricNumber}>{item.value}</span>{" "}
            <span className={styles.metricUnit}>{item.unit}</span>
          </>
        ) : (
          <span className={styles.metricState}>{t("forecast.status.unavailable")}</span>
        )}
      </p>
      <p className={styles.metricNote}>
        {available ? t("forecast.valueNote") : item.unavailable_reason
          ? reasonText(item.unavailable_reason, t)
          : t("forecast.status.unavailable")}
      </p>
      <dl className={styles.metricMeta}>
        <div>
          <dt>{t("forecast.origin.label")}</dt>
          <dd>{item.forecast_origin ?? t("forecast.noValue")}</dd>
        </div>
        <div>
          <dt>{t("forecast.target.label")}</dt>
          <dd>{item.target_time ?? t("forecast.noValue")}</dd>
        </div>
        <div>
          <dt>{t("forecast.input.label")}</dt>
          <dd>
            {t("forecast.input.count", { count: item.input_observation_count })}
          </dd>
        </div>
      </dl>
      {item.excluded_missing + item.excluded_unreliable + item.excluded_invalid > 0 ? (
        <p className={styles.excluded}>
          {t("forecast.excluded.detail", {
            missing: item.excluded_missing,
            unreliable: item.excluded_unreliable,
            invalid: item.excluded_invalid,
          })}
        </p>
      ) : null}
    </div>
  );
}

function DataView({
  data,
  horizonHours,
  onHorizonChange,
}: {
  data: ForecastResponse;
  horizonHours: ForecastHorizon;
  onHorizonChange: (horizon: ForecastHorizon) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className={styles.stack} data-testid="forecast-panel">
      <p className={styles.banner} data-testid="forecast-experimental-banner" role="note">
        {t("forecast.experimentalBanner")}
      </p>

      <Card data-testid="forecast-meta-card">
        <CardHeader
          title={t("forecast.title")}
          kicker={t("forecast.kicker")}
          actions={
            <span className={styles.pondId} data-testid="forecast-pond-id">
              {data.pond_id}
            </span>
          }
        />
        <CardContent>
          <dl className={styles.metaGrid}>
            <div className={styles.metaItem}>
              <dt>{t("forecast.horizon.label")}</dt>
              <dd>
                <select
                  className={styles.select}
                  data-testid="forecast-horizon-select"
                  aria-label={t("forecast.horizon.label")}
                  value={horizonHours}
                  onChange={(event) =>
                    onHorizonChange(Number(event.target.value) as ForecastHorizon)
                  }
                >
                  {FORECAST_HORIZONS.map((hours) => (
                    <option key={hours} value={hours}>
                      {t("forecast.horizon.option", { hours })}
                    </option>
                  ))}
                </select>
              </dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("forecast.method.label")}</dt>
              <dd data-testid="forecast-method">{data.method_label}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("forecast.modelVersion.label")}</dt>
              <dd data-testid="forecast-model-version">{data.model_version}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("forecast.generatedAt.label")}</dt>
              <dd data-testid="forecast-generated-at">{data.generated_at}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("forecast.input.label")}</dt>
              <dd data-testid="forecast-input-count">
                {t("forecast.input.stored", { count: data.stored_reading_count })}
              </dd>
            </div>
          </dl>
          <p className={styles.note}>{t("forecast.selectedNote")}</p>
          <p className={styles.note}>{t("forecast.simulatedNote")}</p>
        </CardContent>
      </Card>

      <div className={styles.metricGrid} data-testid="forecast-metrics">
        {data.forecasts.map((item) => (
          <ForecastCard key={item.parameter} item={item} />
        ))}
      </div>

      <Card variant="subtle" data-testid="forecast-limitations-card">
        <CardHeader title={t("forecast.limitations.title")} />
        <CardContent>
          <ul className={styles.ruleList} data-testid="forecast-limitations">
            {data.limitations.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className={styles.safeNote}>{t("forecast.safeNote")}</p>
        </CardContent>
      </Card>
    </div>
  );
}

export function ForecastView({
  state,
  horizonHours,
  onHorizonChange,
}: {
  state: ForecastViewState;
  horizonHours: ForecastHorizon;
  onHorizonChange: (horizon: ForecastHorizon) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className={styles.page} data-testid="forecast-view">
      {state.status === "error" ? (
        <ErrorState
          data-testid="forecast-error"
          title={t("forecast.error.title")}
          description={state.error}
        />
      ) : null}

      {state.status === "loading" && state.data === null ? (
        <LoadingState data-testid="forecast-loading" title={t("forecast.loading")} />
      ) : null}

      {state.data !== null ? (
        <DataView
          data={state.data}
          horizonHours={horizonHours}
          onHorizonChange={onHorizonChange}
        />
      ) : state.status !== "loading" ? (
        <EmptyState
          data-testid="forecast-unavailable"
          title={t("forecast.unavailable.title")}
          description={t("forecast.unavailable.body")}
        />
      ) : null}
    </div>
  );
}

export default ForecastView;
