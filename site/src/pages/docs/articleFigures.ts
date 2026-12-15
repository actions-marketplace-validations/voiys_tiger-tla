/**
 * How a docs article places a figure (an interactive drawing from src/figures) in its text. Typed data
 * on the article, not a Markdown extension: the docs article view (view.ts) draws it the same way for the
 * browser page and the Worker's no-JS page.
 *
 *   import type { DocWithFigures } from "../../../pages/docs/articleFigures.ts";
 *   export const traceConformance: DocWithFigures = {
 *     ...defineDoc({ ... }),
 *     figures: [{ section: "Read a divergence", heading: "...", before: [...], figure: "oracle", fig: "Fig 1" }],
 *   };
 *
 * DOM-free, no runtime imports (articles import its types only), so the Worker can read it too.
 */
import type { DocArticle } from "../../content/docs/index.ts";
import type { FigureId } from "../../figures/parts.ts";
import type { Lang } from "../../ui/highlight.ts";

/** Words around a figure: Markdown text, or a code block drawn with the kit (line numbers and marks). */
export type DocFigurePart =
  | { readonly kind: "text"; readonly markdown: string }
  | {
      readonly kind: "code";
      /** Title bar and the copy button's "Copy {title}". */
      readonly title: string;
      readonly code: string;
      readonly lang: Lang;
      readonly numbered?: boolean;
      /** 1-based lines where the rule breaks, with the text note shown on the line. */
      readonly violated?: ReadonlyArray<{ readonly line: number; readonly note: string }>;
    };

export interface DocFigure {
  /** The heading of the section the figure belongs to, exactly as the article writes it. */
  readonly section: string;
  /**
   * The start of the paragraph in that section the figure follows (it must match one paragraph). Left
   * out: the figure goes at the end of the section.
   */
  readonly afterParagraph?: string;
  /** A sub-section heading (h3) that opens the block; it joins "On this page". */
  readonly heading?: string;
  /** The words before the figure. */
  readonly before: ReadonlyArray<DocFigurePart>;
  readonly figure: FigureId;
  /** The page's label for it: "Fig 1". */
  readonly fig: string;
  /** The figure's step list under it (every step as a sentence, both runs). Default false. */
  readonly steps?: boolean;
  /** The words after the figure. */
  readonly after?: ReadonlyArray<DocFigurePart>;
}

/** An article with figures. `DOCS_CATALOG` keeps the field (it holds the object itself). */
export type DocWithFigures = DocArticle & { readonly figures?: ReadonlyArray<DocFigure> };

const isPart = (value: unknown): value is DocFigurePart => {
  if (typeof value !== "object" || value === null) return false;
  const part = value as Record<string, unknown>;
  if (part.kind === "text") return typeof part.markdown === "string";
  return part.kind === "code" && typeof part.title === "string" && typeof part.code === "string" && typeof part.lang === "string";
};

/** The figures an article places, checked: a malformed entry throws with the article's path. */
export const figuresOf = (article: DocArticle): ReadonlyArray<DocFigure> => {
  const raw: unknown = (article as DocWithFigures).figures;
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error(`[docs] ${article.path}: "figures" must be an array`);
  const labels = new Set<string>();
  return raw.map((entry: unknown, index): DocFigure => {
    const figure = entry as DocFigure;
    const where = `${article.path} figures[${index}]`;
    if (typeof figure !== "object" || figure === null) throw new Error(`[docs] ${where} is not an object`);
    if (!article.sections.some((section) => section.heading === figure.section)) {
      throw new Error(`[docs] ${where}: no section headed "${String(figure.section)}"`);
    }
    if (typeof figure.fig !== "string" || !/^Fig \d+$/.test(figure.fig)) throw new Error(`[docs] ${where}: fig must read "Fig n", got "${String(figure.fig)}"`);
    if (labels.has(figure.fig)) throw new Error(`[docs] ${where}: "${figure.fig}" is used twice on the page`);
    labels.add(figure.fig);
    if (!Array.isArray(figure.before) || !figure.before.every(isPart)) throw new Error(`[docs] ${where}: "before" must be a list of text and code parts`);
    if (figure.after !== undefined && (!Array.isArray(figure.after) || !figure.after.every(isPart))) {
      throw new Error(`[docs] ${where}: "after" must be a list of text and code parts`);
    }
    return figure;
  });
};

const partMarkdown = (part: DocFigurePart): string =>
  part.kind === "text" ? part.markdown : `\`\`\`${part.lang} title="${part.title}"\n${part.code.replace(/\n$/, "")}\n\`\`\``;

/**
 * The article as one Markdown page, its figure blocks included where they sit (the drawing itself
 * becomes its caption, the text a reader would get without the picture). Used by "Copy page as
 * Markdown"; the Worker's `.md` mirror should use it too.
 */
export const articleBodyMarkdown = (article: DocArticle, captionOf: (figure: DocFigure) => string): string =>
  article.sections
    .map((section) => {
      const blocks = figuresOf(article).filter((figure) => figure.section === section.heading);
      let body = section.bodyMarkdown;
      for (const figure of blocks) {
        const block = [
          figure.heading === undefined ? null : `### ${figure.heading}`,
          ...figure.before.map(partMarkdown),
          `${figure.fig}: ${captionOf(figure)}`,
          ...(figure.after ?? []).map(partMarkdown),
        ]
          .filter((piece): piece is string => piece !== null)
          .join("\n\n");
        if (figure.afterParagraph === undefined) {
          body = `${body}\n\n${block}`;
          continue;
        }
        const paragraphs = body.split(/\n{2,}/);
        const at = paragraphs.findIndex((paragraph) => paragraph.startsWith(figure.afterParagraph ?? ""));
        if (at === -1) throw new Error(`[docs] ${article.path}: no paragraph in "${section.heading}" starts with "${figure.afterParagraph}"`);
        body = [...paragraphs.slice(0, at + 1), block, ...paragraphs.slice(at + 1)].join("\n\n");
      }
      return `## ${section.heading}\n\n${body}`;
    })
    .join("\n\n");
