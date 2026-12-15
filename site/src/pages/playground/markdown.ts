/**
 * The playground as Markdown: the part of the `/playground.md` mirror that is the page as it opens (the
 * first Start here example and its files, the result and graph panes before a check). DOM-free and
 * Worker-safe, from the words the page shows (copy.ts, states.ts, examples.ts); content/agent/pages.ts
 * adds the list of every example after it.
 *
 * What a reader sees without the app becomes Markdown, as the mirror always had it: the example's
 * sentence, the three options with their hints, each file's name and its text as inline code (runs of
 * spaces and tabs read as one, as the page's text does), the editor's hint, then the panes. The example
 * button, tabs, line numbers and empty hosts are not words. playground.test.ts holds the whole mirror
 * byte-equal to what the tree-built page produced (playground.golden.md).
 */
import { EDITOR_HINT, FLAG_NAMES, GRAPH_BEFORE, NO_SCRIPT_LINE, OPTION_TEXT } from "./copy.ts";
import { START_EXAMPLES, fileNames, staticExampleOf } from "./examples.ts";
import { plainOf, resultCopy } from "./states.ts";

/** A file as the mirror shows it: one inline code span, whitespace runs read as one space. */
const inlineCode = (text: string): string => `\`${text.replace(/[ \t]+/g, " ").trim()}\``;

/** The page as it opens, as Markdown (without its H1, which the mirror writes). */
export const playgroundIntroMarkdown = (): string => {
  const first = START_EXAMPLES[0];
  if (first === undefined) throw new Error("[markdown] the playground has no Start here example");
  const shown = staticExampleOf(first);
  const names = fileNames(shown);
  const loading = resultCopy({ kind: "loading" });
  return [
    shown.description,
    FLAG_NAMES.map((flag) => `- ${OPTION_TEXT[flag].label}\n   ${OPTION_TEXT[flag].hint}`).join("\n"),
    names.tla,
    inlineCode(shown.tla),
    names.cfg,
    inlineCode(shown.cfg),
    EDITOR_HINT,
    "## Result",
    loading.tag,
    plainOf(loading.text),
    NO_SCRIPT_LINE,
    "## State graph",
    GRAPH_BEFORE,
  ].join("\n\n");
};
