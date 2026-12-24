# Development guide — Phase A1 foundation

This guide covers the local Windows development workflow for the Track A desktop
application and API. Phase A1 is an application foundation only: one health endpoint,
a desktop shell, placeholders, and a SQLite connection check. It does not implement
monitoring, forecasts, alerts, weather, replay, evidence, or ML features.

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

Run from the repository root:

```powershell
cd "C:\Users\User\Desktop\College\TechExpo 2027"

py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r apps\api\requirements-dev.txt

cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\desktop"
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
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\api"
$env:FISHFARM_DATABASE_URL = "sqlite:///C:/Users/User/AppData/Local/Temp/finora_dev/dev.db"
..\..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

The example points to a disposable local development file outside the repository. The
runtime guard resolves the URL canonically, rejects protected/ambiguous/unsupported
targets before engine creation, and revalidates the target before every connection.
Leave this terminal running. The API binds only to `127.0.0.1`.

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
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\desktop"
npm run dev
```

This starts the Vite dev server on `http://127.0.0.1:5173` and then launches Electron.
The window loads the React shell and calls the real FastAPI health endpoint.

The Overview screen shows one of three states:

- **Checking backend connection…** — the request is in flight.
- **Connected to backend** — the API returned a valid health response.
- **Backend unavailable** — the request failed, timed out, or returned an invalid payload.

Click **Check again** to retry. To verify the disconnected state, stop the backend
terminal with `Ctrl+C`, then click **Check again**. The UI must not show connected.

## 5. Stop everything

Use `Ctrl+C` in the desktop terminal and in the backend terminal. Close the Electron
window if it is still open. Do not leave extra dev servers or background services
running.

## 6. SQLite connection check

Set an explicit disposable target in the same terminal before running the check:

```powershell
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\api"
$env:FISHFARM_DATABASE_URL = "sqlite:///C:/Users/User/AppData/Local/Temp/finora_dev/dev.db"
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
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\api"
..\..\.venv\Scripts\python.exe -m pytest -q
..\..\.venv\Scripts\python.exe -m ruff check .
```

Frontend, from `apps\desktop`:

```powershell
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\desktop"
npm run lint
npm run typecheck
npm test
npm run build
```

The automated UI verification harness loads the built renderer and prints the visible
health state plus a temporary screenshot path:

```powershell
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\desktop"
npm run verify:health
```

Run it once with the backend running and once with the backend stopped. It uses the
real `http://127.0.0.1:8000/api/v1/health` endpoint and never fakes a connection.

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
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\api"
$env:FISHFARM_DATABASE_URL = "sqlite:///C:/Users/User/AppData/Local/Temp/finora_dev/dev.db"
$env:FINORA_LIVE_DATABASE_URL = "sqlite:///C:/Users/User/AppData/Local/FINORA/live_demo.db"
$env:FINORA_LIVE_STREAM_ENABLED = "1"
$env:FINORA_LIVE_STREAM_INTERVAL_SECONDS = "5"
..\..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — check the stream from the command line.**

```powershell
(Invoke-RestMethod http://127.0.0.1:8000/api/v1/live/stream-status).data_freshness
```

Expected: `fresh` while the stream runs. Stop terminal 1 and wait longer than
the stale window (`max(15 s, 3 x interval)`); a new backend reports `stale`.

**Terminal 3 — start the desktop UI.**

```powershell
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\desktop"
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
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\desktop"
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
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\api"
$env:FISHFARM_DATABASE_URL = "sqlite:///C:/Users/User/AppData/Local/Temp/finora_dev/dev.db"
$env:FINORA_LIVE_DATABASE_URL = "sqlite:///C:/Users/User/AppData/Local/FINORA/live_demo.db"
$env:FINORA_LIVE_STREAM_ENABLED = "0"
..\..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

In a second terminal:

```powershell
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\api"
$env:FINORA_LIVE_DATABASE_URL = "sqlite:///C:/Users/User/AppData/Local/FINORA/live_demo.db"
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
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\desktop"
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
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\desktop"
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
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\desktop"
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
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\desktop"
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
cd "C:\Users\User\Desktop\College\TechExpo 2027\apps\desktop"
npm run build
npm run verify:replay
```

The script opens replay, steps, seeks, plays, pauses and jumps to the end. It
writes `%TEMP%\a5-replay-start.png`, `a5-replay-mid.png` and `a5-replay-end.png`.

Evidence for this task is in `docs/audits/A5/`.

## 8. Folder structure

```text
apps/
  api/                  FastAPI service and backend tests
    app/
      api/v1/           Versioned REST routes
      schemas/          Pydantic response models
      config.py         Local settings with no default database target
      db.py             Canonical SQLite resolver, guarded runtime engine, connection check
      main.py           FastAPI application, startup logging and engine disposal
    tests/              Pytest health and database checks
  desktop/              Electron + React + TypeScript + Vite client
    electron/           Main process and restricted preload bridge
    src/                React renderer, health client, styles, unit test
    scripts/            Local Electron health-state verification harness
docs/
  architecture/         Proposed domain schema (not approved, not created)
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
