import { createProgram, type CompilerHost, type CompilerOptions, type JsxEmit, type SourceFile, SyntaxKind } from "typescript";

function readFile(path: string): string | undefined {
  try {
    return Deno.readTextFileSync(path);
  } catch {
    return undefined;
  }
}

function fileExists(path: string): boolean {
  return Deno.statSync(path).isFile;
}

function getCurrentDirectory(): string {
  return Deno.cwd();
}

const options: CompilerOptions = {
  target: 99,
  module: 99,
  moduleResolution: 99,
  jsx: JsxEmit.Preserve,
  strict: true,
  skipLibCheck: true,
  esModuleInterop: true,
  allowSyntheticDefaultImports: true,
  noEmit: true,
  lib: ["ES2022", "DOM", "DOM.Iterable"],
};

const host: CompilerHost = {
  getSourceFile: (fileName, languageVersion, onError) => {
    const text = readFile(fileName);
    if (text === undefined) return undefined;
    return createSourceFile(fileName, text, languageVersion);
  },
  getDefaultLibFileName: () => "lib.d.ts",
  writeFile: () => {},
  getCurrentDirectory,
  getCanonicalFileName: (f) => f,
  useCaseSensitiveFileNames: () => true,
  getNewLine: () => "\n",
  fileExists,
  readFile,
};

const files = new Set<string>([
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/components/pages/WeatherPage.tsx",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/components/WeatherView.tsx",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/components/ScenarioContextSelector.tsx",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/lib/weather.ts",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/i18n/useTranslation.ts",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/i18n/I18nProvider.tsx",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/i18n/types.ts",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/i18n/index.ts",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/theme/ThemeProvider.tsx",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/components/ui/index.ts",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/components/ui/Button.tsx",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/components/ui/Card.tsx",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/components/ui/StateMessage.tsx",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/components/ui/PageHeader.tsx",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/components/ui/StatusBadge.tsx",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/hooks/useWeather.ts",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/api/client.ts",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/lib/health.ts",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/lib/forecasts.ts",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/lib/liveMonitoring.ts",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/lib/waterQualitySeries.ts",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/lib/alertsContract.ts",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/components/ScenarioContextSelector.module.css",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/components/pages/WeatherPage.module.css",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/styles/global.css",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/styles/themes.css",
  "/c/Users/User/Desktop/TechExpo 2027/apps/desktop/src/styles/tokens.css",
]);

function createSourceFile(fileName: string, sourceText: string, languageVersion: 4): SourceFile {
  return createSourceFile(fileName, sourceText, languageVersion);
}

function getFileInfo(path: string): { exists: boolean; modified: number } {
  try {
    const s = Deno.statSync(path);
    return { exists: true, modified: s.mtime?.getTime() ?? 0 };
  } catch {
    return { exists: false, modified: 0 };
  }
}

const compiler = createProgram({
  rootNames: [...files].map((f) => f),
  options,
  host,
});

const diagnostics = compiler.getSemanticDiagnostics();
const syntactic = compiler.getSyntacticDiagnostics();

function flattenDiag(arr: readonly any[]): string[] {
  const out: string[] = [];
  for (const diag of arr) {
    const file = diag.file?.fileName ?? "<unknown>";
    const line = diag.start ?? 0;
    const message = (diag.messageText as any)?.messageText ?? diag.messageText;
    out.push(`${file}:${line}: ${message}`);
  }
  return out;
}

const allDiag = [
  ...flattenDiag(syntactic),
  ...flattenDiag(diagnostics),
];

if (allDiag.length === 0) {
  console.log("subset typecheck: ok");
  Deno.exit(0);
} else {
  for (const line of allDiag.slice(0, 300)) {
    console.log(line);
  }
  Deno.exit(1);
}
