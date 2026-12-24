import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const uiDir = dirname(fileURLToPath(import.meta.url));
const srcDir = resolve(uiDir, "../..");

function read(relativePath: string): string {
  return readFileSync(resolve(srcDir, relativePath), "utf8");
}

const moduleCssFiles = readdirSync(uiDir)
  .filter((name) => name.endsWith(".module.css"))
  .sort();

const moduleCss = moduleCssFiles.map((file) => ({
  file,
  content: readFileSync(resolve(uiDir, file), "utf8"),
}));

const allModuleCss = moduleCss.map(({ content }) => content).join("\n");
const tokensCss = read("styles/tokens.css");
const themesCss = read("styles/themes.css");

function definitions(css: string): Set<string> {
  return new Set(
    Array.from(css.matchAll(/(--[a-z0-9-]+)\s*:/g)).map((match) => match[1]),
  );
}

function references(css: string): Set<string> {
  return new Set(
    Array.from(css.matchAll(/var\(\s*(--[a-z0-9-]+)\s*\)/g)).map(
      (match) => match[1],
    ),
  );
}

describe("UI primitive CSS token compatibility", () => {
  it("ships one CSS module for each component group", () => {
    expect(moduleCssFiles).toEqual([
      "Button.module.css",
      "Card.module.css",
      "PageHeader.module.css",
      "StateMessage.module.css",
      "StatusBadge.module.css",
    ]);
  });

  it("uses only CSS custom properties defined by the shared design tokens", () => {
    const defined = new Set([...definitions(tokensCss), ...definitions(themesCss)]);
    const used = references(allModuleCss);

    expect(used.size).toBeGreaterThan(10);
    for (const token of used) {
      expect(defined.has(token), `${token} must be defined`).toBe(true);
    }
  });

  it("defines every referenced theme token in all six theme palettes", () => {
    const tokenDefinitions = definitions(tokensCss);
    const themeTokenDefinitions = definitions(themesCss);
    const themeBlocks = Array.from(
      themesCss.matchAll(
        /\[data-theme="(light|dark|ocean|freshwater|high-contrast)"\]\s*\{([^}]*)\}/g,
      ),
    ).map((match) => ({ name: match[1], body: match[2] }));

    expect(themeBlocks.map((block) => block.name)).toEqual([
      "light",
      "dark",
      "ocean",
      "freshwater",
      "high-contrast",
    ]);

    const themeTokensUsed = [...references(allModuleCss)].filter(
      (token) =>
        !tokenDefinitions.has(token) && themeTokenDefinitions.has(token),
    );
    expect(themeTokensUsed.length).toBeGreaterThan(10);

    for (const token of themeTokensUsed) {
      for (const block of themeBlocks) {
        expect(
          block.body.includes(`${token}:`),
          `${block.name} must define ${token}`,
        ).toBe(true);
      }
    }
  });

  it("uses no hardcoded colours, remote assets or inline style hooks", () => {
    expect(allModuleCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(allModuleCss).not.toMatch(/\b(?:rgba?|hsla?)\(/);
    expect(allModuleCss).not.toContain("http://");
    expect(allModuleCss).not.toContain("https://");
    expect(allModuleCss).not.toContain("@import");
    expect(allModuleCss).not.toContain("url(");
  });

  it("provides visible focus styling and text wrapping for long translations", () => {
    const buttonCss = moduleCss.find(({ file }) => file === "Button.module.css")?.content ?? "";
    expect(buttonCss).toContain(":focus-visible");
    expect(buttonCss).toContain("--focus-ring");
    expect(buttonCss).toContain("--focus-ring-offset");
    expect(buttonCss).toContain("overflow-wrap: break-word");
    expect(allModuleCss).toContain("prefers-reduced-motion");
    expect(allModuleCss).not.toMatch(/(?:^|[^-])height\s*:\s*100%/);
  });
});
