# A5-MVP-02 — Historical pond replay controls

Date: 2026-12-23. Laptop A / Track A only. Task: add a read-only replay cursor and
play/pause controls to the existing historical pond water-quality panel.

## 1. Repository state

| Item | Before | After |
| --- | --- | --- |
| Root | `C:/Users/User/Desktop/College/TechExpo 2027` | same |
| Branch | `main` | `main` |
| HEAD | `604bd50` | `604bd50` |
| Worktree entries | 82 | 86 (new untracked files and folders only) |

No Git write command was used: no add, commit, push, reset, checkout, clean,
stash, restore, rebase, cherry-pick or branch change. All inherited modified and
untracked files are preserved.

## 2. Files

Created:

- `apps/desktop/src/lib/replay.ts` — pure replay timeline and playback state.
- `apps/desktop/src/lib/replay.test.ts` — 19 pure logic tests.
- `apps/desktop/src/components/ReplayControls.tsx` — replay controls UI.
- `apps/desktop/src/components/ReplayPanel.module.css` — control styles.
- `apps/desktop/src/components/ReplayControls.test.tsx` — 8 render tests.
- `apps/desktop/src/components/HistoricalReplay.test.tsx` — 8 integration tests.
- `apps/desktop/scripts/verify-replay.cjs` — bounded Electron runtime check.
- This report.

Modified:

- `apps/desktop/src/components/WaterQualityPanel.tsx` — replay state in
  `WaterQualityResults`; the chart receives the visible prefix; latest cards hide
  during replay; replay notes.
- `apps/desktop/src/i18n/messages/{en,gu,ta}.ts` — 32 new `wq.replay.*` keys.
- `apps/desktop/package.json` — `verify:replay` script.
- `docs/development.md` — new section 7f.

No backend file, schema, route, database, migration, dependency or contract file
was changed.

## 3. Where replay appears

Historical Analytics page → `WaterQualityPanel` → after a pond loads,
`WaterQualityResults` shows the replay section directly below the pond meta line
and above the chart parameter selector. The static archive view stays when
replay is off.

## 4. Timestamp and chronology audit

Format from the existing endpoint: `YYYY-MM-DD HH:MM:SS`, fixed width, with
`timestamp_clock = {label: "IST", timezone_status: "unverified"}`. Because the
format is fixed width and big-endian, string comparison equals chronological
comparison. The replay code never builds a `Date` and never applies a timezone.

Audit of two real responses from the existing read-only route
(`GET /api/v1/water-quality/historical-series`, no raw archive access):

| Pond | Records | Parseable | Non-decreasing | Malformed | Duplicate timestamp groups |
| --- | --- | --- | --- | --- | --- |
| `ara2_0677080b` | 3,042 | yes | yes | 0 | 0 |
| `ara2_0f143c64` | 4,470 | yes | yes | 0 | 0 |

No missing-record or out-of-order case was seen. Duplicate timestamps are still
handled, and that path has unit tests.

## 5. Cursor, playback and fallback behaviour

- Enter replay: paused at step 1 of N, at the first source timestamp.
- Play: one step per 900 ms (`REPLAY_STEP_MS`), implemented with one timer per
  state change. Playback stops at the last step and pauses itself.
- Pause, previous, next, return-to-beginning, jump-to-end and slider seek are
  pure state helpers in `lib/replay.ts`.
- Equal adjacent timestamps form one step; `recordsIncluded` counts the whole
  prefix, so all records at that timestamp appear together in source order.
- Ambiguous or unsafe timelines: `buildReplayPlan` returns
  `empty`, `malformed_timestamp` or `out_of_order`. Replay then shows
  `Historical replay is unavailable for this series.` plus the reason, and no
  controls. Source records are not touched.
- The panel shows the selected original timestamp, `IST (timezone unverified)`,
  the included record count, the step number and the records at that timestamp.

## 6. No future-data leakage

- The chart receives `recordsThroughStep(...)`, a prefix slice of the source
  rows. Nothing else reaches `buildChart`, so domain, markers, zero lane, axis
  labels, tooltips and notes are computed from the prefix only.
- Latest-value cards are hidden during replay with an explicit note. No
  replay-scoped latest value is calculated, so no future value can appear.
- Tests: prefix length equals the step count at every step; no later timestamp
  string appears in the rendered chart; the numeric axis stays inside the prefix
  range even when a later record is far outside it; point count equals the
  prefix count.

## 7. Tests

| Command | Result | Exit |
| --- | --- | --- |
| `npx vitest run src/lib/replay.test.ts src/components/ReplayControls.test.tsx src/components/HistoricalReplay.test.tsx` | 35 passed (3 files) | 0 |
| `npx vitest run src/components/WaterQualityPanel.test.tsx src/components/HistoricalReplay.test.tsx src/components/ReplayControls.test.tsx src/lib/replay.test.ts src/i18n/dictionaries.test.ts` | 70 passed (5 files) | 0 |
| `NODE_OPTIONS=--max-old-space-size=4096 npx vitest run --maxWorkers=1` | 272 passed (31 files) | 0 |

Coverage map: paused entry (1), play advance and pause (2), previous/next
boundaries (3), slider seek (4), duplicate timestamps (5), prefix-only records
(6), no future influence (7), malformed and out-of-order fallback (8), original
timestamp text and unverified clock (9), QC and pH zero lane preserved (10),
empty/loading/error states (11), existing parser and chart tests (12), no weather
in replay (13), no forecast/alert/database/contract change (14).

Note: one plain `npx vitest run` attempt ended in a Node heap out-of-memory crash
in this environment while running all 31 files in parallel. The same suite passes
with one worker and a larger heap, as listed above. The crash is environmental;
no test failed.

## 8. Lint, typecheck, build, runtime

| Command | Result | Exit |
| --- | --- | --- |
| `npm run lint` | no problems | 0 |
| `npm run typecheck` | no errors | 0 |
| `npm run build` | built, 80 modules | 0 |
| `npm run verify:replay` | checks passed | 0 |

Runtime evidence, built app with the real backend on `127.0.0.1:8000`, pond
`ara2_0677080b`:

| Point | Cursor | Records included | Step | Chart points | Axis end |
| --- | --- | --- | --- | --- | --- |
| Before replay | — | — | — | 3,042 | 2026-01-30 23:45:00 |
| Start | 2025-12-14 02:15:00 | 1 of 3,042 | 1 of 3,042 | 1 | 2025-12-14 02:15:00 |
| Mid (slider) | 2026-01-07 06:00:00 | 1,521 of 3,042 | 1,521 of 3,042 | 1,521 | 2026-01-07 06:00:00 |
| After one play tick and pause | 2026-01-07 06:15:00 | 1,522 of 3,042 | 1,522 of 3,042 | 1,522 | 2026-01-07 06:15:00 |
| End | 2026-01-30 23:45:00 | 3,042 of 3,042 | 3,042 of 3,042 | 3,042 | 2026-01-30 23:45:00 |

Before replay: 3 latest cards, no replay banner, `data-replay-active="false"`.
At start: previous disabled, next enabled, pause disabled, latest cards 0.
At end: next, jump-to-end and play disabled, previous enabled.
Screenshots: `%TEMP%\a5-replay-start.png`, `%TEMP%\a5-replay-mid.png`,
`%TEMP%\a5-replay-end.png`.

## 9. Preservation confirmations

- Original timestamp strings are kept byte-for-byte in the data, the readout and
  the chart labels. The clock stays `IST (unverified)`.
- Source order is never sorted, deduplicated, interpolated or merged. Replay only
  slices a prefix.
- Every record, raw value, zero value, QC status and raw QC flag is retained.
- pH zero-lane behaviour is unchanged: off-scale lane, line breaks at zero,
  warning triangles, distinct positions. The existing dense-zero tests
  (`ara2_ca187575`, 495 zeros) still pass, and a prefix test confirms a later
  zero does not appear at an earlier cursor.
- Weather, forecast, alert, FWI, database and A–B contract code were not changed.
  Replay shows no weather values and states that historical weather context is
  unavailable.

## 10. Limitations

- Playback cadence is fixed at 900 ms per recorded timestamp. It is not a
  real-time clock.
- Latest-value cards are hidden during replay, not recalculated. This is the
  chosen safe option.
- Duplicate timestamps were not present in the two audited ponds; that handling
  is covered by unit tests only.
- Gujarati and Tamil replay strings are draft and not reviewed by a fluent
  speaker.
- Replay state is local to the loaded series and resets when a new series loads.
