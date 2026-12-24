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
      <div className={styles.brandRow}>
        <div className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">
            ◈
          </span>
          {!collapsed && (
            <div className={styles.brandText}>
              <p className={styles.brandKicker}>{t("app.brandKicker")}</p>
              <h1 className={styles.brandTitle}>{t("app.brandTitle")}</h1>
            </div>
          )}
        </div>
        <button
          type="button"
          className={styles.collapseButton}
          onClick={onToggleCollapsed}
          aria-label={collapsed ? t("nav.expand") : t("nav.collapse")}
          aria-expanded={!collapsed}
          data-testid="sidebar-toggle"
        >
          <span aria-hidden="true">{collapsed ? "›" : "‹"}</span>
        </button>
      </div>

      <nav className={styles.nav} aria-label={t("nav.ariaLabel")} data-testid="app-nav">
        <ul className={styles.navList} id="app-primary-nav">
          {NAV_ITEMS.map((item) => {
            const active = item.id === activePage;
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
                  <span className={styles.navIcon} aria-hidden="true">
                    {item.icon}
                  </span>
                  {!collapsed && (
                    <span className={styles.navText}>
                      <span className={styles.navLabel}>{t(item.labelKey)}</span>
                      <span className={styles.navNote}>{t(item.noteKey)}</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {!collapsed && <p className={styles.sidebarFooter}>{t("app.sidebarFooter")}</p>}
    </aside>
  );
}
