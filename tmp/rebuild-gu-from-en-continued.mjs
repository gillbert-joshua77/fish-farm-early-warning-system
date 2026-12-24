import { readFileSync, writeFileSync } from "node:fs";

const enPath = "apps/desktop/src/i18n/messages/en.ts";
const guPath = "apps/desktop/src/i18n/messages/gu.ts";

const enText = readFileSync(enPath, "utf8");

// Walk en.ts line-by-line and emit a gu.ts that is structurally identical,
// with every value set to the English value. Handle multi-line indented
// continuation values by appending them to the preceding key line.

const lines = enText.split("\n");
const out = [];
let inEnBody = false;
let braceDepth = 0;
let lastKeyLine = null;

function emitKeyLine(key, value) {
  // collapse embedded newlines to nothing so the output is a single-line entry
  const flat = value.replace(/\n/g, "");
  out.push("  \"" + key + "\": " + JSON.stringify(flat) + ",");
  lastKeyLine = out[out.length - 1];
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

  // key line ending with ":" and no value yet — next indented line is the value
  const keyStartMatch = line.match(/^\s*"([^"]+)"\s*:\s*$/);
  if (keyStartMatch) {
    const key = keyStartMatch[1];
    let value = "";
    let j = i + 1;
    while (j < lines.length) {
      const cont = lines[j];
      const valMatch = cont.match(/^\s*"((?:[^"\\]|\\.)*)",?\s*$/);
      if (valMatch) {
        value = valMatch[1];
        j++;
        break;
      }
      // skip blank/comment lines between key and value (should not happen in en)
      if (cont.trim() === "" || cont.trim().startsWith("//")) {
        j++;
        continue;
      }
      break;
    }
    emitKeyLine(key, value);
    i = j - 1;
    continue;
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
