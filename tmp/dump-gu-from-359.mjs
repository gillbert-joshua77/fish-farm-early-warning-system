import { readFileSync } from "node:fs";
const text = readFileSync("apps/desktop/src/i18n/messages/gu.ts", "utf8");
const lines = text.split("\n");
for (let i = 358; i < lines.length; i++) {
  console.log(i + 1, lines[i], "END");
}
