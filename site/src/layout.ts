/**
 * The shell as ui trees (src/ui/tree.ts): header, mobile drawer, footer, the
 * 404 page, the route loading and error panels. DOM-free, so the router
 * renders them through `toFoldkit` and the Worker's no-JS HTML through
 * `toHtml`: one markup, two renderers.
 *
 *   shellHeaderTree({ route, interactive: false })          // Worker: the same controls, inert until the app mounts
 *   shellHeaderTree({ route, interactive: true, theme, keyHint, drawerOpen })  // client
 *   shellFooterTree()   notFoundTree(path)   shellDrawerTree({ route, theme })
 *
 * Interactive controls declare actions (SHELL_ACTIONS); the router maps them
 * to its Messages. Every visible word comes from COPY.md "Shell" and "404";
 * every URL and the version from src/facts.ts.
 */
import type { SiteRoute, ThemeMode } from "./contracts.ts";
import { FACTS } from "./facts.ts";
import { button, cell, codePieces, icon, link, skipLink, treeKit, withTlaPlus } from "./ui/components.ts";
import type { Kit } from "./ui/kit.ts";
import { cx, el, type Child, type UiElement } from "./ui/tree.ts";

// ---------------------------------------------------------------------------------------------
// Link tables
// ---------------------------------------------------------------------------------------------

export interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly isActive: (route: SiteRoute) => boolean;
  /** Shown in the header below 1024 too (Learn moves into the drawer). */
  readonly narrow: boolean;
}

export const PRIMARY_NAV: ReadonlyArray<NavItem> = [
  { href: "/learn", label: "Learn", narrow: false, isActive: (route) => route._tag === "LearnIndex" || route._tag === "LearnChapter" },
  { href: "/docs", label: "Docs", narrow: true, isActive: (route) => route._tag === "DocsIndex" || route._tag === "DocsArticle" },
  {
    href: "/playground",
    label: "Playground",
    narrow: true,
    isActive: (route) => route._tag === "Playground" || route._tag === "SharedPlayground",
  },
  {
    href: "/downloads",
    label: "Downloads",
    narrow: false,
    isActive: (route) => route._tag === "Downloads",
  },
];

export interface FooterLink {
  readonly href: string;
  readonly label: string;
  /** The label already says it leaves the site (no hidden " (external)"). */
  readonly saysExternal?: boolean;
}

export interface FooterColumn {
  readonly id: string;
  readonly heading: string;
  readonly links: ReadonlyArray<FooterLink>;
}

export const FOOTER_COLUMNS: ReadonlyArray<FooterColumn> = [
  {
    id: "footer-site",
    heading: "Site",
    links: [
      { href: "/learn", label: "Learn TLA⁺" },
      { href: "/docs", label: "Docs" },
      { href: "/playground", label: "Playground" },
      { href: "/downloads", label: "Downloads" },
      { href: "/docs/reference/cli", label: "CLI reference" },
    ],
  },
  {
    id: "footer-agents",
    heading: "For agents",
    links: [
      { href: "/skill.md", label: "/skill.md" },
      { href: "/llms.txt", label: "/llms.txt" },
      { href: "/llms-full.txt", label: "/llms-full.txt" },
    ],
  },
  {
    id: "footer-project",
    heading: "Project",
    links: [
      { href: FACTS.repo.url, label: "GitHub", saysExternal: true },
      { href: FACTS.repo.releasesUrl, label: "Releases" },
      // The site's benchmarks page (every number with its date and conditions), not a file in the repo.
      { href: "/docs/explanation/benchmarks", label: "Benchmarks" },
      { href: FACTS.arena.url, label: "TLA⁺ Arena" },
      { href: FACTS.fuzztla.findingsUrl, label: "FuzzTLA findings" },
    ],
  },
];

/** The footer line: `tiger-tla {version} · MIT`. */
export const FOOTER_LINE = `tiger-tla ${FACTS.version} · ${FACTS.license}`;

// ---------------------------------------------------------------------------------------------
// Actions and ids the router wires
// ---------------------------------------------------------------------------------------------

export const SHELL_ACTIONS = {
  search: "shell:search",
  theme: "shell:theme",
  openMenu: "shell:open-menu",
  closeMenu: "shell:close-menu",
} as const;

export const SHELL_IDS = {
  drawer: "site-drawer",
  menuButton: "site-menu-button",
  footerNav: "site-footer-nav",
  main: "page-host",
} as const;

export type ShellAction = (typeof SHELL_ACTIONS)[keyof typeof SHELL_ACTIONS];

// ---------------------------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------------------------

const wordmark = (): UiElement => el("span", { class: "ui-wordmark" }, ["tiger-tla"]);

const brandLink = (): UiElement => el("a", { class: "site-brand", href: "/" }, [wordmark()]);

const navLink = (item: NavItem, route: SiteRoute, className: string): UiElement =>
  el("a", { class: className, href: item.href, ...(item.isActive(route) ? { "aria-current": "page" } : {}) }, [item.label]);

/**
 * A control the served page shows in its final place before the app mounts: inert (no focus, no
 * clicks, out of the accessibility tree) and dropped only where scripting is off (tokens.css
 * section 9). The app's header renders the live control in the same box.
 */
const UNTIL_MOUNT = { inert: true, "data-requires-js": "" } as const;

/**
 * Both icons: tokens.css shows the moon on a light page and the sun on a dark one (`:root[data-theme]`
 * is set before first paint), so the served toggle is right before the app knows the theme.
 */
const themeToggleIcon = (theme: ThemeMode, interactive: boolean): UiElement =>
  el(
    "button",
    {
      class: "site-icon-btn theme-toggle",
      type: "button",
      // Toggle pattern: a stable name and aria-pressed (COPY.md: "Dark theme", pressed / not pressed).
      "aria-label": "Dark theme",
      "aria-pressed": theme === "dark" ? "true" : "false",
      title: "Dark theme",
      ...(interactive ? { on: { click: [SHELL_ACTIONS.theme, ""] } } : UNTIL_MOUNT),
    },
    [icon("moon"), icon("sun")],
  );

/**
 * The search shortcut both ways; tokens.css shows the one for this platform (`:root[data-keys]`).
 * The served header cannot know the platform, so both trees carry both and are the same box.
 */
const searchKeys = (): UiElement =>
  el("kbd", { class: "ui-kbd site-search-keys", "aria-hidden": "true" }, [
    el("span", { class: "site-key site-key--apple" }, ["⌘K"]),
    el("span", { class: "site-key site-key--other" }, ["Ctrl K"]),
  ]);

const githubLink = (className: string): UiElement =>
  el("a", { class: className, href: FACTS.repo.url, rel: "noopener" }, ["GitHub", icon("external", "ui-ext")]);

export interface ShellHeaderOptions {
  readonly route: SiteRoute;
  /**
   * Client: search, theme toggle and the menu button, live. Worker: the same three in the same
   * places, inert until the app mounts, plus a "Menu" link to the footer shown only without scripting.
   */
  readonly interactive: boolean;
  /** Required when interactive. */
  readonly theme?: ThemeMode;
  /** "⌘K" on Apple platforms, "Ctrl K" elsewhere (ui/behaviors.ts searchKeyHint). Required when interactive. */
  readonly keyHint?: string;
  readonly drawerOpen?: boolean;
}

/** The site header. */
export const shellHeaderTree = (opts: ShellHeaderOptions): UiElement => {
  if (opts.interactive && (opts.theme === undefined || opts.keyHint === undefined)) {
    throw new Error("[layout] an interactive header needs theme and keyHint");
  }
  const theme = opts.theme ?? "light";
  return el("header", { class: "site-header" }, [
    brandLink(),
    el("nav", { class: "site-nav", "aria-label": "Main navigation" }, [
      el(
        "ul",
        { class: "site-nav-list" },
        PRIMARY_NAV.map((item) =>
          el("li", { class: cx(!item.narrow && "site-nav-item--wide", `site-nav-item--${item.href.replace(/[^a-z0-9]+/g, "")}`) }, [
            navLink(item, opts.route, "site-nav-link"),
          ]),
        ),
      ),
    ]),
    el("div", { class: "site-tools" }, [
      el(
        "button",
        {
          class: "site-search",
          type: "button",
          "aria-haspopup": "dialog",
          ...(opts.interactive
            ? { "aria-keyshortcuts": opts.keyHint === "⌘K" ? "Meta+K" : "Control+K", on: { click: [SHELL_ACTIONS.search, ""] } }
            : UNTIL_MOUNT),
        },
        [icon("search"), "Search", searchKeys()],
      ),
      themeToggleIcon(theme, opts.interactive),
      githubLink("site-github"),
    ]),
    el(
      "button",
      {
        class: "site-menu-btn",
        id: SHELL_IDS.menuButton,
        type: "button",
        "aria-haspopup": "dialog",
        "aria-controls": SHELL_IDS.drawer,
        "aria-expanded": opts.drawerOpen === true ? "true" : "false",
        ...(opts.interactive ? { on: { click: [SHELL_ACTIONS.openMenu, ""] } } : UNTIL_MOUNT),
      },
      ["Menu"],
    ),
    // Without scripting the drawer cannot open: "Menu" jumps to the footer's links instead.
    opts.interactive ? null : el("a", { class: "site-menu-link", href: `#${SHELL_IDS.footerNav}` }, ["Menu"]),
  ]);
};

/**
 * The drawer below 1024: a native modal `<dialog>` (focus moves in, the page behind is inert,
 * Escape closes). The router opens and closes it with showModal()/close() and returns focus to
 * the menu button.
 */
export const shellDrawerTree = (opts: { readonly route: SiteRoute; readonly theme: ThemeMode }): UiElement =>
  el("dialog", { class: "site-drawer", id: SHELL_IDS.drawer, "aria-label": "Menu", key: "site-drawer" }, [
    el("div", { class: "site-drawer-frame" }, [
      el("div", { class: "site-drawer-head" }, [
        brandLink(),
        button({ label: "Close menu", variant: "line", on: [SHELL_ACTIONS.closeMenu, ""] }),
      ]),
      el("nav", { class: "site-drawer-nav", "aria-label": "Main navigation" }, [
        el("ul", { class: "site-drawer-list" }, PRIMARY_NAV.map((item) => el("li", {}, [navLink(item, opts.route, "site-drawer-link")]))),
      ]),
      el("div", { class: "site-drawer-tools" }, [
        el("button", { class: "ui-btn ui-btn--line", type: "button", "aria-haspopup": "dialog", on: { click: [SHELL_ACTIONS.search, ""] } }, [
          "Search",
        ]),
        el(
          "button",
          {
            class: "ui-btn ui-btn--line site-theme-switch theme-toggle",
            type: "button",
            "aria-pressed": opts.theme === "dark" ? "true" : "false",
            on: { click: [SHELL_ACTIONS.theme, ""] },
          },
          ["Dark theme", el("span", { class: "site-theme-box", "aria-hidden": "true" })],
        ),
        githubLink("ui-btn ui-btn--line"),
      ]),
    ]),
  ]);

/** The site footer: wordmark, three link groups, the version line in a 64px bar (both renderers). */
export const footerWith = <N extends C, C>(k: Kit<N, C>): N =>
  k.el("footer", { class: "site-footer" }, [
    k.el("div", { class: "site-footer-grid" }, [
      k.el("div", { class: "site-footer-brand" }, [k.el("a", { class: "site-brand", href: "/" }, [k.el("span", { class: "ui-wordmark" }, ["tiger-tla"])])]),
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

/** The site footer as a tree. */
export const shellFooterTree = (): UiElement => footerWith(treeKit);

export const NOT_FOUND_LINKS: ReadonlyArray<{ readonly href: string; readonly label: string }> = [
  { href: "/", label: "Home" },
  { href: "/learn", label: "Learn" },
  { href: "/docs", label: "Docs" },
];

/** The 404 page: one ink cell filling the page (COPY.md "404"), both renderers. */
export const notFoundWith = <N extends C, C>(k: Kit<N, C>, path: string): N =>
  k.cell({ as: "section", labelledBy: "not-found-title", tone: "ink", class: "site-not-found" }, [
    k.el("div", { class: "c-1-8 ui-flow" }, [
      k.el("h1", { class: "ui-display", id: "not-found-title" }, ["404"]),
      // The path breaks only after a "/", never at a hyphen (inline code is otherwise unbroken).
      k.el("p", { class: "ui-lead" }, ["There is no page at ", k.el("code", { class: "ui-inline-code ui-inline-code--long" }, k.codePieces(path, "/")), "."]),
      // Three links, no buttons (DESIGN.md "404"): the way home and the two places a stale link
      // most likely pointed into. Playground is one step away in the header.
      k.el(
        "ul",
        { class: "site-not-found-links" },
        NOT_FOUND_LINKS.map((item) => k.el("li", {}, [k.link({ href: item.href, label: item.label })])),
      ),
    ]),
  ]);

/** The 404 page as a tree. */
export const notFoundTree = (path: string): UiElement => notFoundWith(treeKit, path);

/** The route chunk loading panel: one muted line in a cell, no spinner. */
export const loadingTree = (): UiElement =>
  cell({ class: "page-loading-cell" }, [el("p", { class: "page-loading", role: "status" }, ["Loading…"])]);

/** The route error panel: an ink-ruled cell with the message, a Reload button and the error text. */
export const errorTree = (message: string, detail: string): UiElement =>
  cell({ as: "section", labelledBy: "page-error-title", class: "page-error" }, [
    el("div", { class: "c-1-8 ui-flow", role: "alert" }, [
      el("p", { class: "ui-label" }, ["Error"]),
      el("h1", { class: "ui-h1", id: "page-error-title" }, [message]),
      el("div", { class: "ui-actions" }, [el("button", { class: "ui-btn ui-btn--solid page-error-reload", type: "button" }, ["Reload"])]),
      el("pre", { class: "page-error-detail" }, [detail]),
    ]),
  ]);


/**
 * The whole no-JS page body for the Worker: skip link, then the frame with the static header,
 * `main#page-host` holding `main`, and the footer. Render with `toHtml` into `<div id="root">`;
 * the client replaces it on boot with the same markup from the router.
 *
 *   semanticFallbackHtml = toHtml(edgeShellTree({ _tag: "DocsIndex" }, [cell(...), ...]))
 */
export const edgeShellTree = (route: SiteRoute, main: ReadonlyArray<Child>): UiElement =>
  el("div", { class: "edge-fallback" }, [
    skipLink(`#${SHELL_IDS.main}`),
    el("div", { class: "site-frame" }, [
      shellHeaderTree({ route, interactive: false }),
      el("main", { id: SHELL_IDS.main, class: "site-main", tabindex: -1 }, main),
      shellFooterTree(),
    ]),
  ]);
