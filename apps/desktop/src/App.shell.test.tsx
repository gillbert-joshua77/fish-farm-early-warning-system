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
import EvidenceLogPage from "./components/pages/EvidenceLogPage";
import { EVIDENCE_DISCLAIMER } from "./lib/evidence";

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

  it("renders 6 working nav destinations with Live Monitoring as default active page", () => {
    vi.stubGlobal("window", { desktop: { versions: { electron: "0.0.0-test" } } });
    const { html } = renderApp();
    const navIds = ["live", "historical", "forecast", "weather", "evidence", "settings"];
    for (const id of navIds) {
      expect(html).toContain(`data-testid="nav-${id}"`);
    }
    expect(html).not.toContain('data-testid="nav-overview"');
    // default active = live
    expect(html).toContain('data-testid="nav-live"');
    expect(html).toContain('aria-current="page"');
    const navBlock = html.slice(html.indexOf('data-testid="app-nav"'), html.indexOf('</nav>'));
    expect(navBlock).toContain('aria-current="page"');
    expect(navBlock).toMatch(/data-testid="nav-live"[^>]*aria-current="page"|aria-current="page"[^>]*data-testid="nav-live"/);
    expect(html).toContain('data-testid="page-live"');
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
    // FINORA logo SVG is actually displayed in the sidebar
    expect(html).toContain('data-testid="finora-logo"');
    // no developer text or sub-tag notes in the shell (page content excluded)
    const shellHtml = html.slice(0, html.indexOf('<main'));
    expect(shellHtml).not.toContain("Track A");
    expect(shellHtml).not.toContain("Phase A1");
    expect(shellHtml).not.toContain(">Phase A2<");
    expect(shellHtml).not.toContain(">Phase A5<");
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

  it("renders truthful Overview page with separated simulated and historical sections", () => {
    const html = renderWithProviders(<OverviewPage />);
    expect(html).toContain('data-testid="page-overview"');
    expect(html).toContain('data-testid="overview-live-section"');
    expect(html).toContain('data-testid="overview-simulated-badge"');
    expect(html).toContain("Simulated");
    expect(html).toContain('data-testid="overview-historical-section"');
    expect(html).toContain('data-testid="overview-historical-badge"');
    expect(html).toContain("Historical");
    expect(html).toContain("Read-only historical replay — not current pond status");
    expect(html).toContain('data-testid="overview-historical-pond"');
    expect(html).toContain("Historical date range");
    expect(html).not.toContain("Last sensor update");
    expect(html).not.toContain("Active alerts: 0");
    expect(html).not.toContain("Overview workspace not implemented yet");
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
    // No language selector; only theme selector remains.
    expect(html).not.toContain('data-testid="settings-language-select"');
    expect(html).toContain('data-testid="settings-theme-select"');
    expect(html).toContain("No account, cloud sync, or remote settings service is used by these controls.");
  });

  it("renders the Evidence Log area with the exact disclaimer and no automatic requests", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const html = renderWithProviders(<EvidenceLogPage />);
    expect(html).toContain('data-testid="page-evidence"');
    expect(html).toContain('data-testid="evidence-pond-input"');
    expect(html).toContain('data-testid="evidence-create-form"');
    expect(html).toContain("Save record");
    expect(html).toContain(EVIDENCE_DISCLAIMER);
    expect(html).not.toContain('data-testid="evidence-feedback"');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not create evidence when an unrelated alerts page renders", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const html = renderWithProviders(<AlertsPage />);
    expect(html).toContain('data-testid="page-alerts"');
    expect(html).not.toContain('data-testid="evidence-create-form"');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
