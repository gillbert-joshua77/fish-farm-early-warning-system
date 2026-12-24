import { useState, type ChangeEvent } from "react";

import styles from "./App.module.css";
import { useBackendHealth } from "./hooks/useBackendHealth";
import { useTranslation } from "./i18n/useTranslation";
import { LANGUAGE_OPTIONS } from "./i18n";
import type { Locale } from "./i18n";
import { THEME_OPTIONS, type ThemePreference } from "./lib/settings";
import { useTheme } from "./theme/ThemeProvider";
import AppSidebar from "./components/shell/AppSidebar";
import { DEFAULT_PAGE_ID, type AppPageId } from "./components/shell/navigation";
import OverviewPage from "./components/pages/OverviewPage";
import LiveMonitoringPage from "./components/pages/LiveMonitoringPage";
import HistoricalAnalyticsPage from "./components/pages/HistoricalAnalyticsPage";
import ForecastPage from "./components/pages/ForecastPage";
import AlertsPage from "./components/pages/AlertsPage";
import WeatherPage from "./components/pages/WeatherPage";
import SettingsPage from "./components/pages/SettingsPage";

const THEME_LABEL_KEYS: Record<
  ThemePreference,
  "theme.light" | "theme.dark" | "theme.system" | "theme.ocean" | "theme.freshwater" | "theme.highContrast"
> = {
  light: "theme.light",
  dark: "theme.dark",
  system: "theme.system",
  ocean: "theme.ocean",
  freshwater: "theme.freshwater",
  "high-contrast": "theme.highContrast",
};

export default function App() {
  const { state: health, retry: retryHealth } = useBackendHealth();
  const { t, locale, setLocale } = useTranslation();
  const { preference, setPreference } = useTheme();
  const [activePage, setActivePage] = useState<AppPageId>(DEFAULT_PAGE_ID);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const handleThemeChange = (e: ChangeEvent<HTMLSelectElement>): void => {
    setPreference(e.target.value as ThemePreference);
  };
  const handleLanguageChange = (e: ChangeEvent<HTMLSelectElement>): void => {
    setLocale(e.target.value as Locale);
  };

  const renderPage = () => {
    switch (activePage) {
      case "overview":
        return <OverviewPage />;
      case "live":
        return <LiveMonitoringPage />;
      case "historical":
        return <HistoricalAnalyticsPage />;
      case "forecast":
        return <ForecastPage />;
      case "alerts":
        return <AlertsPage />;
      case "weather":
        return <WeatherPage />;
      case "settings":
        return <SettingsPage />;
      default:
        return <HistoricalAnalyticsPage />;
    }
  };

  const healthLabel =
    health.phase === "checking"
      ? t("health.status.checking")
      : health.phase === "connected"
        ? t("health.status.connected")
        : t("health.status.unavailable");

  const healthDetail =
    health.phase === "checking"
      ? t("health.checkingDetail", { url: "http://127.0.0.1:8000/api/v1/health" })
      : health.phase === "connected"
        ? `${t("health.service")}: ${health.data.service} · ${t("health.version")}: ${health.data.version}`
        : health.message;

  return (
    <div className={styles.shell} data-active-page={activePage}>
      <a className={styles.skipLink} href="#main-content">{t("app.skipToContent")}</a>
      <AppSidebar
        activePage={activePage}
        onNavigate={setActivePage}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((v) => !v)}
      />

      <div className={styles.main}>
        <header className={styles.header}>
          <div className={styles.headerText}>
            <p className={styles.eyebrow}>{t("app.eyebrow")}</p>
            <h2 className={styles.pageTitle}>{t("app.brandTitle")}</h2>
            <p className={styles.pageDescription}>{t("app.shellDescription")}</p>
          </div>
          <div className={styles.headerControls}>
            <div className={styles.controlBlock}>
              <label htmlFor="finora-language-select" className={styles.controlLabel}>
                {t("app.languageLabel")}
              </label>
              <select
                id="finora-language-select"
                className={styles.themeSelect}
                data-testid="language-select"
                value={locale}
                onChange={handleLanguageChange}
              >
                {LANGUAGE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.controlBlock}>
              <label htmlFor="finora-theme-select" className={styles.controlLabel}>
                {t("app.themeLabel")}
              </label>
              <select
                id="finora-theme-select"
                className={styles.themeSelect}
                data-testid="theme-select"
                value={preference}
                onChange={handleThemeChange}
              >
                {THEME_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(THEME_LABEL_KEYS[option.value])}
                  </option>
                ))}
              </select>
            </div>
            <p className={styles.phaseBadge} data-testid="phase-badge">{t("app.phaseBadge")}</p>
          </div>
        </header>

        <section className={styles.healthCard} aria-labelledby="health-title" data-testid="backend-health-card">
          <div className={styles.healthTopRow}>
            <div>
              <p className={styles.cardEyebrow}>{t("health.kicker")}</p>
              <h3 id="health-title" className={styles.cardTitle}>
                {t("health.title")}
              </h3>
            </div>
            <p
              className={`${styles.statusPill} ${health.phase === "connected" ? styles.statusOk : ""} ${health.phase === "unavailable" ? styles.statusError : ""}`}
              role="status"
              aria-live="polite"
              data-testid="backend-health-status"
              data-health-state={health.phase}
            >
              {healthLabel}
            </p>
          </div>

          <p className={styles.healthDetail} data-testid="backend-health-detail">
            {healthDetail}
          </p>

          {health.phase === "unavailable" ? (
            <div className={styles.healthErrorRow}>
              <p className={styles.healthHint}>
                {t("health.unavailable.hintBefore")} <code>apps/api/README.md</code>{t("health.unavailable.hintAfter", { time: new Date(health.checkedAt).toLocaleTimeString() })}
              </p>
              <button type="button" className={styles.retryButton} data-testid="backend-health-retry" onClick={retryHealth}>
                {t("health.retry")}
              </button>
            </div>
          ) : null}
        </section>

        <main className={styles.content} id="main-content" tabIndex={-1} data-testid="page-content">
          {renderPage()}
        </main>
      </div>
    </div>
  );
}
