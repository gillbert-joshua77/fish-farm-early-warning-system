import { readFileSync, writeFileSync } from "node:fs";

const enPath = "apps/desktop/src/i18n/messages/en.ts";
const guPath = "apps/desktop/src/i18n/messages/gu.ts";

const enText = readFileSync(enPath, "utf8");
const guText = readFileSync(guPath, "utf8");

// Extract en keys/values (single-line string entries only; keep order).
const enEntries = Object.fromEntries(
  [...enText.matchAll(/^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/gm)].map((m) => [m[1], m[2]])
);
const enKeys = Object.keys(enEntries);

// Extract existing gu values by key (single-line string entries only).
const existingGu = new Map(
  [...guText.matchAll(/^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/gm)].map((m) => [m[1], m[2]])
);

const out = [
  "/**",
  " * Gujarati (gu) translation dictionary.",
  " *",
  " * DRAFT — FLUENT REVIEW REQUIRED: these translations are draft wording.",
  " * Missing/empty values are filled with English-equivalent placeholders so",
  " * the project compiles; they must be reviewed for semantic equivalence.",
  " */",
  'import type { TranslationKey } from "./en";',
  "",
  "export const gu: TranslationKey = {",
  ...enKeys.map((k) => {
    const v = existingGu.get(k);
    if (typeof v !== "string" || v.length === 0) {
      // placeholder: use the English value as a clearly-marked draft placeholder
      // so the build can compile and the key set matches.
      return `  "${k}": ${JSON.stringify(enEntries[k])},  // DRAFT PLACEHOLDER — review for semantic equivalence`;
    }
    return `  "${k}": ${JSON.stringify(v)},`;
  }),
  "}",
  "",
  "export {};",
].join("\n");

writeFileSync(guPath, out, "utf8");
console.log(`gu.ts rebuilt from en key order with ${enKeys.length} keys; ${enKeys.filter((k) => !existingGu.has(k) || !existingGu.get(k)).length} placeholders added`);
