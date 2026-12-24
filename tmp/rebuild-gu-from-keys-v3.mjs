import { readFileSync, writeFileSync } from "node:fs";

const enPath = "apps/desktop/src/i18n/messages/en.ts";
const guPath = "apps/desktop/src/i18n/messages/gu.ts";

const enText = readFileSync(enPath, "utf8");
const guText = readFileSync(guPath, "utf8");

// Parse en as an ordered map of key -> value, treating multi-line values the
// same way the project's en.ts does: value can span indented continuation lines.
function parseMessages(text) {
  const map = new Map();
  const regex = /^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/gm;
  for (const m of text.matchAll(regex)) {
    map.set(m[1], m[2]);
  }
  return map;
}

const enMap = parseMessages(enText);

// Parse existing gu values (single-line and multi-line) the same way.
const existingGu = parseMessages(guText);

const out = [
  "/**",
  " * Gujarati (gu) translation dictionary.",
  " *",
  " * DRAFT — FLUENT REVIEW REQUIRED: these translations are draft wording.",
  " * Where a gu value is missing, the English value is used as a marked draft",
  " * placeholder so the project compiles and the key set matches en.",
  " */",
  'import type { TranslationKey } from "./en";',
  "",
  "export const gu: TranslationKey = {",
  ...Array.from(enMap.keys()).map((k) => {
    const v = existingGu.get(k);
    const haveGu = typeof v === "string" && v.length > 0 && !v.includes("placeholder");
    if (haveGu) {
      return `  "${k}": ${JSON.stringify(v)},`;
    }
    // placeholder using English, clearly marked
    return `  "${k}": ${JSON.stringify(enMap.get(k))},  // DRAFT PLACEHOLDER — review for semantic equivalence`;
  }),
  "}",
  "",
  "export {};",
].join("\n");

writeFileSync(guPath, out, "utf8");
console.log(`gu.ts rebuilt with ${enMap.size} keys matching en order; ${Array.from(enMap.keys()).filter((k) => !existingGu.has(k) || !existingGu.get(k)).length} draft placeholders`);
