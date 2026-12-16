/**
 * A docs article's Markdown twin, the one string for both: the Worker serves it at `/docs/<quadrant>/<slug>.md`
 * (src/server/markdown.ts) and "Copy page as Markdown" copies it (DocsPage.ts). Pure and DOM-free.
 *
 *   docTwin(origin, article)       // front matter, H1, the agents' line, then docMarkdown
 *   docMarkdown(origin, article)   // the direct answer, every section with its figures as text, Related
 *
 * A figure is written in the docs' words ("state", not "snapshot": src/figures/parts.ts), as the page draws it.
 */
import { SITE_TITLES, parseSitePath } from "../../contracts.ts";
import { figureMarkdown } from "../../content/agent/figureMarkdown.ts";
import type { DocArticle } from "../../content/docs/index.ts";
import { markdownDocument, markdownUrlFor } from "../../markdown/document.ts";
import { docDescription } from "./head.ts";
import { articleBodyMarkdown } from "./articleFigures.ts";

/** The article's body as Markdown: its direct answer, its sections with each figure as text, its Related links. */
export const docMarkdown = (origin: string, doc: DocArticle): string => {
  const body = articleBodyMarkdown(doc, (figure) => figureMarkdown(figure.figure, null, "state").replace(/^\*\*([^*]+)\*\* /, "$1 "));
  const related = (doc.relatedPaths ?? []).filter((path) => path.startsWith("/") && !path.startsWith("//"));
  return [
    `**${doc.directAnswer}**`,
    "",
    body.trimEnd(),
    ...(related.length === 0 ? [] : ["", "## Related", "", ...related.map((path) => `- ${markdownUrlFor(origin, path)}`)]),
  ].join("\n");
};

/** The whole twin: what `/docs/<quadrant>/<slug>.md` serves and what "Copy page as Markdown" copies. */
export const docTwin = (origin: string, doc: DocArticle): string => {
  const route = parseSitePath(doc.path, "");
  if (route._tag !== "DocsArticle") throw new Error(`[docs/twin] ${doc.path} is not a docs article's path`);
  return markdownDocument(origin, route, {
    title: SITE_TITLES.doc(doc.title),
    heading: doc.title,
    // The page's own description (head.ts), with no quadrant before it.
    description: docDescription(doc),
    body: docMarkdown(origin, doc),
  });
};
