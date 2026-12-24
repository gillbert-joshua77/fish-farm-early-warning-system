import { readFileSync, writeFileSync } from "fs";

const enText = readFileSync("apps/desktop/src/i18n/messages/en.ts", "utf8");

function parseMessages(text: string): { map: Record<string, string>; order: string[] } {
  const map: Record<string, string> = {};
  const re = /^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)",?\s*$/gm;
  let m;
  const order: string[] = [];
  while ((m = re.exec(text)) !== null) {
    map[m[1]] = m[2];
    order.push(m[1]);
  }
  return { map, order };
}

const en = parseMessages(enText);

console.log("en keys:", en.order.length);

const out: string[] = [];
out.push('import type { TranslationKey } from "./en";');
out.push("");
out.push("export const gu: TranslationKey = {");

for (let i = 0; i < en.order.length; i++) {
  const key = en.order[i];
  const value = en.map[key].replace(/\n/g, "");
  out.push('  "' + key + '": ' + JSON.stringify(value) + ',');
}

out.push("}");
out.push("");
out.push("export {};");

writeFileSync("apps/desktop/src/i18n/messages/gu.ts", out.join("\n"), "utf8");

console.log("gu.ts rewrite entries: " + en.order.length);
console.log("first 4 lines:");
for (let k = 0; k < Math.min(out.length, 4); k++) {
  console.log((k + 1) + ": " + out[k]);
}
console.log("last 4 lines:");
for (let kk = Math.max(0, out.length - 4); kk < out.length; kk++) {
  console.log((kk + 1) + ": " + out[kk]);
}
