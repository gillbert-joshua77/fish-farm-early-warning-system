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
