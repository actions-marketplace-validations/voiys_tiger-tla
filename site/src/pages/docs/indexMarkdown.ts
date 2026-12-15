/**
 * /docs as Markdown, for its mirror (`/docs.md`) and `llms-full.txt`: the page's H1 as `title`, the lead
 * and the catalogue table as `body`. Pure and DOM-free (content/agent/pages.ts calls it in the Worker);
 * the same words and order as the page (view.ts `docsIndexView`), each page linked through `link`.
 *
 *   docsIndexMarkdown((href) => markdownUrlFor(origin, href))
 */
import { DOCS_CATALOG } from "../../content/docs/index.ts";
import { QUADRANT_META, orderDocs } from "./catalog.ts";
import { DOCS_COPY } from "./copy.ts";

/** A table cell's text: a `|` inside it would end the cell. */
const cell = (text: string): string => text.replace(/\|/g, "\\|");

export const docsIndexMarkdown = (link: (href: string) => string): { readonly title: string; readonly body: string } => {
  const copy = DOCS_COPY.index;
  const rows = orderDocs(DOCS_CATALOG).map((doc) => `| [${cell(doc.title)}](${link(doc.path)}) | ${cell(doc.description)} | ${QUADRANT_META[doc.quadrant].short} |`);
  return {
    title: copy.h1,
    body: [copy.lead, "", `| ${copy.catalogHead.join(" | ")} |`, `|${copy.catalogHead.map(() => "---").join("|")}|`, ...rows].join("\n"),
  };
};
