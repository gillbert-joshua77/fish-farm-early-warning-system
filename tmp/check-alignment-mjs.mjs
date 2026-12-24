import { readFileSync } from "node:fs";

const guPath = "apps/desktop/src/i18n/messages/gu.ts";
const enPath = "apps/desktop/src/i18n/messages/en.ts";

function parseMessages(text) {
  const map = {};
  const re = /^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/gm;
  let m;
  while ((m = re.exec(text)) !== null) {
    map[m[1]] = m[2];
  }
  return map;
}

const enMap = parseMessages(readFileSync(enPath, "utf8"));
const guMap = parseMessages(readFileSync(guPath, "utf8"));

const enKeys = Object.keys(enMap);
const guKeys = Object.keys(guMap);

console.log("en keys:", enKeys.length, "gu keys:", guKeys.length);

const onlyInEn = [];
const onlyInGu = [];
const allKeys = enKeys.concat(guKeys).filter((k, i, a) => a.indexOf(k) === i);
for (const k of allKeys) {
  if (!guMap[k]) onlyInEn.push(k);
  if (!enMap[k]) onlyInGu.push(k);
}
console.log("only in en:", onlyInEn.length ? onlyInEn.join(", ") : "none");
console.log("only in gu:", onlyInGu.length ? onlyInGu.join(", ") : "none");

const valueDrift = [];
for (const key of enKeys) {
  if (enMap[key] !== guMap[key]) valueDrift.push(key);
}
console.log("value drift count:", valueDrift.length);
if (valueDrift.length) console.log("first 8 value-drift keys:", valueDrift.slice(0, 8).join(", "));

console.log("gu[scenario.cyclone.cue]:", JSON.stringify(guMap["scenario.cyclone.cue"]));
console.log("en[scenario.cyclone.cue]:", JSON.stringify(enMap["scenario.cyclone.cue"]));

// Dump gu.ts as seen by node
console.log("gu.ts first line:", readFileSync(guPath, "utf8").split("\n")[0]);
