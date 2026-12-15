/**
 * The reader's chosen theme, if they chose one: the theme toggle stores it in localStorage and in a cookie
 * (src/theme/theme.ts), so the Worker can render the page in it (the toggle's state, `<html data-theme>`)
 * and nothing changes when the app starts. `null` when the page follows the system setting.
 *
 *   ChosenTheme.at(themeFromCookie(request.headers.get("cookie")))   // the Worker (server/seo.ts)
 *   ChosenTheme.layer                                                // the browser (entry.ts): the stored choice
 */
import { Context, Layer } from "effect";

import { THEME_STORAGE_KEY, type ThemeMode } from "../contracts.ts";
import { storedTheme } from "../theme/theme.ts";

/** The cookie the toggle writes (the same name as the stored choice). */
export const THEME_COOKIE = THEME_STORAGE_KEY;

/** The chosen theme in a `Cookie` header, or `null` (no header, no such cookie, or not "light"/"dark"). */
export const themeFromCookie = (header: string | null): ThemeMode | null => {
  if (header === null) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== THEME_COOKIE) continue;
    const value = rest.join("=");
    return value === "light" || value === "dark" ? value : null;
  }
  return null;
};

export class ChosenTheme extends Context.Service<ChosenTheme, { readonly theme: ThemeMode | null }>()("tiger/data/ChosenTheme") {
  /** A known choice: the Worker's (from the request's cookie), or a test's. */
  static readonly at = (theme: ThemeMode | null) => Layer.succeed(this, { theme });

  /** The browser's: the stored choice, read when the Layer is built (entry.ts). */
  static readonly layer = Layer.sync(this, () => ({ theme: storedTheme() }));
}
