# FINORA — Task 6 Forecast Vertical Slice — Implementation Report

**Task:** FINORA Task 6 — DO, pH and temperature prediction vertical slice
**Track:** A — Laptop A
**Date:** 2026-12-23
**Status:** Delivered as an experimental slice. Not production validation.
**Test split:** Evaluated once, for the final report only, after selection.
**ML model trained:** No

---

## A. Repository state

Before and after this task:

- Repository root: `C:\Users\User\Desktop\College\TechExpo 2027`
- Branch: `main`
- HEAD: `604bd50065abceb53f2b3a1df2cb10f258ef3ef3`
- The inherited modified and untracked files were preserved. No Git write
  command was run (`add`, `commit`, `push`, `reset`, `checkout`, `clean`,
  `stash`, `restore`).
- `apps/api/var/fishfarm.db` was not opened, read, queried, copied, connected to,
  migrated or modified. No code path falls back to `FISHFARM_DATABASE_URL`.

## B. Dataset and provenance

| Check | Result |
|---|---|
| Campaign archive `Data-Campaign-Data-4cfa138e…zip` | present, SHA-256 `B13E8DA14B14A339F1ACD13A7F3658150E4E96E8E01AD5C728BB0A49EABDDE52` — matches the acquisition manifest |
| Farm archive `fwi-farm-data-india-2013b52d…zip` | present, SHA-256 `ACE4FB4433923371A984C0396D2CBD630C2D9533A9234FA3C39455F223E7BF17` — matches the manifest |
| Pond-series CSV files in the campaign snapshot | 17 |
| Pinned prepared JSONL | SHA-256 `52FA8E29…FC9B`, 72,750 rows — matches `EXPECTED_DATASET_SHA256` |
| Pinned dry-run summary | SHA-256 `31A31BB9…3E5B` — matches `EXPECTED_SUMMARY_SHA256` |
| Retracted Nellore file | not used |

Identity caveat: the 17 `ara2_*` values are pond-series identities. They are not
confirmed physical devices (A2.4 BLK-04). Historical series are never merged
into the active pond live timeline.

`docs/audits/A6/A6_dataset_verification.json` records the verification facts.

## C. Existing code audit and gaps found

A3.3 already provided:

- `eligibility.py` — per-parameter QC eligibility, duplicate-group exclusion,
  zero preservation, uncertain-flag reporting.
- `splits.py` — chronological train/validation/test split and cross-boundary
  purge.
- `baselines.py` — persistence and simple-trend baselines, exact target matching,
  no clipping.
- `evaluation.py` — per-series, mean-across-series and pooled MAE/RMSE.
- `experiment.py` — pinned-dataset verification and validation-only runner.

Gaps for Task 6:

1. No final test-split evaluation. The test split stayed untouched in A3.3.
2. No inference interface. Nothing could turn a small input window into a
   forecast with provenance and explicit ineligibility.
3. No forecast API. The desktop Forecast page was a placeholder.
4. The top-level `A3.3_Validation_Metrics.md` table is pre-correction. The
   corrected validation numbers are in
   `docs/audits/A3.3/policy_correction_2026-12-18/validation_metrics.json` and are
   used for the selection rationale here.

## D. Files created or modified

Backend, new:

- `apps/api/app/forecasting/final_evaluation.py` — final test-split evaluation of
  the selected baseline, with pinned-dataset verification and safe output rules.
- `apps/api/app/forecasting/inference.py` — pure inference for DO, pH and
  temperature. Explicit unavailable reasons. No I/O, no clock.
- `apps/api/app/schemas/forecast.py` — forecast response models.
- `apps/api/app/api/v1/forecast.py` — `GET /api/v1/forecast/live`.
- `apps/api/tests/test_forecast_inference.py`
- `apps/api/tests/test_forecast_api.py`
- `apps/api/tests/test_a3_3_final_evaluation.py`

Backend, modified:

- `apps/api/app/api/v1/router.py` — includes the forecast router.

Desktop, new:

- `apps/desktop/src/lib/forecasts.ts` — strict parser for the forecast response.
- `apps/desktop/src/hooks/useLiveForecasts.ts` — 15 s poll, 4 s timeout.
- `apps/desktop/src/components/ForecastPanel.tsx` and `.module.css`.
- `apps/desktop/src/lib/forecasts.test.ts`
- `apps/desktop/src/components/ForecastPanel.test.tsx`
- `apps/desktop/scripts/verify-forecast.cjs`

Desktop, modified:

- `apps/desktop/src/api/client.ts` — `fetchLiveForecasts`.
- `apps/desktop/src/components/pages/ForecastPage.tsx` — real forecast panel.
- `apps/desktop/src/App.shell.test.tsx` — forecast page expectation updated.
- `apps/desktop/src/i18n/messages/en.ts`, `gu.ts`, `ta.ts` — forecast keys.
- `apps/desktop/package.json` — `verify:forecast` script.

Docs:

- `docs/audits/A6/A6_Implementation_Report.md` (this file)
- `docs/audits/A6/A6_Final_Test_Metrics.md`
- `docs/audits/A6/A6_test_metrics.json`
- `docs/audits/A6/A6_dataset_verification.json`
- `docs/development.md` — section 7d.

No A4.2/A4.3 logic, threshold, QC mapping, completeness proof or historical
contract was changed.

## E. Policies in force

- Original records preserved. Duplicate pond-series/timestamp groups excluded.
- `PASS` eligible; `NO_FLAG_RECORDED` eligible with caution; `WARNING` and `FAIL`
  excluded.
- No documented equipment-artifact-zero list was supplied, so no zero was removed
  as an artifact. Zeros are preserved and reported.
- No interpolation or filling. Exact target matching only (`origin + horizon`).
- Chronological split by target timestamp: train before `2026-01-12`,
  validation `2026-01-12` to before `2026-01-22`, test from `2026-01-22`.
- Samples whose origin and target fall in different splits are purged.
- Selection used validation only. The test split was scored once afterwards.

## F. Model selection rationale (train/validation only)

On the corrected validation run, persistence had a lower mean-across-series MAE
and RMSE than simple trend for every parameter and every horizon (9 of 9
groups). Example values: DO 12 h 6.88 vs 19.81 mg/L; pH 12 h 0.176 vs 2.05;
temperature 12 h 1.168 vs 6.00 °C. See
`docs/audits/A3.3/policy_correction_2026-12-18/validation_metrics.json`.

Therefore persistence is the served method. Simple trend stays a benchmark and
is not served by the API. No test metric took part in this choice.

## G. Inference behaviour

`forecast()` returns a result with method, method label, model version, forecast
origin, horizon, target time, units, input window and input counts. It returns
`status="ok"` only when all of these hold:

- at least one observation is supplied;
- at least one observation has quality `ok` and a finite value;
- eligible observations are in timestamp order;
- an eligible observation exists at or before the forecast origin (`now`);
- the newest eligible observation is not older than 30 minutes from `now`
  (system input rule, not a biological threshold).

Otherwise `status="unavailable"` with one of these reasons: `no_input_observations`,
`no_eligible_observations`, `no_eligible_observation_at_or_before_origin`,
`input_stale`, `out_of_order_input`, `baseline_returned_no_prediction`,
`non_finite_prediction`. Unavailable results always have `value=null`.

Horizons 12, 24 and 48 hours are the only approved horizons. Unapproved horizons
raise `ValueError`.

## H. API behaviour

`GET /api/v1/forecast/live?horizon_hours=12`

- Reads only the configured live demo database (`FINORA_LIVE_DATABASE_URL`).
  Returns 503 when it is not configured.
- Always uses the configured active demo pond. No pond parameter exists.
- Returns three separate forecasts for DO, pH and temperature.
- States `data_mode="simulated_demo_stream"`, `is_simulated=true`,
  `is_physical_sensor=false`, `source_label="SIMULATED DEMO SENSOR STREAM"`,
  `is_experimental=true`, `selected_on_split="validation"` and the limitations.
- Rejects an unapproved horizon or method with 400.
- Never returns a number for an unavailable forecast.

## I. Desktop behaviour

- The Forecast page polls the endpoint and shows an experimental banner,
  method, model version, horizon selector, input window, generated time and three
  parameter cards.
- Forecast values are labelled "Forecast value, not a measured reading" and use a
  dashed card style. They are not part of the measured live-reading cards.
- The strict parser rejects payloads that are not labelled simulated and
  experimental, unknown methods, unapproved horizons, parameter reordering, or an
  unavailable forecast that carries a number.
- A forecast from a different horizon than the selected one is never shown.

## J. Limitations

1. The served input is the simulated demo stream. A demo forecast is a pipeline
   demonstration, not evidence about a real pond.
2. The baseline is simple. Persistence carries the last reading forward and gives
   no trend, diurnal or weather information.
3. DO and pH 12-hour persistence errors are the largest of the nine groups
   (see the test metrics).
4. Temperature has no dedicated source QC column; only timestamp QC applies.
5. Only 16 of 17 pond-series have pairs in the test metrics. `ara2_858b914c` ends
   on 2025-12-24, before the test window. pH at 24 h and 48 h has 15 series
   because `ara2_ca187575` has no evaluated pairs at those horizons. No synthetic
   data was added.
6. Source timestamp timezone status is unverified. All work treats the source text
   as naive source-clock time. Live inference uses naive UTC from the live
   database. These are separate clocks and are never mixed.
7. The 30-minute input-age rule is a data-quality rule for the demo. It is not a
   biological threshold and was not fitted.
8. The test split was evaluated once for this report. It must not be reused for
   tuning.
