/**
 * Chapter 2's Markdown twin (`/learn/02-nondeterminism.md`) says what the page says: once every string the
 * lesson component renders on the real checker's runs, and every sentence of the served page, is taken out
 * of a line of the twin, nothing is left but the twin's own headings and punctuation. It has the story in
 * order, the question, and the answer last under "Solution"; none of the old chapter's parts.
 */
import { beforeAll, describe, expect, test } from "bun:test";

import { serve } from "../../../../test/support/golden.ts";
import { chapterMarkdown } from "../../../content/agent/pages.ts";
import { SCRIPT } from "./ch02.ts";
import { initialState } from "./engine.ts";
import { panelView, type PanelView } from "./panel.ts";
import { LESSON_COPY } from "./script.ts";
import { startRun } from "./start.ts";
import { Driver } from "./testDriver.ts";
import { MARK_WORD, valuesText } from "./walk.ts";
import { figureWordsFor } from "./words.ts";

const ORIGIN = "https://tiger-tla.dev";
const twin = chapterMarkdown(ORIGIN, SCRIPT.slug);

/** Every string a view renders (the component draws exactly these, panel.ts). */
const stringsOf = (view: PanelView): ReadonlyArray<string> => [
  view.title,
  view.steps.counter,
  valuesText(view.values),
  ...(view.say === null ? [] : [view.say.text, ...view.say.tags.map((tag) => tag.text)]),
  ...[view.ask, view.task, view.note, view.limits, view.primary.why].filter((text): text is string => text !== null),
  view.primary.label,
  ...view.secondary.map((action) => action.label),
  ...(view.picks ?? []),
  ...(view.lines === null ? [] : [...view.lines.before, ...view.lines.after].map((line) => line.text.trim())),
  ...view.claims.flatMap((claim) => [claim.tag.text, claim.text]),
  view.full.heading,
  view.full.options,
];

/** The component's strings on the real checker's runs: the reader's way, each candidate, the typed answer, Show the fix. */
const rendered = (): ReadonlyArray<string> => {
  const words = figureWordsFor(SCRIPT.figure.id, SCRIPT.spec.file.replace(/\.tla$/, ""));
  const toBlank = (): Driver => new Driver(SCRIPT).press().settle().press().settle().press().settle();
  const drivers = [
    ...SCRIPT.candidates.map((_, index) => toBlank().send({ kind: "pick" }).send({ kind: "choose", index }).settle()),
    toBlank().send({ kind: "draft", text: SCRIPT.demo.line }).press().settle(),
    new Driver(SCRIPT).press().settle().send({ kind: "fix" }).settle(),
  ];
  const strings = new Set<string>([...Object.values(MARK_WORD).filter((word): word is string => word !== null), LESSON_COPY.full, LESSON_COPY.playground]);
  for (const d of drivers) for (const state of d.states) for (const text of stringsOf(panelView(SCRIPT, state, words))) if (text.trim() !== "") strings.add(text);
  // Longest first, so a sentence goes before a word inside it.
  return [...strings].sort((a, b) => b.length - a.length);
};

let page = "";
let strings: ReadonlyArray<string> = [];

beforeAll(async () => {
  const served = await serve(`/learn/${SCRIPT.slug}`);
  expect(served.status).toBe(200);
  const decode = (text: string): string =>
    text.replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16))).replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  page = decode(served.html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ");
  strings = rendered();
});

/** `text` where it stands as itself, not inside a longer word ("yours" is not taken out of "yourself"). */
const whole = (text: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "gu");

/** The twin's own words: its headings and the blank. Everything else must come from the page or the component. */
const OWN = ["Solution", "____"];
const PAGER = /^- (Previous|Next|All chapters):/;

describe("chapter 2's twin is the lesson", () => {
  test("every line is the component's strings and the page's sentences, apart from the twin's headings and punctuation", () => {
    const lines = twin.split("\n").filter((line) => line.trim() !== "" && !line.startsWith("```") && !PAGER.test(line) && !line.startsWith("*Chapter "));
    expect(lines.length).toBeGreaterThan(40);
    for (const line of lines) {
      let rest = line.replace(/^(#+|-|>)\s+/, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*|`/g, "");
      for (const text of [...strings, ...OWN]) rest = rest.replace(whole(text), " ");
      // What is left must be sentences of the served page (the read-through), or punctuation and step numbers.
      const left = rest.split(/(?<=[.!?:])\s+/).map((part) => part.trim()).filter((part) => !/^[\s\p{P}\d\\]*$/u.test(part));
      for (const part of left) expect(page.includes(part), `"${part}" (from: ${line}) is not on the page nor rendered by the lesson`).toBe(true);
    }
  });

  test("the story in order, the question, then the answer last under Solution; none of the old chapter's parts", () => {
    const headings = twin.split("\n").filter((line) => line.startsWith("#"));
    // The lesson's headings (the read-through's own sections sit between "Read it through" and "Solution").
    expect(headings.filter((heading) => heading.startsWith("## ") || /^### \d\./.test(heading))).toEqual([
      "## One ticket left. Alice and Bob both want it.",
      "### 1. Run the sale",
      "### 2. Try it for Bob",
      "### 3. Let Bob buy first",
      "## Read it through",
      "## Solution",
      "## Full spec",
    ]);
    expect(headings.indexOf("## Solution") - headings.indexOf("## Read it through")).toBeGreaterThan(1);
    expect(twin.indexOf("What must be true when Alice buys?")).toBeLessThan(twin.indexOf("## Solution"));
    expect(twin.slice(twin.indexOf("## Solution"))).toContain(`/\\ ${SCRIPT.demo.line}`);
    for (const old of ["## Predict", "Your challenge", "Hint:", "Line by line", "Run it locally", "Try next"]) expect(twin, old).not.toContain(old);
  });

  test("it ends with Full spec as the page has it: the spec and the config ttla runs, and the playground link", () => {
    const full = panelView(SCRIPT, initialState(SCRIPT, startRun())).full;
    const end = twin.slice(twin.indexOf("## Full spec"));
    expect(twin.indexOf("## Full spec")).toBeGreaterThan(twin.indexOf("## Solution"));
    expect(end).toContain(["```tla", full.tla.trimEnd(), "```"].join("\n"));
    expect(end).toContain(["```text", full.cfg.trimEnd(), "```"].join("\n"));
    expect(end).toContain(`[${LESSON_COPY.playground}](${ORIGIN}${full.playground})`);
    // What the read-through cites is now in the twin: the config's file name is in the page, its contents here.
    expect(full.cfg).toContain("INVARIANT NeverOversold");
  });
});
