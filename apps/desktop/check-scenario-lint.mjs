import { execSync } from "node:child_process";

// Fast lint pass for the files touched by A5-MVP-03. We lint these directly rather than the whole desktop
// tree so we can still get a signal here without running the full desktop lint/build/typecheck.
const files = [
  "apps/desktop/src/components/ScenarioContextSelector.tsx",
  "apps/desktop/src/components/ScenarioContextSelector.module.css",
  "apps/desktop/src/components/pages/WeatherPage.tsx",
  "apps/desktop/src/i18n/messages/en.ts",
  "apps/desktop/src/i18n/messages/gu.ts",
  "apps/desktop/src/i18n/messages/ta.ts",
].join(" ");

try {
  execSync(`npx eslint --no-error-on-unmatched-pattern ${files}`, {
    stdio: "inherit",
    env: { ...process.env, NODE_OPTIONS: "--max-old-space-size=4096" },
  });
  console.log("eslint targeted check: ok");
} catch (error) {
  console.error("eslint targeted check: failed");
  process.exit(1);
}
