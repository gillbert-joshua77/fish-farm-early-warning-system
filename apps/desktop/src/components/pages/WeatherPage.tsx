import React from "react";
import { useWeather } from "../../hooks/useWeather";
import { WeatherView } from "../WeatherView";
import { ScenarioContextSelector } from "../ScenarioContextSelector";
import styles from "./WeatherPage.module.css";

export default function WeatherPage() {
  const [scenario, setScenario] = React.useState<string | null>(null);
  const [historyMode, setHistoryMode] = React.useState(false);
  const weather = useWeather();

  return (
    <div className={styles.weatherPage} data-testid="page-weather">
      <header className={styles.weatherHeader}>
        <h1>Weather</h1>
        <p>
          Live weather context from an external provider. It is labelled and kept
          separate from pond readings and forecasts.
        </p>
      </header>

      <section className={styles.weatherLive} aria-labelledby="liveHeading">
        <h2 id="liveHeading">Current conditions</h2>
        <WeatherView state={weather} />
      </section>

      <ScenarioContextSelector
        selected={scenario}
        onScenarioChange={setScenario}
        hide={historyMode}
      />

      <section className={styles.weatherForecast} aria-labelledby="forecastHeading">
        <h2 id="forecastHeading">3-day forecast</h2>
        <WeatherView state={weather} />
      </section>

      <section className={styles.weatherReplay} aria-labelledby="replayHeading">
        <h2 id="replayHeading">Weather replay</h2>
        <button
          className={styles.replayToggle}
          type="button"
          onClick={() => setHistoryMode((v) => !v)}
          aria-pressed={historyMode}
        >
          {historyMode ? "Stop replay" : "Start replay"}
        </button>
      </section>
    </div>
  );
}
