import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "../App";
import { I18nProvider } from "../i18n/I18nProvider";
import {
  SETTINGS_VERSION,
  THEME_OPTIONS,
  THEME_PREFERENCES,
  THEME_SETTINGS_KEY,
  type ThemePreference,
} from "../lib/settings";
import { ThemeProvider, useTheme } from "./ThemeProvider";
import type { SystemThemeQueryLike } from "./themeState";

function createMemoryStorage(initial?: Record<string, string>): Storage {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => data.delete(key),
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

function createQuery(matches: boolean): SystemThemeQueryLike {
  return {
    matches,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

function renderThemeContext(options?: {
  storage?: Storage | null;
  query?: SystemThemeQueryLike | null;
}) {
  const storage = options?.storage ?? createMemoryStorage();
  const query = options?.query === undefined ? createQuery(false) : options.query;
  let observed: ReturnType<typeof useTheme> | null = null;

  function Probe() {
    observed = useTheme();
    return <span data-mode={observed.preference}>{observed.resolvedTheme}</span>;
  }

  const html = renderToStaticMarkup(
    <ThemeProvider storage={storage} matchMedia={query}>
      <Probe />
    </ThemeProvider>,
  );

  return { html, observed: observed as ReturnType<typeof useTheme> | null, storage };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ThemeProvider", () => {
  it("defaults to system and resolves light when the OS prefers light", () => {
    const { html, observed } = renderThemeContext();
    expect(html).toBe('<span data-mode="system">light</span>');
    expect(observed?.preference).toBe("system");
    expect(observed?.resolvedTheme).toBe("light");
  });

  it("resolves system to dark when the OS prefers dark", () => {
    const { html, observed } = renderThemeContext({ query: createQuery(true) });
    expect(html).toBe('<span data-mode="system">dark</span>');
    expect(observed?.resolvedTheme).toBe("dark");
  });

  it("restores a persisted theme and applies it over the system preference", () => {
    const storage = createMemoryStorage({
      [THEME_SETTINGS_KEY]: JSON.stringify({
        version: SETTINGS_VERSION,
        theme: "ocean",
      }),
    });
    const { observed } = renderThemeContext({
      storage,
      query: createQuery(true),
    });
    expect(observed?.preference).toBe("ocean");
    expect(observed?.resolvedTheme).toBe("ocean");
  });

  it("recovers from invalid stored settings and unavailable browser APIs", () => {
    const storage = createMemoryStorage({
      [THEME_SETTINGS_KEY]: JSON.stringify({ version: 999, theme: "invalid" }),
    });
    const invalid = renderThemeContext({ storage, query: null });
    expect(invalid.observed?.preference).toBe("system");
    expect(invalid.observed?.resolvedTheme).toBe("light");

    const noApis = renderThemeContext({ storage: null, query: null });
    expect(noApis.observed?.preference).toBe("system");
    expect(noApis.observed?.resolvedTheme).toBe("light");
    expect(() => noApis.observed?.setPreference("high-contrast")).not.toThrow();
  });

  it("persists theme switching through the context setter for every theme and restores it after a restart", () => {
    const storage = createMemoryStorage();

    for (const theme of THEME_PREFERENCES) {
      const first = renderThemeContext({ storage });
      first.observed?.setPreference(theme);
      expect(JSON.parse(storage.getItem(THEME_SETTINGS_KEY) ?? "{}")).toEqual({
        version: SETTINGS_VERSION,
        theme,
      });

      // A fresh provider simulates an application restart with the same storage.
      const restarted = renderThemeContext({ storage });
      expect(restarted.observed?.preference).toBe(theme);
      expect(restarted.observed?.resolvedTheme).toBe(
        theme === "system" ? "light" : theme,
      );
    }
  });

  it("ignores invalid theme values at runtime without overwriting the stored preference", () => {
    const storage = createMemoryStorage();
    const { observed } = renderThemeContext({ storage });
    observed?.setPreference("ocean");

    observed?.setPreference("neon" as unknown as ThemePreference);
    expect(JSON.parse(storage.getItem(THEME_SETTINGS_KEY) ?? "{}")).toEqual({
      version: SETTINGS_VERSION,
      theme: "ocean",
    });
  });

  it("keeps an explicit theme when the OS preference is dark", () => {
    for (const theme of ["light", "freshwater", "high-contrast"] as const) {
      const storage = createMemoryStorage();
      const first = renderThemeContext({ storage, query: createQuery(false) });
      first.observed?.setPreference(theme);

      const restarted = renderThemeContext({
        storage,
        query: createQuery(true),
      });
      expect(restarted.observed?.resolvedTheme).toBe(theme);
    }
  });

  it("renders a labelled, keyboard-operable native theme selector with all six options", () => {
    const storage = createMemoryStorage();
    vi.stubGlobal("window", {
      desktop: { versions: { electron: "0.0.0-test", chrome: "0.0.0-test" } },
    });

    try {
      const html = renderToStaticMarkup(
        <ThemeProvider storage={storage} matchMedia={createQuery(false)}>
          <I18nProvider storage={null}>
            <App />
          </I18nProvider>
        </ThemeProvider>,
      );

      const selectTag = html.match(/<select[^>]*id="finora-theme-select"[^>]*>/)?.[0] ?? "";
      expect(selectTag).toContain('data-testid="theme-select"');
      expect(selectTag).not.toContain("disabled");
      expect(selectTag).not.toContain('tabindex="-1"');
      expect(html).toContain('<option value="system" selected="">System</option>');
      expect(html).toMatch(
        /<label[^>]*for="finora-theme-select"[^>]*>Theme<\/label>/,
      );

      for (const option of THEME_OPTIONS) {
        expect(html).toContain(`<option value="${option.value}"`);
        expect(html).toContain(`>${option.label}</option>`);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("throws a clear error when useTheme is called outside a provider", () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    function Orphan() {
      useTheme();
      return null;
    }
    expect(() => renderToStaticMarkup(<Orphan />)).toThrow(
      "useTheme must be used within a ThemeProvider.",
    );
    consoleError.mockRestore();
  });
});
