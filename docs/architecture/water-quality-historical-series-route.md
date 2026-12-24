# Decision record — read-only historical water-quality series route

**Status:** APPROVED for implementation (Task 7 follow-up, 2026-12-21). Implemented in Tasks 8 and 10–12; documentation reconciled with current code and tests in Task 13 (2026-12-21). The owner-approved QC mapping record and current runtime handling of `flyover_window` conflict; see Section 3.5.
**Scope:** Track A (Laptop A) desktop and local API only. No Track B change.
**Related:** Task 8 historical water-quality vertical slice, Task 10 pH zero-value QC audit, Task 11 chart readability implementation, Task 12 dense zero-lane refinement, A4.2 alert framework, A4.3 historical alert preview, owner-approved latest-value validity policy, owner-approved source QC flag mapping.

## 1. Decision

Add one additive, read-only Track A internal route to the existing `/api/v1` API:

```text
GET /api/v1/water-quality/historical-series?pond_id=<id>
```

This is a Track A internal read-only desktop API. It is not the approved
Track A–B v1.0.0 snapshot contract and is not a Track B payload. Track B must
not consume this response directly. If Track B later needs these readings,
use a separate adapter that emits the existing v1.0.0 envelope.

The A4.3 route `/api/v1/alerts/historical-preview`, its schema
`apps/api/app/schemas/alerts.py`, and the desktop parser
`apps/desktop/src/lib/alertsContract.ts` stay unchanged.

## 2. Why

- The A4.3 summary route returns counts only. It cannot show a reading value,
  its QC label or its original timestamp.
- The approved FWI historical archive is already verified in one pass by
  `get_verified_historical_pond_series` (`apps/api/app/alerts/completeness.py`).
  The new route reuses that accessor and adds no new data source.
- No database, migration, threshold, forecast, weather or scenario work is
  needed.
- The desktop displays the readings with inline SVG and React; no chart
  library dependency is added.

## 3. Contract rules and current implementation

### 3.1 Implementation map

- API route: `apps/api/app/api/v1/water_quality.py`
- Response schema: `apps/api/app/schemas/water_quality.py`
- Verified historical accessor: `get_verified_historical_pond_series` in
  `apps/api/app/alerts/completeness.py`
- Desktop client: `fetchWaterQualitySeries` in `apps/desktop/src/api/client.ts`
- Desktop parser: `parseWaterQualitySeries` in
  `apps/desktop/src/lib/waterQualitySeries.ts`
- Desktop panel and chart: `apps/desktop/src/components/WaterQualityPanel.tsx`
  and `apps/desktop/src/components/WaterQualityPanel.module.css`
- Focused tests: `apps/api/tests/test_water_quality_series_api.py`,
  `apps/desktop/src/api/client.test.ts`,
  `apps/desktop/src/lib/waterQualitySeries.test.ts`, and
  `apps/desktop/src/components/WaterQualityPanel.test.tsx`

### 3.2 Route and historical-only semantics

- Input: only one `pond_id` query parameter (1–200 characters). A missing,
  blank or whitespace-only `pond_id`, an extra query key, or a duplicate
  `pond_id` is rejected with 422. Unknown pond IDs return 404; verification or
  evidence failures return 503 with a generic message.
- Read-only. Every request re-verifies the pinned archive, manifest and
  inventory in one pass. No caching.
- Fixed response identity: `data_mode = "historical_replay"`,
  `is_live = false`. The response describes recorded history only; it is not
  live sensor monitoring. No stale threshold or stale state is invented.
- The response fields are limited to `pond_id`, `data_mode`, `is_live`,
  `source`, `timestamp_clock`, `available_pond_count`, `record_count`,
  `latest` and `records`. `source` exposes approved provenance labels only.
  The response carries no proof, signature, hash field, local file or archive
  path, traceback or internal verification detail.
- `records` contains every verified record in original source order and
  unchanged source timestamp text.
- `latest` contains three entries in fixed order: dissolved oxygen
  (`dissolved_oxygen_mg_l`), pH (`ph`) and temperature (`temperature_c`).
- The desktop panel shows the non-live banner `HISTORICAL REPLAY — NOT LIVE`,
  the data mode, record count, verified pond count, source labels and original
  timestamps. It does not claim a live connection or a stale state.

### 3.3 Timestamp semantics

- Preserve original source timestamp text byte-for-byte in
  `records[].timestamp`, `latest[].timestamp` and
  `latest[].tied_values[].timestamp`. The API and desktop do not reformat,
  parse for display or timezone-shift timestamp text.
- The server validates the exact source format (`YYYY-MM-DD HH:MM:SS`) only to
  find the newest valid source timestamp for `latest`. All records remain in
  the response; a series with no valid source timestamp returns `latest`
  status `no_reading` for each parameter.
- `timestamp_clock` is fixed at
  `{ "label": "IST", "timezone_status": "unverified" }`. `IST` is the source
  header clock label. It is not a verified timezone conversion or UTC offset.
  The UI labels it as the source clock with unverified timezone and applies no
  timezone conversion.
- Chart axis start and end labels use the original first and last record
  timestamp text, not reformatted labels.

### 3.4 Latest-value eligibility

Eligibility is evaluated independently for each parameter using the
owner-approved latest-value validity policy. The newest valid source timestamp
is selected, and readings at that timestamp are considered for each parameter.

A latest entry has one of four statuses:

- `usable`: the newest reading has a valid source-format timestamp, a present
  measurement that parses as a finite number without alteration, and final QC
  status exactly `PASS`. `value` is the numeric measurement, `qc_status` is
  `PASS`, and `tied_values` is empty.
- `unusable`: the newest reading has a missing or malformed measurement, or its
  final QC status is not `PASS` (`WARNING`, `FAIL`, `NO_FLAG_RECORDED`,
  unmapped/ambiguous or otherwise non-PASS). `value` is `null`; `qc_status` is
  the newest reading's final QC status where available; `qc_reason` explains
  the result. The route never falls back to an older row.
- `tie`: more than one reading shares the newest valid timestamp. `value` is
  `null`, `qc_status` is `null`, `timestamp` is the shared timestamp, and
  `tied_values` lists every reading at that timestamp with its value or `null`,
  QC status and timestamp. No reading is selected, averaged or collapsed.
- `no_reading`: the series has no valid source timestamp. `value`,
  `qc_status` and `timestamp` are `null`, `tied_values` is empty, and
  `qc_reason` explains the result.

`NO_FLAG_RECORDED` is never treated as `PASS` and is never a usable latest
value. `WARNING`, `FAIL`, missing or malformed readings, and other non-PASS
newest readings remain retained in history but are not presented as usable
latest values. Temperature uses timestamp QC only because the source has no
dedicated temperature probe QC column; DO and pH combine their measurement QC
with timestamp QC using the precedence
`FAIL > WARNING > PASS > NO_FLAG_RECORDED`. Unknown or missing QC labels fail
safe and are not usable. No numeric safety thresholds or biological safety
conclusions are defined by this route.

### 3.5 QC handling

- Historical series retain all records in source order, including questionable
  values and zero values. Each `records` entry exposes the original timestamp
  text, three measurement values (`number` or `null`), three per-cell QC
  statuses (`qc_do_status`, `qc_ph_status`, `qc_datetime_status`) and the exact
  raw flag text (`qc_do_raw`, `qc_ph_raw`, `qc_datetime_raw`). Per-record QC
  reasons are not a response field; `latest[].qc_reason` is exposed only on
  latest-value entries.
- Source QC flags apply to individual measurement cells, not automatically to
  an entire row. The final per-parameter QC used for latest-value eligibility
  combines measurement-cell QC with timestamp-cell QC for DO and pH;
  temperature uses timestamp-cell QC only.
- `NO_FLAG_RECORDED` stays `NO_FLAG_RECORDED`. It is never converted to
  `PASS` and is not a usable latest value. An empty or blank source QC cell
  maps to `NO_FLAG_RECORDED`. An unmapped or ambiguous non-empty source flag
  maps to `WARNING` with an explicit unmapped-flag reason and the raw flag
  preserved; it is not treated as `PASS`.
- Owner-approved source QC flag mapping record (2026-12-14):

| Source flag | Approved status |
| --- | --- |
| `time_gap_>20min` | WARNING |
| `DO_<0.1` | WARNING |
| `DO_jump_>2` | WARNING |
| `DO_>10_before_noon` | WARNING |
| `pH_out_of_range` | WARNING |
| `pH_jump_>1` | WARNING |
| `flyover_window` | PASS |

  If `flyover_window` occurs together with one or more warning flags for a
  measurement, WARNING takes priority for that measurement. No documented
  source flag is assigned automatic `FAIL`.
- **Implementation conflict recorded in Task 13:** the current runtime
  `apps/api/app/models/qc_rules.py` does not map `flyover_window` to `PASS`.
  It treats `flyover_window` as an unmapped non-empty flag and returns
  `WARNING` with an unmapped-flag reason while preserving the raw text.
  `apps/api/tests/test_a2_2_schema.py::test_flyover_window_conservative_handling`
  asserts that conservative WARNING behaviour, and
  `docs/audits/A2.4/A2.4_BLK-03_Flyover_Window_Decision_Proposal.md` records it
  as a pending decision proposal (A2.4 closure is PARTIAL). The route therefore
  reports `flyover_window` as `WARNING` in the current implementation, not
  `PASS`. This document does not silently choose between the approved mapping
  record and current code; reconciling them requires a separate owner decision
  and code change.
- No derived runtime flag is exposed by this route or the desktop contract.
  The data-preparation module `apps/api/app/data_prep/fwi_water_quality.py`
  defines `ZERO_VALUE_DOCUMENTED_EQUIPMENT_ARTIFACT` for zero values, but the
  verified accessor, route schema and desktop parser do not expose or read that
  derived flag.

### 3.6 Zero-value policy and chart presentation (Tasks 10–12)

- Exact zero values are preserved in the API and desktop data. They are not
  filtered, discarded, deduplicated, aggregated, averaged or converted to
  `null`.
- Source documentation (Task 10) describes some exact zero readings as
  zero-value equipment artifacts. That is documented interpretation, not
  independent proof of the cause of every zero reading.
- The zero-value handling and chart rendering below are desktop presentation
  behaviour. The API supplies records and QC fields; it does not return lane
  layout, row numbers or chart coordinates.

#### pH zero-value lane

- For the pH chart only, exact zero values are displayed in a clearly labelled
  off-scale zero lane at their original x/time positions. The numeric pH axis
  is calculated from non-zero pH observations only and uses padding: 8% of the
  value span per side for varied non-zero values, and 5% padding when all
  non-zero values are equal. If every pH observation is zero, the numeric axis
  uses a labelled safe 0–1 fallback that is not a measured range.
- The trend line breaks at each zero observation. Null pH values remain gaps
  and also break the line; they are not converted to zero.
- Zero observations remain source-QC `WARNING` markers with a non-colour cue:
  a triangle. `FAIL` uses a square; other statuses use circles. The legend
  includes the QC labels and marker shapes.
- Every zero marker keeps its exact original x coordinate and timestamp
  position, including in dense clusters. Dense-lane stacking may change
  vertical display position only. Stacking rows are display-only and do not
  represent water-quality measurements.
- Dense-zero display (Task 12): the `ara2_ca187575` pH series has 495 zero
  observations at indices 3711–4205 of 4206 records. They are represented by
  495 separate markers with 495 distinct rendered x positions across 65
  display rows, and the component renders one scrollable detail-list row per
  zero observation. The single-zero `ara2_0677080b` view has one zero
  observation, one warning triangle, one lane row and no unnecessary extra lane
  height.
- Each zero marker has an accessible name and tooltip text containing its
  exact timestamp, value and QC status. The lane and component notes state that
  all zero observations are individually retained and that vertical spacing is
  for visibility only and is not a water-quality measurement. The detail list
  shows each zero observation's original timestamp, pH value 0, QC status and
  raw pH QC flag text; it does not replace, merge or average the chart markers.
  The component does not claim to read a runtime derived zero-artifact flag.

#### DO and temperature charts

- DO and temperature charts keep their original behaviour: exact zero values
  remain on their numeric axis and in the trend line; no zero lane, dense zero
  stacking or zero detail list is added for those parameters. Null values
  remain gaps. Existing chart empty-state handling is unchanged.
- Charts use inline SVG in React with no chart library dependency.

### 3.7 Desktop client, parser and presentation boundaries

- `fetchWaterQualitySeries` (`apps/desktop/src/api/client.ts`) sends a GET
  request to `/api/v1/water-quality/historical-series` with only the encoded
  `pond_id` query parameter, an `Accept: application/json` header and the
  caller's abort signal. Non-OK HTTP responses, invalid JSON and contract
  mismatches become distinct desktop errors.
- `parseWaterQualitySeries` (`apps/desktop/src/lib/waterQualitySeries.ts`)
  strictly validates the response shape: exact keys, `data_mode:
  "historical_replay"`, `is_live: false`, `timestamp_clock` label `IST` with
  `unverified` timezone status, fixed parameter order in `latest`, original
  timestamp format, and a record count that matches the records. Extra fields
  and non-historical or live claims are rejected.
- `WaterQualityPanel.tsx` renders the form, loading/empty/error states,
  latest-value cards (usable value, unusable message, tie list with every tied
  value and timestamp, or no-reading message), the historical trend chart and
  source/licence text. It displays `HISTORICAL REPLAY — NOT LIVE` and a
  safe-use note that the panel is recorded history only, not live monitoring,
  diagnosis, forecast or treatment recommendation.

## 4. Out of scope

- Live sensor data, staleness rules, alert thresholds, alert states.
- Offline or cached demo data.
- A verified-pond selector list.
- Chart library installation (the desktop uses inline SVG).
- Track B consumer changes. This route is not a Track B payload; if Track B
  later needs these readings, use a separate adapter that emits the existing
  v1.0.0 envelope.

## 5. Owner approval

This record is the written owner decision requested by the Task 7 audit
(Section D, decision 3). Any later change to this schema needs a new record.
The Task 13 reconciliation updates this document to match implemented
behaviour and tests and records the unresolved `flyover_window` mapping
conflict in Section 3.5; it does not change the approved route schema or
policy.
