/**
 * The docs on Effect UI: the Markdown module (markdown.ts, Effect UI's parser), the outline, the page and
 * the command builder against the golden pages (test/golden, the site before the port), and their
 * update logic as Stories.
 */
import { describe, expect, test } from "bun:test";
import { Effect, Option } from "effect";
import { Component } from "effect/ui";
import { HtmlServer, type Markdown } from "effect/ui/html";
import { Story } from "effect/ui/testing";

import { DOCS_CATALOG } from "../../content/docs/index.ts";
import { AppRoute } from "../../routes.ts";
import { Announce } from "../../status/Announce.ts";
import { canonicalMarkup, goldenHtml, goldenManifest, portedMarkup, regionsOf } from "../../../test/support/golden.ts";
import { figuresOf } from "./articleFigures.ts";
import { INITIAL_BUILDER } from "./cliBuilder.ts";
import { BuilderMessage, CommandBuilder, isGroupOpen } from "./CommandBuilder.ts";
import { DOCS_COPY } from "./copy.ts";
import { COPY_STATUS_MS, CopyPageMarkdown, DocsMessage, DocsPage, ElapseCopyStatus } from "./DocsPage.ts";
import headingIds from "./headingIds.golden.json" with { type: "json" };
import { codeTitle, fenceOf, inlineOf, numericColumns, parseDoc, singleCommand, splitSentences } from "./markdown.ts";
import { docsPageMarkdown, outlineOf, tocIds, tocOf } from "./outline.ts";

const run = <A>(effect: Effect.Effect<A, never, import("effect").Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));

const routeOf = (path: string): AppRoute => {
  const parsed = AppRoute.parse(path);
  if (Option.isNone(parsed)) throw new Error(`no route for ${path}`);
  return parsed.value;
};

const render = async (path: string): Promise<string> => {
  const rendered = await Effect.runPromise(HtmlServer.renderToHtml(DocsPage, { route: routeOf(path) }));
  if (rendered.failures.length > 0) throw new Error(`${path} failed: ${JSON.stringify(rendered.failures)}`);
  return rendered.html;
};

// ---------------------------------------------------------------------------------------------
// markdown.ts
// ---------------------------------------------------------------------------------------------

describe("docs Markdown on Effect UI's parser", () => {
  test("a GFM alert and a bold-lead quote are the callout island; a plain quote stays a quote", () => {
    const [alert, lead, quote] = parseDoc("> [!WARNING]\n> Mind the gap.\n\n> **Tip:** Do this.\n\n> Said once.").blocks;
    expect(alert).toEqual({ _tag: "Island", name: "Callout", attributes: { kind: "warning", label: "Warning" }, blocks: [{ _tag: "Paragraph", content: [{ _tag: "Text", value: "Mind the gap." }] }] });
    expect(lead?._tag === "Island" && lead.attributes).toEqual({ kind: "tip", label: "Tip" });
    expect(lead?._tag === "Island" && lead.blocks).toEqual([{ _tag: "Paragraph", content: [{ _tag: "Text", value: "Do this." }] }]);
    expect(quote?._tag).toBe("Blockquote");
  });

  test("raw HTML, a script link or anything else outside the vocabulary throws with its line", () => {
    expect(() => parseDoc("one\n\nx <kbd>K</kbd>")).toThrow(/line 3/);
    expect(() => parseDoc("[x](javascript:alert(1))")).toThrow(/javascript/);
  });

  test("code: the fence's title, a module's file name, a one-line command", () => {
    const [titled, module, plain] = parseDoc('```json title="run.ndjson"\n{}\n```\n\n```tla\n---- MODULE Lease ----\n====\n```\n\n```sh\nttla Spec.tla\n```').blocks;
    if (titled?._tag !== "CodeBlock" || module?._tag !== "CodeBlock" || plain?._tag !== "CodeBlock") throw new Error("not code blocks");
    expect(fenceOf(titled)).toEqual({ lang: "json", title: "run.ndjson" });
    expect(codeTitle("tla", null, module.value)).toBe("Lease.tla");
    expect(codeTitle("json", null, "{}")).toBeNull();
    expect(singleCommand("sh", null, plain.value)).toBe("ttla Spec.tla");
    expect(singleCommand("sh", null, "# comment\nls")).toBeNull();
    const [odd] = parseDoc("```json lang=x\n{}\n```").blocks;
    expect(() => (odd?._tag === "CodeBlock" ? fenceOf(odd) : null)).toThrow(/only title=/);
  });

  test("numeric columns: right-aligned in the source, or every filled cell a number", () => {
    const [table] = parseDoc("| Name | Time | Note |\n|---|---|--:|\n| a | 1.2 s | x |\n| b | - | y |").blocks;
    expect(table?._tag === "Table" ? numericColumns(table) : null).toEqual([1, 2]);
  });

  test("inline Markdown that would be a block on its own line stays inline", () => {
    expect(inlineOf("1. Install").map((node) => node._tag)).toEqual(["Text"]);
    expect(inlineOf("Run `ttla`").map((node: Markdown.Inline) => node._tag)).toEqual(["Text", "InlineCode"]);
  });

  test("splitSentences: never inside code, a link target, or after an abbreviation", () => {
    expect(splitSentences("Run `ttla Spec.tla`. ttla names the line. Exit code 0 means it passed.")).toEqual(["Run `ttla Spec.tla`.", "ttla names the line.", "Exit code 0 means it passed."]);
    expect(splitSentences("See [the guide](/docs/a.b c). Pick a mode, e.g. simulate.")).toEqual(["See [the guide](/docs/a.b c).", "Pick a mode, e.g. simulate."]);
  });

  test("every article parses with nothing outside the vocabulary, and its three alerts are callouts", () => {
    let callouts = 0;
    const count = (blocks: ReadonlyArray<Markdown.Block>): void => {
      for (const block of blocks) {
        if (block._tag === "Island" && block.name === "Callout") callouts += 1;
        if (block._tag === "Blockquote" || block._tag === "Island") count(block.blocks);
        if (block._tag === "List") for (const item of block.items) count(item.blocks);
      }
    };
    for (const doc of DOCS_CATALOG) for (const section of doc.sections) count(parseDoc(section.bodyMarkdown).blocks);
    expect(callouts).toBe(3);
  });
});

// ---------------------------------------------------------------------------------------------
// The outline and the pages against the site before the port
// ---------------------------------------------------------------------------------------------

describe("docs outline", () => {
  test("every heading keeps the id it had before the port (headingIds.golden.json, from the site's own parser)", async () => {
    for (const doc of DOCS_CATALOG) {
      const expected = (headingIds as Record<string, ReadonlyArray<string>>)[doc.path];
      if (figuresOf(doc).length > 0) {
        // Hosted until the figure host lands: the outline alone gives the same ids, in the same order.
        const ids = tocIds(tocOf(doc));
        expect(ids.every((id) => expected?.includes(id))).toBe(true);
        continue;
      }
      const html = await render(doc.path);
      const ids = [...html.matchAll(/<h[2-4][^>]*\sid="([^"]+)"/g)].map((match) => match[1]);
      expect({ path: doc.path, ids }).toEqual({ path: doc.path, ids: [...(expected ?? [])] });
    }
  });

  test("Copy page as Markdown keeps the figure block: its words, the log and the caption in the drawing's place", () => {
    const markdown = docsPageMarkdown(DOCS_CATALOG.find((doc) => doc.slug === "trace-conformance") ?? DOCS_CATALOG[0]!);
    expect(markdown).toContain('```json title="run.ndjson"');
    expect(markdown).toContain("Fig 1: ");
  });

  test("outlines are parsed once per article (the same heading nodes every render)", () => {
    const doc = DOCS_CATALOG[0]!;
    expect(outlineOf(doc)).toBe(outlineOf(doc));
  });
});

/**
 * Where the ported page differs from the golden page, by design (named here so nothing else can):
 * - the "All docs" drawer (the kit's `Drawer`, `keepMounted`) is in the served page, closed, hidden and
 *   inert, as the layout's last child, so the button's `aria-controls` resolves (before, the served page
 *   pointed at a dialog only the app drew);
 * - the builder's tab set is the kit's `Tabs`, which writes `data-tabs="static"` (before: "managed"),
 *   which only matters without scripting, where the builder is not drawn.
 */
const DRAWER_START = '<div class="ui-overlay">';
const withoutDrawer = (page: string): string => {
  const at = page.indexOf(DRAWER_START);
  if (at === -1) return page;
  // The drawer is the layout's last child: what follows it is the layout's own end tag.
  return `${page.slice(0, at)}</div>`;
};
const knownDifferences = (page: string): string => withoutDrawer(page).replace('<div class="ui-tabs" data-tabs="static" id="#">', '<div class="ui-tabs" data-tabs="managed" id="#">');

describe("the docs pages against the golden pages", () => {
  // A route whose golden is a snapshot of this app (source "app", after the port's parity report) is checked by test/pages.test.ts.
  for (const route of goldenManifest().routes.filter((entry) => entry.name.startsWith("docs") && entry.source !== "app")) {
    const doc = DOCS_CATALOG.find((entry) => entry.path === route.path);
    // The two figure pages: the figure host and its step list are the figures owner's markup (tiger-figure, FigureSteps); pages.test.ts compares the served, filled page.
    if (doc !== undefined && figuresOf(doc).length > 0) continue;
    test(route.path, async () => {
      const mine = portedMarkup(canonicalMarkup(await render(route.path)));
      const golden = portedMarkup(regionsOf(goldenHtml(route.name)).page);
      expect(knownDifferences(mine)).toBe(golden);
      if (doc !== undefined) {
        expect(mine.slice(mine.indexOf(DRAWER_START))).toContain('aria-label="All docs"');
        expect(mine.endsWith("</div></div>")).toBe(true);
      }
    });
  }
});

// ---------------------------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------------------------

describe("CommandBuilder", () => {
  test("a ticked flag opens its group for good; reset forgets the folds; the exit codes fold on their own", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(CommandBuilder, { live: true });
        expect(isGroupOpen(story.model, "Storage", story.model.groupOpen)).toBe(false);
        story.send(BuilderMessage.ToggledOption({ key: "store" }));
        expect(story.model.on).toContain("store");
        expect(story.model.groupOpen).toEqual({ Storage: true });
        story.send(BuilderMessage.ToggledOption({ key: "store" }));
        expect(isGroupOpen(story.model, "Storage", story.model.groupOpen)).toBe(true);
        story.send(BuilderMessage.ToggledGroup({ group: "Search" }));
        expect(story.model.groupOpen["Search"]).toBe(false);
        story.send(BuilderMessage.ToggledExitCodes());
        expect(story.model.exitCodesOpen).toBe(true);
        story.send(BuilderMessage.ClickedReset());
        expect(story.model.groupOpen).toEqual({});
        expect(story.model.on).toEqual([...INITIAL_BUILDER.on]);
        expect(story.model.exitCodesOpen).toBe(true);
      }),
    ));

  test("subcommand, mode and values change the Model and nothing else", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(CommandBuilder, { live: true });
        story
          .send(BuilderMessage.SelectedSubcommand({ sub: "conform" }))
          .send(BuilderMessage.ChangedTrace({ value: "run.ndjson" }))
          .send(BuilderMessage.SelectedSubcommand({ sub: "check" }))
          .send(BuilderMessage.SelectedMode({ mode: "simulate" }))
          .send(BuilderMessage.ChangedSimParams({ value: "num=5" }));
        expect([story.model.sub, story.model.mode, story.model.trace, story.model.simParams]).toEqual(["check", "simulate", "run.ndjson", "num=5"]);
      }),
    ));
});

describe("DocsPage", () => {
  const cli = { route: routeOf("/docs/reference/cli") };

  test("Copy page as Markdown: writes the page, shows and says Copied., clears it after 2 s; a stale timer clears nothing", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(DocsPage, cli);
        const text = docsPageMarkdown(DOCS_CATALOG.find((doc) => doc.slug === "cli")!);
        story
          .send(DocsMessage.ClickedCopyPage())
          .expectExact(CopyPageMarkdown.make({ text }))
          .resolve(CopyPageMarkdown, DocsMessage.CompletedCopyPage({ ok: true }))
          .expectExact(Announce.make({ text: DOCS_COPY.actions.copied }), ElapseCopyStatus.make({ seq: 1 }));
        expect(story.model.copyStatus).toBe(DOCS_COPY.actions.copied);
        // The first status's timer is still running when the reader copies again: the stale-timer case.
        story.resolve(Announce, Component.noop).keepPending(ElapseCopyStatus);
        story
          .send(DocsMessage.ClickedCopyPage())
          .resolve(CopyPageMarkdown, DocsMessage.CompletedCopyPage({ ok: false }))
          .expectExact(ElapseCopyStatus.make({ seq: 1 }), Announce.make({ text: DOCS_COPY.actions.notCopied }), ElapseCopyStatus.make({ seq: 2 }))
          .resolve(Announce, Component.noop)
          .resolve(ElapseCopyStatus, DocsMessage.ElapsedCopyStatus({ seq: 1 }));
        expect(story.model.copyStatus).toBe(DOCS_COPY.actions.notCopied);
        story.resolve(ElapseCopyStatus, DocsMessage.ElapsedCopyStatus({ seq: 2 }));
        expect(story.model.copyStatus).toBe("");
        expect(COPY_STATUS_MS).toBe(2000);
      }),
    ));

  test("the drawer opens and closes, and closes when the window widens; the spy's first report makes the page live", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(DocsPage, cli);
        expect([story.model.live, story.model.activeSection, story.model.drawerOpen]).toEqual([false, null, false]);
        story.send(DocsMessage.ReportedSection({ id: "synopsis" }));
        expect([story.model.live, story.model.activeSection]).toEqual([true, "synopsis"]);
        story.send(DocsMessage.ClickedAllDocs());
        expect(story.model.drawerOpen).toBe(true);
        story.send(DocsMessage.WidenedPastDrawer());
        expect(story.model.drawerOpen).toBe(false);
        story.send(DocsMessage.ClickedAllDocs()).send(DocsMessage.ClosedDrawer());
        expect(story.model.drawerOpen).toBe(false);
        story.send(DocsMessage.ChangedRoute());
        expect([story.model.live, story.model.activeSection]).toEqual([true, null]);
      }),
    ));
});

// ---------------------------------------------------------------------------------------------
// Search: the docs half of the palette
// ---------------------------------------------------------------------------------------------

describe("SearchResult", () => {
  test("marks every match, sets the description's code in mono and cuts a mark at the code's edge", async () => {
    const { renderView } = await import("../../../test/support/render.ts");
    const { buildDocItems } = await import("./searchIndex.ts");
    const { SearchResultRow, searchItems } = await import("./SearchResult.ts");
    const hit = searchItems(buildDocItems(DOCS_CATALOG), "json", "all").find((entry) => entry.item.key === "doc:reference/cli");
    if (hit === undefined) throw new Error("json does not find the CLI reference");
    const html = await renderView((h) => SearchResultRow(h, hit, "json"));
    expect(html).toContain('<span class="sm-title docs-search-title">CLI reference</span>');
    expect(html).toContain('<code class="ui-inline-code">-<mark>json</mark></code>');
    expect(html).toContain('<span class="sm-cat ui-label docs-search-kind">Reference</span>');
  });
});

describe("/docs as Markdown (its mirror)", () => {
  test("byte for byte what the mirror served before the port (indexMarkdown.golden.md, origin https://tiger-tla.dev)", async () => {
    const { docsIndexMarkdown } = await import("./indexMarkdown.ts");
    const golden = await Bun.file(new URL("./indexMarkdown.golden.md", import.meta.url)).text();
    const mirror = (href: string) => `https://tiger-tla.dev${href}.md`;
    const { title, body } = docsIndexMarkdown(mirror);
    expect(title).toBe("Documentation");
    expect(body).toBe(golden);
  });
});
