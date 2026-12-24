import { readFileSync } from "node:fs";

const repoRoot = process.env.REPO_ROOT || "C:/Users/User/Desktop/College/TechExpo 2027";
const text = readFileSync(`${repoRoot}/apps/desktop/src/i18n/messages/gu.ts`, "utf8");
const lines = text.split("\n");
const captured = [];
let capture = false;

for (const line of lines) {
  if (line.includes("scenario.kicker")) capture = true;
  if (capture) captured.push(line);
  if (line.includes("scenario.cyclone.explanation")) {
    capture = false;
    break;
  }
}

console.log(captured.join("\n"));
