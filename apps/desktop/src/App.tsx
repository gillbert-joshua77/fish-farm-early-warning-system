import { API_BASE_URL } from "./api/client";
import styles from "./App.module.css";
import { useBackendHealth } from "./hooks/useBackendHealth";

const navigation = [
  { label: "Overview", note: "Foundation", active: true },
  { label: "Monitoring", note: "Phase A2", active: false },
  { label: "Forecasts", note: "Phase A3", active: false },
  { label: "Warnings", note: "Phase A4", active: false },
  { label: "Weather & replay", note: "Phase A5", active: false },
  { label: "Evidence log", note: "Phase A6", active: false },
];

function formatCheckedAt(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

export default function App() {
  const { state, retry } = useBackendHealth();

  const statusLabel =
    state.phase === "checking"
      ? "Checking backend connection…"
      : state.phase === "connected"
        ? "Connected to backend"
        : "Backend unavailable";

  const statusClass =
    state.phase === "connected"
      ? styles.statusConnected
      : state.phase === "unavailable"
        ? styles.statusUnavailable
        : styles.statusChecking;

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <div className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">
            ◈
          </span>
          <div>
            <p className={styles.brandKicker}>Track A · Laptop A</p>
            <h1 className={styles.brandTitle}>Fish Farm Early-Warning</h1>
          </div>
        </div>

        <nav className={styles.nav} aria-label="Application sections">
          {navigation.map((item) => (
            <div
              key={item.label}
              className={`${styles.navItem} ${item.active ? styles.navItemActive : ""}`}
              aria-current={item.active ? "page" : undefined}
              aria-disabled={!item.active}
            >
              <span>{item.label}</span>
              <span className={styles.navNote}>{item.note}</span>
            </div>
          ))}
        </nav>

        <p className={styles.sidebarFooter}>
          A1 foundation only. Monitoring, forecasts, warnings, weather, replay and evidence
          features are placeholders.
        </p>
      </aside>

      <main className={styles.main}>
        <header className={styles.header}>
          <div>
            <p className={styles.eyebrow}>Application foundation</p>
            <h2 className={styles.title}>Overview</h2>
          </div>
          <span className={styles.phaseBadge}>Phase A1</span>
        </header>

        <section className={styles.healthCard} aria-labelledby="health-heading">
          <div className={styles.healthHeader}>
            <div>
              <p className={styles.cardKicker}>Local API</p>
              <h3 id="health-heading" className={styles.cardTitle}>
                Backend connection
              </h3>
            </div>
            <span
              className={`${styles.statusPill} ${statusClass}`}
              data-testid="health-status"
              role="status"
              aria-live="polite"
            >
              {statusLabel}
            </span>
          </div>

          {state.phase === "checking" && (
            <p className={styles.muted}>Contacting {API_BASE_URL}/api/v1/health…</p>
          )}

          {state.phase === "connected" && (
            <dl className={styles.details}>
              <div>
                <dt>Service</dt>
                <dd>{state.data.service}</dd>
              </div>
              <div>
                <dt>Version</dt>
                <dd>{state.data.version}</dd>
              </div>
              <div>
                <dt>Last checked</dt>
                <dd>{formatCheckedAt(state.checkedAt)}</dd>
              </div>
            </dl>
          )}

          {state.phase === "unavailable" && (
            <div className={styles.errorBox}>
              <p>{state.message}</p>
              <p className={styles.muted}>
                Start the FastAPI backend with the command in <code>docs/development.md</code>,
                then check again. Last attempt: {formatCheckedAt(state.checkedAt)}.
              </p>
            </div>
          )}

          <button className={styles.retryButton} type="button" onClick={retry}>
            Check again
          </button>
        </section>

        <section className={styles.placeholderGrid} aria-label="Planned sections">
          {navigation.slice(1).map((item) => (
            <article key={item.label} className={styles.placeholderCard}>
              <p className={styles.cardKicker}>{item.note}</p>
              <h3 className={styles.cardTitle}>{item.label}</h3>
              <p className={styles.muted}>
                Placeholder only. This section is not implemented in Phase A1.
              </p>
            </article>
          ))}
        </section>

        <footer className={styles.footer}>
          <span>Local-only development build</span>
          <span>
            Electron {window.desktop?.versions.electron ?? "—"} · Chrome{" "}
            {window.desktop?.versions.chrome ?? "—"}
          </span>
        </footer>
      </main>
    </div>
  );
}
