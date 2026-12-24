import { readFileSync, writeFileSync } from "node:fs";

const enPath = "apps/desktop/src/i18n/messages/en.ts";
const guPath = "apps/desktop/src/i18n/messages/gu.ts";
const enText = readFileSync(enPath, "utf8");

// We want a gu.ts that is structurally identical to en.ts, but with a
// `export const gu: TranslationKey = { ... }` header and an `export {};`
// footer, and with every value set to the English value for now so the
// project compiles and the key set matches. A fluent reviewer must replace
// these with real Gujarati translations.

const out = [];
const lines = enText.split("\n");
let inEnBody = false;
let braceDepth = 0;
let pendingKey = null;
let pendingValueLines = [];

function flushPending() {
  if (pendingKey !== null) {
    const value = pendingValueLines.join("");
    const flat = value.replace(/\n/g, "");
    out.push("  \"" + pendingKey + "\": " + JSON.stringify(flat) + ",");
    pendingKey = null;
    pendingValueLines = [];
  }
}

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
      flushPending();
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

  // A line that starts a key with no inline value (en.ts uses this for multi-line values).
  const keyStartMatch = line.match(/^\s*"([^"]+)"\s*:\s*$/);
  if (keyStartMatch) {
    pendingKey = keyStartMatch[1];
    // Consume the value line(s) now and advance past them.
    let j = i + 1;
    while (j < lines.length) {
      const cont = lines[j];
      const valMatch = cont.match(/^\s*"((?:[^"\\]|\\.)*)",?\s*$/);
      if (valMatch) {
        pendingValueLines.push(valMatch[1]);
        j++;
        break;
      }
      if (cont.trim() === "" || cont.trim().startsWith("//")) {
        j++;
        continue;
      }
      break;
    }
    flushPending();
    i = j - 1;
    continue;
  }

  // If we already have a pending key from a previous key-only line, this line
  // is the value (or a continuation). Consume it.
  if (pendingKey !== null) {
    const valMatch = line.match(/^\s*"((?:[^"\\]|\\.)*)",?\s*$/);
    if (valMatch) {
      pendingValueLines.push(valMatch[1]);
      continue;
    }
    // Not a value line — flush whatever we have and fall through.
    flushPending();
  }

  if (line.includes("as const") || line.includes("satisfies") || line.includes("Record<string, string>")) {
    continue;
  }

  if (line.trim() === "") {
    out.push(line);
    continue;
  }

  if (line.trim().startsWith("//")) {
    out.push(line);
    continue;
  }
}

writeFileSync(guPath, out.join("\n"), "utf8");

let entryCount = 0;
for (const l of out) {
  if (l.includes('"')) entryCount++;
}
console.log("gu.ts rewritten as an aligned copy of en.ts with " + entryCount + " entries");
