import React from "react";
import { WeatherView } from "./WeatherView";
import { ScenarioContextSelector } from "./ScenarioContextSelector";

const EN_RESULT = {
  location: { requested: "", resolved_name: "", region: "", country: "" },
  provider: { name: "", configured: false },
  data_mode: "simulated_demo",
  data_status: "stale",
  message: "",
  fallback_reason: null,
  separation_note: "",
  limitations: [],
  current: {
    air_temperature_c: undefined,
    feels_like_c: undefined,
    humidity_percent: undefined,
    wind_kph: undefined,
    wind_direction: undefined,
    pressure_mb: undefined,
    precipitation_mm: undefined,
    cloud_percent: undefined,
    uv_index: undefined,
    condition_text: undefined,
    observed_at: undefined,
    air_note: undefined,
  },
  forecast: [],
  units: {
    temperature: "°C",
    wind_speed: "km/h",
    humidity: "%",
    pressure: "mb",
    precipitation: "mm",
  },
  cache: { served_from_cache: false, cache_age_seconds: null, cache_ttl_seconds: 0 },
  is_live: false,
  is_simulated: true,
  is_pond_measurement: false,
  provider_configured: false,
  requested_provider_key: null,
  resolved_provider: "none",
};

const DEMO_LIVE_PLACE = {
  location: { requested: "Bengaluru, Karnataka", resolved_name: "Bengaluru", region: "Karnataka", country: "India" },
  provider: { name: "WeatherAPI.com", configured: false },
  data_mode: "simulated_demo",
  data_status: "demo",
  message: "",
  fallback_reason: null,
  separation_note:
    "Weather is external context. It is labelled and kept separate from pond readings and forecasts.",
  limitations: [],
  current: {
    air_temperature_c: 26,
    feels_like_c: null,
    humidity_percent: 65,
    wind_kph: 6,
    wind_direction: null,
    pressure_mb: null,
    precipitation_mm: null,
    cloud_percent: 40,
    uv_index: null,
    condition_text: null,
    observed_at: null,
    air_note: "Air temperature is not pond water temperature.",
  },
  forecast: [
    {
      date: new Date().toISOString(),
      max_temperature_c: 31,
      min_temperature_c: 23,
      chance_of_rain_percent: 20,
      total_precipitation_mm: null,
      condition_text: null,
    },
  ],
  units: {
    temperature: "°C",
    wind_speed: "km/h",
    humidity: "%",
    pressure: "mb",
    precipitation: "mm",
  },
  cache: { served_from_cache: false, cache_age_seconds: null, cache_ttl_seconds: 0 },
  is_live: false,
  is_simulated: true,
  is_pond_measurement: false,
  provider_configured: false,
  requested_provider_key: null,
  resolved_provider: "none",
};

export function WeatherPage() {
  const [scenario, setScenario] = React.useState<string | null>(null);
  const [historyMode, setHistoryMode] = React.useState(false);

  // Scenario is kept as its own labelled panel, visually separate from the
  // live WeatherAPI panel and the forecast/replay sections.
  return (
    <main className="weatherPage">
      <header>
        <h1>Weather</h1>
        <p>
          Live weather context from an external provider. It is labelled and kept
          separate from pond readings and forecasts.
        </p>
      </header>

      <section className="weatherLive" aria-labelledby="liveHeading">
        <h2 id="liveHeading">Current conditions</h2>
        <WeatherView state={{ status: "ok", data: EN_RESULT as any, error: null }} />
      </section>

      <ScenarioContextSelector
        selected={scenario}
        onScenarioChange={setScenario}
        hide={historyMode}
      />

      <section className="weatherForecast" aria-labelledby="forecastHeading">
        <h2 id="forecastHeading">3-day forecast</h2>
        <WeatherView state={{ status: "ok", data: DEMO_LIVE_PLACE as any, error: null }} />
      </section>

      <section className="weatherReplay" aria-labelledby="replayHeading">
        <h2 id="replayHeading">Weather replay</h2>
        <button
          className="replayToggle"
          onClick={() => setHistoryMode((v) => !v)}
          aria-pressed={historyMode}
        >
          {historyMode ? "Stop replay" : "Start replay"}
        </button>
      </section>
    </main>
  );
}