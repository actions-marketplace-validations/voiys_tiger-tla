/**
 * The shell's views: header, footer, 404, skip link, live region and a failed part, over the kit, with
 * the App's Messages on the controls (the Menu drawer is MenuDrawer.ts, loaded on its first open). The link tables and ids are nav.ts's. The Worker renders these same
 * views, so the served page is the app's first frame.
 *
 * The header switches on `interactive` (the App's `mounted`):
 * - not interactive (the Worker's render, and the first frame it hydrates): the controls that need
 *   scripting (search, the theme toggle, Menu) are inert and carry `data-requires-js`, so tokens.css
 *   hides them without scripting and shows the plain "Menu" link to the footer instead;
 * - interactive (once the app runs): the controls work, search names its shortcut, and the "Menu" link
 *   is gone (the drawer does its job).
 */
import type { Html } from "effect/ui/html";

import type { SiteRoute, ThemeMode } from "../../contracts.ts";
import { REPO_URL } from "../../facts/identity.ts";
import { cx } from "../../ui/cx.ts";
import { Button } from "../ui/Button.ts";
import { BUG_REPORT_SUMMARY, type DescribedFailure } from "../../ui/failure.ts";
import { STATUS_REGION_ID, type Node, type ShellKit } from "../ui/shellKit.ts";
import { FOOTER_COLUMNS, FOOTER_LINE, NOT_FOUND_LINKS, PRIMARY_NAV, SHELL_IDS, type NavItem } from "./nav.ts";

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
  /** The drawer closed itself (Escape, the browser): the Model follows. */
  readonly onDrawerClosed: M;
  /** The drawer finished closing (focus has gone back): what waited on it can go on. */
  readonly onDrawerSettled: M;
}

export const brand = <M>(k: ShellKit<M>): Node<M> => k.el("a", { class: "site-brand", href: "/" }, [k.el("span", { class: "ui-wordmark" }, ["tiger-tla"])]);

export const navLink = <M>(k: ShellKit<M>, item: NavItem, route: SiteRoute, className: string): Node<M> =>
  k.el("a", { class: className, href: item.href, ...(item.isActive(route) ? { "aria-current": "page" } : {}) }, [item.label]);

/** A control the served page shows in its final place before the app runs: inert, and hidden without scripting. */
const UNTIL_MOUNT = { inert: "", "data-requires-js": "" } as const;

export const githubLink = <M>(k: ShellKit<M>, className: string): Node<M> =>
  k.el("a", { class: className, href: REPO_URL, rel: "noopener" }, ["GitHub", k.icon("external", "ui-ext")]);

/** The site header. */
export const Header = <M>(h: Html.H<M>, k: ShellKit<M>, s: ShellState<M>) =>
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

/** The site footer: wordmark, three link groups, the version line in a 64px bar. */
export const Footer = <M>(k: ShellKit<M>): Node<M> =>
  k.el("footer", { class: "site-footer" }, [
    k.el("div", { class: "site-footer-grid" }, [
      k.el("div", { class: "site-footer-brand" }, [brand(k)]),
      k.el(
        "nav",
        { class: "site-footer-nav", id: SHELL_IDS.footerNav, "aria-label": "Footer navigation" },
        FOOTER_COLUMNS.map((column) =>
          k.el("div", { class: `site-footer-group ${column.id.replace("footer-", "site-footer-group--")}` }, [
            k.el("p", { class: "ui-label", id: column.id }, [column.heading]),
            k.el(
              "ul",
              { class: "site-footer-list", "aria-labelledby": column.id },
              column.links.map((item) =>
                k.el("li", {}, [k.link({ href: item.href, label: k.withTlaPlus(item.label), ...(item.saysExternal === true ? { saysExternal: true } : {}) })]),
              ),
            ),
          ]),
        ),
      ),
    ]),
    k.el("div", { class: "site-footer-bar" }, [k.el("p", { class: "site-footer-line" }, [FOOTER_LINE])]),
  ]);

/** The 404 page: one ink cell filling the page (design/COPY.md "404"). */
export const NotFound = <M>(k: ShellKit<M>, path: string): Node<M> =>
  k.cell({ as: "section", labelledBy: "not-found-title", tone: "ink", class: "site-not-found" }, [
    k.el("div", { class: "c-1-8 ui-flow" }, [
      k.el("h1", { class: "ui-display", id: "not-found-title" }, ["404"]),
      // The path breaks only after a "/", never at a hyphen (inline code is otherwise unbroken).
      k.el("p", { class: "ui-lead" }, ["There is no page at ", k.el("code", { class: "ui-inline-code ui-inline-code--long" }, k.codePieces(path, "/")), "."]),
      // Three links, no buttons (DESIGN.md "404"). Playground is one step away in the header.
      k.el(
        "ul",
        { class: "site-not-found-links" },
        NOT_FOUND_LINKS.map((item) => k.el("li", {}, [k.link({ href: item.href, label: item.label })])),
      ),
    ]),
  ]);

/**
 * A page or a part that failed, in the page's place inside the shell: what happened in plain words, a
 * Reload that loads it again, and the error's own words in a closed "Details for a bug report" disclosure
 * (the runtime logs the cause too). Never an empty `main` (App.ts draws it as every page's fallback).
 */
export const PartFailed = <M>(h: Html.H<M>, k: ShellKit<M>, o: { readonly failure: DescribedFailure; readonly onReload: M; readonly page: boolean }): Node<M> =>
  k.cell({ as: "section", labelledBy: "part-failed-title" }, [
    k.el("div", { class: "c-1-8 ui-flow" }, [
      k.heading(o.page ? 1 : 2, [o.failure.kind === "load" ? (o.page ? "This page did not load" : "This part did not load") : o.page ? "This page stopped working" : "This part stopped working"], { id: "part-failed-title" }),
      k.lead([o.failure.words]),
      k.actions([Button(h, { variant: "solid", label: "Reload", onPress: o.onReload })]),
      k.details({ summary: BUG_REPORT_SUMMARY }, [k.code(o.failure.detail)]),
    ]),
  ]);

/** The skip link and the shell's polite live region (#ui-status: copy results, route titles). */
export const SkipLink = <M>(k: ShellKit<M>): Node<M> => k.skipLink(`#${SHELL_IDS.main}`);
export const StatusRegion = <M>(k: ShellKit<M>): Node<M> => k.liveRegion({ id: STATUS_REGION_ID });
