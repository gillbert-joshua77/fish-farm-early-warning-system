import { useTranslation } from "../i18n/useTranslation";
import styles from "./ScenarioContextSelector.module.css";

export type Scenario =
  | "heavyRain"
  | "extremeHeat"
  | "cloudy"
  | "elNino"
  | "laNina"
  | "cyclone";

export const scenarioOptions: Scenario[] = [
  "heavyRain",
  "extremeHeat",
  "cloudy",
  "elNino",
  "laNina",
  "cyclone",
];

export type Props = {
  selected: string | null;
  onScenarioChange: (value: string | null) => void;
  hide?: boolean;
};

export const ScenarioContextSelector = (props: Props) => {
  const { t } = useTranslation();
  const selectedScenario =
    props.selected === null ? null : (props.selected as Scenario | null);

  return (
    <section
      className={`${styles.scenario} ${props.hide ? styles.hidden : ""}`}
      aria-labelledby="scenarioTitle"
    >
      <div className={styles.scenarioHeader}>
        <span className={styles.scenarioKicker}>{t("scenario.kicker")}</span>
        <h2 id="scenarioTitle" className={styles.scenarioTitle}>
          {t("scenario.title")}
        </h2>
      </div>
      <p className={styles.scenarioDescription}>{t("scenario.description")}</p>
      <label className={styles.scenarioLabel} id="scenarioSelectorLabel">
        {t("scenario.selectorLabel")}
      </label>
      <div
        className={styles.scenarioRow}
        role="group"
        aria-labelledby="scenarioSelectorLabel"
      >
        {scenarioOptions.map((option) => (
          <button
            key={option}
            type="button"
            className={styles.scenarioChip}
            aria-pressed={selectedScenario === option}
            aria-label={`Select scenario: ${t(`scenario.${option}.label`)}`}
            onClick={() =>
              props.onScenarioChange(
                selectedScenario === option ? null : option
              )
            }
          >
            {t(`scenario.${option}.label`)}
          </button>
        ))}
      </div>
      <div className={styles.scenarioEmpty}>
        <p>{t("scenario.noSelection.title")}</p>
        <p>{t("scenario.noSelection.body")}</p>
      </div>
      {selectedScenario !== null && (
        <>
          <div className={styles.scenarioBanner} role="status">
            {t("scenario.banner")}
          </div>
          <p className={styles.scenarioCueWrap}>
            <span className={styles.scenarioCue}>
              {t(`scenario.${selectedScenario}.cue`)}
            </span>
          </p>
          <p className={styles.scenarioExplanation}>
            {t(`scenario.${selectedScenario}.explanation`)}
          </p>
          <p className={styles.scenarioNote}>{t("scenario.notLiveNote")}</p>
          <p className={styles.scenarioNote}>
            {t("scenario.notImplicationNote")}
          </p>
          <p className={styles.scenarioNote}>{t("scenario.noWeatherCall")}</p>
          <p className={styles.scenarioNote}>{t("scenario.replaySeparate")}</p>
          <div className={styles.scenarioClearRow}>
            <button
              type="button"
              className={styles.scenarioClear}
              onClick={() => props.onScenarioChange(null)}
            >
              {t("scenario.clearLabel")}
            </button>
            <span className={styles.scenarioHint}>
              {t("scenario.clearHint")}
            </span>
          </div>
        </>
      )}
    </section>
  );
};
