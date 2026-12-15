/**
 * The shell's views: header, drawer, footer, 404, skip link and live region, over the kit, with the
 * App's Messages on the controls. Markup and classes are layout.ts's (the header and drawer mirror its
 * interactive trees; the footer and the 404 are its kit-generic functions), so the served page and the
 * app are one markup. shell.test.ts holds them equal.
 *
 * The header is layout.ts's two headers in one view, switched by `interactive` (the App's `mounted`):
 * - not interactive (the Worker's render, and the first frame it hydrates): the controls that need
 *   scripting (search, the theme toggle, Menu) are inert and carry `data-requires-js`, so tokens.css
 *   hides them without scripting and shows the plain "Menu" link to the footer instead;
 * - interactive (once the app runs): the controls work, search names its shortcut, and the "Menu" link
 *   is gone (the drawer does its job).
 */
import type { Html } from "effect/ui/html";

import type { SiteRoute, ThemeMode } from "../../contracts.ts";
import { FACTS } from "../../facts.ts";
import { PRIMARY_NAV, SHELL_IDS, footerWith, notFoundWith, type NavItem } from "../../layout.ts";
import { STATUS_REGION_ID } from "../../ui/kit.ts";
import { cx } from "../../ui/tree.ts";
import type { Node, SiteKit } from "../ui/kit.ts";

export interface ShellState<M> {
  readonly route: SiteRoute;
  readonly theme: ThemeMode;
  /** "⌘K" on Apple platforms, else "Ctrl K" (the accessible shortcut; the visible hint is CSS). */
  readonly apple: boolean;
  readonly drawerOpen: boolean;
  /** The app runs in the browser: the controls work. False in the Worker's render. */
  readonly interactive: boolean;
  readonly onSearch: M;
  readonly onTheme: M;
  readonly onMenu: M;
  readonly onCloseMenu: M;
  /** The drawer closed itself (Escape, the browser): the Model follows. */
  readonly onDrawerClosed: M;
}

const brand = <M>(k: SiteKit<M>): Node<M> => k.el("a", { class: "site-brand", href: "/" }, [k.el("span", { class: "ui-wordmark" }, ["tiger-tla"])]);

const navLink = <M>(k: SiteKit<M>, item: NavItem, route: SiteRoute, className: string): Node<M> =>
  k.el("a", { class: className, href: item.href, ...(item.isActive(route) ? { "aria-current": "page" } : {}) }, [item.label]);

/** A control the served page shows in its final place before the app runs: inert, and hidden without scripting. */
const UNTIL_MOUNT = { inert: "", "data-requires-js": "" } as const;

const githubLink = <M>(k: SiteKit<M>, className: string): Node<M> =>
  k.el("a", { class: className, href: FACTS.repo.url, rel: "noopener" }, ["GitHub", k.icon("external", "ui-ext")]);

/** The site header. */
export const Header = <M>(h: Html.H<M>, k: SiteKit<M>, s: ShellState<M>) =>
  h.header.attrs({ class: "site-header" }).children(
    brand(k),
    k.el("nav", { class: "site-nav", "aria-label": "Main navigation" }, [
      k.el(
        "ul",
        { class: "site-nav-list" },
        PRIMARY_NAV.map((item) =>
          k.el("li", { class: cx(!item.narrow && "site-nav-item--wide", `site-nav-item--${item.href.replace(/[^a-z0-9]+/g, "")}`) }, [navLink(k, item, s.route, "site-nav-link")]),
        ),
      ),
    ]),
    h.div.attrs({ class: "site-tools" }).children(
      h.button
        .attrs({
          class: "site-search",
          type: "button",
          "aria-haspopup": "dialog",
          ...(s.interactive ? { "aria-keyshortcuts": s.apple ? "Meta+K" : "Control+K" } : UNTIL_MOUNT),
        })
        .on("click", s.onSearch)
        .children(
          k.icon("search"),
          "Search",
          k.el("kbd", { class: "ui-kbd site-search-keys", "aria-hidden": "true" }, [
            k.el("span", { class: "site-key site-key--apple" }, ["⌘K"]),
            k.el("span", { class: "site-key site-key--other" }, ["Ctrl K"]),
          ]),
        ),
      h.button
        .attrs({
          class: "site-icon-btn theme-toggle",
          type: "button",
          "aria-label": "Dark theme",
          "aria-pressed": s.theme === "dark" ? "true" : "false",
          title: "Dark theme",
          ...(s.interactive ? {} : UNTIL_MOUNT),
        })
        .on("click", s.onTheme)
        .children(k.icon("moon"), k.icon("sun")),
      githubLink(k, "site-github"),
    ),
    h.button
      .attrs({
        class: "site-menu-btn",
        id: SHELL_IDS.menuButton,
        type: "button",
        "aria-haspopup": "dialog",
        "aria-controls": SHELL_IDS.drawer,
        "aria-expanded": s.drawerOpen ? "true" : "false",
        ...(s.interactive ? {} : UNTIL_MOUNT),
      })
      .on("click", s.onMenu)
      .children("Menu"),
    // Without scripting the drawer cannot open: "Menu" jumps to the footer's links (tokens.css shows it then).
    s.interactive ? null : k.el("a", { class: "site-menu-link", href: `#${SHELL_IDS.footerNav}` }, ["Menu"]),
  );

/**
 * The drawer below 1024: a modal `<dialog>` while the Model says open (`.modal`: top layer, the page
 * behind inert, focus kept inside; Escape and the backdrop come back as `cancel`).
 */
export const Drawer = <M>(h: Html.H<M>, k: SiteKit<M>, s: ShellState<M>) =>
  h.dialog
    .attrs({ class: "site-drawer", id: SHELL_IDS.drawer, "aria-label": "Menu" })
    .modal(s.drawerOpen)
    .on("cancel", s.onDrawerClosed)
    .on("close", s.onDrawerClosed)
    .children(
      h.div.attrs({ class: "site-drawer-frame" }).children(
        h.div.attrs({ class: "site-drawer-head" }).children(
          brand(k),
          h.button.attrs({ class: "ui-btn ui-btn--line", type: "button" }).on("click", s.onCloseMenu).children("Close menu"),
        ),
        k.el("nav", { class: "site-drawer-nav", "aria-label": "Main navigation" }, [
          k.el("ul", { class: "site-drawer-list" }, PRIMARY_NAV.map((item) => k.el("li", {}, [navLink(k, item, s.route, "site-drawer-link")]))),
        ]),
        h.div.attrs({ class: "site-drawer-tools" }).children(
          h.button.attrs({ class: "ui-btn ui-btn--line", type: "button", "aria-haspopup": "dialog" }).on("click", s.onSearch).children("Search"),
          h.button
            .attrs({ class: "ui-btn ui-btn--line site-theme-switch theme-toggle", type: "button", "aria-pressed": s.theme === "dark" ? "true" : "false" })
            .on("click", s.onTheme)
            .children("Dark theme", h.span.attrs({ class: "site-theme-box", "aria-hidden": "true" })),
          githubLink(k, "ui-btn ui-btn--line"),
        ),
      ),
    );

export const Footer = <M>(k: SiteKit<M>): Node<M> => footerWith(k);

export const NotFound = <M>(k: SiteKit<M>, path: string): Node<M> => notFoundWith(k, path);

/** The skip link and the shell's polite live region (#ui-status: copy results, route titles). */
export const SkipLink = <M>(k: SiteKit<M>): Node<M> => k.skipLink(`#${SHELL_IDS.main}`);
export const StatusRegion = <M>(k: SiteKit<M>): Node<M> => k.liveRegion({ id: STATUS_REGION_ID });
