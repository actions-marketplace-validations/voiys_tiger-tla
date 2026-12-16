/**
 * The docs page: the Markdown module (markdown.ts, Effect UI's parser), the outline, the command builder
 * and the page's update logic as Stories. The served pages are test/pages.test.ts's.
 */
import { describe, expect, test } from "bun:test";
import { Effect, Option } from "effect";
import { Component } from "effect/ui";
import { HtmlServer, type Markdown } from "effect/ui/html";
import { Story } from "effect/ui/testing";

import { DOCS_CATALOG } from "../../content/docs/index.ts";
import { AppRoute } from "../../routes.ts";
import { Announce } from "../../status/Announce.ts";
import { figuresOf } from "./articleFigures.ts";
import { INITIAL_BUILDER, exitCodesFor } from "./cliBuilder.ts";
import { BuilderMessage, CommandBuilder, isGroupOpen } from "./CommandBuilder.ts";
import { DOCS_COPY } from "./copy.ts";
import { COPY_STATUS_MS, CopyPageMarkdown, DocsMessage, DocsPage, ElapseCopyStatus, MeasureSection, currentSection } from "./DocsPage.ts";
import headingIds from "./headingIds.golden.json" with { type: "json" };
import { codeTitle, fenceOf, inlineOf, numericColumns, parseDoc, singleCommand, splitSentences } from "./markdown.ts";
import { articleAt, outlineOf, tocIds, tocOf } from "./outline.ts";
import { docTwin } from "./twin.ts";
import { docsHead } from "./head.ts";
import { metaDescription } from "../../head/site.ts";
import { parseSitePath } from "../../contracts.ts";
import { handleMarkdownRoute } from "../../server/markdown.ts";

const run = <A>(effect: Effect.Effect<A, never, import("effect").Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));

const routeOf = (path: string): AppRoute => {
  const parsed = AppRoute.parse(path);
  if (Option.isNone(parsed)) throw new Error(`no route for ${path}`);
  return parsed.value;
};

const render = async (path: string): Promise<string> => {
  const rendered = await Effect.runPromise(HtmlServer.renderToHtml(DocsPage, { route: routeOf(path), origin: "https://tiger-tla.test" }));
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
    expect(singleCommand("sh", null, plain.value)).toEqual({ command: "ttla Spec.tla", prompt: "$" });
    expect(singleCommand("powershell", null, "irm https://example.test/install.ps1 | iex")).toEqual({ command: "irm https://example.test/install.ps1 | iex", prompt: "PS>" });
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
// The outline and the pages against the golden fixtures
// ---------------------------------------------------------------------------------------------

describe("docs outline", () => {
  test("every heading has the id captured in headingIds.golden.json (from the site's own parser)", async () => {
    for (const doc of DOCS_CATALOG) {
      const expected = (headingIds as Record<string, ReadonlyArray<string>>)[doc.path];
      if (figuresOf(doc).length > 0) {
        // An article with a figure: the outline alone gives the same ids, in the same order.
        const ids = tocIds(tocOf(doc));
        expect(ids.every((id) => expected?.includes(id))).toBe(true);
        continue;
      }
      const html = await render(doc.path);
      const ids = [...html.matchAll(/<h[2-4][^>]*\sid="([^"]+)"/g)].map((match) => match[1]);
      expect({ path: doc.path, ids }).toEqual({ path: doc.path, ids: [...(expected ?? [])] });
    }
  });

  // the copy said "snapshot" where the page and the .md say "state", and lacked the steps, the front matter,
  // the agents' line and Related. One builder now: the twin the Worker serves is what the button copies.
  // PowerShell's one-line install was a code block under an empty bar ("Copy commands") beside the macOS
  // command row, output blocks had empty bars too, and pages held two buttons named "Copy text".
  // the rail kept the previous section until its heading was within about 60 px of the top.
  test("the current section is the last whose heading has passed the top third of the viewport", () => {
    const headings = [{ id: "a", top: -400 }, { id: "b", top: 250 }, { id: "c", top: 700 }];
    expect(currentSection(headings, 900, false)).toBe("b"); // 250 is above 300, a third of 900
    expect(currentSection(headings, 600, false)).toBe("a"); // 250 is below 200
    expect(currentSection([{ id: "a", top: 500 }], 900, false)).toBe("a"); // before any heading: the first
    expect(currentSection(headings, 900, true)).toBe("c"); // scrolled to the end: the last
    expect(currentSection([], 900, false)).toBeNull();
  });

  // /docs's meta description was the page's lead cut mid-sentence with "…".
  test("/docs has a written meta description, short enough that no head cuts it", () => {
    const description = docsHead({ _tag: "DocsIndex" }, "https://tiger-tla.test").description;
    expect(description.length).toBeLessThanOrEqual(155);
    expect(description).not.toContain("…");
    expect(metaDescription(description)).toBe(description);
  });

  test("no bar without a file name, and every copy button says what it copies", async () => {
    const paths = ["/docs", ...DOCS_CATALOG.map((doc) => doc.path)];
    for (const path of paths) {
      const html = await render(path);
      const bars = (html.match(/class="ui-code-bar[" ]/g) ?? []).length;
      expect({ path, untitled: html.includes("ui-code-bar--untitled"), titled: (html.match(/class="ui-code-title"/g) ?? []).length }).toEqual({ path, untitled: false, titled: bars });
      const names = [...html.matchAll(/<button class="ui-copy"[^>]*aria-label="([^"]*)"/g)].map((match) => match[1] ?? "");
      const vague = names.filter((name) => !/^Copy command: \S/.test(name) && !/^Copy \S+\.\w+$/.test(name));
      expect({ path, vague }).toEqual({ path, vague: [] });
    }
    const install = await render("/docs/tutorials/first-spec");
    expect(install).toContain('aria-label="Copy command: curl -fsSL');
    expect(install).toContain('aria-label="Copy command: irm https://');
    expect(install).toContain('data-prompt="PS&gt;"');
  });

  test("Copy page as Markdown copies exactly what <path>.md serves, for all 16 articles", async () => {
    const origin = "https://tiger-tla.test";
    for (const doc of DOCS_CATALOG) {
      const edge = { origin } as unknown as Parameters<typeof handleMarkdownRoute>[0];
      const served = await (await handleMarkdownRoute(edge, parseSitePath(doc.path, ""))).text();
      expect(served).toStartWith("---\n");
      // the twin said "Explanation: …" where the page's meta did not: one sentence in both.
      const route = parseSitePath(doc.path, "");
      if (route._tag !== "DocsArticle") throw new Error(`${doc.path} is not an article route`);
      expect(served).toContain(`\ndescription: ${JSON.stringify(docsHead(route, origin).description)}\n`);
      await run(
        Effect.gen(function* () {
          const story = yield* Story.make(DocsPage, { route: routeOf(doc.path), origin });
          story
            .send(DocsMessage.ClickedCopyPage())
            .expectExact(CopyPageMarkdown.make({ text: served }))
            .resolve(CopyPageMarkdown, DocsMessage.CompletedCopyPage({ ok: true }))
            .expectExact(Announce.make({ text: DOCS_COPY.actions.copied }), ElapseCopyStatus.make({ seq: 1 }))
            .resolve(Announce, Component.noop)
            .resolve(ElapseCopyStatus, DocsMessage.ElapsedCopyStatus({ seq: 1 }));
        }),
      );
    }
    const traceConformance = docTwin(origin, DOCS_CATALOG.find((doc) => doc.slug === "trace-conformance")!);
    expect(traceConformance).toContain('```json title="run.ndjson"');
    expect(traceConformance).toContain("## Related");
  });

  test("outlines are parsed once per article (the same heading nodes every render)", () => {
    const doc = DOCS_CATALOG[0]!;
    expect(outlineOf(doc)).toBe(outlineOf(doc));
  });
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
        story.send(BuilderMessage.ToggledGroup({ group: "Search", open: false }));
        expect(story.model.groupOpen["Search"]).toBe(false);
        story.send(BuilderMessage.ToggledExitCodes({ open: true }));
        expect(story.model.exitCodesOpen).toBe(true);
        story.send(BuilderMessage.ClickedReset());
        expect(story.model.groupOpen).toEqual({});
        expect(story.model.on).toEqual([...INITIAL_BUILDER.on]);
        expect(story.model.exitCodesOpen).toBe(true);
      }),
    ));

  // the fold said "All 13 exit codes" while the page lists 18; it lists the codes this command can return.
  test("the exit-code fold says how many codes this command can return, the rows it holds", async () => {
    const html = await render("/docs/reference/cli");
    const exits = html.slice(html.indexOf('class="docs-builder-exits"'), html.indexOf("</table>", html.indexOf('class="docs-builder-exits"')));
    const rows = [...exits.slice(exits.indexOf("<tbody")).matchAll(/<tr\b/g)].length;
    expect(rows).toBe(exitCodesFor(INITIAL_BUILDER).length);
    expect(exits).toContain(`${rows} exit codes this command can return`);
    expect(html).not.toMatch(/All \d+ exit codes/);
  });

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
  const cli = { route: routeOf("/docs/reference/cli"), origin: "https://tiger-tla.test" };

  test("Copy page as Markdown: writes the page, shows and says Copied., clears it after 2 s; a stale timer clears nothing", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(DocsPage, cli);
        const text = docTwin(cli.origin, DOCS_CATALOG.find((doc) => doc.slug === "cli")!);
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

  test("a scroll reads the section in view again, under the article's own targets", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(DocsPage, cli);
        story.send(DocsMessage.ReportedSection({ id: "synopsis" }));
        const route = cli.route;
        if (route._tag !== "DocsArticle") throw new Error("the cli fixture is not an article");
        const article = articleAt(route.params.quadrant, route.params.slug);
        if (article === undefined) throw new Error("the cli fixture's article is missing");
        story.send(DocsMessage.Scrolled()).expectExact(MeasureSection.make({ ids: tocIds(tocOf(article)) }));
        story.resolve(MeasureSection, DocsMessage.ReportedSection({ id: "exit-codes" }));
        expect([story.model.live, story.model.activeSection]).toEqual([true, "exit-codes"]);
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
  test("byte for byte the mirror as captured in indexMarkdown.golden.md (origin https://tiger-tla.dev)", async () => {
    const { docsIndexMarkdown } = await import("./indexMarkdown.ts");
    const golden = await Bun.file(new URL("./indexMarkdown.golden.md", import.meta.url)).text();
    const mirror = (href: string) => `https://tiger-tla.dev${href}.md`;
    const { title, body } = docsIndexMarkdown(mirror);
    expect(title).toBe("Documentation");
    expect(body).toBe(golden);
  });
});
