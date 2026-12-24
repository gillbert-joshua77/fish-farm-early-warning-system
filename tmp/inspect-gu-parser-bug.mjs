import { readFileSync } from "node:fs";

const guPath = "apps/desktop/src/i18n/messages/gu.ts";
const guText = readFileSync(guPath, "utf8");

function parseMessages(text) {
  const map = new Map();
  const lines = text.split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const keyMatch = line.match(/^\s*"([^"]+)"\s*:\s*$/);
    if (keyMatch) {
      const key = keyMatch[1];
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
        if (cont.trim() === "" || cont.trim().startsWith("//")) {
          j++;
          continue;
        }
        break;
      }
      map.set(key, value);
      i = j;
      continue;
    }
    i++;
  }
  return map;
}

const guMap = parseMessages(guText);

console.log("total gu keys parsed:", guMap.size);
console.log("scenario.elNino.cue present:", guMap.has("scenario.elNino.cue"));
console.log("scenario.elNino.cue value:", JSON.stringify(guMap.get("scenario.elNino.cue")));
console.log("scenario.laNina.label present:", guMap.has("scenario.laNina.label"));
console.log("scenario.laNina.label value:", JSON.stringify(guMap.get("scenario.laNina.label")));
console.log("scenario.laNina.cue present:", guMap.has("scenario.laNina.cue"));
console.log("scenario.laNina.cue value:", JSON.stringify(guMap.get("scenario.laNina.cue")));
console.log("scenario.cyclone.label present:", guMap.has("scenario.cyclone.label"));
console.log("scenario.cyclone.label value:", JSON.stringify(guMap.get("scenario.cyclone.label")));
console.log("scenario.cyclone.cue present:", guMap.has("scenario.cyclone.cue"));
console.log("scenario.cyclone.cue value:", JSON.stringify(guMap.get("scenario.cyclone.cue")));

console.log("--- en map around scenario keys ---");
const enText = readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");
const enMap = parseMessages(enText);
console.log("scenario.elNino.cue in en:", enMap.has("scenario.elNino.cue"));
console.log("scenario.elNino.cue value:", JSON.stringify(enMap.get("scenario.elNino.cue")));
console.log("scenario.cyclone.cue in en:", enMap.has("scenario.cyclone.cue"));
console.log("scenario.cyclone.cue value:", JSON.stringify(enMap.get("scenario.cyclone.cue")));
