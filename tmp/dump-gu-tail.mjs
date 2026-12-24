import { readFileSync } from "node:fs";
const text = readFileSync("apps/desktop/src/i18n/messages/gu.ts", "utf8");
const lines = text.split("\n");
const start = Math.max(0, lines.length - 120);
for (let i = start; i < lines.length; i++) {
  console.log(i + 1, lines[i], "END");
}
