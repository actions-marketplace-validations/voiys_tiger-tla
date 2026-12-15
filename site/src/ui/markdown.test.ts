import { describe, expect, test } from "bun:test";

import { DOCS_CATALOG } from "../content/docs/index.ts";
import {
  SlugRegistry,
  codeLanguageName,
  codeTitle,
  collectHeadings,
  inlineText,
  numericColumns,
  parseFenceInfo,
  parseInline,
  parseMarkdown,
  renderBlocks,
  renderMarkdown,
  safeHref,
  sourceLines,
  splitSentences,
  stripFrontmatter,
  type Block,
} from "./markdown.ts";
import { textOf, toHtml, walk, type UiElement, type UiNode } from "./tree.ts";

// ---------------------------------------------------------------------------
// Parser (ported from the docs page's markdown.ts tests)
// ---------------------------------------------------------------------------

describe("markdown: parser", () => {
  test("strips YAML frontmatter", () => {
    expect(stripFrontmatter("---\ntitle: x\n---\n# Hi\n")).toBe("# Hi\n");
    expect(stripFrontmatter("# no frontmatter")).toBe("# no frontmatter");
  });

  test("raw HTML stays literal text (never markup)", () => {
    const blocks = parseMarkdown('<script>alert("x")</script>\n\nHello <b>there</b>');
    expect(blocks).toHaveLength(2);
    const first = blocks[0];
    expect(first?.t).toBe("paragraph");
    if (first?.t === "paragraph") expect(inlineText(first.c)).toBe('<script>alert("x")</script>');
    const html = toHtml([...renderMarkdown('<script>alert("x")</script>\n\n<img src=x onerror=alert(1)> and <b>bold</b>')]);
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  test("rejects javascript: and data: links", () => {
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("JaVaScRiPt:alert(1)")).toBeNull();
    expect(safeHref("data:text/html,x")).toBeNull();
    expect(safeHref("//evil.example")).toBeNull();
    // the URL parser strips tab/LF/CR and treats `\` as `/`
    expect(safeHref("java\tscript:alert(1)")).toBeNull();
    expect(safeHref("java\nscript:alert(1)")).toBeNull();
    expect(safeHref("\u0001javascript:alert(1)")).toBeNull();
    expect(safeHref("/\\evil.example")).toBeNull();
    expect(safeHref("/docs path")).toBeNull();
    expect(safeHref("/docs/reference/cli.md")).toBe("/docs/reference/cli.md");
    expect(safeHref("https://github.com/voiys/tiger-tla")).toBe("https://github.com/voiys/tiger-tla");
    const inline = parseInline("[click](javascript:alert(1))");
    expect(inline.some((node) => node.t === "link")).toBe(false);
    expect(inlineText(inline)).toBe("click");
    expect(toHtml([...renderMarkdown("[click](javascript:alert(1))")])).toBe("<p>click</p>");
  });

  test("inline: code, strong, em, links, escapes", () => {
    const nodes = parseInline("Run `ttla -json` **now**, *please* see [docs](/docs) \\*not em\\* snake_case_name");
    expect(nodes.map((node) => node.t)).toEqual(["text", "code", "text", "strong", "text", "em", "text", "link", "text"]);
    expect(inlineText(nodes)).toBe("Run ttla -json now, please see docs *not em* snake_case_name");
  });

  test("fenced code keeps content verbatim; the info string gives language and title", () => {
    const blocks = parseMarkdown("```tla\nInit == x = 0\n  Next == x' = x + 1\n```\n");
    expect(blocks).toEqual([{ t: "code", lang: "tla", title: null, text: "Init == x = 0\n  Next == x' = x + 1", span: [0, 4] }]);
    expect(parseFenceInfo('sh title="install.sh"')).toEqual({ lang: "sh", title: "install.sh" });
    expect(parseFenceInfo("cfg title='Lease.cfg'")).toEqual({ lang: "cfg", title: "Lease.cfg" });
    expect(parseFenceInfo("")).toEqual({ lang: "", title: null });
    expect(() => parseFenceInfo("sh {linenos}")).toThrow(/title=/);
    expect(() => parseMarkdown("```sh\nnever closed")).toThrow(/never closed/);
  });

  test("GFM table with alignment, escaped pipes and code spans", () => {
    const blocks = parseMarkdown("| Code | Meaning |\n|---:|:---|\n| `0` | ok \\| fine |\n| `12` | `a|b` safety |\n");
    const table = blocks[0];
    expect(table?.t).toBe("table");
    if (table?.t !== "table") return;
    expect(table.align).toEqual(["right", "left"]);
    expect(table.rows).toHaveLength(2);
    expect(inlineText(table.rows[0]?.[1] ?? [])).toBe("ok | fine");
    expect(inlineText(table.rows[1]?.[1] ?? [])).toBe("a|b safety");
  });

  test("callouts from GFM alerts and bold leads", () => {
    const blocks = parseMarkdown("> [!TIP]\n> Use `-workers auto`.\n\n> **Pitfall:** forgetting UNCHANGED.\n\n> plain quote");
    expect(blocks.map((block) => block.t)).toEqual(["callout", "callout", "quote"]);
    const [tip, pitfall] = blocks;
    if (tip?.t === "callout") expect([tip.kind, tip.label]).toEqual(["tip", "Tip"]);
    if (pitfall?.t === "callout") {
      expect([pitfall.kind, pitfall.label]).toEqual(["warning", "Pitfall"]);
      const para = pitfall.c[0];
      if (para?.t === "paragraph") expect(inlineText(para.c)).toBe("forgetting UNCHANGED.");
    }
  });

  test("nested lists and ordered start", () => {
    const blocks = parseMarkdown("3. three\n4. four\n   - nested a\n   - nested b\n");
    const list = blocks[0];
    expect(list?.t).toBe("list");
    if (list?.t !== "list") return;
    expect(list.ordered).toBe(true);
    expect(list.start).toBe(3);
    expect(list.items).toHaveLength(2);
    const nested = list.items[1]?.find((block): block is Extract<Block, { t: "list" }> => block.t === "list");
    expect(nested?.items).toHaveLength(2);
    expect(toHtml([...renderMarkdown("3. three\n4. four\n")])).toBe('<ol><li value="3">three</li><li>four</li></ol>');
  });

  test("heading ids are unique and avoid reserved ids", () => {
    const slugs = new SlugRegistry(["usage"]);
    const blocks = parseMarkdown("## Usage\n\n### Exit codes\n\n### Exit codes\n", { slugs });
    expect(collectHeadings(blocks).map((heading) => heading.id)).toEqual(["usage-1", "exit-codes", "exit-codes-1"]);
  });

  test("spans cover the lines each block came from", () => {
    const blocks = parseMarkdown("Para one\ncontinues.\n\n- a\n- b\n\n```sh\nls\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |\n");
    expect(blocks.map((block) => [block.t, ...block.span])).toEqual([
      ["paragraph", 0, 2],
      ["list", 3, 5],
      ["code", 6, 9],
      ["table", 10, 13],
    ]);
  });
});

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------

const elements = (nodes: ReadonlyArray<UiNode>): UiElement[] => {
  const out: UiElement[] = [];
  for (const node of nodes) walk(node, (n) => (n.kind === "el" ? out.push(n) : undefined));
  return out;
};

const hasClass = (node: UiElement, name: string): boolean => (node.attrs.class ?? "").split(/\s+/).includes(name);

describe("markdown: renderer", () => {
  test("headings carry stable ids; the body may not use the page's h1", () => {
    const nodes = renderMarkdown("## Exit codes\n\nText.\n\n### JSON output\n");
    expect(toHtml([...nodes])).toBe('<h2 class="ui-h2" id="exit-codes">Exit codes</h2><p>Text.</p><h3 class="ui-h3" id="json-output">JSON output</h3>');
    expect(() => renderMarkdown("# Title\n")).toThrow(/level-1 heading/);
    expect(() => renderMarkdown("# Title\n", { topLevel: 1 })).not.toThrow();
  });

  test("external links get the kit's treatment; internal links stay plain", () => {
    const html = toHtml([...renderMarkdown("See [the Arena](https://example.org/arena) and [CLI](/docs/reference/cli).")]);
    expect(html).toContain('<a class="ui-link ui-link--external" href="https://example.org/arena" rel="noopener">the Arena');
    expect(html).toContain('<span class="sr-only"> (external)</span>');
    expect(html).toContain('<a class="ui-link" href="/docs/reference/cli">CLI</a>');
  });

  test("fenced code: a titled block with a labelled scroll region and a named copy button", () => {
    const [block] = renderMarkdown('```tla title="Spec.tla"\nInit == x = 0\n```');
    if (block?.kind !== "el") throw new Error("expected an element");
    const pre = elements([block]).find((node) => node.tag === "pre");
    expect(pre?.attrs.role).toBe("region");
    expect(pre?.attrs["aria-label"]).toBe("Spec.tla");
    expect(pre?.attrs.tabindex).toBe(0);
    const copy = elements([block]).find((node) => hasClass(node, "ui-copy"));
    expect(copy?.attrs["aria-label"]).toBe("Copy Spec.tla");
    expect(elements([block]).some((node) => hasClass(node, "syn-keyword"))).toBe(false); // `Init` is a name
    expect(textOf(block)).toContain("Init == x = 0");
  });

  test("visible text sets TLA+ with the raised plus; code keeps it as typed", () => {
    const html = toHtml(renderMarkdown("## TLA+ and .cfg\n\nWrite TLA+/PlusCal, run `ttla --tla+ x`.\n"));
    expect(html).toContain('<h2 class="ui-h2" id="tla-and-cfg"><span class="ui-tlaplus">TLA<sup>+</sup></span> and .cfg</h2>');
    expect(html).toContain('Write <span class="ui-tlaplus">TLA<sup>+</sup></span>/PlusCal');
    expect(html).toContain("--tla+ x");
  });

  test("a code bar says a file name or nothing; the copy button and the region still say what the block is", () => {
    const bar = (source: string) => {
      const all = elements(renderMarkdown(source));
      return {
        title: all.filter((node) => hasClass(node, "ui-code-title")).map((node) => textOf(node)),
        copy: all.find((node) => hasClass(node, "ui-copy"))?.attrs["aria-label"],
        region: all.find((node) => node.tag === "pre")?.attrs["aria-label"],
      };
    };
    expect(bar('```json title="run.json"\n{}\n```')).toEqual({ title: ["run.json"], copy: "Copy run.json", region: "run.json" });
    expect(bar("```tla\n---- MODULE Lease ----\n====\n```")).toEqual({ title: ["Lease.tla"], copy: "Copy Lease.tla", region: "Lease.tla" });
    expect(bar("```json\n{}\n```")).toEqual({ title: [], copy: "Copy JSON", region: "JSON" });
    expect(bar("```sh\n# two\nttla a\nttla b\n```")).toEqual({ title: [], copy: "Copy commands", region: "Shell" });
    expect(bar("```\nplain\n```")).toEqual({ title: [], copy: "Copy text", region: "Text" });
    expect(bar("```ndjson\n{}\n```")).toEqual({ title: [], copy: "Copy log", region: "NDJSON" });
  });

  test("code titles: the fence title, a TLA+ module's file, else the language", () => {
    expect(codeTitle({ lang: "tla", title: null, text: "---- MODULE Lease ----\nVARIABLE x\n====" })).toBe("Lease.tla");
    expect(codeTitle({ lang: "tla", title: null, text: "x' = x + 1" })).toBeNull();
    expect(codeTitle({ lang: "yaml", title: "ci.yml", text: "on: push" })).toBe("ci.yml");
    expect(codeTitle({ lang: "toml", title: null, text: "a = 1" })).toBeNull();
    expect(codeLanguageName({ lang: "tla" })).toBe("TLA+");
    expect(codeLanguageName({ lang: "toml" })).toBe("TOML");
    expect(codeLanguageName({ lang: "nix" })).toBe("Nix");
    expect(() => codeLanguageName({ lang: "cobol" })).toThrow(/cobol/);
    expect(() => renderMarkdown("```cobol\nDISPLAY 'X'.\n```")).toThrow(/cobol/);
  });

  test("a one-line shell fence is a command row; scripts stay code blocks", () => {
    const [row] = renderMarkdown("```sh\nttla -workers auto Spec.tla\n```");
    expect(row?.kind === "el" && hasClass(row, "ui-cmd")).toBe(true);
    const [script] = renderMarkdown("```sh\nttla Spec.tla\necho $?\n```");
    expect(script?.kind === "el" && hasClass(script, "ui-code")).toBe(true);
    const [comment] = renderMarkdown("```sh\n# just a comment\n```");
    expect(comment?.kind === "el" && hasClass(comment, "ui-code")).toBe(true);
  });

  test("tables: caption from the nearest heading, header scopes, numeric columns right-aligned", () => {
    const source = "### Exit codes\n\n| Code | Name |\n|---:|---|\n| 0 | ok |\n| 12 | invariant |\n\n| Checker | CPU |\n|---|---|\n| ttla | 1,234.5 s |\n| TLC | 2,379.1 s |\n";
    const nodes = renderMarkdown(source, { heading: "Reference" });
    const tables = elements(nodes).filter((node) => node.tag === "table");
    expect(tables).toHaveLength(2);
    const captions = tables.map((t) => textOf(t.children.find((c): c is UiElement => c.kind === "el" && c.tag === "caption") ?? []));
    expect(captions).toEqual(["Exit codes", "Exit codes, table 2"]);
    const ths = elements(nodes).filter((node) => node.tag === "th");
    expect(ths.every((th) => th.attrs.scope === "col" || th.attrs.scope === "row")).toBe(true);
    const numericTds = elements(nodes).filter((node) => node.tag === "td" && hasClass(node, "ui-num")).map(textOf);
    expect(numericTds).toEqual(["1,234.5 s", "2,379.1 s"]);
    expect(() => renderMarkdown("| A | B |\n|---|---|\n| 1 | 2 |\n")).toThrow(/before any heading/);
  });

  test("numeric detection: units, fractions, multipliers and dashes count; words do not", () => {
    const [table] = parseMarkdown("| a | b | c | d |\n|---|---|---|---|\n| 12/12 | 27.0× | 227.1 MB | x |\n| — | 1.0× | 2,472.8 MB | y |\n");
    if (table?.t !== "table") throw new Error("expected a table");
    expect(numericColumns(table)).toEqual([0, 1, 2]);
  });

  test("callouts are ruled notes with their own word", () => {
    const [callout] = renderMarkdown("> [!WARNING]\n> A `java` symlink shadows the JVM.");
    if (callout?.kind !== "el") throw new Error("expected an element");
    expect(callout.attrs.role).toBe("note");
    expect(hasClass(callout, "ui-callout")).toBe(true);
    expect(toHtml(callout)).toContain('<p class="ui-label">Warning</p>');
  });

  test("block quotes, thematic breaks and hard line breaks are drawn with the kit's elements", () => {
    expect(toHtml([...renderMarkdown("Text\n\n---\n")])).toBe("<p>Text</p><hr>");
    expect(toHtml([...renderMarkdown("> just a quote")])).toBe("<blockquote><p>just a quote</p></blockquote>");
    expect(toHtml([...renderMarkdown("one  \ntwo")])).toBe("<p>one<br>two</p>");
    expect(toHtml([...renderMarkdown("one\\\ntwo")])).toBe("<p>one<br>two</p>");
  });

  test("a table head may carry markup (a flag in mono)", () => {
    const html = toHtml([...renderMarkdown("### Flags\n\n| `-json` key | Type |\n|---|---|\n| status | string |\n")]);
    expect(html).toMatch(/<th [^>]*scope="col"[^>]*><code class="ui-inline-code">-json<\/code> key<\/th>/);
  });
});

// ---------------------------------------------------------------------------
// Every article: nothing dropped, nothing raw
// ---------------------------------------------------------------------------

/** Words of the source a reader sees: fence markers, table rules and link targets removed. */
const sourceWords = (lines: ReadonlyArray<string>): Map<string, number> => {
  const counts = new Map<string, number>();
  let inFence = false;
  for (const raw of lines) {
    if (/^ {0,3}(`{3,}|~{3,})/.test(raw)) {
      inFence = !inFence;
      const title = /title=(?:"([^"]*)"|'([^']*)')/.exec(raw);
      if (title !== null) for (const word of (title[1] ?? title[2] ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) counts.set(word, (counts.get(word) ?? 0) + 1);
      continue;
    }
    // Outside code: link targets are not text, and an ordered list's numbers are drawn by the <ol>.
    const line = inFence ? raw : raw.replace(/\]\((?:[^()\s]|\([^()]*\))*\)/g, "]").replace(/^(\s*)\d{1,9}[.)](\s)/, "$1$2");
    for (const word of line.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
};

/** Words per text node (textOf would glue the last word of one cell to the first of the next). */
const renderedWords = (nodes: ReadonlyArray<UiNode>): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const node of nodes) {
    walk(node, (n) => {
      if (n.kind !== "text") return;
      for (const word of n.text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) counts.set(word, (counts.get(word) ?? 0) + 1);
    });
  }
  return counts;
};

describe("splitSentences", () => {
  test("cuts at a full stop and a space, never inside code, a link target or after an abbreviation", () => {
    expect(splitSentences("Run `ttla Spec.tla`. ttla names the line. Exit code 0 means it passed.")).toEqual([
      "Run `ttla Spec.tla`.",
      "ttla names the line.",
      "Exit code 0 means it passed.",
    ]);
    expect(splitSentences("Use `a. b` here. See [the guide](/docs/a.b c). Then stop!")).toEqual(["Use `a. b` here.", "See [the guide](/docs/a.b c).", "Then stop!"]);
    expect(splitSentences("Pick a mode, e.g. simulate. Version 0.12.1 is out.")).toEqual(["Pick a mode, e.g. simulate.", "Version 0.12.1 is out."]);
    expect(splitSentences("  One sentence without a stop  ")).toEqual(["One sentence without a stop"]);
  });
});

/** Every tag renderMarkdown may emit (components included). */
const ALLOWED_TAGS = new Set([
  "h2", "h3", "h4", "p", "ul", "ol", "li", "strong", "em", "del", "a", "code", "span", "div", "pre", "button", "svg", "path", "br", "hr", "wbr", "sup", "blockquote",
  "table", "caption", "thead", "tbody", "tr", "th", "td",
]);

describe("markdown: all 16 articles render with nothing dropped and no raw HTML", () => {
  test("the catalog has 16 articles", () => {
    expect(DOCS_CATALOG).toHaveLength(16);
  });

  for (const doc of DOCS_CATALOG) {
    test(`${doc.path}`, () => {
      const slugs = new SlugRegistry(doc.sections.map((section) => section.id));
      for (const section of doc.sections) {
        const where = `${doc.path} § ${section.heading}`;
        const lines = sourceLines(section.bodyMarkdown);
        const blocks = parseMarkdown(section.bodyMarkdown, { slugs });

        // 1. Every non-blank source line sits inside a block the parser produced.
        const covered = new Set<number>();
        for (const block of blocks) for (let line = block.span[0]; line < block.span[1]; line += 1) covered.add(line);
        const lost = lines.map((text, index) => ({ text, index })).filter(({ text, index }) => text.trim() !== "" && !covered.has(index));
        expect({ where, lost: lost.map(({ index, text }) => `${index + 1}: ${text}`) }).toEqual({ where, lost: [] });

        // 2. Every word of the source reaches the rendered tree (as often as the source has it).
        const nodes = renderBlocks(blocks, { heading: section.heading });
        const have = renderedWords(nodes);
        const missing = [...sourceWords(lines)].filter(([word, n]) => (have.get(word) ?? 0) < n).map(([word, n]) => `${word} x${n} (rendered ${have.get(word) ?? 0})`);
        expect({ where, missing }).toEqual({ where, missing: [] });

        // 3. No raw HTML: only the kit's own elements, and every `<` in the text comes out escaped.
        const html = toHtml([...nodes]);
        const tags = new Set([...html.matchAll(/<([a-zA-Z][a-zA-Z0-9-]*)/g)].map((match) => (match[1] ?? "").toLowerCase()));
        expect({ where, foreign: [...tags].filter((tag) => !ALLOWED_TAGS.has(tag)) }).toEqual({ where, foreign: [] });
        const rawAngles = lines.filter((line) => /<[a-zA-Z/!]/.test(line)).length;
        if (rawAngles > 0) expect(html).toContain("&lt;");
      }
    });
  }
});
