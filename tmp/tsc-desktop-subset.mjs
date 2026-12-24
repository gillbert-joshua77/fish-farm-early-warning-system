import { execFileSync } from "node:child_process";
import { basename, dirname, resolve } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";

const files = [
  "apps/desktop/src/i18n/messages/en.ts",
  "apps/desktop/src/i18n/messages/gu.ts",
  "apps/desktop/src/i18n/messages/ta.ts",
  "apps/desktop/src/i18n/useTranslation.ts",
  "apps/desktop/src/components/ScenarioContextSelector.tsx",
  "apps/desktop/src/components/WeatherPage.tsx",
];

const baseTsconfig = readFileSync("apps/desktop/tsconfig.json", "utf8");

// Build a temporary tsconfig that includes ONLY the files we care about, and no other project sources.
const tmp = resolve("tmp", "tsc-desktop-subset-tsconfig.json");
const tmpConfig = JSON.parse(baseTsconfig);
tmpConfig.files = files.map((f) => `../${f}`);
tmpConfig.compilerOptions = {
  ...tmpConfig.compilerOptions,
  incremental: false,
  noEmit: true,
  skipLibCheck: true,
  types: [],
};
writeFileSync(tmp, JSON.stringify(tmpConfig, null, 2));

try {
  execFileSync(
    "npx",
    ["tsc", "--noEmit", "-p", `file://${tmp}`],
    { stdio: "inherit", maxBuffer: 10 * 1024 * 1024 }
  );
  console.log("subset typecheck OK");
} catch (e) {
  console.log("subset typecheck FAILED");
  process.exit((e && (e).status) || 1);
} finally {
  try { writeFileSync(tmp, ""); } catch {}
}
