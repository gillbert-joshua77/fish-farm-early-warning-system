import { readFileSync, writeFileSync } from "node:fs";

const path = "apps/desktop/src/i18n/messages/gu.ts";
let text = readFileSync(path, "utf8");
const lines = text.split("\n");

const out = [];
let i = 0;
while (i < lines.length) {
  let line = lines[i];
  // detect a key line ending with ":" and no value (indented string starts next line)
  const keyMatch = line.match(/^\s*"([^"]+)":\s*$/);
  if (keyMatch && i + 1 < lines.length) {
    const next = lines[i + 1];
    const valMatch = next.match(/^\s*"(.*)",?\s*$/);
    if (valMatch) {
      // single-line continuation
      out.push(`  "${keyMatch[1]}": "${valMatch[1]}",`);
      i += 2;
      continue;
    }
  }
  out.push(line);
  i++;
}

writeFileSync(path, out.join("\n"), "utf8");
console.log("collapsed indented gu strings into single-line key:value,");
