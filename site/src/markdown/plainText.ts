/**
 * The words of one line of inline Markdown, with no parser: what a meta description, an OG card, a Markdown
 * mirror and a search row carry (`server/seo.ts`, `og.ts`, `server/markdown.ts`, the pages' heads, the ⌘K index).
 *
 *   plainText("Check it with `ttla --trace`.")   // "Check it with ttla --trace."
 *   inlineRuns("Run `ttla`")                      // [{ text: "Run ", code: false }, { text: "ttla", code: true }]
 *
 * Effect UI's parser (./parse.ts) is 24 kB gzip; a page that only needs a description's words must not load it.
 * The site's one-line Markdown (every title, description, lead and subtitle) uses code spans and nothing else, so
 * this reads code spans the way CommonMark does and throws on any other Markdown, naming it: a description that
 * starts using emphasis or a link fails here, in the tests that render every head, not as wrong text.
 * plainText.test.ts checks every line the site has against the parser.
 */

/** A run of a line: plain words, or the content of a code span. */
export interface InlineRun {
  readonly text: string;
  readonly code: boolean;
}

/** Outside a code span these start Markdown other than a code span (emphasis, escapes, entities, HTML, links…). */
const OTHER_MARKDOWN = /[*\\&<[\]~#]/;

/** `_` opens or closes emphasis only at a word's edge; inside a word (`snake_case`) it is a letter. */
const edgeUnderscore = (text: string, before: string, after: string): boolean => {
  const word = /[\p{L}\p{N}]/u;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "_") continue;
    const left = i === 0 ? before : text[i - 1];
    const right = i === text.length - 1 ? after : text[i + 1];
    if (!word.test(left ?? "") || !word.test(right ?? "")) return true;
  }
  return false;
};

/** Text and code spans of one line of inline Markdown, as CommonMark reads them; anything else throws. */
export const inlineRuns = (source: string): ReadonlyArray<InlineRun> => {
  if (/[\r\n]/.test(source)) throw new Error(`[markdown] inline Markdown is one line; got ${JSON.stringify(source.slice(0, 80))}`);
  // As a heading's content: the spaces around the line are not part of it.
  const line = source.trim();
  const runs: InlineRun[] = [];
  const text = (from: number, to: number): void => {
    const words = line.slice(from, to);
    if (words === "") return;
    const other = OTHER_MARKDOWN.exec(words);
    if (other !== null || edgeUnderscore(words, line[from - 1] ?? "", line[to] ?? "")) {
      throw new Error(
        `[markdown] ${JSON.stringify(line.slice(0, 80))}: plainText reads code spans only, and this has other Markdown (${other === null ? "_" : JSON.stringify(other[0])}). Take its words from ./parse.ts inlineOf + inlineText, or write it without.`,
      );
    }
    const last = runs[runs.length - 1];
    if (last !== undefined && !last.code) runs[runs.length - 1] = { text: last.text + words, code: false };
    else runs.push({ text: words, code: false });
  };
  const ticksAt = (at: number): number => {
    let n = 0;
    while (line[at + n] === "`") n++;
    return n;
  };
  let from = 0;
  let at = 0;
  while (at < line.length) {
    if (line[at] !== "`") {
      at++;
      continue;
    }
    const open = ticksAt(at);
    // A code span closes on the next run of exactly as many backticks; with none, the run is literal text.
    let close = at + open;
    while (close < line.length && !(line[close] === "`" && ticksAt(close) === open)) close += line[close] === "`" ? ticksAt(close) : 1;
    if (close >= line.length) {
      at += open;
      continue;
    }
    text(from, at);
    const inside = line.slice(at + open, close);
    const code = inside.length >= 2 && inside.startsWith(" ") && inside.endsWith(" ") && inside.trim() !== "" ? inside.slice(1, -1) : inside;
    if (code !== "") runs.push({ text: code, code: true });
    at = close + open;
    from = at;
  }
  text(from, line.length);
  return runs;
};

/** Plain text of one line of inline Markdown: its words, its code as written. */
export const plainText = (markdown: string): string =>
  inlineRuns(markdown)
    .map((run) => run.text)
    .join("");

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
