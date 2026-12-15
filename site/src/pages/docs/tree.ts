/**
 * The docs pages as ui trees (src/ui/tree.ts): DOM-free, no CSS import, no Foldkit, so the
 * Worker can render the same `<main>` content as the browser:
 *
 *   toHtml(docsIndexTree())                 // /docs, complete static HTML
 *   toHtml(docsArticleTree(article))        // /docs/:quadrant/:slug, complete static HTML
 *   docsArticleTree(article, { interactive: { builder, activeSection, copyStatus } })  // the page
 *
 * Article bodies go through the site's one Markdown renderer (src/ui/markdown.ts). Every word of
 * the chrome comes from ./copy.ts; layout classes (`docs-*`) are drawn by ./docs.css.
 */
import { SITE_TITLES, type DocQuadrant } from "../../contracts.ts";
import { DOCS_CATALOG, type DocArticle } from "../../content/docs/index.ts";
import { button, cell, col, details, heading, label, lead, link, table } from "../../ui/components.ts";
import {
  RegionNames,
  SlugRegistry,
  collectHeadings,
  inlineText,
  parseInline,
  parseMarkdown,
  renderBlocks,
  renderInlineMarkdown,
  type Block,
} from "../../ui/markdown.ts";
import { cx, el, type Child, type UiElement, type UiNode } from "../../ui/tree.ts";
import { BUILDER_ID } from "./builderTree.ts";
import { QUADRANT_META, docsInQuadrant, markdownHrefOf, neighboursOf, orderDocs } from "./catalog.ts";
import { DOCS_COPY } from "./copy.ts";

export const DOCS_IDS = {
  title: "docs-title",
  sidebar: "docs-nav",
  drawer: "docs-drawer",
  drawerNav: "docs-drawer-nav",
  menuButton: "docs-menu-button",
  body: "docs-body",
  indexTitle: "docs-index-title",
} as const;

export const DOCS_ACTIONS = {
  copyPage: "docs:copy-page",
  openMenu: "docs:open-menu",
  closeMenu: "docs:close-menu",
} as const;

/** The CLI reference carries the command builder, after its first section. */
export const isCliReference = (article: Pick<DocArticle, "quadrant" | "slug">): boolean => article.quadrant === "reference" && article.slug === "cli";

// ---------------------------------------------------------------------------------------------
// Outline: one parse per article, shared by the body and "On this page"
// ---------------------------------------------------------------------------------------------

export interface TocEntry {
  readonly id: string;
  readonly text: string;
  readonly children: ReadonlyArray<{ readonly id: string; readonly text: string }>;
}

interface ParsedSection {
  readonly id: string;
  readonly heading: string;
  readonly blocks: ReadonlyArray<Block>;
}

interface Outline {
  readonly sections: ReadonlyArray<ParsedSection>;
  readonly toc: ReadonlyArray<TocEntry>;
}

/** Ids the page itself uses; body headings never take them. */
const PAGE_IDS = ["main", "page-host", "ui-status", ...Object.values(DOCS_IDS), BUILDER_ID];

const outlines = new WeakMap<DocArticle, Outline>();

const outlineOf = (article: DocArticle): Outline => {
  const cached = outlines.get(article);
  if (cached !== undefined) return cached;
  const slugs = new SlugRegistry([...PAGE_IDS, ...article.sections.map((section) => section.id)]);
  const sections = article.sections.map((section) => ({ id: section.id, heading: section.heading, blocks: parseMarkdown(section.bodyMarkdown, { slugs }) }));
  const toc = sections.map((section) => ({
    id: section.id,
    text: inlineText(parseInline(section.heading)),
    children: collectHeadings(section.blocks, 3)
      .filter((entry) => entry.level === 3)
      .map((entry) => ({ id: entry.id, text: entry.text })),
  }));
  const outline: Outline = { sections, toc };
  outlines.set(article, outline);
  return outline;
};

/** "On this page" entries, in order (the builder's entry included when it is drawn). */
export const tocOf = (article: DocArticle, withBuilder: boolean): ReadonlyArray<TocEntry> => {
  const { toc } = outlineOf(article);
  if (!withBuilder || !isCliReference(article)) return toc;
  const builder: TocEntry = { id: BUILDER_ID, text: DOCS_COPY.builder.heading, children: [] };
  return [...toc.slice(0, 1), builder, ...toc.slice(1)];
};

/** Every heading id in "On this page", flattened in document order (the scroll spy's targets). */
export const tocIds = (toc: ReadonlyArray<TocEntry>): ReadonlyArray<string> => toc.flatMap((entry) => [entry.id, ...entry.children.map((child) => child.id)]);

// ---------------------------------------------------------------------------------------------
// /docs
// ---------------------------------------------------------------------------------------------

/** The catalog index: H1, lead, every page as a row of one ruled table (page, what it covers, kind). */
export const docsIndexTree = (): UiElement => {
  const copy = DOCS_COPY.index;
  const [pageHead, coversHead, kindHead] = copy.catalogHead;
  return el("div", { class: "docs-index" }, [
    cell({ as: "section", labelledBy: DOCS_IDS.indexTitle }, [col(1, 8, [heading(1, [copy.h1], { id: DOCS_IDS.indexTitle }), lead([copy.lead])])]),
    cell({ class: "docs-catalog-cell" }, [
      table({
        caption: copy.catalogCaption,
        captionHidden: true,
        head: [pageHead, coversHead, kindHead],
        rows: orderDocs(DOCS_CATALOG).map((doc) => [
          [link({ href: doc.path, label: doc.title })],
          [el("span", {}, renderInlineMarkdown(doc.description))],
          QUADRANT_META[doc.quadrant].short,
        ]),
        mobile: "stack",
        class: "docs-catalog",
      }),
    ]),
  ]);
};

// ---------------------------------------------------------------------------------------------
// Sidebar (also the drawer's content)
// ---------------------------------------------------------------------------------------------

const QUADRANT_ORDER: ReadonlyArray<DocQuadrant> = ["tutorials", "guides", "reference", "explanation"];

/** The docs list, grouped by quadrant; the page you are on is ink with a 2px bar and aria-current. */
export const docsNavList = (current: Pick<DocArticle, "quadrant" | "slug"> | null, idPrefix: string): UiElement =>
  el(
    "div",
    { class: "docs-nav-groups" },
    QUADRANT_ORDER.map((quadrant) => {
      const docs = docsInQuadrant(DOCS_CATALOG, quadrant);
      const groupId = `${idPrefix}-${quadrant}`;
      return el("div", { class: "docs-nav-group" }, [
        el("p", { class: "ui-label", id: groupId }, [QUADRANT_META[quadrant].label]),
        el(
          "ul",
          { class: "docs-nav-list", "aria-labelledby": groupId },
          docs.map((doc) => {
            const isCurrent = current !== null && current.quadrant === doc.quadrant && current.slug === doc.slug;
            return el("li", {}, [
              el("a", { class: cx("docs-nav-link", !isCurrent && "ui-muted"), href: doc.path, ...(isCurrent ? { "aria-current": "page" } : {}) }, [doc.title]),
            ]);
          }),
        ),
      ]);
    }),
  );

const sidebar = (article: DocArticle): UiElement =>
  el("nav", { class: "docs-sidebar", id: DOCS_IDS.sidebar, "aria-label": DOCS_COPY.nav.docs }, [
    el("div", { class: "docs-sidebar-inner" }, [docsNavList(article, DOCS_IDS.sidebar)]),
  ]);

// ---------------------------------------------------------------------------------------------
// Article
// ---------------------------------------------------------------------------------------------

const breadcrumbs = (article: DocArticle): UiElement =>
  el("nav", { class: "docs-crumbs", "aria-label": DOCS_COPY.nav.breadcrumb }, [
    el("ol", { class: "docs-crumbs-list ui-label" }, [
      el("li", {}, [el("a", { href: "/docs" }, [DOCS_COPY.nav.docsRoot])]),
      el("li", {}, [QUADRANT_META[article.quadrant].label]),
      // The page you are on: named, not linked (it is the H1 right below).
      el("li", { class: "docs-crumbs-current" }, [el("span", { "aria-current": "page", class: "ui-label--ink" }, [article.title])]),
    ]),
  ]);

const tocList = (toc: ReadonlyArray<TocEntry>, activeId: string | null): UiElement => {
  const item = (id: string, text: string, children: ReadonlyArray<UiElement>): UiElement =>
    el("li", {}, [
      el("a", { class: cx("docs-toc-link", id !== activeId && "ui-muted"), href: `#${id}`, ...(id === activeId ? { "aria-current": "location" } : {}) }, [text]),
      ...children,
    ]);
  return el(
    "ul",
    { class: "docs-toc-list ui-small" },
    toc.map((entry) =>
      item(entry.id, entry.text, entry.children.length === 0 ? [] : [el("ul", { class: "docs-toc-list docs-toc-sub" }, entry.children.map((child) => item(child.id, child.text, [])))]),
    ),
  );
};

const pagerCell = (doc: DocArticle | undefined, direction: "prev" | "next"): UiElement =>
  doc === undefined
    ? el("div", { class: cx("docs-pager-cell", `docs-pager-cell--${direction}`), "aria-hidden": "true" })
    : el("a", { class: cx("docs-pager-cell", `docs-pager-cell--${direction}`), href: doc.path, rel: direction }, [
        el("span", { class: "ui-label" }, [direction === "prev" ? DOCS_COPY.pager.previous : DOCS_COPY.pager.next]),
        el("span", { class: "docs-pager-title" }, [doc.title]),
      ]);

/** What only the browser draws: the builder, the active "On this page" entry, the copy result, the drawer button. */
export interface ArticleInteractive {
  /** builderTree(state) on the CLI reference, else null. */
  readonly builder: UiElement | null;
  /** Heading id in view (marked in "On this page"), or null. */
  readonly activeSection: string | null;
  /** "Copied." (or the failure sentence) for a moment after "Copy page as Markdown"; "" otherwise. */
  readonly copyStatus: string;
  readonly drawerOpen: boolean;
}

/**
 * One article page: sidebar, the article (breadcrumbs, H1, direct answer as the lead, page
 * actions, "On this page" as a disclosure below 1280, the body, previous / next) and "On this
 * page" as a sticky column at 1280 and wider. Without `interactive` (the Worker) the JS-only
 * controls are left out and every link still works.
 */
export const docsArticleTree = (article: DocArticle, interactive?: ArticleInteractive): UiElement => {
  const outline = outlineOf(article);
  const builder = interactive !== undefined && isCliReference(article) ? interactive.builder : null;
  const toc = tocOf(article, builder !== null);
  const activeId = interactive?.activeSection ?? null;
  const { prev, next } = neighboursOf(DOCS_CATALOG, article);

  // One name registry per page: every code and table region gets a distinct accessible name.
  const names = new RegionNames();
  const sections: ReadonlyArray<UiNode> = outline.sections.flatMap((section, index) => [
    heading(2, renderInlineMarkdown(section.heading), { id: section.id }),
    ...renderBlocks(section.blocks, { heading: inlineText(parseInline(section.heading)), names }),
    ...(index === 0 && builder !== null
      ? [heading(2, [DOCS_COPY.builder.heading], { id: BUILDER_ID }), el("p", {}, [DOCS_COPY.builder.intro]), builder]
      : []),
  ]);

  const actions: ReadonlyArray<Child> = [
    interactive !== undefined ? button({ label: DOCS_COPY.actions.copyPage, variant: "line", on: [DOCS_ACTIONS.copyPage, ""] }) : null,
    button({ label: DOCS_COPY.actions.viewMarkdown, variant: "line", href: markdownHrefOf(article) }),
    // Seen, not heard: behaviors.announce() speaks the same words through the shell's status region.
    interactive !== undefined && interactive.copyStatus !== ""
      ? el("span", { class: "ui-small docs-copy-status", "aria-hidden": "true" }, [interactive.copyStatus])
      : null,
  ];

  const menuButton =
    interactive === undefined
      ? null
      : el(
          "button",
          {
            class: "ui-btn ui-btn--line docs-menu-btn",
            id: DOCS_IDS.menuButton,
            type: "button",
            "aria-haspopup": "dialog",
            "aria-controls": DOCS_IDS.drawer,
            "aria-expanded": interactive.drawerOpen ? "true" : "false",
            on: { click: [DOCS_ACTIONS.openMenu, ""] },
          },
          [DOCS_COPY.nav.menu],
        );

  return el("div", { class: "docs-layout" }, [
    sidebar(article),
    el("div", { class: "docs-main" }, [
      el("article", { class: "docs-article", "aria-labelledby": DOCS_IDS.title }, [
        el("header", { class: "docs-head ui-flow" }, [
          el("div", { class: "docs-head-bar" }, [breadcrumbs(article), menuButton]),
          heading(1, [article.title], { id: DOCS_IDS.title }),
          lead(renderInlineMarkdown(article.directAnswer)),
          el("div", { class: "ui-actions docs-actions" }, actions),
        ]),
        details({ summary: DOCS_COPY.nav.onThisPage, class: "docs-toc-details" }, [
          el("nav", { class: "docs-toc-nav", "aria-label": DOCS_COPY.nav.onThisPage }, [tocList(toc, activeId)]),
        ]),
        el("div", { class: "ui-prose docs-body", id: DOCS_IDS.body }, sections),
        el("nav", { class: "docs-pager", "aria-label": DOCS_COPY.pager.label }, [pagerCell(prev, "prev"), pagerCell(next, "next")]),
      ]),
    ]),
    el("nav", { class: "docs-toc", "aria-label": DOCS_COPY.nav.onThisPage }, [
      el("div", { class: "docs-toc-inner" }, [label([DOCS_COPY.nav.onThisPage], { as: "p" }), tocList(toc, activeId)]),
    ]),
  ]);
};

/** `<title>` text of a docs URL (SITE_TITLES, the same string the Edge uses). */
export const docsTitle = (article: DocArticle | null): string => (article === null ? SITE_TITLES.docsIndex : SITE_TITLES.doc(article.title));
