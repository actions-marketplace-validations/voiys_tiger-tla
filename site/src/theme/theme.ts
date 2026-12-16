/**
 * The theme in the browser: the document is the source of truth before the app runs (index.html's
 * first-paint script sets `:root[data-theme]` by `firstPaintTheme`), the App's Model after. The rest are
 * browser-only functions; the App calls them from Commands.
 *
 *   firstPaintTheme(stored, served, systemDark)   // the rule the first-paint script follows
 *   readTheme()                                   // { theme, chosen } as the document has it
 *   applyTheme("dark", true)                      // data-theme, one theme-color meta, the stored choice and its cookie
 */
import { THEME_STORAGE_KEY, type ThemeMode } from "../contracts.ts";

const isThemeMode = (value: string | null | undefined): value is ThemeMode => value === "light" || value === "dark";

/**
 * The theme a page opens in: the stored choice, else the one the Worker served (the toggle's cookie, on
 * `<html data-theme>`), else the system's. index.html's inline script repeats this before any module
 * loads (it cannot import one); firstPaint.test.ts runs that script against it.
 */
export const firstPaintTheme = (stored: string | null, served: string | undefined, systemDark: boolean): ThemeMode =>
  isThemeMode(stored) ? stored : isThemeMode(served) ? served : systemDark ? "dark" : "light";

export const readDocumentTheme = (): ThemeMode => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

/** The cookie the toggle writes (the same name as the stored choice): the Worker serves the next page in it. */
export const THEME_COOKIE = THEME_STORAGE_KEY;

/** The chosen theme in a `Cookie` header, or `null` (no header, no such cookie, or not "light"/"dark"). */
export const themeFromCookie = (header: string | null): ThemeMode | null => {
  if (header === null) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== THEME_COOKIE) continue;
    const value = rest.join("=");
    return isThemeMode(value) ? value : null;
  }
  return null;
};

/** The stored theme choice, or null when there is none (or storage is blocked). */
export const storedTheme = (): ThemeMode | null => {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeMode(saved) ? saved : null;
  } catch (error) {
    console.warn("[theme] cannot read the stored theme (localStorage unavailable):", error);
    return null;
  }
};

/**
 * The reader's choice: the stored one, else the toggle's cookie (the page was served in it, and storage may be
 * blocked or cleared while the cookie stays). Null when the page follows the system setting.
 */
export const chosenTheme = (): ThemeMode | null => storedTheme() ?? themeFromCookie(document.cookie);

export const readTheme = (): { readonly theme: ThemeMode; readonly chosen: boolean } => ({ theme: readDocumentTheme(), chosen: chosenTheme() !== null });

/** One <meta name="theme-color"> whose content is the computed --paper of the applied theme. */
export const syncThemeColor = (): void => {
  const paper = getComputedStyle(document.documentElement).getPropertyValue("--paper").trim();
  if (paper === "") {
    console.error("[theme] --paper is not defined: the site stylesheet has not loaded, so theme-color is left as is");
    return;
  }
  const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
  const [keep, ...extra] = metas;
  for (const meta of extra) meta.remove();
  const meta = keep ?? document.head.appendChild(document.createElement("meta"));
  meta.name = "theme-color";
  meta.removeAttribute("media");
  meta.content = paper;
};

/** Applies a theme; `persist` stores it (a reader's choice), a system change applies without storing. */
export const applyTheme = (theme: ThemeMode, persist: boolean): void => {
  const root = document.documentElement;
  const changed = root.dataset.theme !== theme;
  if (changed) root.dataset.theme = theme;
  syncThemeColor();
  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (error) {
      console.warn("[theme] theme applied but not persisted (localStorage unavailable):", error);
    }
    // The Worker reads the choice from this cookie, so the next page is served in it (src/data/ChosenTheme.ts).
    document.cookie = `${THEME_STORAGE_KEY}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;
  }
};
