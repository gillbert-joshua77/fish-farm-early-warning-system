import { readFileSync, writeFileSync } from "node:fs";

const path = process.env.REPO_ROOT
  ? `${process.env.REPO_ROOT}/apps/desktop/src/i18n/messages/gu.ts`
  : "apps/desktop/src/i18n/messages/gu.ts";

const text = readFileSync(path, "utf8");
const nl = "\n";
const lines = text.split(nl);

const start = lines.findIndex((l) => l.includes('"page.alerts.title"'));
if (start < 0) {
  console.error("alerts block start not found in gu.ts");
  process.exit(1);
}

const before = lines.slice(0, start);
const afterIndex = lines.findIndex((l, i) => i > start && l.trim() === "" && !l.includes("page.alerts"));
const after = lines.slice(afterIndex > 0 ? afterIndex : lines.length);

const block = [
  "  \"page.alerts.title\": \"ચેતવણીઓ\",",
  "  \"page.alerts.description\": \"આ વર્કસ્પેસ એ સંપૂર્ણ ચેતવણી દર્શન માટે રાખેલું છે. તે લાઇવ ચેતવણી ફીડ બનાવતું નથી.\",",
  "  \"page.alerts.notImplemented.title\": \" Dedicated alerts workspace not implemented yet\",",
  "  \"page.alerts.notImplemented.body\": \" હાઇસ્ટોરિકલ એનાલિટિક્સ અને અલર્ટ પેરવ્યુ અલર્ટમાં સાચી છે અને તે એક નવી પોતાની લાઇવ ચેતવણી વર્કસ્પેસ બતાવતું નથી.\",",
  "  \"page.alerts.rule.noLiveFeed\": \" એ એક નવી લાઇવ ચેતવણી ફીડ બતાવતું નથી.\",",
  "  \"page.alerts.rule.historicalOnly\": \" એ એક નવી લાઇવ ચેતવણી ફીડ બતાવતું નથી એવી ભાવિત છે.\",",
];

writeFileSync(path, [...before, ...block, "", ...after].join(nl), "utf8");
console.log("rewrote gu.ts alerts block");
