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
