#!/usr/bin/env node
import { readFileSync } from "node:fs";

const files = {
  en: "apps/desktop/src/i18n/messages/en.ts",
  gu: "apps/desktop/src/i18n/messages/gu.ts",
  ta: "apps/desktop/src/i18n/messages/ta.ts",
};

function getKeys(path) {
  const source = readFileSync(path, "utf8");
  const keys = [...source.matchAll(/"([^"]+)"\s*:/g)].map((m) => m[1]);
  return new Set(keys);
}

const en = getKeys(files.en);
const gu = getKeys(files.gu);
const ta = getKeys(files.ta);

const errors = [];
for (const k of en) {
  if (!gu.has(k)) errors.push(`gu missing: ${k}`);
  if (!ta.has(k)) errors.push(`ta missing: ${k}`);
}
for (const k of gu) if (!en.has(k)) errors.push(`en missing (new in gu): ${k}`);
for (const k of ta) if (!en.has(k)) errors.push(`en missing (new in ta): ${k}`);

if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}

console.log(`i18n key coverage ok: en ${en.size}, gu ${gu.size}, ta ${ta.size}`);
process.exit(0);
