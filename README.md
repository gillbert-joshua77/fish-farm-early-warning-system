# Fish Farm Early-Warning System — Tech Expo 2027

A farmer-facing desktop application for monitoring fish-farm water quality, generating
short-horizon forecasts, raising early warnings, and keeping evidence records. This repository
is **Track A — Laptop A** of the Parul University Tech Expo 2027 project.

> **Current status: actively developed Tech Expo prototype (`ui-redesign` branch).**
> Track A now has a working Electron + React/TypeScript/Vite desktop app and a FastAPI
> backend. Several features are demo-only, experimental, or still being integrated. This is
> not a finished product and not a release-ready build. See **Development status** below.

## Purpose

The application is intended to help a farm operator see current water-quality conditions,
understand near-term risk, and keep a record of what was observed and what was advised.
It covers water-quality monitoring and associated risk — **not** fish mortality prediction
and **not** disease diagnosis.

## Data modes

The product keeps separate data modes clearly labelled at all times:

| Mode | Meaning | Status on this branch |
| --- | --- | --- |
| **Real Sensor Mode** | Measurements received from farm sensors/devices. | Not implemented. No physical sensor or device integration exists on this branch. |
| **Simulated demo stream** | Repeatable synthetic readings used to demonstrate the pipeline. | Working on Live Monitoring. Always labelled `SIMULATED DEMO SENSOR STREAM`. Not a physical sensor. |
| **Historical Replay** | Re-processing of recorded campaign data for demonstration and evaluation. | Working for verified historical ponds in Historical Analytics (normal mode) and for the demo history store (demo mode), with replay controls. |
| **Scenario Simulation** | User-adjusted or synthetic inputs used to explore "what if" situations. | Not implemented as an interactive feature. Planned. |

Forecasts are always labelled as forecasts, and simulated values are always labelled as
simulated. Modes are never blended without an explicit label.

## Responsible forecast and alert boundaries

- Forecasts concern water-quality parameters and associated risk only.
- The application does not diagnose fish disease and does not predict fish mortality.
- No unsupported economic-loss estimates are presented as fact.
- Forecast quality is reported with measured error (MAE/RMSE) by parameter and horizon
  once models exist; until then no accuracy claims are made.
- Alerts are decision support, not a substitute for the operator's judgement.
- Dataset provenance and use status: Two pinned Fish Welfare Initiative (FWI) dataset
  snapshots have been acquired locally under data/raw/ and are excluded from Git. The FWI
  Continuous Water Quality Monitoring dataset is publicly shared by FWI to support research
  and requests attribution; no standard licence was identified in its source repository. For
  this project, the owner's accepted intended use is limited to the Parul University Tech
  Expo 2027 college project, with FWI attribution and no standalone redistribution or
  re-hosting. This owner decision does not create rights beyond the source's actual terms;
  if the source terms or later FWI clarification prohibit the intended use, stop using the
  dataset and seek clarification. The FWI Farm Data — India repository includes a CC BY 4.0
  licence; follow its attribution and licence requirements and indicate changes if adapted
  material is shared.

## Approved visual target

The six final Stitch UI screens are the approved visual target for the desktop app. They
have **not** all been integrated yet as a completed, connected UI. The current desktop
screens are working implementations and may differ in layout and styling from the Stitch
designs.

## Development status

### Working

- **Desktop shell:** Electron app with a sidebar that opens Live Monitoring, Historical
  Analytics, Forecast, Weather, Evidence Log and Settings. It loads over the local API on
  `127.0.0.1` only. The evidence and demo stores use one Uvicorn worker.
- **Simulated demo live monitoring:** DO, pH and temperature values from a repeatable
  local demo waveform, stored in an isolated SQLite demo database outside the repository.
  Quality states are shown as `ok`, `missing`, `unreliable` or `invalid`; bad readings show
  no invented number. The stream recovers once from an unexpected ingestion error with a
  capped backoff.
- **Health and demo runtime:** the backend exposes a health endpoint with runtime mode
  (`normal` or `demo`) and component status. Electron can start and stop a local API in
  explicit demo mode and reports readiness, restarts (bounded) and port conflicts. Demo
  mode never connects to the protected primary database.
- **Historical Analytics (normal mode):** read-only historical water-quality series for 17
  verified FWI pond IDs, a read-only historical alert preview (decision-support summary,
  never a live condition or alert), and replay controls. Replay shows records up to the
  cursor, starts paused and uses original source timestamps. This mode needs the local
  pinned archive, which is not in Git.
- **Historical Analytics (demo mode):** the same pages read the isolated demo history store
  saved by the simulated stream. The protected primary database and the FWI archive are not
  touched.
- **Experimental Forecast:** an experimental DO, pH and temperature forecast for the active
  demo pond, using the approved persistence baseline on the simulated demo stream. Horizons
  are 12, 24 or 48 hours. The UI labels it `EXPERIMENTAL FORECAST — NOT A MEASUREMENT`. Bad,
  stale or out-of-order input returns `unavailable` with a reason and no number.
- **Weather context:** current weather and a short forecast from WeatherAPI.com through the
  backend, with a bounded cache and a stale-cache state. Without a key, or when the provider
  fails, the app shows a clearly labelled simulated demo fallback. Weather is external
  context only; it is not pond data and is not used by forecasts or alert previews. No live
  WeatherAPI key is stored in the repository; one is needed for live weather.
- **Evidence Log:** a local, append-only evidence store, independent of the primary
  database and stored outside the repository (default `%LOCALAPPDATA%\FINORA\evidence-log`).
  Records are created explicitly by the user as `incident`, `farmer_note` or
  `farmer_action`. It supports linked amendments, attachments copied into the store with
  SHA-256 verification, declared-missing attachments, attachment download, and printable
  HTML or JSON report export. It does not create incident records from readings, approve
  insurance, decide eligibility or settle claims.
- **Settings and theme:** light and dark theme preference. The desktop UI text is
  English-only; Gujarati and Tamil message files exist in source, but a stored non-English
  language preference is normalised to English.
- **Windows packaging foundation:** a PyInstaller one-folder backend bundle and an
  electron-builder portable Windows x64 folder. The packaged app starts its own local
  backend in demo mode and keeps writable data under the Electron user-data folder. The
  current layout is unpacked and unsigned, and the default config disables executable
  metadata editing and ASAR integrity. It is a foundation, not final release-quality
  packaging.

### Experimental

- The persistence-baseline forecast, its validation and its API are experimental. No
  weather-informed forecast is implemented, and no forecast is validated as production
  quality.
- The historical alert preview is read-only and covers recorded history only. Live alert
  evaluation is not implemented.

### Demo-only

- The simulated live stream and the demo history store.
- The simulated weather fallback.
- The Electron-managed demo API runtime.

None of these demo outputs are pond measurements or real sensor readings.

### Not implemented or unavailable

- Physical sensors, field devices and real live pond telemetry.
- Validated weather-informed forecasts, risk scores, confidence values or dosing advice.
- Live threshold alerts, a live Alerts page (the page component is a placeholder and is not
  in the sidebar) and automated incident creation.
- Complete pond-wide simulation and interactive scenario simulation.
- PDF export (the Evidence Log exports HTML and JSON only).
- Signed installers and a final release-quality build.
- GitHub Actions CI workflows on this branch.

## Approved technology baseline and current stack

The binding baseline is **Final Project Technology Architecture v1.0 (approved 9 December 2026)**.
Technology choices are frozen and may only change through the project's documented
change-control process. This branch currently uses:

- **Desktop shell:** Electron, with `contextIsolation`, sandboxed renderer and no Node
  integration in the renderer.
- **Frontend:** React + TypeScript + Vite, CSS Modules + standard CSS, lucide-react icons.
  Charts are drawn as inline SVG in the renderer; Recharts is not a dependency on this
  branch.
- **Backend:** Python + FastAPI + Uvicorn, Pydantic and pydantic-settings, versioned REST
  API under `/api/v1/`.
- **Data layer:** SQLite with SQLAlchemy 2 and Alembic migrations. There is no default
  database target. The protected A1 database file at `apps/api/var/fishfarm.db` is refused
  by the runtime guard and is never a development, demo or test target. The demo live store
  and the Evidence Log store are separate, isolated stores.
- **Processing / ML:** pure-Python baseline forecasting on the simulated demo stream.
  Pandas, NumPy and scikit-learn are not dependencies on this branch.
- **Weather context:** WeatherAPI.com through a backend provider adapter with cache and
  fallback. The approved baseline document named Open-Meteo; this branch uses
  WeatherAPI.com.
- **Quality and tests:** Ruff, ESLint, Pytest, Vitest and local Electron verification
  scripts. Playwright is not present on this branch.
- **Packaging:** PyInstaller 6.22.3 (Python) and electron-builder 26.18.1 (desktop),
  pinned as build-time tools.
- **Source control:** public GitHub repository. This branch is `ui-redesign`.

## Repository layout

```
apps/
  desktop/              Electron + React + TypeScript + Vite client
    electron/           Main process, restricted preload bridge, managed demo API runtime
    src/                Renderer pages, components, API client, i18n, theme, unit tests
    scripts/            Local Electron verification harnesses
    package.json        Desktop scripts, tests and electron-builder config
  api/                  Python FastAPI service
    app/                API routes, schemas, alerts, forecasting, live, weather,
                        evidence, snapshot adapter, config and guarded database engine
    alembic/            A2.2 schema migrations
    packaging/          PyInstaller entry point and spec for the frozen backend
    scripts/            Demo quality-fault script
    tests/              Pytest suites using disposable isolated data
    requirements*.txt   Runtime, development and packaging pins
docs/
  architecture/         API handoff notes and non-authoritative schema drafts
  audits/               Task audit and implementation reports
  development.md        Local development and demo run guide
tests/                  Reserved for cross-cutting test assets
```

The historical FWI archive under `data/raw/` is local only and excluded from Git. Local
databases, `.env` files, build outputs and generated user data are also excluded.

## Local setup

The project uses a project-local Python virtual environment at `.venv\` and npm in
`apps\desktop`. Do not install dependencies globally and do not change the system `PATH`.
From the repository root in PowerShell:

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r apps\api\requirements-dev.txt
cd apps\desktop
npm install
```

Then follow `docs/development.md` for first-time setup, starting the backend in normal or
demo mode, starting the desktop app, running tests and checking a packaged copy. Never commit
secrets, tokens, credentials or local databases.

## Governance

Project plans, approvals, and execution evidence live in Notion under the Tech Expo 2027
workspace. The append-only Execution Ledger is the authoritative record of what was done,
by whom, and when. Local README content is descriptive only and does not replace those records.
