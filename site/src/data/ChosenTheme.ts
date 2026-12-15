/**
 * The reader's chosen theme, if they chose one: the theme toggle stores it in localStorage and in a cookie
 * (src/theme/theme.ts), so the Worker can render the page in it (the toggle's state, `<html data-theme>`)
 * and nothing changes when the app starts. `null` when the page follows the system setting.
 *
 *   ChosenTheme.at(themeFromCookie(request.headers.get("cookie")))   // the Worker (server/seo.ts; theme.ts parses it)
 *   ChosenTheme.layer                                                // the browser (entry.ts): the same choice
 */
import { Context, Layer } from "effect";

import type { ThemeMode } from "../contracts.ts";
import { chosenTheme } from "../theme/theme.ts";

export class ChosenTheme extends Context.Service<ChosenTheme, { readonly theme: ThemeMode | null }>()("tiger/data/ChosenTheme") {
  /** A known choice: the Worker's (from the request's cookie), or a test's. */
  static readonly at = (theme: ThemeMode | null) => Layer.succeed(this, { theme });

  /** The browser's: the stored choice, else the toggle's cookie, read when the Layer is built (entry.ts). */
  static readonly layer = Layer.sync(this, () => ({ theme: chosenTheme() }));
}
