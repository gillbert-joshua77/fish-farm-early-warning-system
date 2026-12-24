import { readFileSync } from "node:fs";
const text = readFileSync("apps/desktop/src/i18n/messages/gu.ts", "utf8");
const lines = text.split("\n");
const start = lines.findIndex((l) => l.includes('"scenario.kicker"'));
const end = lines.findIndex((l, i) => i > start && l.trim() === "" && !l.includes("scenario"));
console.log("start:", start, "end:", end);
for (let i = Math.max(0, start - 2); i <= Math.min(lines.length - 1, end + 2); i++) {
  console.log(i + 1, JSON.stringify(lines[i]));
}
