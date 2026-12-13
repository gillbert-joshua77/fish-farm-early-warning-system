# Proposed domain schema — awaiting owner review

**Status: PROPOSED — NOT APPROVED. No domain tables have been created. No Alembic
migration has been generated or run.**

This document is a starting proposal for the local SQLite database. It is not a binding
schema. Gillbert must review it before any domain table or migration is implemented.
Names, columns, constraints, and relationships may change during that review.

## 1. Scope of the proposal

The proposal covers the data needed by later approved phases:

- pond identity;
- water-quality readings;
- forecasts;
- warning/risk records;
- evidence events.

It deliberately excludes authentication, users, sensors, weather-provider payloads,
model-training artefacts, insurance documents, and any mortality or disease prediction.
Those areas need separate review if they are ever approved.

## 2. Conventions

- All timestamps are stored as UTC ISO 8601 text (for example
  `2026-12-11T14:05:00Z`). Local display conversion happens in the UI.
- Values are stored with an explicit unit. The application must not infer a unit from
  the column name alone.
- Every record that can represent different data modes carries a `source_kind` value:
  `real_sensor`, `historical_replay`, or `scenario_simulation`.
- Forecasts remain forecasts. Simulated values remain simulated. The database does not
  silently promote one mode to another.
- No table stores passwords, API keys, tokens, or other secrets.
- SQLite foreign keys should be enabled per connection when domain tables are approved.
- Alembic is the migration tool, but migrations begin only after this proposal is
  approved and a later phase authorises them.

## 3. Proposed tables

### 3.1 `ponds`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | integer, primary key | Local surrogate key. |
| `name` | text, not null | Human-readable pond label. |
| `location_label` | text, nullable | Optional farm/village label; no precise coordinates required. |
| `notes` | text, nullable | Free-text operational notes. |
| `created_at` | text, not null | UTC ISO 8601 creation timestamp. |

### 3.2 `water_quality_readings`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | integer, primary key | Local surrogate key. |
| `pond_id` | integer, not null, FK → `ponds.id` | Reading belongs to one pond. |
| `observed_at` | text, not null | UTC ISO 8601 measurement timestamp. |
| `parameter` | text, not null | For example `dissolved_oxygen`, `ph`, `water_temperature`. |
| `value` | real, not null | Numeric reading. |
| `unit` | text, not null | For example `mg/L`, `pH`, `°C`. |
| `source_kind` | text, not null | `real_sensor`, `historical_replay`, or `scenario_simulation`. |
| `source_ref` | text, nullable | File, device, or scenario reference; no raw dataset content. |
| `quality_flag` | text, nullable | For example `ok`, `missing`, `suspect`, `out_of_range`. |
| `ingested_at` | text, not null | UTC ISO 8601 local ingestion timestamp. |

Proposed uniqueness rule: `(pond_id, observed_at, parameter, source_kind)` identifies a
reading. The exact rule needs review because source files may contain legitimate
duplicates or revisions.

### 3.3 `forecasts`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | integer, primary key | Local surrogate key. |
| `pond_id` | integer, not null, FK → `ponds.id` | Forecast belongs to one pond. |
| `parameter` | text, not null | Forecasted water-quality parameter. |
| `issued_at` | text, not null | UTC ISO 8601 time the forecast was produced. |
| `target_at` | text, not null | UTC ISO 8601 time the forecast applies to. |
| `horizon_hours` | integer, not null | For example 12, 24, or 48. |
| `predicted_value` | real, not null | Forecast value. |
| `unit` | text, not null | Unit of the forecast value. |
| `model_name` | text, not null | Model identifier. |
| `model_version` | text, not null | Version or run identifier. |
| `source_kind` | text, not null | Keeps replay/simulation provenance explicit. |
| `created_at` | text, not null | UTC ISO 8601 record creation timestamp. |

The later model-evaluation work will decide whether error metrics belong in this table,
a separate evaluation table, or both.

### 3.4 `alerts`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | integer, primary key | Local surrogate key. |
| `pond_id` | integer, not null, FK → `ponds.id` | Alert belongs to one pond. |
| `parameter` | text, not null | Parameter that triggered the alert. |
| `risk_level` | text, not null | Proposed values: `normal`, `caution`, `warning`, `critical`. |
| `starts_at` | text, not null | UTC ISO 8601 start of the risk window. |
| `expected_at` | text, nullable | UTC ISO 8601 expected event time, if known. |
| `reason` | text, not null | Explainable rule or forecast reason. |
| `source_kind` | text, not null | Data mode behind the alert. |
| `created_at` | text, not null | UTC ISO 8601 record creation timestamp. |
| `acknowledged_at` | text, nullable | UTC ISO 8601 acknowledgement timestamp. |

Thresholds and risk categories are not defined in A1. They require a later approved
phase and documented caveats.

### 3.5 `evidence_events`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | integer, primary key | Local surrogate key. |
| `pond_id` | integer, not null, FK → `ponds.id` | Event belongs to one pond. |
| `event_type` | text, not null | For example `observation`, `alert`, `action`, `incident`, `note`. |
| `occurred_at` | text, not null | UTC ISO 8601 event time. |
| `summary` | text, not null | Short human-readable summary. |
| `details_json` | text, nullable | Structured detail as JSON, if needed. |
| `source_kind` | text, not null | Data mode associated with the event. |
| `linked_reading_id` | integer, nullable, FK → `water_quality_readings.id` | Optional link. |
| `linked_forecast_id` | integer, nullable, FK → `forecasts.id` | Optional link. |
| `linked_alert_id` | integer, nullable, FK → `alerts.id` | Optional link. |
| `created_at` | text, not null | UTC ISO 8601 record creation timestamp. |

The evidence log must never fabricate missing evidence. Original attachments and source
references must be preserved if attachment support is later approved.

## 4. Explicit non-goals for this proposal

- No fish mortality prediction.
- No disease diagnosis.
- No economic-loss estimates.
- No sensor/device registry.
- No user accounts or authentication.
- No cloud sync.
- No raw FWI dataset content in the database during A1.

## 5. Approval gate

Before implementation:

1. Gillbert reviews this proposal.
2. The review record confirms the accepted entities, fields, units, constraints, and
   source-mode rules.
3. A later phase authorises Alembic setup and migration creation.
4. Only then are tables created and tested.

Until that approval is recorded, the only database action in this repository is the
harmless `SELECT 1` connection check in `apps/api/app/db.py`.
