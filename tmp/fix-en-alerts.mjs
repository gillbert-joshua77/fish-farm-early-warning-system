import { readFileSync, writeFileSync } from "node:fs";

const path = process.env.REPO_ROOT
  ? `${process.env.REPO_ROOT}/apps/desktop/src/i18n/messages/en.ts`
  : "apps/desktop/src/i18n/messages/en.ts";

const text = readFileSync(path, "utf8");
const nl = "\n";
const lines = text.split(nl);

const start = lines.findIndex((l) => l.includes('"page.alerts.title"'));
if (start < 0) {
  console.error("alerts block start not found");
  process.exit(1);
}

const before = lines.slice(0, start);
const after = lines.slice(lines.findIndex((l, i) => i > start && l.trim() === "" && !l.includes("page.alerts")));

const block = [
  "  \"page.alerts.title\": \"Alerts\",",
  "  \"page.alerts.description\": \"This workspace is reserved for a dedicated alerts view. It does not invent a live alert feed.\",",
  "  \"page.alerts.notImplemented.title\": \"Dedicated alerts workspace not implemented yet\",",
  "  \"page.alerts.notImplemented.body\": \"The existing historical alert preview keeps its current safe semantics and remains on the Historical Analytics page.\",",
  "  \"page.alerts.rule.noLiveFeed\": \"No live alert feed is shown because no approved live alert source is connected.\",",
  "  \"page.alerts.rule.historicalOnly\": \"The existing A4.2/A4.3 historical alert preview keeps its current safe semantics and remains on the Historical Analytics page.\",",
];

writeFileSync(path, [...before, ...block, "", ...after].join(nl), "utf8");
console.log("rewrote en.ts alerts block");
