export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "coin-theme";
export const ThemeToggle = "#main #header button#themeToggle";

export function parseTheme(value: string | null | undefined): Theme | null {
  return value === "light" || value === "dark" ? value : null;
}

export function resolveInitialTheme(
  stored: string | null | undefined,
  prefersDark: boolean,
): Theme {
  return parseTheme(stored) ?? (prefersDark ? "dark" : "light");
}

export function nextTheme(current: Theme): Theme {
  return current === "dark" ? "light" : "dark";
}

export function themeToggleLabel(theme: Theme): string {
  return theme === "dark" ? "☀\uFE0E Light" : "☾ Dark";
}

export function themeToggleTitle(theme: Theme): string {
  return theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
}

export function getStoredTheme(): Theme | null {
  try {
    return parseTheme(globalThis.localStorage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveTheme(theme: Theme): void {
  try {
    globalThis.localStorage?.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage failures (e.g. restricted file:// or private browsing).
  }
}

export function getSystemPrefersDark(): boolean {
  return (
    globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false
  );
}

export function getCurrentTheme(): Theme {
  const attr = globalThis.document?.documentElement?.dataset?.theme;
  return parseTheme(attr) ?? "light";
}

export function isDarkTheme(): boolean {
  return getCurrentTheme() === "dark";
}

export function applyTheme(theme: Theme): void {
  const doc = globalThis.document;
  if (!doc) return;
  if (doc.documentElement) {
    doc.documentElement.dataset.theme = theme;
  }
  const btn = doc.querySelector<HTMLButtonElement>(ThemeToggle);
  if (btn) {
    const title = themeToggleTitle(theme);
    btn.textContent = themeToggleLabel(theme);
    btn.title = title;
    btn.setAttribute("aria-label", title);
    btn.setAttribute("aria-pressed", String(theme === "dark"));
  }
}

export function initTheme(onThemeChange?: (theme: Theme) => void): Theme {
  const initial = resolveInitialTheme(getStoredTheme(), getSystemPrefersDark());
  applyTheme(initial);

  const btn =
    globalThis.document?.querySelector<HTMLButtonElement>(ThemeToggle);
  btn?.addEventListener("click", () => {
    const next = nextTheme(getCurrentTheme());
    applyTheme(next);
    saveTheme(next);
    onThemeChange?.(next);
  });

  const mediaQuery = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
  mediaQuery?.addEventListener?.("change", (e) => {
    // Only follow system theme changes if the user hasn't explicitly saved a preference.
    if (getStoredTheme() === null) {
      const next: Theme = e.matches ? "dark" : "light";
      applyTheme(next);
      onThemeChange?.(next);
    }
  });

  return initial;
}
