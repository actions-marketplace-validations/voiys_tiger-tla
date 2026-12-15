import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// The Worker's page draws every figure as its full static card: it imports this once (so do the tests).
import "../../figures/static.ts";

import { LEARN_CHAPTER_SLUGS, type DocEntry } from "../../contracts.ts";
import { EXIT_STATUS } from "../../content/agent/facts.ts";
import { DOCS_CATALOG, EXIT_CODES } from "../../content/docs/index.ts";
import { inlineText, parseInline, splitSentences } from "../../ui/markdown.ts";
import { el, textOf, toHtml, walk, type UiElement, type UiNode } from "../../ui/tree.ts";
import { LEARN_CHAPTERS } from "../learn/chapters/index.ts";
import { RUNS } from "../../figures/oracle/session.gen.ts";
import { MANIFEST } from "../../figures/manifest.gen.ts";
import { WORKED_EXAMPLE_LOG } from "../../content/docs/guides/trace-conformance.ts";
import { figuresOf } from "./articleFigures.ts";
import { BUILDER_ID, builderTree, isGroupOpen } from "./builderTree.ts";
import { neighboursOf, orderDocs, pageMarkdown, readingMinutes } from "./catalog.ts";
import {
  BUILDER_OPTIONS,
  CHECK_MODES,
  INITIAL_BUILDER,
  SUBCOMMANDS,
  buildCommand,
  exitCodesFor,
  filterExitCodes,
  shellQuote,
  toggleOption,
  setOptionValue,
  validateDepth,
  validateSimParams,
  validateWorkers,
  type BuilderState,
} from "./cliBuilder.ts";
import { DOCS_COPY } from "./copy.ts";
import { CATEGORY_LABEL, buildDocItems, buildLearnItems, buildPresetItems, highlightRanges, parsePresetModule, searchItems } from "./searchIndex.ts";
import { DOCS_IDS, LEAD_MAX_CHARS, docsArticleTree, docsIndexTree, docsPageMarkdown, isCliReference, leadOf, tocIds, tocOf } from "./tree.ts";

// ---------------------------------------------------------------------------
// CLI builder
// ---------------------------------------------------------------------------

const withOn = (state: BuilderState, ...keys: string[]): BuilderState => keys.reduce(toggleOption, state);

describe("cli builder", () => {
  test("default command", () => {
    expect(buildCommand(INITIAL_BUILDER).text).toBe("ttla -workers auto --diff-trace Spec.tla");
  });

  test("every builder flag is a real flag in src/main.zig usage", async () => {
    const usage = await Bun.file(new URL("../../../../src/main.zig", import.meta.url)).text();
    for (const option of BUILDER_OPTIONS) {
      const flag = option.flag.replace(/=$/, "");
      expect(usage.includes(`"${flag}"`) || usage.includes(` ${flag}`) || usage.includes(`${flag}=`)).toBe(true);
    }
  });

  test("run modes are exclusive and only offer options the mode reads", () => {
    const base = withOn(INITIAL_BUILDER, "deadlock", "por", "json");
    const prove = buildCommand({ ...base, mode: "prove" });
    expect(prove.argv).toContain("--prove");
    expect(prove.argv).not.toContain("--por");
    expect(prove.argv).not.toContain("-deadlock");
    expect(prove.argv).toContain("-json");
    const trace = buildCommand({ ...base, mode: "trace" });
    // trace_options().json_output = opts.json: -json is read in trace mode too
    expect(trace.text).toBe("ttla --trace trace.ndjson -json Spec.tla");
    expect(trace.argv).not.toContain("--prove");
  });

  test("-simulate params come right after the flag and are validated", () => {
    const sim = buildCommand({ ...INITIAL_BUILDER, mode: "simulate", simParams: "num=5,stats=basic" });
    expect(sim.argv.slice(0, 3)).toEqual(["ttla", "-simulate", "num=5,stats=basic"]);
    expect(validateSimParams("num=x")).not.toBeNull();
    expect(validateSimParams("stats=wrong")).not.toBeNull();
    const bad = buildCommand({ ...INITIAL_BUILDER, mode: "simulate", simParams: "bogus" });
    expect(bad.issues.some((issue) => issue.key === "simParams")).toBe(true);
    expect(bad.argv).not.toContain("bogus");
  });

  test("spec path that -simulate would swallow is rejected", () => {
    const state: BuilderState = { ...INITIAL_BUILDER, on: [], mode: "simulate", simParams: "", spec: "a=b.tla" };
    const built = buildCommand(state);
    expect(built.issues.some((issue) => issue.key === "spec")).toBe(true);
    expect(built.argv).toEqual(["ttla", "-simulate"]);
  });

  test("invalid values are reported and left out", () => {
    expect(validateWorkers("0")).not.toBeNull();
    expect(validateWorkers("1025")).not.toBeNull();
    expect(validateWorkers("auto")).toBeNull();
    const built = buildCommand(setOptionValue(INITIAL_BUILDER, "workers", "zero"));
    expect(built.argv).not.toContain("-workers");
    expect(built.issues.map((issue) => issue.key)).toContain("workers");
  });

  test("-fpmem needs -store", () => {
    const without = buildCommand(withOn(INITIAL_BUILDER, "fpmem"));
    expect(without.argv).not.toContain("-fpmem");
    const withStore = buildCommand(withOn(INITIAL_BUILDER, "store", "fpmem"));
    expect(withStore.text).toContain("-store states -fpmem 4096");
  });

  test("pcal -fair / -noFair are exclusive", () => {
    const state = withOn({ ...INITIAL_BUILDER, sub: "pcal" }, "pcalFair", "pcalNoFair");
    const built = buildCommand(state);
    expect(built.argv).toContain("-noFair");
    expect(built.argv).not.toContain("-fair");
  });

  test("conform needs SPEC and TRACE; lsp takes nothing", () => {
    expect(buildCommand({ ...INITIAL_BUILDER, sub: "conform" }).text).toBe("ttla conform Spec.tla trace.ndjson");
    expect(buildCommand({ ...INITIAL_BUILDER, sub: "conform", trace: "" }).issues.map((issue) => issue.key)).toContain("trace");
    expect(buildCommand({ ...INITIAL_BUILDER, sub: "lsp" }).text).toBe("ttla lsp");
  });

  test("-DTLA-Library= is one token; values with spaces are quoted", () => {
    const built = buildCommand(setOptionValue(withOn(INITIAL_BUILDER, "library"), "library", "my mods"));
    expect(built.argv).toContain("'-DTLA-Library=my mods'");
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
  });

  test("--triage-depth and --max-hidden-steps are 0..1024 (main.zig apply_ext_valued)", () => {
    expect(validateDepth("0")).toBeNull();
    expect(validateDepth("1024")).toBeNull();
    expect(validateDepth("1025")).not.toBeNull();
    expect(validateDepth("-1")).not.toBeNull();
    const prove = buildCommand(setOptionValue(withOn({ ...INITIAL_BUILDER, mode: "prove" }, "triageDepth"), "triageDepth", "0"));
    expect(prove.text).toContain("--triage-depth 0");
    const trace = buildCommand(setOptionValue(withOn({ ...INITIAL_BUILDER, mode: "trace" }, "maxHidden"), "maxHidden", "2048"));
    expect(trace.argv).not.toContain("--max-hidden-steps");
    expect(trace.issues.map((issue) => issue.key)).toContain("maxHidden");
  });

  test("--por with --auto-symmetry parses but gets a precedence hint", () => {
    const both = buildCommand(withOn(INITIAL_BUILDER, "por", "autoSymmetry"));
    expect(both.argv).toContain("--por");
    expect(both.argv).toContain("--auto-symmetry");
    expect(both.issues).toEqual([]);
    expect(both.hints.map((hint) => hint.key)).toEqual(["autoSymmetry"]);
    expect(buildCommand(withOn(INITIAL_BUILDER, "por")).hints).toEqual([]);
    expect(buildCommand(withOn({ ...INITIAL_BUILDER, mode: "simulate" }, "por", "autoSymmetry")).hints).toEqual([]);
  });

  test("exit codes per command", () => {
    expect(exitCodesFor(INITIAL_BUILDER)).toEqual([0, 1, 10, 11, 12, 13, 14, 75, 76, 77, 150, 151, 255]);
    expect(exitCodesFor(INITIAL_BUILDER)).toContain(11);
    expect(exitCodesFor(withOn(INITIAL_BUILDER, "deadlock"))).not.toContain(11);
    expect(exitCodesFor({ ...INITIAL_BUILDER, sub: "conform" })).toEqual([0, 1, 10, 12, 13, 20, 21, 22, 255]);
    expect(exitCodesFor({ ...INITIAL_BUILDER, mode: "prove" })).toEqual([0, 1, 12, 255]);
    expect(exitCodesFor({ ...INITIAL_BUILDER, mode: "trace" })).toEqual([0, 1, 12, 20, 21, 150, 151, 255]);
    expect(exitCodesFor(withOn({ ...INITIAL_BUILDER, mode: "trace" }, "requireActions"))).toEqual([0, 1, 12, 20, 21, 23, 150, 151, 255]);
    const codes = [
      { code: 0, name: "ok", meaning: "Success" },
      { code: 11, name: "deadlock", meaning: "Deadlock reached" },
      { code: 12, name: "safety", meaning: "Safety violation" },
      { code: 150, name: "parse", meaning: "parse error" },
    ];
    expect(filterExitCodes(codes, "1").map((entry) => entry.code)).toEqual([11, 12, 150]);
    expect(filterExitCodes(codes, "deadlock").map((entry) => entry.code)).toEqual([11]);
  });
  test("every code a command line can return is a real exit status with a row in the docs table", () => {
    const states: BuilderState[] = [
      ...SUBCOMMANDS.map((entry) => ({ ...INITIAL_BUILDER, sub: entry.id })),
      ...CHECK_MODES.map((entry) => ({ ...INITIAL_BUILDER, mode: entry.id })),
      withOn({ ...INITIAL_BUILDER, mode: "trace" }, "requireActions"),
    ];
    for (const state of states) {
      for (const code of exitCodesFor(state)) {
        expect({ state: `${state.sub}/${state.mode}`, code, status: EXIT_STATUS.some((entry) => entry.code === code) }).toEqual({ state: `${state.sub}/${state.mode}`, code, status: true });
        expect({ state: `${state.sub}/${state.mode}`, code, row: EXIT_CODES.some((entry) => entry.code === code) }).toEqual({ state: `${state.sub}/${state.mode}`, code, row: true });
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Search index + catalog

/** site/public/presets.js, the same file the browser imports at /presets.js (untyped JS: path kept dynamic). */
const PRESETS_FILE: string = new URL("../../../public/presets.js", import.meta.url).href;
const loadPresetsModule = (): Promise<unknown> => import(PRESETS_FILE);
// ---------------------------------------------------------------------------

describe("search index", () => {
  test("counts: docs = catalog, learn = 8, presets = 54", async () => {
    expect(buildDocItems(DOCS_CATALOG)).toHaveLength(DOCS_CATALOG.length);
    expect(buildLearnItems(LEARN_CHAPTERS)).toHaveLength(LEARN_CHAPTER_SLUGS.length);
    expect(LEARN_CHAPTER_SLUGS).toHaveLength(8);
    const presets = buildPresetItems(parsePresetModule(await loadPresetsModule()));
    expect(presets).toHaveLength(54);
    expect(new Set(presets.map((item) => item.href)).size).toBe(54);
    expect(presets[0]?.href).toMatch(/^\/playground\?preset=/);
  });

  test("doc subtitles: plain text to match, the description's code kept as runs to draw in mono", () => {
    for (const item of buildDocItems(DOCS_CATALOG)) {
      const doc = DOCS_CATALOG.find((entry) => `doc:${entry.quadrant}/${entry.slug}` === item.key);
      expect(item.subtitle).toBe(inlineText(parseInline(doc?.description ?? "")));
      expect(item.subtitle).not.toContain("`");
      expect(item.fields.subtitle).toBe(item.subtitle.toLowerCase());
      if (item.subtitleRuns !== undefined) {
        expect(item.subtitleRuns.map((run) => run.text).join("")).toBe(item.subtitle);
        expect(item.subtitleRuns.some((run) => run.code)).toBe(true);
      } else expect(doc?.description).not.toContain("`");
    }
    const cli = buildDocItems(DOCS_CATALOG).find((item) => item.key === "doc:reference/cli");
    expect(cli?.subtitleRuns?.filter((run) => run.code).map((run) => run.text)).toContain("-json");
    expect(CATEGORY_LABEL.presets).toBe("Examples");
  });

  test("parsePresetModule fails loud on bad shapes", () => {
    expect(() => parsePresetModule({})).toThrow(/PRESETS/);
    expect(() => parsePresetModule({ PRESETS: [{ id: 1 }] })).toThrow(/PRESETS\[0\]/);
  });

  test("ranking prefers title prefix, supports fuzzy and AND tokens", async () => {
    const presets = buildPresetItems(parsePresetModule(await loadPresetsModule()));
    const items = [...buildDocItems(DOCS_CATALOG), ...presets];
    const light = searchItems(items, "light", "all");
    expect(light[0]?.item.title.toLowerCase().startsWith("light")).toBe(true);
    expect(searchItems(items, "light switch", "presets")[0]?.item.key).toBe("preset:light-switch");
    expect(searchItems(items, "zzzz-nothing", "all")).toHaveLength(0);
    expect(searchItems(items, "", "presets")).toHaveLength(54);
  });
});

describe("catalog", () => {
  const doc = (quadrant: DocEntry["quadrant"], slug: string, order: number): DocEntry => ({
    quadrant,
    slug,
    path: `/docs/${quadrant}/${slug}`,
    title: slug,
    description: "",
    directAnswer: "",
    keywords: [],
    order,
    sections: [],
    markdown: "word ".repeat(500),
  });

  test("copy-as-Markdown adds title + direct answer to a body-only page, once", () => {
    const doc = { title: "T", directAnswer: "Answer with `code`.", markdown: "## Section\n\nBody." };
    expect(pageMarkdown(doc)).toBe("# T\n\nAnswer with `code`.\n\n## Section\n\nBody.");
    expect(pageMarkdown({ ...doc, markdown: "# T\n\nBody." })).toBe("# T\n\nBody.");
    expect(pageMarkdown({ ...doc, markdown: "---\ntitle: T\n---\n# T" })).toBe("---\ntitle: T\n---\n# T");
    for (const entry of DOCS_CATALOG) expect(pageMarkdown(entry).match(/^# /gm)?.length ?? 0).toBeGreaterThanOrEqual(1);
  });

  test("orders by quadrant then order, neighbours cross quadrants", () => {
    const catalog = [doc("reference", "cli", 1), doc("tutorials", "first", 1), doc("guides", "b", 2), doc("guides", "a", 1)];
    expect(orderDocs(catalog).map((entry) => entry.slug)).toEqual(["first", "a", "b", "cli"]);
    const middle = catalog[2];
    if (middle === undefined) throw new Error("fixture");
    const { prev, next } = neighboursOf(catalog, middle);
    expect(prev?.slug).toBe("a");
    expect(next?.slug).toBe("cli");
    expect(readingMinutes(middle)).toBe(2);
  });
});

describe("search highlighting", () => {
  test("every match of every token is marked, overlaps merged", () => {
    expect(highlightRanges("Trace conformance: check a trace", "trace")).toEqual([[0, 5], [27, 32]]);
    expect(highlightRanges("abcdef", "abc cde")).toEqual([[0, 5]]);
    expect(highlightRanges("nothing", "zzz")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Page trees: the markup the browser and the Worker both render
// ---------------------------------------------------------------------------

const elementsOf = (root: UiNode): UiElement[] => {
  const out: UiElement[] = [];
  walk(root, (node) => (node.kind === "el" ? out.push(node) : undefined));
  return out;
};

const classesOf = (node: UiElement): ReadonlyArray<string> => (node.attrs.class ?? "").split(/\s+/);

const HEADING_LEVEL: Readonly<Record<string, number>> = { h1: 1, h2: 2, h3: 3, h4: 4 };

/** Problems with the heading outline: not exactly one h1, or a level skipped on the way down. */
const outlineProblems = (root: UiNode): ReadonlyArray<string> => {
  const headings = elementsOf(root).filter((node) => HEADING_LEVEL[node.tag] !== undefined);
  const problems: string[] = [];
  const h1s = headings.filter((node) => node.tag === "h1").length;
  if (h1s !== 1) problems.push(`${h1s} h1 elements`);
  let previous = 0;
  for (const node of headings) {
    const level = HEADING_LEVEL[node.tag] ?? 0;
    if (level > previous + 1) problems.push(`<${node.tag}> "${textOf(node)}" follows an h${previous}`);
    previous = level;
  }
  return problems;
};

const duplicateIds = (root: UiNode): ReadonlyArray<string> => {
  const seen = new Map<string, number>();
  for (const node of elementsOf(root)) if (node.attrs.id !== undefined) seen.set(node.attrs.id, (seen.get(node.attrs.id) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([id]) => id);
};

/** What tree.ts does to an element only the app can work: the same element, `data-requires-js`. */
const requiresJsCopy = (node: UiElement, inert: boolean): UiElement => el(node.tag, { ...node.attrs, "data-requires-js": "", ...(inert ? { inert: true } : {}) }, node.children);

const interactiveTree = (doc: (typeof DOCS_CATALOG)[number]): UiElement =>
  docsArticleTree(doc, {
    builder: isCliReference(doc) ? builderTree(INITIAL_BUILDER) : null,
    activeSection: tocIds(tocOf(doc))[0] ?? null,
    copyStatus: "",
    drawerOpen: false,
  });

describe("docs index tree", () => {
  const tree = docsIndexTree();

  test("one h1, the COPY.md words, one catalog row per article in reading order", () => {
    expect(outlineProblems(tree)).toEqual([]);
    const h1 = elementsOf(tree).find((node) => node.tag === "h1");
    expect(h1 === undefined ? "" : textOf(h1)).toBe(DOCS_COPY.index.h1);
    const caption = elementsOf(tree).find((node) => node.tag === "caption");
    expect(caption === undefined ? "" : textOf(caption)).toBe(DOCS_COPY.index.catalogCaption);
    const rows = elementsOf(tree).filter((node) => node.tag === "tr").slice(1);
    expect(rows.map((row) => elementsOf(row).find((node) => node.tag === "a")?.attrs.href)).toEqual(orderDocs(DOCS_CATALOG).map((doc) => doc.path));
    expect(elementsOf(tree).filter((node) => node.tag === "th").every((th) => th.attrs.scope === "col" || th.attrs.scope === "row")).toBe(true);
  });

  test("static HTML: no action wiring, nothing the Worker cannot serve", () => {
    const html = toHtml(tree);
    expect(html).not.toContain("data-action");
    expect(html).toContain('<h1 class="ui-h1" id="docs-index-title">Documentation</h1>');
  });
});

describe("docs article trees (every article, static and interactive)", () => {
  for (const doc of DOCS_CATALOG) {
    describe(doc.path, () => {
      const trees = { static: docsArticleTree(doc), interactive: interactiveTree(doc) };

      test("one h1 and no skipped heading level; unique ids", () => {
        for (const [kind, tree] of Object.entries(trees)) {
          expect({ kind, problems: outlineProblems(tree) }).toEqual({ kind, problems: [] });
          expect({ kind, duplicates: duplicateIds(tree) }).toEqual({ kind, duplicates: [] });
        }
      });

      test("every code block has a labelled scroll region and a named copy button; command rows too", () => {
        const all = elementsOf(trees.interactive);
        const blocks = all.filter((node) => classesOf(node).includes("ui-code"));
        for (const block of blocks) {
          const inner = elementsOf(block);
          const pre = inner.find((node) => node.tag === "pre");
          expect({ region: pre?.attrs.role, label: (pre?.attrs["aria-label"] ?? "").length > 0, tab: pre?.attrs.tabindex }).toEqual({ region: "region", label: true, tab: 0 });
          const copy = inner.find((node) => node.tag === "button" && classesOf(node).includes("ui-copy"));
          expect((copy?.attrs["aria-label"] ?? "").startsWith("Copy ")).toBe(true);
        }
        const regions = all.filter((node) => node.attrs.role === "region").map((node) => node.attrs["aria-label"] ?? "");
        expect(regions.filter((name, index) => regions.indexOf(name) !== index)).toEqual([]);
        for (const row of all.filter((node) => classesOf(node).includes("ui-cmd"))) {
          const copy = elementsOf(row).find((node) => node.tag === "button");
          expect(copy?.attrs["aria-label"]).toBe(`Copy command: ${textOf(elementsOf(row).find((node) => classesOf(node).includes("ui-cmd-text")) ?? [])}`);
        }
      });

      test("every table has a caption and every header cell a scope", () => {
        for (const table of elementsOf(trees.interactive).filter((node) => node.tag === "table")) {
          const caption = table.children.find((child): child is UiElement => child.kind === "el" && child.tag === "caption");
          expect((caption === undefined ? "" : textOf(caption)).trim().length).toBeGreaterThan(0);
          for (const th of elementsOf(table).filter((node) => node.tag === "th")) expect(["col", "row"]).toContain(th.attrs.scope ?? "");
        }
      });

      test("breadcrumbs and the sidebar mark this page with aria-current", () => {
        for (const tree of Object.values(trees)) {
          const crumbs = elementsOf(tree).find((node) => node.tag === "nav" && node.attrs["aria-label"] === DOCS_COPY.nav.breadcrumb);
          const current = crumbs === undefined ? [] : elementsOf(crumbs).filter((node) => node.attrs["aria-current"] === "page");
          expect(current.map((node) => [node.tag, textOf(node)])).toEqual([["span", doc.title]]);
          const sidebar = elementsOf(tree).find((node) => node.attrs.id === DOCS_IDS.sidebar);
          const active = sidebar === undefined ? [] : elementsOf(sidebar).filter((node) => node.attrs["aria-current"] === "page");
          expect(active.map((node) => node.attrs.href)).toEqual([doc.path]);
        }
      });

      test("the lead is one or two sentences of the direct answer, the rest opens the body; page actions; previous and next", () => {
        const all = elementsOf(trees.interactive);
        const leadNode = all.find((node) => classesOf(node).includes("ui-lead"));
        const { lead: leadText, rest } = leadOf(doc);
        const leadSentences = splitSentences(leadText).length;
        expect(leadSentences === 1 || leadSentences === 2).toBe(true);
        if (leadSentences === 2) expect(inlineText(parseInline(leadText)).length).toBeLessThanOrEqual(LEAD_MAX_CHARS);
        expect(leadNode === undefined ? "" : textOf(leadNode)).toBe(inlineText(parseInline(leadText)));
        expect(`${leadText} ${rest}`.trim()).toBe(splitSentences(doc.directAnswer).join(" "));
        const first = bodyOf(trees.interactive)[0];
        if (rest === "") expect(first?.tag).toBe("h2");
        else expect([first?.tag, textOf(first ?? [])]).toEqual(["p", inlineText(parseInline(rest))]);
        const labels = all.filter((node) => classesOf(node).includes("ui-btn")).map((node) => textOf(node));
        expect(labels).toContain(DOCS_COPY.actions.copyPage);
        expect(labels).toContain(DOCS_COPY.actions.viewMarkdown);
        const md = all.find((node) => textOf(node) === DOCS_COPY.actions.viewMarkdown && node.tag === "a");
        expect(md?.attrs.href).toBe(`${doc.path}.md`);
        // The Worker's page is the app's first frame: the copy button is there too, dropped only where scripting is off.
        const copyIn = (tree: UiElement) => elementsOf(tree).filter((node) => node.tag === "button" && textOf(node) === DOCS_COPY.actions.copyPage);
        for (const tree of Object.values(trees)) expect(copyIn(tree).map((node) => node.attrs["data-requires-js"])).toEqual([""]);
        // Served, it is inert until the app mounts (the app's own render drops the attribute).
        expect(copyIn(trees.static).map((node) => node.attrs.inert)).toEqual([true]);
        expect(copyIn(trees.interactive).map((node) => node.attrs.inert)).toEqual([undefined]);
        const { prev, next } = neighboursOf(DOCS_CATALOG, doc);
        const pager = all.filter((node) => node.attrs.rel === "prev" || node.attrs.rel === "next").map((node) => node.attrs.href);
        expect(pager).toEqual([prev, next].flatMap((entry) => (entry === undefined ? [] : [entry.path])));
      });

      test("every 'On this page' entry points at a heading on the page", () => {
        const ids = new Set(elementsOf(trees.interactive).map((node) => node.attrs.id).filter((id): id is string => id !== undefined));
        for (const id of tocIds(tocOf(doc))) expect({ id, onPage: ids.has(id) }).toEqual({ id, onPage: true });
      });

      test("the served page and the app's first frame hold the same elements (outside the figure cards)", () => {
        // Figure cards differ inside (the Worker's has the drawing, the app's reserves its box); figures.test.ts owns that.
        const outline = (tree: UiElement): ReadonlyArray<string> => {
          const out: string[] = [];
          const visit = (node: UiNode): void => {
            if (node.kind !== "el") return;
            if (classesOf(node).includes("docs-figure") || classesOf(node).includes("docs-figure-steps")) {
              out.push(`figure ${node.attrs["data-figure-slot"] ?? "steps"}`);
              return;
            }
            const { "aria-current": _current, ...attrs } = node.attrs;
            const klass = classesOf(node).filter((name) => name !== "ui-muted").join(".");
            out.push(`${node.tag}${attrs.id === undefined ? "" : `#${attrs.id}`}.${klass}${attrs["data-requires-js"] === undefined ? "" : "[js]"}`);
            node.children.forEach(visit);
          };
          visit(tree);
          return out;
        };
        expect(outline(trees.static)).toEqual(outline(trees.interactive));
      });
    });
  }
});

// ---------------------------------------------------------------------------------------------
// Figures in articles
// ---------------------------------------------------------------------------------------------

const docAt = (path: string): (typeof DOCS_CATALOG)[number] => {
  const doc = DOCS_CATALOG.find((entry) => entry.path === path);
  if (doc === undefined) throw new Error(`no article at ${path}`);
  return doc;
};

/** Top-level nodes of the article body, in order, as [tag or class, text] pairs. */
const bodyOf = (tree: UiElement): ReadonlyArray<UiElement> => {
  const body = elementsOf(tree).find((node) => node.attrs.id === DOCS_IDS.body);
  if (body === undefined) throw new Error("no article body");
  return body.children.filter((child): child is UiElement => child.kind === "el");
};

describe("figures in docs articles", () => {
  test("only the trace guide (oracle) and the architecture page (checker) place a figure", () => {
    const placed = DOCS_CATALOG.flatMap((doc) => figuresOf(doc).map((figure) => `${doc.path} ${figure.figure} ${figure.fig}`));
    expect(placed).toEqual(["/docs/guides/trace-conformance oracle Fig 1", "/docs/explanation/architecture checker Fig 1"]);
  });

  test("the worked log is the oracle figure's own log, byte for byte", () => {
    const file = readFileSync(new URL("../../figures/oracle/spec/diverging.ndjson", import.meta.url), "utf8");
    expect(WORKED_EXAMPLE_LOG).toBe(file);
    expect(WORKED_EXAMPLE_LOG.split("\n").length - 1).toBe(RUNS.diverging.log.length);
  });

  test("trace guide: heading, words, the log, the card, its steps and the closing sentence, in order, in its section", () => {
    const doc = docAt("/docs/guides/trace-conformance");
    for (const tree of [docsArticleTree(doc), interactiveTree(doc)]) {
      const body = bodyOf(tree);
      const start = body.findIndex((node) => node.tag === "h2" && textOf(node) === "Read a divergence");
      const next = body.findIndex((node, index) => index > start && node.tag === "h2");
      const section = body.slice(start, next);
      const h3 = section.findIndex((node) => node.tag === "h3" && textOf(node) === "A worked example: one payment, charged twice");
      expect(h3).toBeGreaterThan(0);
      const rest = section.slice(h3 + 1);
      const kinds = rest.map((node) => (node.tag === "p" ? "p" : (node.attrs.class ?? "").split(" ")[0]));
      expect(kinds).toEqual(["p", "ui-code", "p", "docs-figure", "docs-figure-steps", "p"]);
      const diverged = RUNS.diverging.lines.find((line) => line.status === "diverged");
      expect(textOf(rest[5] ?? [])).toBe(`On the command line that is exit code ${diverged?.exitCode}, with line ${diverged?.line} named in the message.`);
      const log = rest[1];
      if (log === undefined) throw new Error("no log block");
      expect(elementsOf(log).find((node) => node.tag === "pre")?.attrs["aria-label"]).toBe("run.ndjson");
      expect(elementsOf(log).some((node) => node.attrs["data-violated"] !== undefined)).toBe(true);
    }
    expect(tocOf(doc).find((entry) => entry.text === "Read a divergence")?.children.map((child) => child.text)).toEqual(["A worked example: one payment, charged twice"]);
  });

  test("architecture: the cabinet follows the paragraph about the search loop, no step list", () => {
    const doc = docAt("/docs/explanation/architecture");
    const body = bodyOf(interactiveTree(doc));
    const loop = body.findIndex((node) => node.tag === "p" && textOf(node).startsWith("The work is one search loop."));
    expect(textOf(body[loop + 1] ?? [])).toStartWith("The drawing shows that search on a small spec");
    expect((body[loop + 2]?.attrs.class ?? "").split(" ")).toContain("docs-figure");
    expect(elementsOf(interactiveTree(doc)).some((node) => (node.attrs.class ?? "").includes("docs-figure-steps"))).toBe(false);
  });

  test("browser tree: a lazy host that reserves the drawing's box; Worker tree: the full card; both hold every word", () => {
    for (const path of ["/docs/guides/trace-conformance", "/docs/explanation/architecture"]) {
      const doc = docAt(path);
      const [placement] = figuresOf(doc);
      if (placement === undefined) throw new Error("no figure");
      const client = toHtml(interactiveTree(doc));
      const edge = toHtml(docsArticleTree(doc));
      expect(client).toContain(`data-mount="figure:${placement.figure}"`);
      expect(client).toContain("data-reserve");
      expect(edge).not.toContain("data-reserve");
      expect(edge).toContain("<svg");
      const card = MANIFEST[placement.figure]?.card;
      for (const html of [client, edge]) {
        expect(html).toContain(`<span class="fig-label">${placement.fig}</span>`);
        expect(html).toContain(card?.title ?? "missing");
      }
      // The browser chunk never carries a drawing: the reserved card has no paths of the art.
      expect(client.length).toBeLessThan(edge.length);
    }
  });

  test("Copy page as Markdown keeps the figure block: its words, the log and the caption in the drawing's place", () => {
    const markdown = docsPageMarkdown(docAt("/docs/guides/trace-conformance"));
    expect(markdown).toContain("### A worked example: one payment, charged twice");
    expect(markdown).toContain('```json title="run.ndjson"');
    expect(markdown).toContain(WORKED_EXAMPLE_LOG.trimEnd());
    expect(markdown).toContain(`Fig 1: ${MANIFEST.oracle?.card.caption}`);
    const architecture = docsPageMarkdown(docAt("/docs/explanation/architecture"));
    expect(architecture.indexOf("The drawing shows that search")).toBeGreaterThan(architecture.indexOf("The work is one search loop."));
    expect(architecture.indexOf("The drawing shows that search")).toBeLessThan(architecture.indexOf("TLC, the Java model checker"));
  });
});

describe("'On this page'", () => {
  test("draws a heading's code in mono, as the heading does (editor guide: `vim.lsp.config`)", () => {
    const tree = docsArticleTree(docAt("/docs/guides/editor-lsp"));
    const toc = elementsOf(tree).find((node) => classesOf(node).includes("docs-toc-inner"));
    const entry = (toc === undefined ? [] : elementsOf(toc)).find((node) => node.tag === "a" && textOf(node) === "Neovim 0.11+ (vim.lsp.config)");
    expect(entry === undefined ? [] : elementsOf(entry).filter((node) => node.tag === "code").map((node) => textOf(node))).toEqual(["vim.lsp.config"]);
  });
});

describe("command builder: one markup at every width, folded by CSS on a phone", () => {
  const groups = (tree: UiElement): ReadonlyArray<{ readonly button: string; readonly open: boolean; readonly expanded: string }> =>
    elementsOf(tree)
      .filter((node) => classesOf(node).includes("docs-builder-group"))
      .map((node) => {
        const button = elementsOf(node).find((child) => classesOf(child).includes("docs-builder-fold"));
        const list = elementsOf(node).find((child) => classesOf(child).includes("docs-opts"));
        expect(button?.attrs["aria-controls"]).toBe(list?.attrs.id ?? "missing");
        return { button: textOf(button ?? []), open: node.attrs["data-open"] !== undefined, expanded: button?.attrs["aria-expanded"] ?? "" };
      });

  test("every group has its fold button; Inputs and groups with a ticked option start open", () => {
    expect(groups(builderTree(INITIAL_BUILDER))).toEqual([
      { button: "Inputs · 2 options", open: true, expanded: "true" },
      { button: "Search · 7 options", open: true, expanded: "true" },
      { button: "Disk and memory · 2 options", open: false, expanded: "false" },
      { button: "Output · 2 options", open: true, expanded: "true" },
    ]);
    const unticked = { ...INITIAL_BUILDER, on: [] };
    expect(groups(builderTree(unticked)).find((group) => group.button.startsWith("Search"))?.open).toBe(false);
    expect(groups(builderTree(unticked, { groupOpen: { Search: true } })).find((group) => group.button.startsWith("Search"))?.open).toBe(true);
    expect(groups(builderTree(INITIAL_BUILDER, { groupOpen: { Inputs: false } })).find((group) => group.button.startsWith("Inputs"))?.open).toBe(false);
    expect(isGroupOpen(INITIAL_BUILDER, "Storage")).toBe(false);
  });

  test("the exit codes fold behind 'All {n} exit codes' (n from the rows), closed until opened", () => {
    const exits = (tree: UiElement) => {
      const box = elementsOf(tree).find((node) => classesOf(node).includes("docs-builder-exits"));
      const button = box === undefined ? undefined : elementsOf(box).find((node) => node.tag === "button");
      const rows = box === undefined ? [] : elementsOf(box).filter((node) => node.tag === "tr" && node.children.some((cell) => cell.kind === "el" && cell.tag === "th" && cell.attrs.scope === "row"));
      return { text: textOf(button ?? []), expanded: button?.attrs["aria-expanded"], open: box?.attrs["data-open"] !== undefined, rows: rows.length };
    };
    const closed = exits(builderTree(INITIAL_BUILDER));
    expect(closed.rows).toBeGreaterThan(1);
    expect(closed).toEqual({ text: `All ${closed.rows} exit codes`, expanded: "false", open: false, rows: closed.rows });
    expect(exits(builderTree(INITIAL_BUILDER, { exitCodesOpen: true }))).toEqual({ ...closed, expanded: "true", open: true });
  });

  test("the Worker serves the builder in its first state, marked as needing scripting, with its 'On this page' entry", () => {
    const doc = docAt("/docs/reference/cli");
    const served = docsArticleTree(doc);
    const body = bodyOf(served);
    const at = body.findIndex((node) => node.attrs.id === BUILDER_ID);
    expect(at).toBeGreaterThan(0);
    expect(body.slice(at, at + 3).map((node) => [node.tag, node.attrs["data-requires-js"]])).toEqual([
      ["h2", ""],
      ["p", ""],
      ["div", ""],
    ]);
    expect(toHtml(body[at + 2] ?? [])).toBe(toHtml(requiresJsCopy(builderTree(INITIAL_BUILDER), true)));
    expect(body[at + 2]?.attrs.inert).toBe(true);
    expect(bodyOf(interactiveTree(doc)).find((node) => classesOf(node).includes("docs-builder"))?.attrs.inert).toBeUndefined();
    const entries = elementsOf(served).filter((node) => node.tag === "a" && node.attrs.href === `#${BUILDER_ID}`);
    expect(entries.length).toBe(2); // the column and the disclosure below 1280
    for (const entry of entries) {
      const li = elementsOf(served).find((node) => node.tag === "li" && node.children.includes(entry));
      expect(li?.attrs["data-requires-js"]).toBe("");
    }
  });
});

describe("table heads", () => {
  test("no article the docs owner edits has an empty header cell (axe: empty-table-header)", () => {
    for (const path of ["/docs/guides/trace-conformance", "/docs/explanation/architecture"]) {
      const empty = elementsOf(interactiveTree(docAt(path))).filter((node) => node.tag === "th" && textOf(node).trim() === "");
      expect({ path, empty: empty.length }).toEqual({ path, empty: 0 });
    }
  });
});
