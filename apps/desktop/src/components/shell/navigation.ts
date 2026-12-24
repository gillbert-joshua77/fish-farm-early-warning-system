import type { TranslationKey } from "../../i18n";

export type AppPageId =
  | "overview"
  | "live"
  | "historical"
  | "forecast"
  | "alerts"
  | "weather"
  | "settings";

export interface NavItem {
  id: AppPageId;
  labelKey: TranslationKey;
  noteKey: TranslationKey;
  icon: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { id: "overview", labelKey: "nav.overview", noteKey: "nav.note.foundation", icon: "◈" },
  { id: "live", labelKey: "nav.liveMonitoring", noteKey: "nav.note.simulated", icon: "◉" },
  { id: "historical", labelKey: "nav.historicalAnalytics", noteKey: "nav.note.historical", icon: "▤" },
  { id: "forecast", labelKey: "nav.forecast", noteKey: "nav.note.experimental", icon: "◎" },
  { id: "alerts", labelKey: "nav.alerts", noteKey: "nav.note.workspace", icon: "△" },
  { id: "weather", labelKey: "nav.weather", noteKey: "nav.note.externalContext", icon: "☁" },
  { id: "settings", labelKey: "nav.settings", noteKey: "nav.note.preferences", icon: "⚙" },
] as const;

export const DEFAULT_PAGE_ID: AppPageId = "historical";
