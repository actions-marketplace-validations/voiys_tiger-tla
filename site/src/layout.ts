/**
 * The shell's link tables, ids, footer and 404, written once over the kit (`k` is the Effect UI kit in
 * the App, src/components/shell/Shell.ts; the tree kit in tests). Every visible word comes from COPY.md
 * "Shell" and "404"; every URL and the version from src/facts.ts. The header and the drawer are the
 * App's own views (Shell.ts).
 */
import type { SiteRoute } from "./contracts.ts";
import { FACTS } from "./facts.ts";
import type { Kit } from "./ui/kit.ts";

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
// Ids
// ---------------------------------------------------------------------------------------------

export const SHELL_IDS = {
  drawer: "site-drawer",
  menuButton: "site-menu-button",
  footerNav: "site-footer-nav",
  main: "page-host",
} as const;

// ---------------------------------------------------------------------------------------------
// Footer and 404
// ---------------------------------------------------------------------------------------------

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
