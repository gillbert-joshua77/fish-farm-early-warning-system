import { readFileSync, writeFileSync } from "node:fs";

const enPath = "apps/desktop/src/i18n/messages/en.ts";
const guPath = "apps/desktop/src/i18n/messages/gu.ts";

const enText = readFileSync(enPath, "utf8");

// en.ts is a single export const en = { ... } with string values (multi-line ok).
// Build a gu.ts that is structurally identical, with every value set to the
// English value for now so the project compiles and the key set matches.
// A fluent reviewer must replace these with real Gujarati translations.

const lines = enText.split("\n");
const out = [];
let inEnBody = false;
let braceDepth = 0;

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];

  if (line.trim() === "export const en = {") {
    inEnBody = true;
    out.push('import type { TranslationKey } from "./en";');
    out.push("");
    out.push("export const gu: TranslationKey = {");
    braceDepth = 1;
    continue;
  }

  if (!inEnBody) continue;

  if (line.includes("}")) {
    braceDepth -= (line.match(/}/g) || []).length;
    if (braceDepth <= 0) {
      out.push("}");
      out.push("");
      out.push("export {};");
      inEnBody = false;
      continue;
    }
  }

  if (line.includes("{")) {
    braceDepth += (line.match(/{/g) || []).length;
  }

  // Convert key: value lines
  const keyMatch = line.match(/^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/);
  if (keyMatch) {
    out.push(`  "${keyMatch[1]}": ${JSON.stringify(keyMatch[2])},`);
    continue;
  }

  // skip the trailing `as const satisfies ...` type assertion lines
  if (line.includes("as const") || line.includes("satisfies") || line.includes("Record<string, string>")) {
    continue;
  }

  // keep empty/comment lines inside the body so formatting stays readable
  if (line.trim() === "" || line.trim().startsWith("//")) {
    out.push(line);
    continue;
  }
}

writeFileSync(guPath, out.join("\n"), "utf8");
console.log(`gu.ts rewritten as an aligned copy of en.ts with ${out.filter((l) => l.includes('"'")).length} entries`);
