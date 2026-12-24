import { createProgram, createCompilerHost, createSourceFile, type CompilerOptions, type JsxEmit } from "typescript";

const projectRoot = process.cwd();

function readText(path) {
  const full = new URL(path, `file://${projectRoot}/`).pathname;
  try {
    return Deno.readTextFileSync(full);
  } catch {
    return undefined;
  }
}

function fileExists(path) {
  const full = new URL(path, `file://${projectRoot}/`).pathname;
  try {
    return Deno.statSync(full).isFile;
  } catch {
    return false;
  }
}

function getCurrentDirectory() {
  return projectRoot;
}

const options = {
  target: 99,
  module: 99,
  moduleResolution: 99,
  jsx: JsxEmit.React,
  strict: true,
  esModuleInterop: true,
  skipLibCheck: true,
  allowSyntheticDefaultImports: true,
  noEmit: true,
  lib: ["ES2022", "DOM", "DOM.Iterable"],
};

const host = createCompilerHost(options, true);
(host.readFile as any) = readText;
(host.fileExists as any) = fileExists;
(host.getCurrentDirectory as any) = getCurrentDirectory;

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

const program = createProgram({
  rootNames: files,
  options,
  host,
});

const semantic = program.getSemanticDiagnostics();
const syntactic = program.getSyntacticDiagnostics();
const all = [...syntactic, ...semantic];

function diagLine(d) {
  const file = d.file?.fileName ?? "<unknown>";
  const pos = d.start ?? 0;
  const message = typeof d.messageText === "string" ? d.messageText : (d.messageText as any)?.messageText;
  return `${file}:${pos}: ${message}`;
}

const lines = all.map(diagLine);
if (lines.length === 0) {
  console.log("subset typecheck: ok");
  console.log("files=" + files.length);
  console.log("errors=0");
  Deno.exit(0);
}

for (const line of lines.slice(0, 300)) {
  console.log(line);
}
console.log("files=" + files.length);
console.log("errors=" + lines.length);
Deno.exit(1);
