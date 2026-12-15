/**
 * Inline Markdown on Effect UI's parser (`effect/ui/html` MarkdownParser), for code that is not a page:
 * the Worker's meta descriptions, OG cards and Markdown mirrors (`server/seo.ts`, `og.ts`,
 * `server/markdown.ts`) and the docs page alike. One parser for the site (MIGRATION.md section 4).
 *
 *   plainText("Check it with `ttla --trace`.")   // "Check it with ttla --trace."
 *   inlineOf("Run `ttla`")                        // [Text "Run ", InlineCode "ttla"]
 *
 * Inline Markdown is one line of prose (a description, a lead, a heading). MarkdownParser parses
 * documents, and on its own such a line can read as a block: "1. Install" is an ordered list,
 * "- x" a bullet. So the line is parsed as the content of a level-1 heading, where it can only be
 * inline. A line break would end that heading, so one throws.
 */
import { Markdown, MarkdownParser } from "effect/ui/html";

/** Parses Markdown the site writes: anything outside Effect UI's vocabulary throws, with its line. */
export const parseStrict = (source: string): Markdown.Document => {
  // The lenient form keeps working when `parseMarkdown` starts returning a Result (MIGRATION.md section 9).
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

/** Plain text of inline Markdown (`code`, **strong**, [links](…)): what a description or a card can carry. */
export const plainText = (markdown: string): string => inlineText(inlineOf(markdown));

/** Markdown without a leading `---` frontmatter block. */
export const stripFrontmatter = (source: string): string => {
  const normalized = source.replace(/\r\n?/g, "\n");
  if (!normalized.startsWith("---\n")) return normalized;
  const end = normalized.indexOf("\n---", 4);
  if (end === -1) return normalized;
  const after = normalized.indexOf("\n", end + 4);
  return after === -1 ? "" : normalized.slice(after + 1);
};

/** Words in Markdown prose, roughly (frontmatter, fenced code and syntax left out): what a reading time counts. */
export const countWords = (source: string): number => {
  const text = stripFrontmatter(source)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`|[\]()~-]/g, " ");
  const words = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’.]*/gu);
  return words === null ? 0 : words.length;
};
