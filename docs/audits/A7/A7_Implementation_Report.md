# A7 — Live weather integration (Task 7)

Date: 2026-12-23. Track A, Laptop A only.

## Scope

WeatherAPI.com integration through the backend, a Weather dashboard in the
desktop app, a bounded cache, and a labelled simulated demo fallback. Weather
stays external context. It is not pond sensor data and it is not used by the
Task 6 forecast, the A4 alert thresholds or farmer guidance.

## Files

Created (backend):

- `apps/api/app/weather/__init__.py`
- `apps/api/app/weather/config.py`
- `apps/api/app/weather/provider.py`
- `apps/api/app/weather/cache.py`
- `apps/api/app/weather/service.py`
- `apps/api/app/schemas/weather.py`
- `apps/api/app/api/v1/weather.py`
- `apps/api/tests/test_weather.py`
- `apps/api/.env` (local placeholder only, ignored by Git)

Created (desktop):

- `apps/desktop/src/lib/weather.ts`
- `apps/desktop/src/lib/weather.test.ts`
- `apps/desktop/src/hooks/useWeather.ts`
- `apps/desktop/src/components/WeatherView.tsx`
- `apps/desktop/src/components/WeatherView.module.css`
- `apps/desktop/src/components/WeatherView.test.tsx`
- `apps/desktop/scripts/verify-weather.cjs`

Modified:

- `apps/api/app/config.py` (weather settings with non-`FISHFARM_` aliases)
- `apps/api/app/api/v1/router.py` (weather router)
- `apps/api/.env.example` (commented weather variables)
- `apps/desktop/src/api/client.ts` (`fetchWeather`)
- `apps/desktop/src/components/pages/WeatherPage.tsx` (real dashboard)
- `apps/desktop/src/components/shell/navigation.ts` (weather note label)
- `apps/desktop/src/i18n/types.ts` (two known weather error messages)
- `apps/desktop/src/i18n/messages/{en,gu,ta}.ts` (weather keys)
- `apps/desktop/src/App.shell.test.tsx` (weather pending-state test)
- `apps/desktop/package.json` (`verify:weather`)
- `docs/development.md` (sections 7e and 9)

## Endpoint and schema

`GET /api/v1/weather/current?location=<optional>`

- HTTP 200 with a full payload for live provider data, cached data, stale cached
  data and demo data.
- HTTP 400 for an empty, over-long or control-character `location`.
- The API key never appears in the payload, an error message or a log line.

Payload keys: `provider`, `location`, `current`, `forecast`, `units`,
`data_mode`, `data_status`, `is_live`, `is_simulated`, `is_pond_measurement`,
`provider_configured`, `fallback_reason`, `message`, `retrieved_at`, `cache`,
`limitations`, `note`, `separation_note`.

`data_mode` is `live_provider` or `simulated_demo`. `data_status` is `live`,
`cached`, `stale` or `demo`. `current.observed_at` is the provider observation
time in UTC. `retrieved_at` is our retrieval time. Demo data has both set to
null.

## Provider integration

- Endpoint: `https://api.weatherapi.com/v1/forecast.json` with `key`, `q`,
  `days`, `aqi=no`, `alerts=no`, `lang=en`.
- One request supplies current conditions and daily forecast.
- HTTP timeout default 5 s (allowed 1 to 15 s), enforced with `urllib`.
- Observation time uses the provider `last_updated_epoch` and is converted to
  UTC. If the epoch is missing, no observation time is shown.
- Units are metric: °C, km/h, mb, mm, %.
- Provider error categories: `provider_not_configured`, `invalid_location`,
  `rate_limited`, `unauthorized`, `timeout`, `network_error`, `provider_error`,
  `invalid_response`.
- The authenticated URL is never logged or included in an exception. Provider
  error bodies are read only to map the error code.

## Cache and polling

- Backend in-process cache, per location, case-insensitive key, maximum 8
  entries, thread-safe.
- TTL default 600 s. A fresh entry is returned with `data_status=cached` and the
  original `retrieved_at`. The provider is not called again inside the TTL.
- If the provider fails and an entry exists, it is served as
  `data_status=stale`, `cache.stale=true`, with the failure category in
  `fallback_reason`. Cached data older than 3600 s is dropped in favour of the
  demo payload.
- Desktop polls every 300 s with an 8 s request timeout. A failed poll keeps the
  last validated payload but shows the error state.

## Demo fallback

Deterministic fixed demo values, labelled `SIMULATED / DEMO WEATHER`. No provider
observation time and no retrieval time. `provider_configured=false` and
`fallback_reason=provider_not_configured` when the key is absent. The demo
payload keeps the separation note and the demo limitation.

## Verification evidence

Backend:

- `pytest tests/test_weather.py` — 33 passed (all provider HTTP mocked).
- Full backend suite — 353 passed, 4 pre-existing failures in
  `test_a2_3_load_disposable.py` (missing temp fixture), 1 skipped (symlink
  privilege). Same failures exist without this task.

Desktop:

- `npm run lint` — pass.
- `npm run typecheck` — pass.
- `npx vitest run` — 237 passed (28 files).
- `npm run build` — pass.

Runtime (built desktop app, real backend on 127.0.0.1:8000):

- No key: page shows `SIMULATED / DEMO WEATHER`, status `demo`, provider
  `WeatherAPI.com — not used for demo data`, observation and retrieval time
  `Not available for demo data`.
- Mocked provider response (local harness, no external request): page shows
  `LIVE WEATHER DATA`, status `cached`, observation time `2026-12-23T08:33:21Z`,
  retrieval time `2026-12-23T08:38:32Z`, cache `32s old`, units
  `°C · km/h · mb · mm`.
- Screenshots: `%TEMP%\a7-weather-page.png`,
  `%TEMP%\a7-weather-details.png`, `%TEMP%\a7-weather-demo-page.png`,
  `%TEMP%\a7-weather-demo-details.png`.

Live-provider verification: **passed** (2026-12-23). `WEATHERAPI_API_KEY` was
configured locally in `apps/api/.env`, the backend was restarted from `apps\api`,
and one controlled request to `GET /api/v1/weather/current` returned HTTP 200
with `provider_configured=true`, `is_live=true`, `is_simulated=false`,
`data_mode=live_provider`, `data_status=live`, `fallback_reason=null`, provider
`WeatherAPI.com`, location resolved to `Rajkot / Gujarat / India`, air
temperature `26.0 °C`, humidity `30 %`, wind `10.4 km/h N`, pressure
`1014 mb`, UV `4.1`, provider observation `2026-12-23T08:45:00Z`, retrieval
`2026-12-23T08:51:28Z`, and 3 forecast days. The desktop Weather page showed
`LIVE WEATHER DATA` with the same values. The second page load was served from
the backend cache (`cached`, 53 s old), so the provider was called once. The live
pond timeline still held 0 rows, and the Task 6 forecast stayed persistence-only
and unavailable with reason `no_input_observations`. Screenshots:
`%TEMP%\a7-weather-live-page.png`, `%TEMP%\a7-weather-live-details.png`.

## Limitations

- One live provider request was made for this verification. The API key was never
  printed, logged or included in any output.
- Gujarati and Tamil weather wordings are draft. They are not professionally
  verified.
- The cache is in-process only. A restart clears it.
- No weather values feed the forecast, thresholds or guidance. Weather-based
  modelling remains a separate future proposal.
- `apps/api/.env` is loaded only when the backend starts from `apps\api`.

## Confirmations

- Weather stays separate from the live pond timeline, the historical FWI archive
  and the Task 6 forecast. The backend route reads no pond database, and a test
  asserts the live store is never touched.
- The protected database `apps/api/var/fishfarm.db` was not opened, read, copied
  or modified.
- No Git write commands were run. No unrelated refactoring was done.
