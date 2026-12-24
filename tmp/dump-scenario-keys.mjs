import { readFileSync } from "node:fs";

const enRaw = readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");
const EN = {};
let currentKey = "";
let rawSegment = "";
let inString = false;
let escaped = false;

for (let i = 0; i < enRaw.length; i++) {
  const ch = enRaw[i];
  if (!inString) {
    if (ch === '"') {
      inString = true;
      escaped = false;
      rawSegment = "";
    }
    continue;
  }
  if (escaped) {
    rawSegment += ch;
    escaped = false;
    continue;
  }
  if (ch === "\\") {
    escaped = true;
    rawSegment += ch;
    continue;
  }
  if (ch === '"') {
    inString = false;
    if (!currentKey) {
      currentKey = rawSegment;
    } else {
      EN[currentKey] = rawSegment;
      currentKey = "";
    }
    rawSegment = "";
    continue;
  }
  rawSegment += ch;
}

const keys = Object.keys(EN).filter((k) => k.startsWith("scenario."));
console.log("scenario.* keys found:", keys.length);
for (const k of keys) {
  console.log(JSON.stringify(k), "=", JSON.stringify(EN[k]));
}
