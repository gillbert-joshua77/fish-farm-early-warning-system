import { readFileSync, writeFileSync } from "node:fs";

const path = "apps/desktop/src/i18n/messages/gu.ts";
const raw = readFileSync(path, "utf8");

// canonical English keys from en.ts — read the file text and extract the key list using the same parser the project uses.
function enKeys(path) {
  const t = readFileSync(path, "utf8");
  // en.ts is a single export const en = { ... } object with string values; we want its keys in declaration order.
  const obj = Object.fromEntries(
    [...t.matchAll(/^\s*"([^"]+)":\s*"((?:[^"\\]|\\.)*)",?\s*$/gm)].map((m) => [m[1], m[2]])
  );
  return obj;
}
const EN = enKeys("apps/desktop/src/i18n/messages/en.ts");

// parse current gu.ts keys/values naively (single-line key: "value", entries only)
const guEntries = new Map();
const lines = raw.split("\n");
for (const line of lines) {
  const m = line.match(/^\s*"([^"]+)":\s*"((?:[^"\\]|\\.)*)",?\s*$/);
  if (m) {
    guEntries.set(m[1], m[2]);
  }
}

const orderedKeys = Object.keys(EN);
const out = [
  "/**",
  " * Gujarati (gu) translation dictionary.",
  " *",
  " * DRAFT — FLUENT REVIEW REQUIRED: these translations are draft wording.",
  " */",
  'import type { TranslationKey } from "./en";',
  "",
  "export const gu: TranslationKey = {",
  ...orderedKeys.map((k) => {
    const v = guEntries.get(k);
    if (v === undefined) {
      console.warn("missing gu key:", k);
      return `  "${k}": "",`;
    }
    return `  "${k}": ${JSON.stringify(v)},`;
  }),
  "}",
  "",
  "export {};",
].join("\n");

writeFileSync(path, out, "utf8");
console.log("gu.ts rebuilt from en key order using collected gu values; missing keys logged to stderr");
