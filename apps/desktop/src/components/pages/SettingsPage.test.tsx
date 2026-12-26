import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import SettingsPage from "./SettingsPage";
import { I18nProvider } from "../../i18n/I18nProvider";
import { THEME_SETTINGS_KEY } from "../../lib/settings";
import { ThemeProvider } from "../../theme/ThemeProvider";

function createMemoryStorage(initial?: Record<string, string>): Storage {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => {
      data.delete(key);
    },
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

function renderSettingsPage(storage?: Storage) {
  const s = storage ?? createMemoryStorage({
    [THEME_SETTINGS_KEY]: JSON.stringify({ version: 1, theme: "dark" }),
  });
  vi.stubGlobal("window", {
    desktop: { versions: { electron: "0.0.0-test", chrome: "0.0.0-test" } },
  });
  try {
    return renderToStaticMarkup(
      <ThemeProvider storage={s} matchMedia={null}>
        <I18nProvider storage={s}>
          <SettingsPage />
        </I18nProvider>
      </ThemeProvider>,
    );
  } finally {
    vi.unstubAllGlobals();
  }
}

describe("SettingsPage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders without a language selector visible", () => {
    const html = renderSettingsPage();
    // No language selector card should be present.
    expect(html).not.toContain('data-testid="language-selector-card"');
    // Gujarati and Tamil language option text should not appear.
    expect(html).not.toContain("ગુજરાતી");
    expect(html).not.toContain("தமிழ்");
  });

  it("theme selector contains exactly Dark and Light options", () => {
    const html = renderSettingsPage();
    expect(html).toContain('data-testid="settings-theme-select"');

    // Exactly two options: Light and Dark.
    const optionMatches = html.match(/<option[^>]*value="(light|dark)"[^>]*>/g) ?? [];
    expect(optionMatches.length).toBe(2);
    expect(html).toContain('<option value="light">Light</option>');
    expect(html).toContain('<option value="dark" selected="">Dark</option>');
  });

  it("renders Dark theme as selected by default", () => {
    const html = renderSettingsPage();
    // The select should have dark selected.
    expect(html).toContain('value="dark" selected');
  });

  it("renders Light theme when storage prefers light", () => {
    const storage = createMemoryStorage({
      [THEME_SETTINGS_KEY]: JSON.stringify({ version: 1, theme: "light" }),
    });
    const html = renderSettingsPage(storage);
    expect(html).toContain('value="light" selected');
  });

  it("other unrelated Settings functionality remains available", () => {
    const html = renderSettingsPage();
    // Settings page should still have other controls visible.
    expect(html).toContain("Settings");
    // Theme options are present.
    expect(html).toContain('data-testid="settings-theme-select"');
    // No language selector card.
    expect(html).not.toContain('data-testid="language-selector-card"');
  });
});