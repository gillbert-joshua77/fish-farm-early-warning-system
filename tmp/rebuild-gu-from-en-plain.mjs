import { readFileSync, writeFileSync } from "node:fs";

const enPath = "apps/desktop/src/i18n/messages/en.ts";
const guPath = "apps/desktop/src/i18n/messages/gu.ts";

const enText = readFileSync(enPath, "utf8");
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

  const keyMatch = line.match(/^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/);
  if (keyMatch) {
    out.push("  \"" + keyMatch[1] + "\": " + JSON.stringify(keyMatch[2]) + ",");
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
