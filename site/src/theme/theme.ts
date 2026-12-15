/**
 * The theme in the browser: the document is the source of truth before the app runs (index.html's
 * first-paint script sets `:root[data-theme]` from the stored choice or the system), the App's Model
 * after. Browser-only functions; the App calls them from Commands.
 *
 *   readTheme()                   // { theme, chosen } as the document has it
 *   applyTheme("dark", true)      // data-theme, one theme-color meta, the stored choice and its cookie, `tiger:theme-changed`
 *
 * Code outside the App that follows the theme listens for `THEME_CHANGED`.
 */
import { THEME_STORAGE_KEY, type ThemeMode } from "../contracts.ts";

/** Fired on window after the theme changed: `detail.theme`. */
export const THEME_CHANGED = "tiger:theme-changed";

export const readDocumentTheme = (): ThemeMode => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

/** The stored theme choice, or null when the page follows the system setting. */
export const storedTheme = (): ThemeMode | null => {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "light" || saved === "dark" ? saved : null;
  } catch (error) {
    console.warn("[theme] cannot read the stored theme (localStorage unavailable):", error);
    return null;
  }
};

export const readTheme = (): { readonly theme: ThemeMode; readonly chosen: boolean } => ({ theme: readDocumentTheme(), chosen: storedTheme() !== null });

/** One <meta name="theme-color"> whose content is the computed --paper of the applied theme. */
export const syncThemeColor = (): void => {
  const paper = getComputedStyle(document.documentElement).getPropertyValue("--paper").trim();
  if (paper === "") {
    console.error("[theme] --paper is not defined; is src/tokens.css loaded? theme-color left as is");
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
  if (changed) window.dispatchEvent(new CustomEvent(THEME_CHANGED, { detail: { theme } }));
};
