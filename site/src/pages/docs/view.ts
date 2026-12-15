/**
 * The docs pages' views on the site's kit (`kitFor(h)`): `/docs`, an article, the docs list (the
 * sidebar and the "All docs" drawer), "On this page", the pager. The same markup and classes the site
 * served before the port (test/pages.test.ts holds them equal to the golden pages); page.ts owns the
 * state, these draw it.
 */
import type { Html } from "effect/ui/html";

import { DOCS_CATALOG, type DocArticle } from "../../content/docs/index.ts";
import type { DocQuadrant } from "../../contracts.ts";
import { Button } from "../../components/ui/Button.ts";
import { Drawer } from "../../components/ui/Drawer.ts";
import type { Child, Node, SiteKit } from "../../components/ui/kit.ts";
import { cx } from "../../ui/tree.ts";
import type { DocFigure } from "./articleFigures.ts";
import { QUADRANT_META, docsInQuadrant, markdownHrefOf, neighboursOf, orderDocs } from "./catalog.ts";
import { DOCS_COPY } from "./copy.ts";
import { RegionNames, codeBlockView, inlineMarkdown, inlineNodes, inlineText, inlineOf, viewDocBlocks, type DocRender } from "./markdown.ts";
import { BUILDER_ID, DOCS_IDS, isCliReference, leadOf, outlineOf, tocOf, type OutlineSection, type ParsedPart, type TocEntry } from "./outline.ts";

// ---------------------------------------------------------------------------------------------
// /docs
// ---------------------------------------------------------------------------------------------

/** The catalog index: H1, lead, every page as a row of one ruled table (page, what it covers, kind). */
export const docsIndexView = <M>(k: SiteKit<M>): Node<M> => {
  const copy = DOCS_COPY.index;
  const [pageHead, coversHead, kindHead] = copy.catalogHead;
  return k.el("div", { class: "docs-index" }, [
    k.cell({ as: "section", labelledBy: DOCS_IDS.indexTitle }, [k.col(1, 8, [k.heading(1, [copy.h1], { id: DOCS_IDS.indexTitle }), k.lead([copy.lead])])]),
    k.cell({ class: "docs-catalog-cell" }, [
      k.table({
        caption: copy.catalogCaption,
        captionHidden: true,
        head: [pageHead, coversHead, kindHead],
        rows: orderDocs(DOCS_CATALOG).map((doc) => [
          [k.link({ href: doc.path, label: k.withTlaPlus(doc.title, { plain: true }) })],
          inlineMarkdown(k, doc.description),
          QUADRANT_META[doc.quadrant].short,
        ]),
        mobile: "stack",
        // Stacked on a phone: the title, then what it covers (needs no label), then KIND (does).
        stackLabels: [2],
        class: "docs-catalog",
      }),
    ]),
  ]);
};

// ---------------------------------------------------------------------------------------------
// The docs list (the sidebar, and the drawer below 1024)
// ---------------------------------------------------------------------------------------------

const QUADRANT_ORDER: ReadonlyArray<DocQuadrant> = ["tutorials", "guides", "reference", "explanation"];

/**
 * The docs list, grouped by quadrant; the page you are on is ink with a 2px bar and aria-current. In the
 * drawer, `currentLink` draws the current page's link (the drawer marks it to take focus as it opens).
 */
export const docsNavList = <M>(
  k: SiteKit<M>,
  current: DocArticle | null,
  idPrefix: string,
  currentLink?: (attrs: Readonly<Record<string, string>>, title: Node<M>) => Node<M>,
): Node<M> =>
  k.el(
    "div",
    { class: "docs-nav-groups" },
    QUADRANT_ORDER.map((quadrant) => {
      const groupId = `${idPrefix}-${quadrant}`;
      return k.el("div", { class: "docs-nav-group" }, [
        k.el("p", { class: "ui-label", id: groupId }, [QUADRANT_META[quadrant].label]),
        k.el(
          "ul",
          { class: "docs-nav-list ui-small", "aria-labelledby": groupId },
          docsInQuadrant(DOCS_CATALOG, quadrant).map((doc) => {
            const isCurrent = current !== null && current.quadrant === doc.quadrant && current.slug === doc.slug;
            // The title in a span: the link is a flex box, which would drop the spaces around a raised plus.
            const title = k.el("span", {}, k.withTlaPlus(doc.title, { plain: true }));
            const link =
              isCurrent && currentLink !== undefined
                ? currentLink({ class: "docs-nav-link", href: doc.path, "aria-current": "page" }, title)
                : k.el("a", { class: cx("docs-nav-link", !isCurrent && "ui-muted"), href: doc.path, ...(isCurrent ? { "aria-current": "page" } : {}) }, [title]);
            return k.el("li", {}, [link]);
          }),
        ),
      ]);
    }),
  );

// ---------------------------------------------------------------------------------------------
// Article
// ---------------------------------------------------------------------------------------------

const breadcrumbs = <M>(k: SiteKit<M>, article: DocArticle): Node<M> =>
  k.el("nav", { class: "docs-crumbs", "aria-label": DOCS_COPY.nav.breadcrumb }, [
    k.el("ol", { class: "docs-crumbs-list ui-label" }, [
      k.el("li", {}, [k.el("a", { href: "/docs" }, [DOCS_COPY.nav.docsRoot])]),
      k.el("li", {}, [QUADRANT_META[article.quadrant].label]),
      // The page you are on: named, not linked (it is the H1 right below).
      k.el("li", { class: "docs-crumbs-current" }, [k.el("span", { "aria-current": "page", class: "ui-label--ink" }, k.withTlaPlus(article.title, { plain: true }))]),
    ]),
  ]);

const tocList = <M>(k: SiteKit<M>, toc: ReadonlyArray<TocEntry>, activeId: string | null): Node<M> => {
  const item = (id: string, text: TocEntry["text"], children: ReadonlyArray<Node<M>>, needsJs: boolean): Node<M> =>
    k.el("li", needsJs ? { "data-requires-js": "" } : {}, [
      k.el("a", { class: cx("docs-toc-link", id !== activeId && "ui-muted"), href: `#${id}`, ...(id === activeId ? { "aria-current": "location" } : {}) }, inlineNodes(k, text)),
      ...children,
    ]);
  return k.el(
    "ul",
    { class: "docs-toc-list ui-small" },
    toc.map((entry) =>
      item(
        entry.id,
        entry.text,
        entry.children.length === 0 ? [] : [k.el("ul", { class: "docs-toc-list docs-toc-sub" }, entry.children.map((child) => item(child.id, child.text, [], false)))],
        entry.requiresJs === true,
      ),
    ),
  );
};

const pagerCell = <M>(k: SiteKit<M>, doc: DocArticle | undefined, direction: "prev" | "next"): Node<M> =>
  doc === undefined
    ? k.el("div", { class: cx("docs-pager-cell", `docs-pager-cell--${direction}`), "aria-hidden": "true" })
    : k.el("a", { class: cx("docs-pager-cell", `docs-pager-cell--${direction}`), href: doc.path, rel: direction }, [
        k.el("span", { class: "ui-label" }, [direction === "prev" ? DOCS_COPY.pager.previous : DOCS_COPY.pager.next]),
        k.el("span", { class: "docs-pager-title" }, k.withTlaPlus(doc.title, { plain: true })),
      ]);

/** What an article view needs from the page: its state, its messages, and the pieces drawn elsewhere. */
export interface ArticleState<M> {
  /** Heading id in view (marked in "On this page"), or null before the page knows. */
  readonly activeSection: string | null;
  /** "Copied." (or the failure sentence) for a moment after "Copy page as Markdown"; "" otherwise. */
  readonly copyStatus: string;
  readonly drawerOpen: boolean;
  /** False in the served page and the frame it hydrates: the controls only the app works are inert until then. */
  readonly live: boolean;
  readonly onCopyPage: M;
  readonly onAllDocs: M;
  readonly onCloseDrawer: M;
  /** The CLI reference's command builder (a child component), after its first section. */
  readonly builder: Child<M> | null;
  /** A figure the article places, and its step list (the figures owner's host and view). */
  readonly figure: (figure: DocFigure) => Child<M>;
  readonly figureSteps: (figure: DocFigure) => Child<M>;
  /**
   * The `<article>` element around the given children, drawn by the page: it carries the page's scroll
   * spy (a mount), with `class="docs-article"` and `aria-labelledby` the H1.
   */
  readonly article: (children: ReadonlyArray<Child<M>>) => Node<M>;
}

/** A figure's words before or after it: Markdown blocks, or a code block with its marks. */
const viewParts = <M>(h: Html.H<M>, k: SiteKit<M>, render: DocRender, parts: ReadonlyArray<ParsedPart>): ReadonlyArray<Child<M>> =>
  parts.flatMap((part): ReadonlyArray<Child<M>> =>
    part.kind === "blocks"
      ? viewDocBlocks(h, k, render, part.blocks)
      : [
          codeBlockView(k, render, {
            lang: part.lang,
            title: part.title,
            text: part.code,
            ...(part.numbered === true ? { numbered: true } : {}),
            ...(part.violated !== undefined ? { violated: part.violated } : {}),
          }),
        ],
  );

/** A section's blocks with its figure blocks in place: sub-heading, words, the card (and its steps), words. */
const viewSection = <M>(h: Html.H<M>, k: SiteKit<M>, render: DocRender, section: OutlineSection, state: ArticleState<M>): ReadonlyArray<Child<M>> => {
  render.heading = inlineText(inlineOf(section.heading));
  return section.pieces.flatMap((piece): ReadonlyArray<Child<M>> => {
    if (piece.kind === "blocks") return viewDocBlocks(h, k, render, piece.blocks);
    if (piece.heading !== null) render.heading = piece.heading.text;
    const { figure } = piece;
    return [
      piece.heading === null ? null : k.heading(3, [piece.heading.text], { id: piece.heading.id }),
      ...viewParts(h, k, render, piece.before),
      k.el("div", { class: "docs-figure", "data-figure-slot": figure.figure }, [state.figure(figure)]),
      figure.steps === true ? k.el("div", { class: "docs-figure-steps" }, [state.figureSteps(figure)]) : null,
      ...viewParts(h, k, render, piece.after),
    ];
  });
};

/** Marks an element only the app works: dropped where scripting is off, inert until the app is live. */
const appOnly = (live: boolean, inert: boolean): Readonly<Record<string, string>> => ({ "data-requires-js": "", ...(inert && !live ? { inert: "" } : {}) });

/**
 * One article page: sidebar, the article (breadcrumbs with "All docs", H1, the lead, page actions, "On
 * this page" as a disclosure below 1280, the body, previous / next), "On this page" as a sticky column at
 * 1280 and wider, and the "All docs" drawer (a modal dialog while open).
 */
export const docsArticleView = <M>(h: Html.H<M>, k: SiteKit<M>, article: DocArticle, state: ArticleState<M>): Node<M> => {
  const outline = outlineOf(article);
  const toc = tocOf(article);
  const { prev, next } = neighboursOf(DOCS_CATALOG, article);
  const { lead, rest } = leadOf(article);
  // One per view: every code and table region gets a distinct accessible name, in reading order.
  const render: DocRender = { names: new RegionNames(), heading: "", ids: outline.ids };
  const builder = isCliReference(article) ? state.builder : null;
  if (isCliReference(article) && builder === null) throw new Error("[docs] the CLI reference was drawn without its builder");

  const sections: ReadonlyArray<Child<M>> = outline.sections.flatMap((section, index) => [
    // What the lead leaves of the direct answer is the body's first paragraph.
    ...(index === 0 && rest !== "" ? [k.el("p", {}, inlineMarkdown(k, rest))] : []),
    k.heading(2, inlineMarkdown(k, section.heading), { id: section.id }),
    ...viewSection(h, k, render, section, state),
    ...(index === 0 && builder !== null
      ? [
          h.h2.attrs({ class: "ui-h2", id: BUILDER_ID, ...appOnly(state.live, false) }).children(DOCS_COPY.builder.heading),
          h.p.attrs(appOnly(state.live, false)).children(DOCS_COPY.builder.intro),
          builder,
        ]
      : []),
  ]);

  const actions: ReadonlyArray<Child<M>> = [
    Button(h, { variant: "text", label: DOCS_COPY.actions.copyPage, onPress: state.onCopyPage, attrs: appOnly(state.live, true) }),
    k.button({ label: DOCS_COPY.actions.viewMarkdown, variant: "text", href: markdownHrefOf(article) }),
    // Seen, not heard: Announce speaks the same words through the shell's status region.
    state.copyStatus !== "" ? k.el("span", { class: "ui-small docs-copy-status", "aria-hidden": "true" }, [state.copyStatus]) : null,
  ];

  // Below 1024 (docs.css): a quiet text action in the breadcrumb row opens the docs list.
  const allDocs = Button(h, {
    variant: "text",
    label: DOCS_COPY.nav.menu,
    onPress: state.onAllDocs,
    id: DOCS_IDS.menuButton,
    class: "docs-menu-btn",
    attrs: { ...appOnly(state.live, true), "aria-haspopup": "dialog", "aria-controls": DOCS_IDS.drawer, "aria-expanded": state.drawerOpen ? "true" : "false" },
  });

  // The docs list below 1024: the site's drawer, kept in the page while closed (hidden and inert) so
  // "All docs" names it (`aria-controls`); the current page's link takes focus as it opens.
  const drawer = Drawer(
    h,
    {
      key: "docs-drawer",
      id: DOCS_IDS.drawer,
      class: "docs-drawer",
      open: state.drawerOpen,
      label: DOCS_COPY.nav.menu,
      onOpenChange: (open) => (open ? state.onAllDocs : state.onCloseDrawer),
      head: [k.label([DOCS_COPY.nav.menu], { as: "p" })],
      close: DOCS_COPY.nav.closeMenu,
      side: "left",
      keepMounted: true,
    },
    (parts) => [
      k.el("nav", { class: "docs-drawer-nav", "aria-label": DOCS_COPY.nav.docs }, [
        docsNavList(k, article, DOCS_IDS.drawerNav, (attrs, title) => parts.initialFocus(h.a.attrs(attrs)).children(title)),
      ]),
    ],
  );

  return k.el("div", { class: "docs-layout" }, [
    k.el("nav", { class: "docs-sidebar", id: DOCS_IDS.sidebar, "aria-label": DOCS_COPY.nav.docs }, [
      // Too short a window: the list scrolls inside itself, its cut edge fading (TrackOverflow; "links": no extra tab stop).
      k.el("div", { class: "docs-sidebar-inner", "data-scroll-region": "links" }, [docsNavList(k, article, DOCS_IDS.sidebar)]),
    ]),
    k.el("div", { class: "docs-main" }, [
      state.article([
          k.el("header", { class: "docs-head ui-flow" }, [
            k.el("div", { class: "docs-head-bar" }, [breadcrumbs(k, article), allDocs]),
            k.heading(1, k.withTlaPlus(article.title, { plain: true }), { id: DOCS_IDS.title }),
            k.lead(inlineMarkdown(k, lead)),
            k.el("div", { class: "ui-actions docs-actions" }, actions),
          ]),
          k.details({ summary: DOCS_COPY.nav.onThisPage, class: "docs-toc-details" }, [
            k.el("nav", { class: "docs-toc-nav", "aria-label": DOCS_COPY.nav.onThisPage }, [tocList(k, toc, state.activeSection)]),
          ]),
          k.el("div", { class: "ui-prose docs-body", id: DOCS_IDS.body }, sections),
          k.el("nav", { class: "docs-pager", "aria-label": DOCS_COPY.pager.label }, [pagerCell(k, prev, "prev"), pagerCell(k, next, "next")]),
      ]),
    ]),
    k.el("nav", { class: "docs-toc", "aria-label": DOCS_COPY.nav.onThisPage }, [
      k.el("div", { class: "docs-toc-inner", "data-scroll-region": "links" }, [k.label([DOCS_COPY.nav.onThisPage], { as: "p" }), tocList(k, toc, state.activeSection)]),
    ]),
    drawer,
  ]);
};

/** The heading ids "On this page" lists, in reading order (the scroll spy's targets). */
export { tocIds } from "./outline.ts";
