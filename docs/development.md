# Development guide — Track A desktop application and API

This guide covers the local Windows development workflow, demo run-throughs, tests and
packaging for the Track A desktop application and API on the `ui-redesign` branch.
Track A has an Electron + React/TypeScript/Vite desktop application and a FastAPI
backend. Working capabilities include the local simulated demo live stream, Historical
Analytics with replay controls, an experimental forecast, live weather context and a
local Evidence Log. Section 7 has the run guides for each area.

This is a prototype, not a finished product or a release-ready build. Several limits
apply throughout this guide:

- The simulated demo stream is not a physical sensor. Its values are not pond
  measurements. Real Sensor Mode and Scenario Simulation are not implemented.
- Forecasts are experimental and are not validated production predictions.
- Weather is external context, not pond data.
- The application does not diagnose fish disease and does not predict fish mortality.
- Live alerts and automated incident creation are not implemented. The historical
  alert preview is read-only and covers recorded history only.
- The desktop screens are working implementations and may differ from the approved
  Stitch UI target.

## 1. Prerequisites

The machine already has the required tools. Check them from PowerShell:

```powershell
py --version
py -0p
node --version
npm --version
git --version
```

Expected baseline on Laptop A: Python 3.13.x through the `py` launcher, Node.js 24.x,
npm 11.x, and Git 2.5x. `python` and `pip` are intentionally not required on `PATH`.

## 2. First-time setup

Replace `<project-root>` with the local repository path. Then run from the repository root:

```powershell
cd "<project-root>"

py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r apps\api\requirements-dev.txt

cd "<project-root>\apps\desktop"
npm install
```

The virtual environment is project-local at `.venv\`. It is ignored by Git. Do not
install project dependencies globally and do not change the system `PATH`.

## 3. Start the backend

There is **no default database target**. Before starting the backend, set
`FISHFARM_DATABASE_URL` to an explicit file-backed local SQLite URL. The protected A1
baseline at `apps\api\var\fishfarm.db` is refused by the runtime guard and must never
be used as a development or test target. Persistent database operations remain subject
to the project lead's separate authorization gates.

Open a PowerShell terminal:

```powershell
cd "<project-root>\apps\api"
$env:FISHFARM_DATABASE_URL = "sqlite:///$($env:LOCALAPPDATA -replace '\\','/')/Temp/finora_dev/dev.db"
..\..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload --workers 1
```

The example points to a disposable local development file outside the repository. The
runtime guard resolves the URL canonically, rejects protected/ambiguous/unsupported
targets before engine creation, and revalidates the target before every connection.
Leave this terminal running. The API binds only to `127.0.0.1`. Use one worker for the evidence store. Do not add multiple workers or run a second API process against the same evidence directory.

Verify the real endpoint from a second terminal:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/v1/health
```

Expected shape:

```text
status service                  version
------ -------                  -------
ok     Fish Farm Early-Warning API 0.1.0
```

The startup log also reports `SQLite connection check passed.` No domain tables are
created by the connection check, and the runtime engine is disposed during shutdown.

## 4. Start the desktop UI

In a second PowerShell terminal:

```powershell
cd "<project-root>\apps\desktop"
npm run dev
```

This starts the Vite dev server on `http://127.0.0.1:5173` and then launches Electron.
The window loads the React shell and calls the real FastAPI health endpoint.

The window opens on the default page, **Live Monitoring**. The sidebar opens six
pages: **Live Monitoring** (default), **Historical Analytics**, **Forecast**,
**Weather**, **Evidence log** and **Settings**. There is no Overview page in the
sidebar on this branch.

The top bar shows the backend connection status in one of three states:

- **Checking backend connection…** — the request is in flight.
- **Connected to backend** — the API returned a valid health response.
- **Backend unavailable** — the request failed, timed out, or returned an invalid payload.

When the backend is unavailable, a **Check again** button retries the request. To
verify the disconnected state, stop the backend terminal with `Ctrl+C`, then click
**Check again**. The UI must not show connected. The top bar also holds the light/dark
theme selector.

## 5. Stop everything

Use `Ctrl+C` in the desktop terminal and in the backend terminal. Close the Electron
window if it is still open. Do not leave extra dev servers or background services
running.

## 6. SQLite connection check

Set an explicit disposable target in the same terminal before running the check:

```powershell
cd "<project-root>\apps\api"
$env:FISHFARM_DATABASE_URL = "sqlite:///$($env:LOCALAPPDATA -replace '\\','/')/Temp/finora_dev/dev.db"
..\..\.venv\Scripts\python.exe -c "from app.db import check_database_connection; print('SQLite check:', check_database_connection())"
```

Expected output:

```text
SQLite check: True
```

This is a connection check only. If `FISHFARM_DATABASE_URL` is unset, engine creation
fails with a configuration error instead of falling back to any file. Pointing the
variable at the protected A1 path fails closed before any connection. The approved
A2.2 schema is managed by Alembic migrations and requires a separately approved target;
the older `docs\architecture\proposed-domain-schema.md` is not authoritative.

## 7. Tests and static checks

Backend, from `apps\api`:

```powershell
cd "<project-root>\apps\api"
..\..\.venv\Scripts\python.exe -m pytest -q
..\..\.venv\Scripts\python.exe -m ruff check .
```

Frontend, from `apps\desktop`:

```powershell
cd "<project-root>\apps\desktop"
npm run lint
npm run typecheck
npm test
npm run build
```

The automated UI verification harness loads the built renderer, prints a status line
and writes a screenshot to `%TEMP%\a1-health-state.png`:

```powershell
cd "<project-root>\apps\desktop"
npm run verify:health
```

Run it once with the backend running and once with the backend stopped. It uses the
real `http://127.0.0.1:8000/api/v1/health` endpoint and never fakes a connection.

Note: this harness reads the element with test id `health-status`. The current top bar
uses the test id `backend-health-status`, so the harness prints
`A1_VERIFY_STATUS=MISSING` until its selector is updated. Check the health state in
the top bar of the running app window.

## 7a. Simulated live demo stream (Task 5)

The Live Monitoring page reads a local simulated demo JSON stream. It is not a
physical sensor and the UI always labels it `SIMULATED DEMO SENSOR STREAM`.

The live stream uses its own SQLite database outside the repository. It never
opens the historical archive database or the protected A1 file, and it never
falls back to `FISHFARM_DATABASE_URL`.

Endpoints:

- `GET /api/v1/live/readings?limit=30` — latest reading, recent history and
  stream status.
- `GET /api/v1/live/stream-status` — demo stream state, last successful
  ingestion time and data freshness.

The demo active pond defaults to `demo_active_pond_01` and can be changed with
`FINORA_LIVE_DEMO_POND_ID`. Freshness uses
`FINORA_LIVE_STALE_AFTER_SECONDS` (default: three intervals, at least 15 s).
Records persist across backend restarts. When `FINORA_LIVE_DATABASE_URL` is
unset, the live endpoints return HTTP 503 with a clear message.

## 7b. Live demo run guide

This is the short run-through for a demo on one laptop. Use three terminals.

**Terminal 1 — start the backend with the demo stream on.**

```powershell
cd "<project-root>\apps\api"
$env:FISHFARM_DATABASE_URL = "sqlite:///$($env:LOCALAPPDATA -replace '\\','/')/Temp/finora_dev/dev.db"
$env:FINORA_LIVE_DATABASE_URL = "sqlite:///$($env:LOCALAPPDATA -replace '\\','/')/FINORA/live_demo.db"
$env:FINORA_LIVE_STREAM_ENABLED = "1"
$env:FINORA_LIVE_STREAM_INTERVAL_SECONDS = "5"
..\..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

**Terminal 2 — check the stream from the command line.**

```powershell
(Invoke-RestMethod http://127.0.0.1:8000/api/v1/live/stream-status).data_freshness
```

Expected: `fresh` while the stream runs. Stop terminal 1 and wait longer than
the stale window (`max(15 s, 3 x interval)`); a new backend reports `stale`.

**Terminal 3 — start the desktop UI.**

```powershell
cd "<project-root>\apps\desktop"
npm run dev
```

In the window, open **Live Monitoring** in the sidebar. Check these points:

1. The banner reads `SIMULATED DEMO SENSOR STREAM`. It must always be visible.
2. The pond ID is `demo_active_pond_01`; the mode is `simulated_demo_stream`.
3. Stream state is `running` and freshness is `fresh`.
4. The three metric cards show DO, pH and temperature with quality `ok` and a
   unit. The page updates about every 5 s without a manual refresh.
5. The history table gains a new row at each update.

Do not call these values pond measurements. They are a repeatable demo waveform.

**Check the real page from a script.** With the backend running:

```powershell
cd "<project-root>\apps\desktop"
npm run build
npm run verify:live
```

The harness opens the built renderer, clicks **Live Monitoring**, prints the
visible live values and writes a screenshot to
`%TEMP%\a5-live-page.png`. It exits with code 1 when the page shows an error or
no data.

## 7c. Quality-fault demo

This shows what the pipeline does with bad simulated input. Use a fresh backend
with the stream **off**, so a healthy reading does not replace the fault reading.

```powershell
cd "<project-root>\apps\api"
$env:FISHFARM_DATABASE_URL = "sqlite:///$($env:LOCALAPPDATA -replace '\\','/')/Temp/finora_dev/dev.db"
$env:FINORA_LIVE_DATABASE_URL = "sqlite:///$($env:LOCALAPPDATA -replace '\\','/')/FINORA/live_demo.db"
$env:FINORA_LIVE_STREAM_ENABLED = "0"
..\..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

In a second terminal:

```powershell
cd "<project-root>\apps\api"
$env:FINORA_LIVE_DATABASE_URL = "sqlite:///$($env:LOCALAPPDATA -replace '\\','/')/FINORA/live_demo.db"
..\..\.venv\Scripts\python.exe scripts\demo_live_quality_faults.py
```

Expected console output:

```text
- quality fault event: accepted (stored)
- mislabelled physical event: rejected (demo events must set is_simulated=true; ...)
```

The script writes one simulated event with three faults:

| Parameter | Fault | Result |
| --- | --- | --- |
| DO | source status `unreliable` | quality `unreliable`, no number shown |
| pH | source status `missing` | quality `missing`, no number shown |
| Temperature | unit `°F` instead of `°C` | quality `invalid`, value refused, not converted |

The second event claims `is_simulated=false`. It is rejected as a whole and is
not stored. On the Live Monitoring page the metric cards show the quality
labels, and the stream card shows state `stopped` and freshness `stale`. No
number, threshold or advice is invented for a bad reading.

## 7d. Experimental forecast (Task 6)

The Forecast page shows experimental DO, pH and temperature forecasts for the
active demo pond. The method is a persistence baseline, selected on validation
data only. The forecasts use the simulated demo stream as input. They are never
shown as measured readings.

Use the normal demo backend with the stream on (section 7b). Then in a second
terminal:

```powershell
cd "<project-root>\apps\desktop"
npm run dev
```

Open **Forecast**. The page shows:

- the banner `EXPERIMENTAL FORECAST — NOT A MEASUREMENT`;
- the method, model version and horizon selector (12, 24 or 48 hours);
- three cards, each labelled `Forecast value, not a measured reading`;
- the forecast origin, target time and eligible input count.

Quick API check with the backend running:

```powershell
Invoke-RestMethod "http://127.0.0.1:8000/api/v1/forecast/live?horizon_hours=12"
```

What happens with bad input:

| Condition | API and page result |
| --- | --- |
| No stored demo readings | `status=unavailable`, reason `no_input_observations` |
| Readings older than 30 minutes | `status=unavailable`, reason `input_stale` |
| Only missing, unreliable or invalid readings | `status=unavailable`, reason `no_eligible_observations` |
| Readings out of order | `status=unavailable`, reason `out_of_order_input` |
| Horizon not 12, 24 or 48 | HTTP 400 |
| Method other than persistence | HTTP 400 |

An unavailable card shows the word `Unavailable` and the reason. It never shows a
number.

To check the page automatically with the built app:

```powershell
cd "<project-root>\apps\desktop"
npm run build
npm run verify:forecast
```

The script prints the page facts and writes screenshots to `%TEMP%`.

Evidence for this task is in `docs/audits/A6/`.

## 7e. Live weather context (Task 7)

The Weather page shows current weather and a short forecast from WeatherAPI.com.
The request goes through the backend only. Weather is external context, not pond
data.

### Configure the API key

The key is backend-only. Put it in `apps/api/.env` (ignored by Git):

```text
WEATHERAPI_API_KEY=your-key-here
```

or set it in the shell before you start the backend:

```powershell
$env:WEATHERAPI_API_KEY = "your-key-here"
```

Start uvicorn from `apps\api` so that `apps\api\.env` is loaded. Never commit
the key and never put it in the desktop app.

### Start the weather page

Start the backend (section 3), then:

```powershell
cd "<project-root>\apps\desktop"
npm run dev
```

Open **Weather**. The banner shows one of these labels:

- `LIVE WEATHER DATA` for provider data. A stale cached copy also says `STALE`.
- `SIMULATED / DEMO WEATHER` when the key is missing or the provider fails.
- `WEATHER DATA UNAVAILABLE` when the local backend does not answer.

Quick API check with the backend running:

```powershell
Invoke-RestMethod "http://127.0.0.1:8000/api/v1/weather/current"
```

What happens with bad input and failures:

| Condition | API and page result |
| --- | --- |
| No API key configured | HTTP 200, `data_mode=simulated_demo`, reason `provider_not_configured` |
| Provider timeout or network error | HTTP 200, demo payload, reason `timeout` or `network_error` |
| Provider quota reached (HTTP 429) | HTTP 200, demo payload, reason `rate_limited` |
| Location not found | HTTP 200, demo payload, reason `invalid_location` |
| Empty or too long `location` query | HTTP 400 |
| Provider failed but a cache entry exists | Cached payload, `data_status=stale`, `cache.stale=true` |

Optional environment overrides:

| Variable | Default | Meaning |
| --- | --- | --- |
| `FINORA_WEATHER_LOCATION` | `Rajkot, Gujarat, India` | Default requested location |
| `FINORA_WEATHER_CACHE_TTL_SECONDS` | `600` | Backend cache time. Allowed 60 to 3600 |
| `FINORA_WEATHER_TIMEOUT_SECONDS` | `5` | Provider HTTP timeout. Allowed 1 to 15 |
| `FINORA_WEATHER_FORECAST_DAYS` | `3` | Forecast days. Allowed 1 to 3 |

To check the page automatically with the built app:

```powershell
cd "<project-root>\apps\desktop"
npm run build
npm run verify:weather
```

The script prints the page facts and writes screenshots to `%TEMP%`.

Weather never writes into the live pond database, the historical FWI archive,
the A4 alert thresholds or the Task 6 forecast input.

Evidence for this task is in `docs/audits/A7/`.

## 7f. Historical replay controls (A5-MVP-02)

Open **Historical Analytics** and load a verified pond. The panel has a replay
section with these controls: enter replay, exit replay, play, pause, previous
timestamp, next timestamp, a slider over distinct recorded timestamps, return to
beginning and jump to end.

Replay rules:

- Replay starts outside the mode. Entering replay always starts paused at the
  first recorded timestamp. Nothing plays on page load.
- Playback steps through recorded source timestamps at a fixed cadence of 900 ms
  per step. It is not a real-time clock and it changes no observation time.
- The chart shows only records at or before the cursor. Later records do not
affect the chart values, axis domain, marker count or notes.
- Records with the same source timestamp form one step and are revealed together.
  Every record stays a separate row in source order.
- Latest-value cards are hidden during replay, because they cover the full
  archive and would show later values. The panel says so.
- Timestamps stay original source text. The clock label stays `IST (timezone
  unverified)` and no timezone conversion is applied.
- Replay uses a strict `YYYY-MM-DD HH:MM:SS` check. If a timestamp is malformed or
  the source order is not chronological, replay is disabled with an explanation.
  The source rows are never sorted, repaired or merged.
- No historical weather is shown. The panel states that historical weather
  context is unavailable. Current weather stays on the Weather page.

Replay stays inside the existing read-only endpoint and client. It adds no new
route, database table, dependency or contract field.

To check the built app (backend on port 8000, one verified pond):

```powershell
cd "<project-root>\apps\desktop"
npm run build
npm run verify:replay
```

The script opens replay, steps, seeks, plays, pauses and jumps to the end. It
writes `%TEMP%\a5-replay-start.png`, `a5-replay-mid.png` and `a5-replay-end.png`.

Evidence for this task is in `docs/audits/A5/`.

## 7g. Safe demo-mode startup and stream recovery (A7-MVP-02)

Set `FINORA_DEMO_MODE=1` to start the backend without the primary database
check. Demo mode never connects to `apps/api/var/fishfarm.db` or any default
database. It does not create a database, run migrations or seed data.

```powershell
cd "<project-root>\apps\api"
$env:FINORA_DEMO_MODE = "1"
$env:FINORA_LIVE_DATABASE_URL = "sqlite:///$($env:LOCALAPPDATA -replace '\\','/')/FINORA/live_demo.db"
$env:FINORA_LIVE_STREAM_ENABLED = "1"
..\..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

In demo mode:

- The simulated live stream, the Evidence Log and the weather fallback stay
  independent and work as before.
- A route that needs the primary database returns HTTP 503 with the stable
  detail `Primary database is unavailable or not configured for this runtime.`
  when no safe database is configured. No path or secret is returned.
- Normal mode is unchanged: without `FINORA_DEMO_MODE=1`, a missing or
  protected `FISHFARM_DATABASE_URL` still stops startup.

`GET /api/v1/health` now returns `mode` (`normal` or `demo`) and a `components`
list. Each component has a `status` of `ready`, `degraded` or `unavailable` and
an optional safe `detail`. Overall `status` is `ok` only when every requested
component is ready; otherwise it is `degraded`. In demo mode the `database`
component shows `unavailable` with detail `primary_database_not_used_in_demo_mode`
and does not make overall health degraded. The desktop health client is unchanged
and still accepts `status: "ok"`.

The simulated demo stream now recovers from one unexpected ingestion error.
It records the error in the stream status, waits with a capped backoff (1 s,
doubling to a cap of 10 s), and retries. The backoff resets after a successful
cycle. Shutdown stops a pending retry at once. The last stored reading and its
timestamp do not change while the stream fails, so stale data stays stale.

`GET /api/v1/live/stream-status` and the `stream` object in
`GET /api/v1/live/readings` now also show `last_success_at`, `error_count`,
`consecutive_failures`, `retry_count`, `retry_scheduled` and
`retry_backoff_seconds`. A successful cycle clears `last_error` and
`last_error_at` but keeps the counters.

Use one worker only. Do not start a second stream against the same live
backend.

## 7h. Electron-managed demo API runtime (A7-MVP-03)

The Electron main process can start and stop the local API for the operator.
In development, `npm run dev` starts Vite and then Electron. Electron starts
one Uvicorn worker on `http://127.0.0.1:8000` in explicit demo mode.

The managed child process:

- receives `FINORA_DEMO_MODE=1`, `FINORA_LIVE_STREAM_ENABLED=1`,
  `FINORA_LIVE_STREAM_INTERVAL_SECONDS=5`, a dedicated disposable
  `FINORA_EVIDENCE_DIR` and a dedicated `FINORA_LIVE_DATABASE_URL` under the
  operating system temp directory (`finora-desktop-runtime`), outside the
  repository;
- receives no `FISHFARM_DATABASE_URL`, weather credentials or other parent
  secrets; its environment is rebuilt from a short OS allowlist;
- runs with the repository root as the working directory and
  `PYTHONPATH=apps/api`. If a repository-root `.env` exists, the supervisor
  refuses to start and reports `root_env_present`; it never reads the file;
- binds only to `127.0.0.1` with `--workers 1`.

Startup checks that port 8000 is free before it spawns anything. If another
process already owns the port, it reports `port_in_use` and does not touch
that process. Electron logs `managed API not ready (...)`, still opens the
window, and the existing UI shows `Backend unavailable`.

Readiness polls `GET /api/v1/health` with a bounded timeout (30 s) and
backoff. The API is ready only when health reports `status: "ok"`,
`mode: "demo"`, `database` unavailable with
`primary_database_not_used_in_demo_mode`, and `live_stream` and
`evidence_store` ready.

Electron keeps the child handle and PID. Duplicate starts return the active
start promise or report `alreadyRunning`. If the owned child exits after the
API was ready, Electron restarts it with a short delay, up to three times in
one app session, then reports `restart_limit_reached` and stops retrying.
Initial startup failure is not retried automatically.

On quit, Electron stops the API before exiting and waits a bounded period.
On Windows the venv `python.exe` is a launcher for the real Uvicorn worker,
so shutdown ends the owned process tree with `taskkill /PID <pid> /T /F`
(only the tree rooted at the child spawned by this app). On other platforms
it sends `SIGTERM` first and `SIGKILL` after the timeout. Shutdown is
idempotent. The main process also kills the owned child in a `process` exit
hook.

The renderer is unchanged. It still treats the API as unavailable when a
health request fails, and the Live Monitoring page still shows its error
state without inventing freshness. Old readings are never relabelled as
fresh by the desktop runtime.

The strict desktop parser in `src/lib/liveMonitoring.ts` accepts the six stream
status fields added in A7-MVP-02 (`last_success_at`, `error_count`,
`consecutive_failures`, `retry_count`, `retry_scheduled` and
`retry_backoff_seconds`) and ignores unknown additive fields.

Focused supervisor tests run from `apps\desktop`:

```powershell
npx vitest run electron/apiRuntime.test.ts
```

## 7i. Standalone Windows packaging (A7-MVP-05)

The desktop app can be packaged as a portable Windows x64 folder. The copy runs
without the repository, without Vite, without a manual Uvicorn start, and
without Python installed on the machine.

Approved toolchain, pinned in `apps\api\requirements-packaging.txt` and
`apps\desktop\package.json`:

```text
PyInstaller==6.22.3
pyinstaller-hooks-contrib==2026.11
electron-builder@26.18.1
```

### Build the portable folder

From `apps\desktop`, with a clean `git status` review first:

```powershell
cd "<project-root>\apps\desktop"
npm run package:app
```

That command runs the renderer and Electron build, freezes the backend, and
builds the unpacked application. The steps are:

1. `npm run build` — typecheck, compile `electron/` to `dist-electron/`, and
   build the React renderer to `dist/`.
2. `npm run package:backend` — PyInstaller one-folder bundle from
   `apps\api\packaging\finora_backend.spec` into `apps\desktop\pyi\backend\`.
3. `npx electron-builder --win --x64` — writes
   `apps\desktop\release\win-unpacked\`.

The backend bundle is copied to
`release\win-unpacked\resources\backend\finora-backend\`. Build output folders
(`pyi/`, `release/`) are ignored by Git and must not be committed.

To rebuild only the backend bundle:

```powershell
cd "<project-root>\apps\desktop"
npm run package:backend
```

### Memory-limited hosts

Electron-builder rewrites the 250 MB Electron executable to add version
metadata and ASAR integrity. That step needs more than 500 MB of process
memory. On a host with a low per-process memory limit, package with these
overrides instead:

```powershell
cd "<project-root>\apps\desktop"
npx electron-builder --win --x64 -c.win.signAndEditExecutable=false -c.disableAsarIntegrity=true
```

With the overrides the bundle is functionally complete, but the executable
keeps the Electron icon and version metadata, and the ASAR integrity record is
absent. Use the normal command on a machine with enough memory.

### Development and packaged runtime

Development mode is unchanged. `npm run dev` starts Vite and Electron, and the
supervisor launches `.venv\Scripts\python.exe -m uvicorn app.main:app` from the
repository.

Packaged mode launches the bundled backend executable directly:

```text
<app>\resources\backend\finora-backend\finora-backend.exe --host 127.0.0.1 --port 8000 --workers 1
```

There is no fallback to system Python. If the executable is missing, the
supervisor reports `backend_executable_missing` and the window opens with the
backend unavailable. `PYTHONPATH` is not set in packaged mode, the working
directory is the app-owned runtime folder, and only a short OS environment
allowlist plus the `FINORA_*` demo settings is passed to the child.

Readiness, duplicate-start prevention, bounded restarts, port checks and owned
tree shutdown are the same as section 7h.

### Packaged data locations

All writable state goes under the Electron user-data directory
(`%APPDATA%\fish-farm-desktop` by default):

| Data | Path |
| --- | --- |
| Live demo SQLite | `<userData>\runtime\live\live_demo.db` |
| Evidence Log store | `<userData>\evidence-log` |
| Backend log | `<userData>\logs\backend.log` |
| Desktop log | `<userData>\logs\desktop.log` |

Nothing is written into `resources`, the repository or a working directory. No
`.env` file is packaged or read, and no `FISHFARM_DATABASE_URL`,
`WEATHERAPI_API_KEY` or `VITE_*` value is passed to the child.

### Verify a packaged copy

```powershell
$out = "$env:TEMP\finora-a7mvp05"
Copy-Item "apps\desktop\release\win-unpacked" "$out\clean-app" -Recurse
& "$out\clean-app\FINORA.exe"
```

Check that health reports demo mode with the primary database not used:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/v1/health
```

Then check the sidebar pages, close the window, and confirm that no
`finora-backend.exe` process and no listener on port 8000 remain:

```powershell
get-process finora-backend -ErrorAction SilentlyContinue
netstat -ano | findstr ":8000"
```

## 8. Folder structure

```text
apps/
  api/                  FastAPI service and backend tests
    app/                API routes, schemas, alerts, forecasting, live stream,
                        weather, evidence, snapshot adapter, config and guarded
                        database engine
    alembic/            A2.2 schema migrations
    packaging/          PyInstaller bundle entry point and spec
    scripts/            Demo quality-fault script
    tests/              Pytest suites with disposable isolated data
    requirements*.txt   Runtime, development and packaging pins
  desktop/              Electron + React + TypeScript + Vite client
    electron/           Main process, restricted preload bridge, managed demo API runtime
    src/                Renderer pages, components, API clients, i18n, theme, unit tests
    scripts/            Local Electron verification harnesses
    package.json        Desktop scripts, tests and electron-builder config
docs/
  architecture/         API handoff notes and non-authoritative schema drafts
  audits/               Task audit and implementation reports
  development.md        This guide
tests/                  Reserved for cross-cutting test assets
```

## 9. Configuration and secrets

- Backend defaults live in `apps\api\app\config.py`.
- `FISHFARM_DATABASE_URL` is required for runtime database access. There is no default
  target. It must resolve to an explicit non-protected file-backed SQLite database;
  remote, in-memory, ambiguous and protected targets are refused.
- Alembic has no default database URL. Provide `FISHFARM_DATABASE_URL`, app settings, or
  an explicit per-command `sqlalchemy.url` override. The migration guard applies the
  same canonical target validation.
- Copy `apps\api\.env.example` to `apps\api\.env` only if local overrides are needed.
- `WEATHERAPI_API_KEY` is backend-only and optional. Without it, the Weather page
  shows a labelled demo fallback. The key is read from the environment or from
  `apps\api\.env`; it is never sent to the desktop app or written to logs.
- Frontend build-time overrides use `VITE_API_BASE_URL`; see
  `apps\desktop\.env.example`.
- `.env` files are ignored by Git. Never commit secrets, tokens, or credentials.
- The API is intentionally bound to `127.0.0.1` for local development.

## 10. Troubleshooting

- **Port 8000 already in use:** stop the other process, or use a different local port
  and set `VITE_API_BASE_URL` accordingly. The default UI expects port 8000.
- **Port 5173 already in use:** stop the other Vite instance. The dev script uses
  `strictPort`, so it will not silently move to another port.
- **UI says Backend unavailable:** confirm the backend terminal is running and
  `Invoke-RestMethod http://127.0.0.1:8000/api/v1/health` succeeds. Check the backend
  log for startup or SQLite errors. A missing `FISHFARM_DATABASE_URL` or a rejected
  protected/ambiguous target intentionally prevents startup before any DB connection.
- **Electron window is blank:** confirm Vite started before Electron. `npm run dev`
  waits for port 5173, but a compile error in the renderer can still leave it blank.
  Check the terminal output and run `npm run build` for type or build errors.
