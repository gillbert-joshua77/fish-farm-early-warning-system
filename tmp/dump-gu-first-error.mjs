import { readFileSync } from "node:fs";
const text = readFileSync("apps/desktop/src/i18n/messages/gu.ts", "utf8");
const lines = text.split("\n");
for (let i = 389; i <= 400; i++) {
  if (i < lines.length) {
    console.log(i + 1, lines[i].slice(0, 160), "END");
  } else {
    console.log(i + 1, "<missing>", "END");
  }
}
