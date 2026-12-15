import { describe, expect, test } from "bun:test";
import type { Markdown } from "effect/ui/html";

import { DOCS_CATALOG } from "../content/docs/index.ts";
import { LEARN_CHAPTERS } from "../pages/learn/chapters/index.ts";
import { inlineOf, inlineText, parseStrict } from "./parse.ts";
import { inlineRuns, plainText, type InlineRun } from "./plainText.ts";

/** The parser's reading of a line as runs: the oracle `inlineRuns` must agree with. */
const parserRuns = (source: string): ReadonlyArray<InlineRun> => {
  const runs: InlineRun[] = [];
  const push = (text: string, code: boolean): void => {
    const last = runs[runs.length - 1];
    if (last !== undefined && !last.code && !code) runs[runs.length - 1] = { text: last.text + text, code };
    else if (text !== "") runs.push({ text, code });
  };
  const visit = (nodes: ReadonlyArray<Markdown.Inline>): void => {
    for (const node of nodes) {
      if (node._tag === "Text") push(node.value, false);
      else if (node._tag === "InlineCode") push(node.value, true);
      else throw new Error(`a ${node._tag} in ${JSON.stringify(source)}: not a code span`);
    }
  };
  visit(inlineOf(source));
  return runs;
};

/** Every line of inline Markdown the site turns into plain text: titles, descriptions, leads, subtitles. */
const SITE_LINES = [
  ...DOCS_CATALOG.flatMap((doc) => [doc.title, doc.description, doc.directAnswer, doc.directAnswerLead, doc.summary]),
  ...LEARN_CHAPTERS.flatMap((chapter) => [chapter.title, chapter.subtitle, chapter.directAnswerLead]),
].filter((line): line is string => typeof line === "string");

describe("plainText (no parser)", () => {
  test("reads every line the site has as Effect UI's parser does", () => {
    expect(SITE_LINES.length).toBeGreaterThan(90);
    for (const line of SITE_LINES) {
      expect(inlineRuns(line)).toEqual(parserRuns(line));
      expect(plainText(line)).toBe(inlineText(inlineOf(line)));
    }
  });

  test("code spans as CommonMark reads them, checked against the parser", () => {
    const cases = [
      "Check it with `ttla --trace`.",
      "``a ` b`` and `c`",
      "` padded ` and `  ` kept",
      "an `unclosed backtick",
      "``` `` ``` mixed",
      "1. Install",
      "- not a list",
      "> not a quote",
      "snake_case and `under_score`",
      "  spaces around  ",
      "",
    ];
    for (const line of cases) {
      expect(inlineRuns(line)).toEqual(parserRuns(line));
      expect(plainText(line)).toBe(line.trim() === "" ? "" : inlineText(inlineOf(line)));
    }
    expect(inlineRuns("Run `ttla` now")).toEqual([
      { text: "Run ", code: false },
      { text: "ttla", code: true },
      { text: " now", code: false },
    ]);
  });

  test("other Markdown, or more than one line, fails loud", () => {
    for (const line of ["**read** it", "the [guide](/docs)", "a \\` escape", "&amp; entity", "x <kbd>K</kbd>", "_emphasis_ here", "~~gone~~", "C#"]) {
      expect(() => plainText(line)).toThrow(/code spans only/);
    }
    expect(() => plainText("one\ntwo")).toThrow(/one line/);
  });
});

describe("parse.ts", () => {
  test("a line that would be a block on its own stays inline", () => {
    expect(inlineOf("## Run `ttla`").map((node) => node._tag)).toEqual(["Text", "InlineCode"]);
  });

  test("Markdown outside the vocabulary fails loud", () => {
    expect(() => parseStrict("x <kbd>K</kbd>")).toThrow(/Raw HTML/);
  });
});
