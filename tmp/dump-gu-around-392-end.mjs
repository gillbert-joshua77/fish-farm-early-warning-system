import { readFileSync } from "node:fs";
const text = readFileSync("apps/desktop/src/i18n/messages/gu.ts", "utf8");
const lines = text.split("\n");
for (let i = 387; i <= 410; i++) {
  if (i < lines.length) {
    console.log(i + 1, JSON.stringify(lines[i]));
  } else {
    console.log(i + 1, "<missing>");
  }
}
