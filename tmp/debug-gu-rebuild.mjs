import { readFileSync } from "node:fs";

const enText = readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");
const lines = enText.split("\n");

const out = [];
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

const debug = [];
for (let i = 0; i < lines.length; i++) {
  const line = lines[i];

  if (line.trim() === "export const en = {") {
    out.push('import type { TranslationKey } from "./en";');
    out.push("");
    out.push("export const gu: TranslationKey = {");
    debug.push("header");
    continue;
  }

  if (line.includes("}")) {
    const braceCount = (line.match(/}/g) || []).length;
    debug.push("closing brace x" + braceCount);
    if (braceCount >= 1) {
      flushPending();
      out.push("}");
      out.push("");
      out.push("export {};");
      break;
    }
    continue;
  }

  // key line ending with ":" and no value yet (en.ts uses this for multi-line values)
  const keyStartMatch = line.match(/^\s*"([^"]+)"\s*:\s*$/);
  if (keyStartMatch) {
    pendingKey = keyStartMatch[1];
    debug.push("key-only " + pendingKey);
    // consume the value line(s) immediately so the remainder of this iteration can
    // skip past them.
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

  // If we already have a pending key, this line should be its value (single or continuation).
  if (pendingKey !== null) {
    const valMatch = line.match(/^\s*"((?:[^"\\]|\\.)*)",?\s*$/);
    if (valMatch) {
      pendingValueLines.push(valMatch[1]);
      debug.push("value for " + pendingKey + " -> " + valMatch[1].slice(0, 30));
      continue;
    }
    // not a value line: flush and fall through to re-process this line as a key below
    flushPending();
    debug.push("flush then re-try: " + line.slice(0, 30));
    i = i - 1;
    // (remove the `continue` by not advancing past it)
  }

  if (line.includes("as const") || line.includes("satisfies") || line.includes("Record<string, string>")) {
    debug.push("skip type assertion");
    continue;
  }

  if (line.trim() === "") {
    out.push(line);
    debug.push("blank");
    continue;
  }

  if (line.trim().startsWith("//")) {
    out.push(line);
    debug.push("comment");
    continue;
  }
}

console.log("debug iterations:", debug.slice(0, 20).join(" | "));
console.log("out length:", out.length);
console.log("out head:");
for (const l of out.slice(0, 10)) console.log(l);
console.log("out tail:");
for (const l of out.slice(-5)) console.log(l);
