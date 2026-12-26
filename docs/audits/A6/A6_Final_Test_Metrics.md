# FINORA — Task 6 Final Test-Split Metrics

**Task:** FINORA Task 6
**Date:** 2026-12-23
**Split evaluated:** Test only, once, after selection
**Selected method:** Persistence (chosen on train/validation only)
**Test used for model selection:** No
**ML model trained:** No

Test window: from `2026-01-22 00:00:00` onward, original source-clock timestamp
text. Samples whose origin and target fall in different splits are purged.

Full per-series MAE, RMSE, pair counts, missing-target counts and purge counts are
in `docs/audits/A6/A6_test_metrics.json`.

## A. Test metrics — persistence, mean across series (primary)

| Parameter | Horizon | Evaluated pairs | Series | Mean MAE | Mean RMSE | Pooled MAE | Pooled RMSE | Missing exact targets | Target ineligible |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| DO (mg/L) | 12 h | 8,452 | 16 | 6.889769 | 7.801457 | 6.867359 | 7.863445 | 1,688 | 1,074 |
| DO (mg/L) | 24 h | 7,756 | 16 | 1.355451 | 1.794450 | 1.326438 | 1.791451 | 2,712 | 746 |
| DO (mg/L) | 48 h | 6,120 | 16 | 1.713260 | 2.206073 | 1.737294 | 2.304332 | 4,477 | 617 |
| pH | 12 h | 9,199 | 16 | 0.158141 | 0.178872 | 0.154186 | 0.192529 | 1,719 | 520 |
| pH | 24 h | 8,364 | 15 | 0.036502 | 0.047829 | 0.036703 | 0.051440 | 2,726 | 348 |
| pH | 48 h | 6,617 | 15 | 0.046625 | 0.059143 | 0.045259 | 0.061328 | 4,543 | 278 |
| Temperature (°C) | 12 h | 9,616 | 16 | 1.011653 | 1.146294 | 1.009099 | 1.159443 | 1,775 | 531 |
| Temperature (°C) | 24 h | 8,738 | 16 | 0.228344 | 0.317246 | 0.222362 | 0.314897 | 2,829 | 355 |
| Temperature (°C) | 48 h | 6,910 | 16 | 0.348639 | 0.435825 | 0.348408 | 0.449732 | 4,730 | 282 |

Notes:

- Purged cross-boundary samples are zero inside the test split because no later
  boundary exists. Purging at the validation→test boundary is counted in the
  validation run.
- Candidate test origins per horizon are 11,214 (DO), 11,438 (pH) and 11,922
  (temperature).
- Per-series values are in the JSON under
  `parameters.<parameter>.horizons.<horizon>.methods.persistence.per_series`.

## B. Validation metrics used for selection (corrected run)

Source: `docs/audits/A3.3/policy_correction_2026-12-18/validation_metrics.json`.

| Parameter | Horizon | Persistence mean MAE | Simple trend mean MAE | Persistence mean RMSE | Simple trend mean RMSE |
|---|---:|---:|---:|---:|---:|
| DO (mg/L) | 12 h | 6.880670 | 19.812788 | 7.899023 | 27.193130 |
| DO (mg/L) | 24 h | 2.005022 | 34.923267 | 2.737750 | 50.228866 |
| DO (mg/L) | 48 h | 2.502930 | 73.375692 | 3.229947 | 101.860465 |
| pH | 12 h | 0.176264 | 2.050209 | 0.206797 | 2.792010 |
| pH | 24 h | 0.084661 | 4.105973 | 0.109755 | 5.585743 |
| pH | 48 h | 0.103952 | 8.512711 | 0.129900 | 11.188099 |
| Temperature (°C) | 12 h | 1.168445 | 6.002499 | 1.360102 | 9.897239 |
| Temperature (°C) | 24 h | 0.494633 | 10.803987 | 0.667435 | 17.084328 |
| Temperature (°C) | 48 h | 0.838805 | 22.301920 | 1.064359 | 39.282853 |

Persistence is better on both error measures in all nine groups. This is the whole
selection basis. The test split was not touched.

## C. Eligibility facts

- Rows: 72,750. Pond-series identities: 17.
- Duplicate pond-series/timestamp groups: 254 (512 rows, 258 excess).
- Source QC status counts: `NO_FLAG_RECORDED` 63,936, `WARNING` 8,814.
- Eligible rows: DO 63,989, pH 67,898, temperature 68,467.
- Zero-value cells: DO 131, pH 516, temperature 111. No zero was removed as an
  equipment artifact because no approved artifact list exists. Eligible zeros:
  DO 0, pH 0, temperature 105 (the others were excluded by QC or duplicates).

## D. Reproduce

From `apps/api`:

```text
../../.venv/Scripts/python.exe -m app.forecasting.final_evaluation ^
  --dataset "C:/Users/User/Documents/FINORA_Evidence/A2.4/A2.3-PREP/prepared_water_quality_readings.jsonl" ^
  --summary "C:/Users/User/Documents/FINORA_Evidence/A2.4/A2.3-PREP/dry_run_summary.json" ^
  --output-dir "C:/Users/User/AppData/Local/Temp/finora_a6_final/run_002"
```

The runner verifies both pinned SHA-256 values first, refuses an existing output
directory, and refuses a directory inside the repository.
