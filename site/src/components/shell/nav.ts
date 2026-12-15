/**
 * The shell's link tables and ids: the header's and the drawer's navigation, the footer's link groups
 * and line, the 404's links. Data only, so the Worker's OG cards (src/server/og.ts) read it too. Every
 * visible word comes from COPY.md "Shell" and "404"; every URL and the version from src/facts.ts. The
 * views are src/components/shell/Shell.ts.
 */
import type { SiteRoute } from "../../contracts.ts";
import { ARENA_URL, FUZZTLA_FINDINGS_URL, LICENSE, RELEASES_URL, REPO_URL, VERSION } from "../../facts/identity.ts";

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
      { href: REPO_URL, label: "GitHub", saysExternal: true },
      { href: RELEASES_URL, label: "Releases" },
      // The site's benchmarks page (every number with its date and conditions), not a file in the repo.
      { href: "/docs/explanation/benchmarks", label: "Benchmarks" },
      { href: ARENA_URL, label: "TLA⁺ Arena" },
      { href: FUZZTLA_FINDINGS_URL, label: "FuzzTLA findings" },
    ],
  },
];

/** The footer line: `tiger-tla {version} · MIT`. */
export const FOOTER_LINE = `tiger-tla ${VERSION} · ${LICENSE}`;

// ---------------------------------------------------------------------------------------------
// Ids
// ---------------------------------------------------------------------------------------------

export const SHELL_IDS = {
  drawer: "site-drawer",
  menuButton: "site-menu-button",
  footerNav: "site-footer-nav",
  main: "page-host",
} as const;

/** The 404's links: the way home and the two places a stale link most likely pointed into. */
export const NOT_FOUND_LINKS: ReadonlyArray<{ readonly href: string; readonly label: string }> = [
  { href: "/", label: "Home" },
  { href: "/learn", label: "Learn" },
  { href: "/docs", label: "Docs" },
];
