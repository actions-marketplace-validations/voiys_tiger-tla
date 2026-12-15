/**
 * Markdown on Effect UI's parser (`effect/ui/html` MarkdownParser): the docs articles (src/pages/docs/markdown.ts)
 * and anything that needs Markdown's nodes. One parser for the site's Markdown documents.
 *
 *   parseStrict(article.markdown)   // a Markdown.Document, or a throw naming the first problem
 *   inlineOf("Run `ttla`")          // [Text "Run ", InlineCode "ttla"]
 *
 * The parser is 24 kB gzip, so only code that renders Markdown imports this module. A head, a card or a search
 * row that needs the words of one line takes `plainText` / `inlineRuns` from ./plainText.ts, which has no parser
 * (plainText.test.ts checks the two agree on every line the site has).
 *
 * Inline Markdown is one line of prose (a description, a lead, a heading). MarkdownParser parses documents, and
 * on its own such a line can read as a block: "1. Install" is an ordered list, "- x" a bullet. So the line is
 * parsed as the content of a level-1 heading, where it can only be inline. A line break would end that heading,
 * so one throws.
 */
import { type Markdown, MarkdownParser } from "effect/ui/html";

/** Parses Markdown the site writes: anything outside Effect UI's vocabulary throws, with its line. */
export const parseStrict = (source: string): Markdown.Document => {
  // The lenient form keeps working when `parseMarkdown` starts returning a Result.
  const { document, problems } = MarkdownParser.parseMarkdownLenient(source, { islands: {} });
  const first = problems[0];
  if (first !== undefined) {
    throw new Error(`[markdown] ${first.message}${problems.length > 1 ? ` (and ${problems.length - 1} more)` : ""}`);
  }
  return document;
};

/** The inline nodes of one line of Markdown. */
export const inlineOf = (source: string): ReadonlyArray<Markdown.Inline> => {
  if (/[\r\n]/.test(source)) throw new Error(`[markdown] inline Markdown is one line; got ${JSON.stringify(source.slice(0, 80))}`);
  if (source.trim() === "") return [];
  const [block, ...rest] = parseStrict(`# ${source}`).blocks;
  if (block === undefined || block._tag !== "Heading" || rest.length > 0) {
    throw new Error(`[markdown] ${JSON.stringify(source.slice(0, 80))} is not one line of inline Markdown`);
  }
  return block.content;
};

/** The words of inline nodes: text and code as written, a hard break as a space, an image as its alt text. */
export const inlineText = (nodes: ReadonlyArray<Markdown.Inline>): string =>
  nodes
    .map((node): string => {
      switch (node._tag) {
        case "Text":
        case "InlineCode":
          return node.value;
        case "HardBreak":
          return " ";
        case "Image":
          return node.alt;
        case "Emphasis":
        case "Strong":
        case "Strikethrough":
        case "Link":
        case "InlineIsland":
          return inlineText(node.content);
      }
    })
    .join("");
