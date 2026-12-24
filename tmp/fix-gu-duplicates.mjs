import { readFileSync, writeFileSync } from "node:fs";

const path = "apps/desktop/src/i18n/messages/gu.ts";
let text = readFileSync(path, "utf8");

// 1) collapse any indented string continuations so each key is one line
let prev = "";
while (prev !== text) {
  prev = text;
  text = text.replace(/^\s*"([^"]+)":\s*\n(\s+)"([^"]+)",?\s*/gm, (m, key, indent, val) => {
    return `  "${key}": "${val}",\n`;
  });
}

const lines = text.split("\n");
const headerLines = [];
const keySeen = new Set();
const deduped = [];
let inMainBlock = false;
let mainBlockStart = -1;
let mainBlockEnd = -1;

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  if (line.startsWith("export const gu") && !inMainBlock) {
    inMainBlock = true;
    mainBlockStart = i;
    headerLines.push(line);
    continue;
  }
  if (inMainBlock && /^\s*\}\s*$/.test(line)) {
    mainBlockEnd = i;
    deduped.push(line);
    inMainBlock = false;
    continue;
  }
  if (!inMainBlock) {
    headerLines.push(line);
    continue;
  }
  const trimmed = line.trim();
  if (trimmed === "" || trimmed.startsWith("//")) {
    deduped.push(line);
    continue;
  }
  const keyM = trimmed.match(/^\s*"([^"]+)":/);
  if (!keyM) {
    // keep stray lines but do not treat as keys
    deduped.push(line);
    continue;
  }
  const key = keyM[1];
  if (keySeen.has(key)) {
    continue; // drop duplicate
  }
  keySeen.add(key);
  deduped.push(line);
}

const footer = [];
for (let i = mainBlockEnd + 1; i < lines.length; i++) {
  footer.push(lines[i]);
}

const final = [...headerLines, ...deduped.slice(1), ...footer].join("\n");
writeFileSync(path, final, "utf8");
console.log(`gu.ts deduplicated; kept ${keySeen.size} keys; removed duplicate block`);
