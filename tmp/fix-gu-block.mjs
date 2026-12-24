import { readFileSync, writeFileSync } from "node:fs";

const enPath = process.env.REPO_ROOT
  ? `${process.env.REPO_ROOT}/apps/desktop/src/i18n/messages/en.ts`
  : "apps/desktop/src/i18n/messages/en.ts";
const guPath = process.env.REPO_ROOT
  ? `${process.env.REPO_ROOT}/apps/desktop/src/i18n/messages/gu.ts`
  : "apps/desktop/src/i18n/messages/gu.ts";

const enRaw = readFileSync(enPath, "utf8");
const guRaw = readFileSync(guPath, "utf8");

const enKeys = [...enRaw.matchAll(/"([^"]+)":\s*"([^"]*)"/g)]
  .map((m) => ({ k: m[1], v: JSON.parse(`"${m[2].replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")}"`) }))
  .filter((m) => m.k.startsWith("scenario."));

const guSet = new Set([...guRaw.matchAll(/"([^"]+)":\s*"([^"]*)"/g)].map((m) => m[1]));

const missing = enKeys.filter((m) => !guSet.has(m.k));
console.log(`gu.ts missing scenario keys: ${missing.length}`);

const guLines = guRaw.split("\n");
let anchor = guLines.findIndex((l) => l.includes('"scenario.kicker"'));
if (anchor < 0) {
  console.error("scenario anchor not found in gu.ts");
  process.exit(1);
}

const out = [...guLines.slice(0, anchor + 1), ...missing.map((m) => `  "${m.k}": "${m.v}",`), ""].join("\n") + guRaw.slice(guRaw.split("\n").slice(anchor + 1).findIndex((l) => l.trim() === "") + anchor + 1);

writeFileSync(guPath, out, "utf8");
console.log(`wrote ${missing.length} keys into gu.ts`);
