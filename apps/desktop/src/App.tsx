import { useState, type ChangeEvent } from "react";
import { RefreshCw, Waves } from "lucide-react";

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
      case "weather":
        return <WeatherPage />;
      case "settings":
        return <SettingsPage />;
      default:
        return <OverviewPage />;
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
    <div
      className={styles.shell}
      data-active-page={activePage}
      data-sidebar-collapsed={sidebarCollapsed ? "true" : "false"}
    >
      <a className={styles.skipLink} href="#main-content">{t("app.skipToContent")}</a>

      <header className={styles.topbar}>
        <div className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">
            <Waves size={20} strokeWidth={2.1} />
          </span>
          <span className={styles.brandName}>{t("app.brandName")}</span>
          <span className={styles.brandSubtitle}>{t("app.brandTitle")}</span>
        </div>

        <div className={styles.topbarRight}>
          <div
            className={`${styles.healthStatus} ${health.phase === "connected" ? styles.statusOk : ""} ${health.phase === "unavailable" ? styles.statusError : ""}`}
            role="status"
            aria-live="polite"
            title={healthDetail}
            data-testid="backend-health-status"
            data-health-state={health.phase}
          >
            <span className={styles.statusDot} aria-hidden="true" />
            <span className={styles.srOnly}>{t("health.title")}</span>
            <span className={styles.statusLabel}>{healthLabel}</span>
          </div>

          {health.phase === "unavailable" ? (
            <button
              type="button"
              className={styles.retryButton}
              data-testid="backend-health-retry"
              title={health.message}
              onClick={retryHealth}
            >
              <RefreshCw size={14} strokeWidth={2} aria-hidden="true" />
              <span>{t("health.retry")}</span>
            </button>
          ) : null}

          <div className={styles.controlBlock}>
            <label htmlFor="finora-language-select" className={styles.srOnly}>
              {t("app.languageLabel")}
            </label>
            <select
              id="finora-language-select"
              className={styles.compactSelect}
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
            <label htmlFor="finora-theme-select" className={styles.srOnly}>
              {t("app.themeLabel")}
            </label>
            <select
              id="finora-theme-select"
              className={styles.compactSelect}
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
        </div>
      </header>

      <AppSidebar
        activePage={activePage}
        onNavigate={setActivePage}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((v) => !v)}
      />

      <main className={styles.content} id="main-content" tabIndex={-1} data-testid="page-content">
        <div className={styles.pageContainer}>{renderPage()}</div>
      </main>
    </div>
  );
}
