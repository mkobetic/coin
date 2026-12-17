import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  applyTheme,
  getCurrentTheme,
  initTheme,
  isDarkTheme,
  nextTheme,
  parseTheme,
  resolveInitialTheme,
  THEME_STORAGE_KEY,
  type Theme,
  ThemeToggle,
  themeToggleLabel,
  themeToggleTitle,
} from "../src/theme";

type FakeButton = {
  textContent: string;
  title: string;
  attributes: Record<string, string>;
  listeners: Record<string, (() => void)[]>;
  setAttribute(name: string, value: string): void;
  addEventListener(event: string, cb: () => void): void;
  click(): void;
};

type FakeMediaQuery = {
  matches: boolean;
  listeners: ((e: { matches: boolean }) => void)[];
  addEventListener(event: string, cb: (e: { matches: boolean }) => void): void;
  dispatchChange(matches: boolean): void;
};

function makeFakeButton(): FakeButton {
  const btn: FakeButton = {
    textContent: "",
    title: "",
    attributes: {},
    listeners: {},
    setAttribute(name: string, value: string) {
      this.attributes[name] = value;
    },
    addEventListener(event: string, cb: () => void) {
      this.listeners[event] ??= [];
      this.listeners[event].push(cb);
    },
    click() {
      for (const cb of this.listeners.click ?? []) cb();
    },
  };
  return btn;
}

function makeFakeMediaQuery(initialMatches: boolean): FakeMediaQuery {
  return {
    matches: initialMatches,
    listeners: [],
    addEventListener(event: string, cb: (e: { matches: boolean }) => void) {
      if (event === "change") this.listeners.push(cb);
    },
    dispatchChange(matches: boolean) {
      this.matches = matches;
      for (const cb of this.listeners) cb({ matches });
    },
  };
}

const origDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
const origLocalStorage = Object.getOwnPropertyDescriptor(
  globalThis,
  "localStorage",
);
const origMatchMedia = Object.getOwnPropertyDescriptor(
  globalThis,
  "matchMedia",
);

function restoreGlobals() {
  for (const [key, desc] of [
    ["document", origDocument],
    ["localStorage", origLocalStorage],
    ["matchMedia", origMatchMedia],
  ] as const) {
    if (desc) Object.defineProperty(globalThis, key, desc);
    else delete (globalThis as Record<string, unknown>)[key];
  }
}

function installFakeEnv(opts: {
  prefersDark?: boolean;
  stored?: string | null;
  throwOnStorage?: boolean;
}) {
  const dataset: Record<string, string> = {};
  const btn = makeFakeButton();
  const storage = new Map<string, string>();
  if (opts.stored != null) storage.set(THEME_STORAGE_KEY, opts.stored);
  const mediaQuery = makeFakeMediaQuery(opts.prefersDark ?? false);

  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      documentElement: { dataset },
      querySelector(selector: string) {
        return selector === ThemeToggle ? btn : null;
      },
    },
  });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem(key: string) {
        if (opts.throwOnStorage) throw new Error("SecurityError");
        return storage.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        if (opts.throwOnStorage) throw new Error("SecurityError");
        storage.set(key, value);
      },
    },
  });
  Object.defineProperty(globalThis, "matchMedia", {
    configurable: true,
    value: () => mediaQuery,
  });

  return { dataset, btn, storage, mediaQuery };
}

describe("theme pure helpers", () => {
  it("parseTheme validates light and dark values", () => {
    assert.equal(parseTheme("light"), "light");
    assert.equal(parseTheme("dark"), "dark");
    assert.equal(parseTheme("auto"), null);
    assert.equal(parseTheme(""), null);
    assert.equal(parseTheme(null), null);
    assert.equal(parseTheme(undefined), null);
  });

  it("resolveInitialTheme prefers stored value over system preference", () => {
    assert.equal(resolveInitialTheme("dark", false), "dark");
    assert.equal(resolveInitialTheme("light", true), "light");
    assert.equal(resolveInitialTheme(null, true), "dark");
    assert.equal(resolveInitialTheme(null, false), "light");
    assert.equal(resolveInitialTheme("invalid", true), "dark");
  });

  it("nextTheme alternates between light and dark", () => {
    assert.equal(nextTheme("light"), "dark");
    assert.equal(nextTheme("dark"), "light");
  });

  it("toggle labels and titles describe the target theme", () => {
    assert.equal(themeToggleLabel("light"), "☾ Dark");
    assert.equal(themeToggleLabel("dark"), "☀\uFE0E Light");
    assert.equal(themeToggleTitle("light"), "Switch to dark theme");
    assert.equal(themeToggleTitle("dark"), "Switch to light theme");
  });
});

describe("theme DOM integration", () => {
  afterEach(() => {
    restoreGlobals();
  });

  it("initializes from system preference when nothing is stored", () => {
    const { dataset, btn } = installFakeEnv({ prefersDark: true });
    const initial = initTheme();

    assert.equal(initial, "dark");
    assert.equal(dataset.theme, "dark");
    assert.equal(getCurrentTheme(), "dark");
    assert.equal(isDarkTheme(), true);
    assert.equal(btn.textContent, "☀\uFE0E Light");
    assert.equal(btn.attributes["aria-pressed"], "true");
    assert.equal(btn.attributes["aria-label"], "Switch to light theme");
  });

  it("clicking toggle switches theme, persists to storage, and invokes callback", () => {
    const { dataset, btn, storage } = installFakeEnv({ prefersDark: false });
    const changes: Theme[] = [];
    initTheme((theme) => changes.push(theme));

    assert.equal(dataset.theme, "light");
    assert.equal(btn.attributes["aria-pressed"], "false");

    btn.click();
    assert.equal(dataset.theme, "dark");
    assert.equal(storage.get(THEME_STORAGE_KEY), "dark");
    assert.equal(btn.textContent, "☀\uFE0E Light");
    assert.equal(btn.attributes["aria-pressed"], "true");
    assert.deepEqual(changes, ["dark"]);

    btn.click();
    assert.equal(dataset.theme, "light");
    assert.equal(storage.get(THEME_STORAGE_KEY), "light");
    assert.equal(btn.textContent, "☾ Dark");
    assert.equal(btn.attributes["aria-pressed"], "false");
    assert.deepEqual(changes, ["dark", "light"]);
  });

  it("handles localStorage errors gracefully", () => {
    const { dataset, btn } = installFakeEnv({
      prefersDark: false,
      throwOnStorage: true,
    });
    initTheme();
    assert.equal(dataset.theme, "light");

    btn.click();
    assert.equal(dataset.theme, "dark");
  });

  it("follows system preference changes only when no explicit preference is saved", () => {
    const { dataset, btn, mediaQuery } = installFakeEnv({ prefersDark: false });
    const changes: Theme[] = [];
    initTheme((theme) => changes.push(theme));

    mediaQuery.dispatchChange(true);
    assert.equal(dataset.theme, "dark");
    assert.deepEqual(changes, ["dark"]);

    // Clicking saves explicit preference; subsequent system changes are ignored.
    btn.click();
    assert.equal(dataset.theme, "light");
    mediaQuery.dispatchChange(true);
    assert.equal(dataset.theme, "light");
    assert.deepEqual(changes, ["dark", "light"]);
  });

  it("applyTheme is safe outside a browser DOM", () => {
    restoreGlobals();
    applyTheme("dark");
    assert.equal(getCurrentTheme(), "light");
    assert.equal(isDarkTheme(), false);
  });
});
