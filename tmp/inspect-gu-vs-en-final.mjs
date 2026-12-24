import { readFileSync } from "node:fs";

const enText = readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");
const guText = readFileSync("apps/desktop/src/i18n/messages/gu.ts", "utf8");

const extract = (text) =>
  Object.fromEntries([...text.matchAll(/^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/gm)].map((m) => [m[1], m[2]]));

const en = extract(enText);
const gu = extract(guText);

console.log("en keys:", Object.keys(en).length);
console.log("gu keys:", Object.keys(gu).length);
console.log("keys only in en:", Object.keys(en).filter((k) => !(k in gu)).join(", "));
console.log("keys only in gu:", Object.keys(gu).filter((k) => !(k in en)).join(", "));

console.log("gu[scenario.elNino.cue]:", JSON.stringify(gu["scenario.elNino.cue"]));
console.log("en[scenario.elNino.cue]:", JSON.stringify(en["scenario.elNino.cue"]));
console.log("gu[scenario.laNina.label]:", JSON.stringify(gu["scenario.laNina.label"]));
console.log("en[scenario.laNina.label]:", JSON.stringify(en["scenario.laNina.label"]));
console.log("gu[scenario.cyclone.cue]:", JSON.stringify(gu["scenario.cyclone.cue"]));
console.log("en[scenario.cyclone.cue]:", JSON.stringify(en["scenario.cyclone.cue"]));

// assert every en key has a non-empty string value in gu
const empty = Object.keys(en).filter((k) => typeof gu[k] !== "string" || gu[k].length === 0);
console.log("empty gu values for en keys:", empty.length ? empty.join(", ") : "none");

// Print the first 12 gu entries verbatim to see whether any value contains a stray character.
console.log("--- first 12 gu entries ---");
for (const [k, v] of Object.entries(gu).slice(0, 12)) {
  console.log(k, "->", JSON.stringify(v));
}
