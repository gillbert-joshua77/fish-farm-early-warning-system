import {
  Activity,
  ChartLine,
  CloudSun,
  LayoutDashboard,
  Settings,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";

import type { TranslationKey } from "../../i18n";

export type AppPageId =
  | "overview"
  | "live"
  | "historical"
  | "forecast"
  | "weather"
  | "settings";

export interface NavItem {
  id: AppPageId;
  labelKey: TranslationKey;
  icon: LucideIcon;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { id: "overview", labelKey: "nav.overview", icon: LayoutDashboard },
  { id: "live", labelKey: "nav.liveMonitoring", icon: Activity },
  { id: "historical", labelKey: "nav.historicalAnalytics", icon: ChartLine },
  { id: "forecast", labelKey: "nav.forecast", icon: TrendingUp },
  { id: "weather", labelKey: "nav.weather", icon: CloudSun },
  { id: "settings", labelKey: "nav.settings", icon: Settings },
] as const;

export const DEFAULT_PAGE_ID: AppPageId = "overview";
