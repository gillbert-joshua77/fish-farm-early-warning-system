import { describe, expect, it, vi } from "vitest";

import {
  loadThemePreference,
  SETTINGS_VERSION,
  THEME_SETTINGS_KEY,
  type ThemePreference,
} from "../lib/settings";
import {
  applyThemeToDocument,
  createSystemThemeStore,
  getSystemThemeQuery,
  loadInitialThemeState,
  resolveTheme,
  selectThemePreference,
  subscribeToSystemTheme,
  type SystemThemeQueryLike,
} from "./themeState";

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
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

function createQuery(initialMatches: boolean): {
  query: SystemThemeQueryLike;
  emit: (matches: boolean) => void;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
} {
  let listeners: Array<(event: { matches: boolean }) => void> = [];
  const addEventListener = vi.fn(
    (_type: "change", listener: (event: { matches: boolean }) => void) => {
      listeners.push(listener);
    },
  );
  const removeEventListener = vi.fn(
    (_type: "change", listener: (event: { matches: boolean }) => void) => {
      listeners = listeners.filter((item) => item !== listener);
    },
  );
  const query: SystemThemeQueryLike = {
    get matches() {
      return initialMatches;
    },
    addEventListener,
    removeEventListener,
  };
  return {
    query,
    addEventListener,
    removeEventListener,
    emit: (matches: boolean) => {
      for (const listener of [...listeners]) {
        listener({ matches });
      }
    },
  };
}

describe("theme state", () => {
  it("resolves light and dark themes based on preference", () => {
    expect(resolveTheme("light", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("dark", true)).toBe("dark");
  });

  it("defaults to dark and resolves from matchMedia on startup", () => {
    const storage = createMemoryStorage();
    const dark = createQuery(true);
    const initial = loadInitialThemeState(storage, dark.query);
    expect(initial).toEqual({
      preference: "dark",
      prefersDark: true,
      resolvedTheme: "dark",
    });

    const light = createQuery(false);
    // Preference is now dark; resolvedTheme follows the stored preference.
    expect(loadInitialThemeState(storage, light.query).resolvedTheme).toBe(
      "dark",
    );
  });

  it("restores a persisted preference and normalises legacy values on startup", () => {
    const storage = createMemoryStorage();
    // Legacy theme "freshwater" stored as raw serialized value.
    storage.setItem(THEME_SETTINGS_KEY, JSON.stringify({ version: SETTINGS_VERSION, theme: "freshwater" }));
    const query = createQuery(true);
    expect(loadInitialThemeState(storage, query.query)).toEqual({
      preference: "light",
      prefersDark: true,
      resolvedTheme: "light",
    });
  });

  it("switches themes, persists valid selections and normalises legacy values", () => {
    const storage = createMemoryStorage();
    const first = selectThemePreference("light", false, storage);
    expect(first).toEqual({
      preference: "light",
      prefersDark: false,
      resolvedTheme: "light",
    });
    expect(JSON.parse(storage.getItem(THEME_SETTINGS_KEY) ?? "{}")).toEqual({
      version: SETTINGS_VERSION,
      theme: "light",
    });

    const backToDark = selectThemePreference("dark", true, storage);
    expect(backToDark.resolvedTheme).toBe("dark");
    expect(loadThemePreference(storage)).toBe("dark");

    const invalid = selectThemePreference(
      "neon" as unknown as ThemePreference,
      false,
      storage,
    );
    expect(invalid.preference).toBe("dark");
    expect(loadThemePreference(storage)).toBe("dark");
  });

  it("listens for OS preference changes and unsubscribes cleanly", () => {
    const { query, emit, addEventListener, removeEventListener } =
      createQuery(false);
    const listener = vi.fn();
    const unsubscribe = subscribeToSystemTheme(listener, query);

    expect(addEventListener).toHaveBeenCalledWith("change", expect.any(Function));
    emit(true);
    expect(listener).toHaveBeenCalledWith(true);
    emit(false);
    expect(listener).toHaveBeenLastCalledWith(false);

    unsubscribe();
    expect(removeEventListener).toHaveBeenCalledWith(
      "change",
      expect.any(Function),
    );
    emit(true);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("supports legacy matchMedia addListener/removeListener", () => {
    const state: {
      handler?: (event: { matches: boolean }) => void;
    } = {};
    const addListener = vi.fn(
      (listener: (event: { matches: boolean }) => void) => {
        state.handler = listener;
      },
    );
    const removeListener = vi.fn(() => {
      delete state.handler;
    });
    const legacy = {
      matches: false,
      addListener,
      removeListener,
    } as unknown as SystemThemeQueryLike;
    const listener = vi.fn();
    const unsubscribe = subscribeToSystemTheme(listener, legacy);
    state.handler?.({ matches: true });
    expect(listener).toHaveBeenCalledWith(true);
    unsubscribe();
    expect(removeListener).toHaveBeenCalledTimes(1);
    state.handler?.({ matches: false });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("publishes OS theme changes through an external store", () => {
    const { query, emit } = createQuery(false);
    const store = createSystemThemeStore(query);
    expect(store.getSnapshot()).toBe(false);
    expect(store.getServerSnapshot()).toBe(false);

    const onChange = vi.fn();
    const unsubscribe = store.subscribe(onChange);
    emit(true);
    expect(store.getSnapshot()).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);

    emit(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    unsubscribe();
    emit(false);
    expect(store.getSnapshot()).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("applies data-theme attributes without inline styles", () => {
    const setAttribute = vi.fn();
    const documentTarget = {
      documentElement: { setAttribute },
    } as unknown as Document;

    applyThemeToDocument("dark", "dark", documentTarget);
    expect(setAttribute).toHaveBeenCalledWith("data-theme", "dark");
    expect(setAttribute).toHaveBeenCalledWith(
      "data-theme-mode",
      "dark",
    );

    applyThemeToDocument("light", "light", documentTarget);
    expect(setAttribute).toHaveBeenCalledWith("data-theme", "light");
    expect(setAttribute).toHaveBeenCalledWith("data-theme-mode", "light");
  });

  it("is safe when matchMedia, storage or document are unavailable", () => {
    expect(getSystemThemeQuery(null)).toBeNull();
    expect(getSystemThemeQuery(undefined)).toBeNull();
    expect(() => subscribeToSystemTheme(() => {})()).not.toThrow();
    expect(loadInitialThemeState(null, null).resolvedTheme).toBe("dark");

    const throwingStorage = {
      getItem: () => {
        throw new Error("unavailable");
      },
      setItem: () => {
        throw new Error("unavailable");
      },
    } as unknown as Storage;
    expect(loadInitialThemeState(throwingStorage, null).preference).toBe("dark");
    expect(() => selectThemePreference("light", false, null)).not.toThrow();
  });
});