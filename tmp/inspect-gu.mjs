import { readFileSync } from "node:fs";

const path = process.env.REPO_ROOT
  ? `${process.env.REPO_ROOT}/apps/desktop/src/i18n/messages/gu.ts`
  : "apps/desktop/src/i18n/messages/gu.ts";

const lines = readFileSync(path, "utf8").split("\n");
console.log("total lines", lines.length);

let kicked = false;
for (let i = 0; i < lines.length; i++) {
  const l = lines[i];
  if (!kicked && l.includes('"scenario.kicker"')) kicked = true;
  if (kicked) {
    console.log((i + 1) + ':', JSON.stringify(l));
    if (l.trim() === "}" && i > 0 && lines[i - 1].includes('scenario.cyclone')) {
      console.log("found closing brace near cyclone");
      break;
    }
  }
}
