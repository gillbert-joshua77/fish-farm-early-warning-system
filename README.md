# Fish Farm Early-Warning System — Tech Expo 2027

A farmer-facing desktop application for monitoring fish-farm water quality, generating
short-horizon forecasts, raising early warnings, and keeping evidence records. This repository
is **Track A — Laptop A** of the Parul University Tech Expo 2027 project.

> **Current status: Phase A0.2 — repository bootstrap only.**
> No application features are implemented. This repository currently contains a README,
> a `.gitignore`, and empty placeholder directories. No dependencies have been installed,
> no database exists, no services run, and no datasets are included.

## Purpose

The application is intended to help a farm operator see current water-quality conditions,
understand near-term risk, and keep a record of what was observed and what was advised.
It covers water-quality monitoring and associated risk — **not** fish mortality prediction
and **not** disease diagnosis.

## Data modes

The product keeps three data modes separate and clearly labelled at all times:

| Mode | Meaning |
| --- | --- |
| **Real Sensor Mode** | Measurements received from farm sensors/devices. |
| **Historical Replay** | Re-processing of recorded campaign data for demonstration and evaluation. |
| **Scenario Simulation** | User-adjusted or synthetic inputs used to explore "what if" situations. |

Forecasts are always labelled as forecasts, and simulated values are always labelled as
simulated. The three modes must never be blended without an explicit label.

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

## Approved technology baseline

The binding baseline is **Final Project Technology Architecture v1.0 (approved 9 December 2026)**.
At a high level:

- **Desktop shell:** Electron
- **Frontend:** React + TypeScript + Vite, CSS Modules + standard CSS, Recharts
- **Backend:** Python + FastAPI + Uvicorn, Pydantic, versioned REST API under `/api/v1/`
- **Data layer:** SQLite with SQLAlchemy 2 and Alembic migrations
- **Processing / ML:** Pandas + NumPy; scikit-learn, baseline-first and CPU-first
- **Weather context:** Open-Meteo through a provider adapter
- **Quality and tests:** Ruff + ESLint; Pytest, Vitest, Playwright
- **Packaging:** PyInstaller (Python) and electron-builder (desktop)
- **Source control and CI:** private GitHub repository, GitHub Actions

None of the above is installed or implemented yet. Technology choices are frozen and may only
change through the project's documented change-control process.

## Repository layout

```
apps/desktop/        Placeholder for the Electron + React desktop client
apps/api/            Placeholder for the Python FastAPI service
docs/architecture/   Placeholder for architecture decision records
tests/               Placeholder for cross-cutting test assets
```

Each directory currently holds only a `.gitkeep` file. No source code, manifests, schemas,
or runtime configuration exist yet.

## Python workflow

This machine uses the Python launcher and project virtual environments. Commands are run as
`py -m ...` inside a project virtual environment when the project reaches that phase.
No virtual environment exists yet, and the system `PATH` is intentionally unchanged.

## Scope boundaries for this phase

- No dependency, package, or software installation.
- No virtual environment creation.
- No dataset download, extraction, or commit.
- No application, ML, schema, API, or UI implementation.
- No Docker, WSL, cloud services, or infrastructure.
- No Laptop B / Unreal Engine work.

## Governance

Project plans, approvals, and execution evidence live in Notion under the Tech Expo 2027
workspace. The append-only Execution Ledger is the authoritative record of what was done,
by whom, and when. Local README content is descriptive only and does not replace those records.
