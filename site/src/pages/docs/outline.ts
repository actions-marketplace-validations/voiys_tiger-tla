/**
 * One docs article as the page reads it, parsed once (Effect UI's MarkdownParser, markdown.ts) and
 * kept: its sections in order, each split around the figures it places, every heading's id, "On this
 * page", and the lead cut from the direct answer. Pure; the page's view draws it.
 *
 *   const outline = outlineOf(article);
 *   outline.sections[0].pieces      // blocks and figure blocks, in reading order
 *   outline.ids.get(headingNode)    // "a-worked-example-one-payment-charged-twice"
 *   tocOf(article)                  // "On this page", the builder's entry included on the CLI reference
 */
import type { Markdown } from "effect/ui/html";

import { DOCS_CATALOG, type DocArticle } from "../../content/docs/index.ts";
import { SITE_TITLES } from "../../contracts.ts";
import { MANIFEST } from "../../figures/manifest.gen.ts";
import { articleBodyMarkdown, figuresOf, type DocFigure, type DocFigurePart } from "./articleFigures.ts";
import { DOCS_COPY } from "./copy.ts";
import { SlugRegistry, inlineOf, inlineText, parseDoc, splitSentences } from "./markdown.ts";

/** Ids the page itself uses; body headings never take them. */
export const DOCS_IDS = {
  title: "docs-title",
  sidebar: "docs-nav",
  drawer: "docs-drawer",
  drawerNav: "docs-drawer-nav",
  menuButton: "docs-menu-button",
  body: "docs-body",
  indexTitle: "docs-index-title",
} as const;

/** `<title>` of a docs URL: the index (null) or an article (SITE_TITLES, the same string the Edge writes). */
export const docsTitle = (article: DocArticle | null): string =>
  article === null ? SITE_TITLES.docsIndex : SITE_TITLES.doc(article.title);

/** The command builder's heading id (also its "On this page" entry). */
export const BUILDER_ID = "command-builder";

const PAGE_IDS = ["main", "page-host", "ui-status", ...Object.values(DOCS_IDS), BUILDER_ID];

/** The CLI reference carries the command builder, after its first section. */
export const isCliReference = (article: Pick<DocArticle, "quadrant" | "slug">): boolean => article.quadrant === "reference" && article.slug === "cli";

/** A figure's words: Markdown text as blocks, code blocks as they are. */
export type ParsedPart = { readonly kind: "blocks"; readonly blocks: ReadonlyArray<Markdown.Block> } | Extract<DocFigurePart, { kind: "code" }>;

/** A section's content in order: runs of Markdown blocks, and the figure blocks placed between them. */
export type Piece =
  | { readonly kind: "blocks"; readonly blocks: ReadonlyArray<Markdown.Block> }
  | {
      readonly kind: "figure";
      readonly figure: DocFigure;
      readonly heading: { readonly id: string; readonly text: string } | null;
      readonly before: ReadonlyArray<ParsedPart>;
      readonly after: ReadonlyArray<ParsedPart>;
    };

export interface OutlineSection {
  readonly id: string;
  /** As the article writes it (inline Markdown). */
  readonly heading: string;
  readonly pieces: ReadonlyArray<Piece>;
}

export interface TocEntry {
  readonly id: string;
  /** The heading, inline: code in it is drawn in mono. */
  readonly text: ReadonlyArray<Markdown.Inline>;
  readonly children: ReadonlyArray<{ readonly id: string; readonly text: ReadonlyArray<Markdown.Inline> }>;
  /** Points at something only the app draws (the builder): dropped where scripting is off. */
  readonly requiresJs?: boolean;
}

export interface Outline {
  readonly sections: ReadonlyArray<OutlineSection>;
  /** Every heading's id, by node: the views look them up (markdown.ts `DocRender.ids`). */
  readonly ids: ReadonlyMap<Markdown.Heading, string>;
  readonly toc: ReadonlyArray<TocEntry>;
}

/** A document's headings in reading order, nested ones (lists, quotes, callouts) included. */
const headingsOf = (blocks: ReadonlyArray<Markdown.Block>): ReadonlyArray<Markdown.Heading> =>
  blocks.flatMap((block): ReadonlyArray<Markdown.Heading> => {
    switch (block._tag) {
      case "Heading":
        return [block];
      case "List":
        return block.items.flatMap((item) => headingsOf(item.blocks));
      case "Blockquote":
      case "Island":
        return headingsOf(block.blocks);
      default:
        return [];
    }
  });

/**
 * Splits a section's blocks around the figures placed in it: after the paragraph that starts with
 * `afterParagraph` (exactly one must), or at the end of the section.
 */
const piecesOf = (
  article: DocArticle,
  heading: string,
  blocks: ReadonlyArray<Markdown.Block>,
  figures: ReadonlyArray<DocFigure>,
  name: (heading: Markdown.Heading) => void,
  slugs: SlugRegistry,
): ReadonlyArray<Piece> => {
  const at = figures.map((figure) => {
    if (figure.afterParagraph === undefined) return { figure, index: blocks.length - 1 };
    const prefix = figure.afterParagraph;
    const matches = blocks.flatMap((block, index) => (block._tag === "Paragraph" && inlineText(block.content).startsWith(prefix) ? [index] : []));
    if (matches.length !== 1) throw new Error(`[docs] ${article.path}: ${matches.length} paragraphs in "${heading}" start with "${prefix}" (exactly one must)`);
    return { figure, index: matches[0] ?? 0 };
  });
  const parts = (list: ReadonlyArray<DocFigurePart>): ReadonlyArray<ParsedPart> =>
    list.map((part) => {
      if (part.kind === "code") return part;
      const document = parseDoc(part.markdown);
      for (const node of headingsOf(document.blocks)) name(node);
      return { kind: "blocks", blocks: document.blocks };
    });
  const pieces: Piece[] = [];
  let from = 0;
  for (const { figure, index } of [...at].sort((a, b) => a.index - b.index)) {
    if (index + 1 > from) pieces.push({ kind: "blocks", blocks: blocks.slice(from, index + 1) });
    from = Math.max(from, index + 1);
    const title = figure.heading === undefined ? null : { id: slugs.next(figure.heading), text: figure.heading };
    pieces.push({ kind: "figure", figure, heading: title, before: parts(figure.before), after: parts(figure.after ?? []) });
  }
  if (from < blocks.length) pieces.push({ kind: "blocks", blocks: blocks.slice(from) });
  return pieces;
};

/** The level-3 headings of a section, in reading order (its own and its figure blocks'). */
const subHeadingsOf = (pieces: ReadonlyArray<Piece>, ids: ReadonlyMap<Markdown.Heading, string>): TocEntry["children"] =>
  pieces.flatMap((piece): TocEntry["children"] => {
    const level3 = (blocks: ReadonlyArray<Markdown.Block>): TocEntry["children"] =>
      headingsOf(blocks)
        .filter((node) => node.level === 3)
        .map((node) => ({ id: ids.get(node) ?? "", text: node.content }));
    if (piece.kind === "blocks") return level3(piece.blocks);
    const inParts = (parts: ReadonlyArray<ParsedPart>) => parts.flatMap((part) => (part.kind === "blocks" ? level3(part.blocks) : []));
    return [...(piece.heading === null ? [] : [{ id: piece.heading.id, text: inlineOf(piece.heading.text) }]), ...inParts(piece.before), ...inParts(piece.after)];
  });

const outlines = new WeakMap<DocArticle, Outline>();

/**
 * The article, parsed once. Heading ids are handed out as the site always did: a section's own
 * headings first, then its figure blocks' (so the ids readers bookmarked stay).
 */
export const outlineOf = (article: DocArticle): Outline => {
  const cached = outlines.get(article);
  if (cached !== undefined) return cached;
  const slugs = new SlugRegistry([...PAGE_IDS, ...article.sections.map((section) => section.id)]);
  const ids = new Map<Markdown.Heading, string>();
  const name = (node: Markdown.Heading): void => {
    ids.set(node, slugs.next(inlineText(node.content)));
  };
  const figures = figuresOf(article);
  const sections = article.sections.map((section): OutlineSection => {
    const document = parseDoc(section.bodyMarkdown);
    for (const node of headingsOf(document.blocks)) name(node);
    return {
      id: section.id,
      heading: section.heading,
      pieces: piecesOf(
        article,
        section.heading,
        document.blocks,
        figures.filter((figure) => figure.section === section.heading),
        name,
        slugs,
      ),
    };
  });
  const toc = sections.map((section): TocEntry => ({ id: section.id, text: inlineOf(section.heading), children: subHeadingsOf(section.pieces, ids) }));
  const outline: Outline = { sections, ids, toc };
  outlines.set(article, outline);
  return outline;
};

/** "On this page" entries, in order (on the CLI reference, the builder's after the first section). */
export const tocOf = (article: DocArticle): ReadonlyArray<TocEntry> => {
  const { toc } = outlineOf(article);
  if (!isCliReference(article)) return toc;
  const builder: TocEntry = { id: BUILDER_ID, text: [{ _tag: "Text", value: DOCS_COPY.builder.heading }], children: [], requiresJs: true };
  return [...toc.slice(0, 1), builder, ...toc.slice(1)];
};

/** Every heading id in "On this page", flattened in document order (the scroll spy's targets). */
export const tocIds = (toc: ReadonlyArray<TocEntry>): ReadonlyArray<string> => toc.flatMap((entry) => [entry.id, ...entry.children.map((child) => child.id)]);

/** A lead this long (plain characters) or shorter may take a second sentence: four lines at 1440, six at 390. */
export const LEAD_MAX_CHARS = 200;

/**
 * The direct answer, cut for the page: the lead is its first sentence, and the second as well when the
 * two fit LEAD_MAX_CHARS; the rest (Markdown, "" when nothing is left) opens the body.
 */
export const leadOf = (article: Pick<DocArticle, "directAnswer" | "path">): { readonly lead: string; readonly rest: string } => {
  const sentences = splitSentences(article.directAnswer);
  const [first, second] = sentences;
  if (first === undefined) throw new Error(`[docs] ${article.path} has no direct answer`);
  const plainLength = (markdown: string): number => inlineText(inlineOf(markdown)).length;
  const take = second !== undefined && plainLength(`${first} ${second}`) <= LEAD_MAX_CHARS ? 2 : 1;
  return { lead: sentences.slice(0, take).join(" "), rest: sentences.slice(take).join(" ") };
};

/** The caption a figure's card shows first (its default run): what "Copy page as Markdown" puts in the drawing's place. */
const captionOf = (figure: DocFigure): string => {
  const entry = MANIFEST[figure.figure];
  if (entry === undefined) throw new Error(`[docs] figure "${figure.figure}" is not ready (no manifest entry)`);
  return entry.card.caption;
};

/** "Copy page as Markdown": title, the direct answer, then every section with its figure blocks in place. */
export const docsPageMarkdown = (article: DocArticle): string => `# ${article.title}\n\n${article.directAnswer}\n\n${articleBodyMarkdown(article, captionOf)}\n`;

/** The article for a docs route, or undefined when the pair is not in the catalog. */
export const articleAt = (quadrant: string, slug: string): DocArticle | undefined => DOCS_CATALOG.find((doc) => doc.quadrant === quadrant && doc.slug === slug);
