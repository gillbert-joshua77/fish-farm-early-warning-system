"use strict";
const path = require("path");
const fs = require("fs");

const PROJECT_ROOT = process.cwd();
const TYPESCRIPT_ROOT = path.resolve(PROJECT_ROOT, "apps/desktop/node_modules/typescript");
const t = require(TYPESCRIPT_ROOT);

function readText(file) {
  const full = path.resolve(PROJECT_ROOT, file);
  try {
    return fs.readFileSync(full, "utf8");
  } catch {
    return undefined;
  }
}

function fileExists(file) {
  return fs.existsSync(path.resolve(PROJECT_ROOT, file));
}

function getCurrentDirectory() {
  return PROJECT_ROOT;
}

const options = {
  target: 99,
  module: 99,
  moduleResolution: 99,
  jsx: t.JsxEmit.React,
  strict: true,
  esModuleInterop: true,
  skipLibCheck: true,
  allowSyntheticDefaultImports: true,
  noEmit: true,
  lib: ["ES2022", "DOM", "DOM.Iterable"],
};

const host = t.createCompilerHost(options, true);
host.readFile = readText;
host.fileExists = fileExists;
host.getCurrentDirectory = getCurrentDirectory;

const files = [
  "apps/desktop/src/components/pages/WeatherPage.tsx",
  "apps/desktop/src/components/ScenarioContextSelector.tsx",
  "apps/desktop/src/components/WeatherView.tsx",
  "apps/desktop/src/hooks/useWeather.ts",
  "apps/desktop/src/api/client.ts",
  "apps/desktop/src/lib/weather.ts",
  "apps/desktop/src/components/ui/index.ts",
  "apps/desktop/src/components/ui/Button.tsx",
  "apps/desktop/src/components/ui/Card.tsx",
  "apps/desktop/src/components/ui/StateMessage.tsx",
  "apps/desktop/src/components/ui/PageHeader.tsx",
  "apps/desktop/src/components/ui/StatusBadge.tsx",
  "apps/desktop/src/i18n/useTranslation.ts",
  "apps/desktop/src/i18n/I18nProvider.tsx",
  "apps/desktop/src/i18n/index.ts",
  "apps/desktop/src/i18n/types.ts",
  "apps/desktop/src/i18n/languageState.ts",
  "apps/desktop/src/i18n/messages/en.ts",
  "apps/desktop/src/i18n/messages/gu.ts",
  "apps/desktop/src/i18n/messages/ta.ts",
  "apps/desktop/src/theme/ThemeProvider.tsx",
  "apps/desktop/src/styles/global.css",
  "apps/desktop/src/styles/themes.css",
  "apps/desktop/src/styles/tokens.css",
];

const program = t.createProgram({
  rootNames: files,
  options,
  host,
});

const semantic = program.getSemanticDiagnostics();
const syntactic = program.getSyntacticDiagnostics();
const all = syntactic.concat(semantic);

function diagLine(d) {
  const file = d.file ? d.file.fileName : "<unknown>";
  const pos = d.start != null ? d.start : 0;
  const message = typeof d.messageText === "string" ? d.messageText : d.messageText.messageText;
  return file + ":" + pos + ": " + message;
}

const lines = all.map(diagLine);
if (lines.length === 0) {
  console.log("subset typecheck: ok");
  console.log("files=" + files.length);
  console.log("errors=0");
  process.exit(0);
}

for (const line of lines.slice(0, 300)) {
  console.log(line);
}
console.log("files=" + files.length);
console.log("errors=" + lines.length);
process.exit(1);
