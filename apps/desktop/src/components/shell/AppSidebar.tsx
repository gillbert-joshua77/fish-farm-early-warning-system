import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { useTranslation } from "../../i18n/useTranslation";
import { NAV_ITEMS, type AppPageId } from "./navigation";
import styles from "./AppSidebar.module.css";

export interface AppSidebarProps {
  activePage: AppPageId;
  onNavigate: (page: AppPageId) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

function FinoraLogo() {
  return (
    <svg
      className={styles.sidebarLogo}
      data-testid="finora-logo"
      width="28"
      height="28"
      viewBox="0 0 64 64"
      role="img"
      aria-label="FINORA logo"
      xmlns="http://www.w3.org/2000/svg"
    >
      <circle cx="32" cy="32" r="28" fill="none" stroke="#0ea5e9" strokeWidth="2" opacity="0.35" />
      <circle cx="32" cy="32" r="20" fill="none" stroke="#0ea5e9" strokeWidth="2" opacity="0.55" />
      <circle cx="32" cy="32" r="12" fill="none" stroke="#0ea5e9" strokeWidth="2" opacity="0.75" />
      <path d="M20 32 C24 26, 30 26, 34 30 C38 34, 34 38, 30 38 C24 38, 20 34, 20 32 Z" fill="#0284c7" />
      <circle cx="30" cy="31" r="1.5" fill="#ffffff" />
      <path d="M34 30 L38 28 L38 36 L34 34" fill="#0284c7" />
      <path d="M44 20 C48 22, 50 26, 46 30 C42 26, 44 22, 44 20 Z" fill="#22c55e" />
      <line x1="32" y1="32" x2="52" y2="12" stroke="#f59e0b" strokeWidth="2" strokeDasharray="2,2" />
      <circle cx="52" cy="12" r="3" fill="#f59e0b" />
      <circle cx="32" cy="32" r="3" fill="#f59e0b" />
      <circle cx="42" cy="22" r="2" fill="#f59e0b" />
    </svg>
  );
}

export default function AppSidebar({
  activePage,
  onNavigate,
  collapsed,
  onToggleCollapsed,
}: AppSidebarProps) {
  const { t } = useTranslation();

  return (
    <aside className={styles.sidebar} data-collapsed={collapsed ? "true" : "false"}>
      <div className={styles.sidebarTop}>
        <FinoraLogo />
        {!collapsed && <span className={styles.sidebarHeading}>{t("nav.ariaLabel")}</span>}
        <button
          type="button"
          className={styles.collapseButton}
          onClick={onToggleCollapsed}
          aria-label={collapsed ? t("nav.expand") : t("nav.collapse")}
          aria-expanded={!collapsed}
          data-testid="sidebar-toggle"
        >
          {collapsed ? (
            <PanelLeftOpen size={18} strokeWidth={1.9} aria-hidden="true" />
          ) : (
            <PanelLeftClose size={18} strokeWidth={1.9} aria-hidden="true" />
          )}
        </button>
      </div>

      <nav className={styles.nav} aria-label={t("nav.ariaLabel")} data-testid="app-nav">
        <ul className={styles.navList} id="app-primary-nav">
          {NAV_ITEMS.map((item) => {
            const active = item.id === activePage;
            const Icon = item.icon;
            return (
              <li key={item.id} className={styles.navListItem}>
                <button
                  type="button"
                  className={`${styles.navItem} ${active ? styles.navItemActive : ""}`}
                  aria-current={active ? "page" : undefined}
                  onClick={() => onNavigate(item.id)}
                  data-testid={`nav-${item.id}`}
                  title={collapsed ? t(item.labelKey) : undefined}
                >
                  <Icon className={styles.navIcon} size={19} strokeWidth={1.9} aria-hidden="true" />
                  {!collapsed && (
                    <span className={styles.navLabel}>{t(item.labelKey)}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {!collapsed && <p className={styles.sidebarFooter}>{t("footer.localOnly")}</p>}
    </aside>
  );
}
