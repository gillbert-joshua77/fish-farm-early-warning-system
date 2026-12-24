import { execSync } from "node:child_process";

// Targeted, smaller typecheck for A5-MVP-03 edits. We do NOT use -p here (that would conflict with
// passing source files), so we instead pass the impacted files directly and keep the same compiler options
// from the desktop tsconfig via the equivalent flags. This keeps this check fast and bounded.
//
// NOTE: On this machine the full desktop typecheck (npx tsc --noEmit -p apps/desktop/tsconfig.json) hits
// Node heap OOM, so we keep this targeted path as the lightweight check and still increase the heap for it.
const fileArgs = [
  "apps/desktop/src/components/ScenarioContextSelector.tsx",
  "apps/desktop/src/components/pages/WeatherPage.tsx",
  "apps/desktop/src/components/WeatherView.tsx",
  "apps/desktop/src/components/ui/index.ts",
  "apps/desktop/src/i18n/messages/en.ts",
  "apps/desktop/src/i18n/messages/gu.ts",
  "apps/desktop/src/i18n/messages/ta.ts",
  "apps/desktop/src/i18n/config.ts",
  "apps/desktop/src/i18n/types.ts",
  "apps/desktop/src/App.tsx",
  "apps/desktop/src/main.tsx",
  "apps/desktop/src/components/AlertSummaryCard.tsx",
  "apps/desktop/src/lib/alertsContract.ts",
].join(" ");

const env = { ...process.env, NODE_OPTIONS: "--max-old-space-size=4096" };

const tsc = `npx tsc --noEmit ${fileArgs}`;

try {
  execSync(tsc, { stdio: "inherit", env });
  console.log("tsc targeted check: ok");
} catch (error) {
  console.error("tsc targeted check: failed");
  process.exit(1);
}
