/**
 * Every learn twin says what its page says (QA: the twins carried a run command heading and two or three
 * playground presets the page never showed). Both directions, for /learn and every exercise chapter:
 *
 * - every block of words the page shows (headings, paragraphs, list items, table cells, disclosures)
 *   is in the twin (under the H1 the mirror writes), apart from controls (buttons, the editor, its
 *   label, the spec's key hint), the live lines a check fills in (role="status"), the breadcrumb (the
 *   mirror's links and front matter carry it), the number of an empty spec line, and the index's
 *   Progress column (the reader's own, kept in the browser);
 * - every line of the twin is on the page, apart from the fixed spec under "Apply fix" (the page shows
 *   it when that button is pressed).
 *
 * Compared without whitespace or colons: a twin writes "**Hint**" where the page draws a disclosure,
 * and a table where the page draws a list; the words are what must match.
 */
import { describe, expect, test } from "bun:test";
import { Effect, Option } from "effect";
import { Router } from "effect/ui";
import { HtmlServer } from "effect/ui/html";

import { chapterMarkdown, chapterTitle, learnIndexMarkdown } from "../../content/agent/pages.ts";
import { AppRoute } from "../../routes.ts";
import { LEARN_CHAPTERS } from "./chapters/index.ts";
import { LEARN_INDEX_COPY } from "./copy.ts";
import { hasLesson } from "./lesson/lessons.ts";
import { Page } from "./page.ts";
import { WasmClient } from "../../wasm/WasmClient.ts";

const ORIGIN = "https://tiger-tla.test";

const served = async (url: string): Promise<string> => {
  const route = Option.getOrThrow(AppRoute.parse(url));
  const { html, failures } = await Effect.runPromise(HtmlServer.renderToHtml(Page, { route, origin: ORIGIN }).pipe(Effect.provide(Router.static({ routes: AppRoute, url })), Effect.provide(WasmClient.layer)));
  expect(failures).toEqual([]);
  return html;
};

const decode = (text: string): string =>
  text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

/** Words only: no whitespace, no colons (the two kinds of difference a twin's layout makes). */
const squash = (text: string): string => text.replace(/[\s:]+/g, "");

/** The page without what a twin does not carry: controls and the lines a check fills in. */
const withoutControls = (html: string): string =>
  html
    .replace(/<button\b[\s\S]*?<\/button>/g, " ")
    .replace(/<textarea\b[\s\S]*?<\/textarea>/g, " ")
    .replace(/<label\b[\s\S]*?<\/label>/g, " ")
    .replace(/<(p|div)\b[^>]*role="status"[^>]*>[\s\S]*?<\/\1>/g, " ")
    .replace(/<p\b[^>]*id="[^"]*-hint"[^>]*>[\s\S]*?<\/p>/g, " ")
    .replace(/<nav\b[^>]*aria-label="Breadcrumb"[^>]*>[\s\S]*?<\/nav>/g, " ")
    .replace(/<th\b[^>]*>Progress<\/th>/g, " ");

/** The blocks of words a reader sees. */
const blocks = (html: string): ReadonlyArray<string> =>
  [...html.matchAll(/<(h[1-3]|p|li|summary|td|th|small)\b[^>]*>([\s\S]*?)<\/\1>/g)]
    .map((match) => decode((match[2] ?? "").replace(/<[^>]+>/g, "")).trim())
    .filter((text) => text !== "" && !/^\d+$/.test(text));

/** The twin's lines as words: Markdown marks dropped. */
const twinLines = (markdown: string): ReadonlyArray<string> => {
  const lines: Array<string> = [];
  let fence: string | null = null;
  let fixed = false;
  for (const raw of markdown.split("\n")) {
    if (/^### /.test(raw)) fixed = raw === "### Apply fix";
    const mark = /^(`{3,})/.exec(raw)?.[1];
    if (mark !== undefined) {
      fence = fence === null ? mark : raw.startsWith(fence) && raw.trim() === fence ? null : fence;
      continue;
    }
    if (fence !== null && fixed) continue;
    // A table row's bars are layout; an escaped bar in a cell, and any bar outside a table, is text.
    const row = raw.startsWith("|");
    const text = (row ? raw.replace(/^\|[-:| ]*$/, "").replace(/\\\|/g, "\u0000").replace(/\|/g, " ").replace(/\u0000/g, "|") : raw)
      .replace(/^#+ |^> |^- /g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\*\*/g, "")
      .replace(/`/g, "")
      .trim();
    if (text !== "") lines.push(text);
  }
  return lines;
};

/** The page against its twin under the H1 the mirror writes (src/server/markdown.ts `markdownDocument`). */
const sameWords = (page: string, heading: string, body: string) => {
  const twin = `# ${heading}\n\n${body}`;
  const content = /<div class="learn-page[\s\S]*$/.exec(page)?.[0] ?? page;
  const pageWords = squash(decode(content.replace(/<[^>]+>/g, "")));
  const twinWords = squash(twinLines(twin).join(" "));
  const missingFromTwin = blocks(withoutControls(content)).filter((block) => !twinWords.includes(squash(block)));
  const missingFromPage = twinLines(twin).filter((line) => !pageWords.includes(squash(line)));
  return { missingFromTwin, missingFromPage };
};

describe("each learn twin against its page", () => {
  test("/learn", async () => {
    expect(sameWords(await served("/learn"), LEARN_INDEX_COPY.h1, learnIndexMarkdown(ORIGIN))).toEqual({ missingFromTwin: [], missingFromPage: [] });
  });

  for (const chapter of LEARN_CHAPTERS.filter((entry) => !hasLesson(entry.slug))) {
    test(`/learn/${chapter.slug}`, async () => {
      // The twin as the Worker serves it (src/server/markdown.ts), not a copy of its builder.
      const twin = chapterMarkdown(ORIGIN, chapter.slug);
      expect(sameWords(await served(`/learn/${chapter.slug}`), chapterTitle(chapter.slug), twin)).toEqual({ missingFromTwin: [], missingFromPage: [] });
      // QA's finding: one playground link, as on the page; the run command under the page's own heading.
      expect(twin.match(/\/playground\?preset=/g)?.length ?? 0).toBe(chapter.relatedPresetIds.length > 0 ? 1 : 0);
      expect(twin).not.toContain("Run it locally");
      expect(twin).not.toContain("Try next in the playground");
    });
  }
});
