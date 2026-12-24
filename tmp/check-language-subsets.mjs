import { readFileSync, writeFileSync } from "node:fs";

const base = JSON.parse(readFileSync("apps/desktop/tsconfig.json", "utf8"));
const tmp = "tmp/tsc-i18n-subset-tsconfig.json";
const cfg = {
  ...base,
  compilerOptions: {
    ...base.compilerOptions,
    incremental: false,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  },
  include: ["apps/desktop/src/i18n/**/*.ts", "apps/desktop/src/i18n/**/*.tsx"],
  files: [
    "../apps/desktop/src/i18n/messages/en.ts",
    "../apps/desktop/src/i18n/messages/gu.ts",
    "../apps/desktop/src/i18n/messages/ta.ts",
    "../apps/desktop/src/i18n/types.ts",
    "../apps/desktop/src/i18n/useTranslation.ts",
  ],
};
writeFileSync(tmp, JSON.stringify(cfg, null, 2));

const { execSync } = await import("node:child_process");
try {
  execSync("npx tsc --noEmit -p " + tmp, { stdio: "inherit", maxBuffer: 5 * 1024 * 1024 });
  console.log("i18n subset typecheck OK");
} catch (e) {
  console.log("i18n subset typecheck FAILED");
  process.exit((e && (e).status) || 1);
}
