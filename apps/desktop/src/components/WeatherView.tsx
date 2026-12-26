import type { TranslationKey } from "../i18n/types";
import { useTranslation } from "../i18n/useTranslation";
import {
  isKnownWeatherReason,
  type WeatherForecastDay,
  type WeatherResponse,
} from "../lib/weather";
import type { WeatherViewState } from "../hooks/useWeather";
import { Card, CardContent, CardHeader, ErrorState, LoadingState } from "./ui";
import styles from "./WeatherView.module.css";

function reasonText(
  reason: string | null,
  t: (key: TranslationKey, values?: Record<string, string | number>) => string,
): string {
  if (reason === null) {
    return t("weather.none");
  }
  if (isKnownWeatherReason(reason)) {
    return t(`weather.reason.${reason}` as TranslationKey);
  }
  return t("weather.reason.unknown", { reason });
}

function valueOrDash(value: number | string | null, unit?: string): string {
  if (value === null) {
    return "—";
  }
  return unit === undefined ? String(value) : `${value} ${unit}`;
}

function ForecastDayCard({ day }: { day: WeatherForecastDay }) {
  const { t } = useTranslation();
  return (
    <div className={styles.forecastDay} data-testid="weather-forecast-day" data-date={day.date}>
      <p className={styles.forecastDate}>{day.date}</p>
      <p className={styles.forecastCondition}>{day.condition_text ?? t("weather.none")}</p>
      <dl className={styles.miniGrid}>
        <div>
          <dt>{t("weather.forecast.max")}</dt>
          <dd>{valueOrDash(day.max_temperature_c, "°C")}</dd>
        </div>
        <div>
          <dt>{t("weather.forecast.min")}</dt>
          <dd>{valueOrDash(day.min_temperature_c, "°C")}</dd>
        </div>
        <div>
          <dt>{t("weather.forecast.rainChance")}</dt>
          <dd>{valueOrDash(day.chance_of_rain_percent, "%")}</dd>
        </div>
        <div>
          <dt>{t("weather.forecast.precipitation")}</dt>
          <dd>{valueOrDash(day.total_precipitation_mm, "mm")}</dd>
        </div>
      </dl>
    </div>
  );
}

function DataView({ data }: { data: WeatherResponse }) {
  const { t } = useTranslation();
  const isDemo = data.data_mode === "simulated_demo";
  const bannerKey: TranslationKey = isDemo
    ? "weather.banner.demo"
    : data.data_status === "stale"
      ? "weather.banner.stale"
      : "weather.banner.live";
  const { current, units } = data;

  return (
    <div className={styles.stack} data-testid="weather-panel">
      <p
        className={isDemo ? `${styles.banner} ${styles.bannerDemo}` : `${styles.banner} ${styles.bannerLive}`}
        data-testid="weather-banner"
        data-mode={data.data_mode}
        data-status={data.data_status}
        role="note"
      >
        {t(bannerKey)}
      </p>

      <Card data-testid="weather-meta-card">
        <CardHeader title={t("weather.meta.title")} kicker={t("weather.kicker")} />
        <CardContent>
          <dl className={styles.metaGrid}>
            <div className={styles.metaItem}>
              <dt>{t("weather.provider.label")}</dt>
              <dd data-testid="weather-provider">
                {isDemo
                  ? `${data.provider.name} — ${t("weather.provider.demo")}`
                  : data.provider.name}
              </dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("weather.location.label")}</dt>
              <dd data-testid="weather-location">{data.location.requested}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("weather.resolvedLocation.label")}</dt>
              <dd data-testid="weather-resolved-location">
                {[data.location.resolved_name, data.location.region, data.location.country]
                  .filter((part): part is string => part !== null)
                  .join(", ") || t("weather.none")}
              </dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("weather.status.label")}</dt>
              <dd data-testid="weather-status">{data.data_status}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("weather.observedAt.label")}</dt>
              <dd data-testid="weather-observed-at">
                {current.observed_at ?? (isDemo ? t("weather.demoNone") : t("weather.none"))}
              </dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("weather.retrievedAt.label")}</dt>
              <dd data-testid="weather-retrieved-at">
                {data.retrieved_at ?? (isDemo ? t("weather.demoNone") : t("weather.none"))}
              </dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("weather.units.label")}</dt>
              <dd data-testid="weather-units">
                {`${units.temperature} · ${units.wind_speed} · ${units.pressure} · ${units.precipitation}`}
              </dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("weather.cache.label")}</dt>
              <dd data-testid="weather-cache">
                {isDemo
                  ? t("weather.cache.demo")
                  : data.cache.served_from_cache && data.cache.cache_age_seconds !== null
                    ? t("weather.cache.served", {
                        age: Math.round(data.cache.cache_age_seconds),
                        seconds: data.cache.cache_ttl_seconds,
                      })
                    : t("weather.cache.fresh", { seconds: data.cache.cache_ttl_seconds })}
              </dd>
            </div>
          </dl>
          <p className={styles.note} data-testid="weather-configuration">
            {data.provider_configured
              ? t("weather.configured.yes")
              : t("weather.configured.no")}
          </p>
          {data.fallback_reason !== null ? (
            <p className={styles.note} data-testid="weather-fallback-reason">
              {t("weather.fallback.label")}: {reasonText(data.fallback_reason, t)}
            </p>
          ) : null}
          <p className={styles.note} data-testid="weather-message">
            {data.message}
          </p>
        </CardContent>
      </Card>

      <Card data-testid="weather-current">
        <CardHeader title={t("weather.current.title")} />
        <CardContent>
          <p className={styles.temperature} data-testid="weather-temperature">
            <span className={styles.temperatureNumber}>
              {current.air_temperature_c === null ? "—" : current.air_temperature_c}
            </span>{" "}
            <span className={styles.temperatureUnit}>{units.temperature}</span>
          </p>
          <p className={styles.condition} data-testid="weather-condition">
            {current.condition_text ?? t("weather.none")}
          </p>
          <dl className={styles.metaGrid}>
            <div className={styles.metaItem}>
              <dt>{t("weather.current.feelsLike")}</dt>
              <dd>{valueOrDash(current.feels_like_c, units.temperature)}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("weather.current.humidity")}</dt>
              <dd>{valueOrDash(current.humidity_percent, units.humidity)}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("weather.current.wind")}</dt>
              <dd>
                {current.wind_kph === null
                  ? "—"
                  : `${current.wind_kph} ${units.wind_speed}${
                      current.wind_direction === null ? "" : ` ${current.wind_direction}`
                    }`}
              </dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("weather.current.pressure")}</dt>
              <dd>{valueOrDash(current.pressure_mb, units.pressure)}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("weather.current.precipitation")}</dt>
              <dd>{valueOrDash(current.precipitation_mm, units.precipitation)}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("weather.current.cloud")}</dt>
              <dd>{valueOrDash(current.cloud_percent, units.humidity)}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt>{t("weather.current.uv")}</dt>
              <dd>{valueOrDash(current.uv_index)}</dd>
            </div>
          </dl>
          <p className={styles.airNote}>{t("weather.current.airNote")}</p>
        </CardContent>
      </Card>

      <Card data-testid="weather-forecast">
        <CardHeader title={t("weather.forecast.title")} />
        <CardContent>
          {data.forecast.length === 0 ? (
            <p className={styles.note}>{t("weather.forecast.empty")}</p>
          ) : (
            <div className={styles.forecastGrid}>
              {data.forecast.map((day) => (
                <ForecastDayCard key={day.date} day={day} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card variant="subtle" data-testid="weather-separation">
        <CardHeader title={t("weather.separation.title")} />
        <CardContent>
          <p className={styles.separationBody} data-testid="weather-separation-note">
            {data.separation_note}
          </p>
          <ul className={styles.ruleList} data-testid="weather-limitations">
            {data.limitations.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

export function WeatherView({ state }: { state: WeatherViewState }) {
  const { t } = useTranslation();

  if (state.status === "loading" && state.data === null) {
    return (
      <LoadingState
        data-testid="weather-loading"
        title={t("weather.loading.title")}
        description={t("weather.loading.body")}
      />
    );
  }

  if (state.data !== null) {
    return (
      <>
        {state.status === "error" ? (
          <div className={styles.stack}>
            <ErrorState
              data-testid="weather-error"
              title={t("weather.unavailable.title")}
              description={t("weather.error.refresh", { message: state.error ?? "" })}
            />
            <DataView data={state.data} />
          </div>
        ) : (
          <DataView data={state.data} />
        )}
      </>
    );
  }

  return (
    <ErrorState
      data-testid="weather-error"
      title={t("weather.unavailable.title")}
      description={
        state.status === "error"
          ? t("weather.error.refresh", { message: state.error ?? "" })
          : t("weather.unavailable.body")
      }
    />
  );
}
