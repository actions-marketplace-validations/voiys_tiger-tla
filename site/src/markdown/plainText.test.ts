import { describe, expect, test } from "bun:test";

import { DOCS_CATALOG } from "../content/docs/index.ts";
import { LEARN_CHAPTERS } from "../pages/learn/chapters/index.ts";
import { inlineOf, parseStrict, plainText } from "./plainText.ts";

describe("plainText", () => {
  test("drops the Markdown, keeps the words and the code as written", () => {
    expect(plainText("Check it with `ttla --trace` and **read** the [guide](/docs).")).toBe("Check it with ttla --trace and read the guide.");
    expect(plainText("")).toBe("");
  });

  test("a line that would be a block on its own stays inline", () => {
    expect(plainText("1. Install")).toBe("1. Install");
    expect(plainText("- not a list")).toBe("- not a list");
    expect(plainText("> not a quote")).toBe("> not a quote");
    expect(inlineOf("## Run `ttla`").map((node) => node._tag)).toEqual(["Text", "InlineCode"]);
  });

  test("more than one line, or Markdown outside the vocabulary, fails loud", () => {
    expect(() => plainText("one\ntwo")).toThrow(/one line/);
    expect(() => parseStrict("x <kbd>K</kbd>")).toThrow(/Raw HTML/);
  });

  // The words every description, lead and title on the site carry today (what seo.ts, og.ts and the
  // Markdown mirrors print): pinned so the move to Effect UI's parser changes no head tag.
  test("every description, lead and title the site has gives the text it gave before", () => {
    const sources = [
      ...DOCS_CATALOG.flatMap((doc) => [doc.title, doc.description, doc.directAnswer]),
      ...LEARN_CHAPTERS.flatMap((chapter) => [chapter.title, chapter.subtitle, chapter.directAnswerLead]),
    ];
    expect(sources.length).toBeGreaterThan(70);
    for (const source of sources) expect(plainText(source)).toBe(source.replace(/`([^`]*)`/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"));
  });
});
