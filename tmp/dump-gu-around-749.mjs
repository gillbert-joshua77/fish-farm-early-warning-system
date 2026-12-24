import { readFileSync } from "node:fs";
const text = readFileSync("apps/desktop/src/i18n/messages/gu.ts", "utf8");
const lines = text.split("\n");
lines.length = 770;
for (let i = 745; i <= 770; i++) {
  console.log(i + 1, JSON.stringify(lines[i]));
}
