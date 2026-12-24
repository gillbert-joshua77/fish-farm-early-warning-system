import { readFileSync, readdirSync } from "node:fs";
const dir = "apps/desktop/public";
try {
  const entries = readdirSync(dir);
  console.log("public entries:", entries.slice(0, 40).join(", "));
} catch (e) {
  console.log("failed to list public:", e.code);
}
const text = readFileSync("apps/desktop/src/i18n/messages/gu.ts", "utf8");
console.log("gu.ts first 4000 chars:");
console.log(text.slice(0, 4000));
