import type React from "react";
 import { renderToStaticMarkup as renderRaw } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import { I18nProvider } from "./i18n/I18nProvider";
import { LANGUAGE_SETTINGS_KEY } from "./i18n/languageState";
import { SETTINGS_VERSION, THEME_OPTIONS, THEME_SETTINGS_KEY } from "./lib/settings";
import type { Locale } from "./i18n";
import { ThemeProvider } from "./theme/ThemeProvider";
import OverviewPage from "./components/pages/OverviewPage";
import LiveMonitoringPage from "./components/pages/LiveMonitoringPage";
import ForecastPage from "./components/pages/ForecastPage";
import AlertsPage from "./components/pages/AlertsPage";
import WeatherPage from "./components/pages/WeatherPage";
import SettingsPage from "./components/pages/SettingsPage";

function createMemoryStorage(initial?: Record<string, string>): Storage {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => { data.delete(key); },
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

function renderApp(options?: { locale?: Locale; theme?: (typeof THEME_OPTIONS)[number]["value"] }) {
  const locale = options?.locale ?? "en";
  const theme = options?.theme ?? "light";
  const storage = createMemoryStorage({
    [LANGUAGE_SETTINGS_KEY]: JSON.stringify({ version: 1, language: locale }),
    [THEME_SETTINGS_KEY]: JSON.stringify({ version: SETTINGS_VERSION, theme }),
  });
  const html = renderRaw(
    <ThemeProvider storage={storage} matchMedia={{ matches: false, addEventListener: () => {}, removeEventListener: () => {} }}>
      <I18nProvider storage={storage}>
        <App />
      </I18nProvider>
    </ThemeProvider>,
  );
  return { html, storage };
}

function renderWithProviders(node: React.ReactNode) {
  const storage = createMemoryStorage();
  return renderRaw(
    <ThemeProvider storage={storage} matchMedia={{ matches: false, addEventListener: () => {}, removeEventListener: () => {} }}>
      <I18nProvider storage={storage}>{node}</I18nProvider>
    </ThemeProvider>,
  );
}

describe("App shell navigation (Task 4)", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("renders 6 working nav destinations with Overview as default active page", () => {
    vi.stubGlobal("window", { desktop: { versions: { electron: "0.0.0-test" } } });
    const { html } = renderApp();
    const navIds = ["overview", "live", "historical", "forecast", "weather", "settings"];
    for (const id of navIds) {
      expect(html).toContain(`data-testid="nav-${id}"`);
    }
    // default active = overview
    expect(html).toContain('data-testid="nav-overview"');
    expect(html).toContain('aria-current="page"');
    const navBlock = html.slice(html.indexOf('data-testid="app-nav"'), html.indexOf('</nav>'));
    expect(navBlock).toContain('aria-current="page"');
    expect(navBlock).toMatch(/data-testid="nav-overview"[^>]*aria-current="page"|aria-current="page"[^>]*data-testid="nav-overview"/);
    expect(html).toContain('data-testid="page-overview"');
    expect(html).toContain('data-testid="backend-health-status"');
    expect(html).not.toContain('data-testid="phase-badge"');
  });

  it("uses semantic nav landmark and button controls with Lucide icons and no sub-tags", () => {
    vi.stubGlobal("window", { desktop: { versions: { electron: "0.0.0-test" } } });
    const { html } = renderApp();
    expect(html).toContain('<nav');
    expect(html).toContain('aria-label="Application sections"');
    expect(html).toContain('data-testid="app-nav"');
    // active is indicated via aria-current=page on a button
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('<svg');
    // no developer text or sub-tag notes in the shell
    expect(html).not.toContain("Track A");
    expect(html).not.toContain("Phase A1");
    expect(html).not.toContain(">Phase A2<");
    expect(html).not.toContain(">Phase A5<");
    expect(html).toContain("FINORA");
  });

  it("keeps backend health as a slim API/backend status dot (not sensor/live freshness)", () => {
    vi.stubGlobal("window", { desktop: { versions: { electron: "0.0.0-test" } } });
    const { html } = renderApp();
    expect(html).toContain("Backend connection");
    expect(html).toContain('data-testid="backend-health-status"');
    expect(html).toContain('data-health-state="checking"');
    expect(html).not.toContain('data-testid="backend-health-card"');
    expect(html).not.toContain("Sensor connected");
    expect(html).not.toContain("sensor health");
    expect(html).not.toContain("Live data freshness");
  });

  it("renders truthful Overview page (no fabricated metrics)", () => {
    const html = renderWithProviders(<OverviewPage />);
    expect(html).toContain('data-testid="page-overview"');
    expect(html).toContain("Overview workspace not implemented yet");
    expect(html).toContain("Historical Analytics is available");
    expect(html).not.toContain("mg/L");
    expect(html).not.toContain("Last sensor update");
  });

  it("renders Live Monitoring as a simulated demo stream request (no historical-as-live)", () => {
    const html = renderWithProviders(<LiveMonitoringPage />);
    expect(html).toContain('data-testid="page-live"');
    expect(html).toContain("Track A · Live demo stream");
    expect(html).toContain("Loading demo stream readings…");
    expect(html).not.toContain("Connected to sensor");
    expect(html).not.toContain("HISTORICAL REPLAY — NOT LIVE");
  });

  it("renders the Forecast page as an experimental forecast request (no fabricated predictions)", () => {
    const html = renderWithProviders(<ForecastPage />);
    expect(html).toContain('data-testid="page-forecast"');
    expect(html).toContain("Experimental");
    expect(html).toContain("Loading experimental forecast…");
    expect(html).not.toContain("Forecast available");
  });

  it("renders truthful Alerts workspace state without inventing live feed", () => {
    const html = renderWithProviders(<AlertsPage />);
    expect(html).toContain('data-testid="page-alerts"');
    expect(html).toContain("Dedicated alerts workspace not implemented yet");
    expect(html).toContain("The existing historical alert preview keeps its current safe semantics and remains on the Historical Analytics page.");
    expect(html).toContain("No live alert feed is shown");
    expect(html).not.toContain("Active alerts: 0");
  });

  it("renders the weather workspace in a pending state without invented weather", () => {
    const html = renderWithProviders(<WeatherPage />);
    expect(html).toContain('data-testid="page-weather"');
    expect(html).toContain('data-testid="weather-loading"');
    expect(html).toContain("Waiting for the local backend to return weather data.");
    expect(html).not.toContain("LIVE WEATHER DATA");
  });

  it("renders Settings with existing language/theme controls", () => {
    const html = renderWithProviders(<SettingsPage />);
    expect(html).toContain('data-testid="page-settings"');
    expect(html).toContain('data-testid="settings-language-select"');
    expect(html).toContain('data-testid="settings-theme-select"');
    expect(html).toContain("No account, cloud sync, or remote settings service is used by these controls.");
  });
});
