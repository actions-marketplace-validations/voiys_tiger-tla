/**
 * The playground's pure parts: the Start here examples, the result states' words, the trace's words,
 * the trace columns, the graph's node names, the title a synced preset's name is read from, and the
 * `/playground.md` mirror (byte-equal to the mirror as captured in playground.golden.md).
 * The component itself is tested in PlaygroundPage.story.test.ts (update) and PlaygroundPage.scene.test.ts (view).
 */
import { describe, expect, test } from "bun:test";
import { Layer } from "effect";

import { ChosenTheme } from "../../data/ChosenTheme.ts";
import { PresetSource } from "../../data/PresetSource.ts";
import { ShareSource } from "../../data/ShareSource.ts";
import { SiteOrigin } from "../../data/SiteOrigin.ts";

import { SPECS } from "../../figures/specs.gen.ts";
import { parsePresetCatalog } from "../../content/agent/presets.ts";
import { playgroundMarkdown } from "../../content/agent/pages.ts";
import { SITE_TITLES } from "../../contracts.ts";
import { AppRoute } from "../../routes.ts";
import { PLAYGROUND_SUMMARY, SHARE_SUMMARY } from "./copy.ts";
import { playgroundHead } from "./head.ts";
import { START_EXAMPLES, isStartExampleId, ruleOf, startExampleById, startExampleHref, type StartExampleId } from "./examples.ts";
import { nameFromTitle, playgroundRenderPath } from "./model.ts";
import { encodeHashSpec } from "./source.ts";
import { NO_SHARES_OR_PRESETS, renderAppHtml } from "../../server/render.ts";
import { SAMPLE_STATES, parseErrorOf, plainOf, resultCopy, resultStateOf, type ResultInput, type ResultState } from "./states.ts";
import { graphSummary, stepAnnouncement } from "./trace.ts";
import { WasmClient } from "../../wasm/WasmClient.ts";

const IDS: ReadonlyArray<StartExampleId> = ["oversell", "lease", "retry", "cache", "crash"];

/** Collapses whitespace so text from nested nodes compares as one sentence. */
const flat = (text: string): string => text.replace(/\s+/g, " ").trim();

describe("Start here examples", () => {
  test("the five home-page examples resolve by id and their text equals SPECS", () => {
    expect(START_EXAMPLES.map((example) => example.id).sort()).toEqual([...IDS].sort());
    for (const id of IDS) {
      const example = startExampleById(id);
      expect(example).toBeDefined();
      if (example === undefined) continue;
      expect(isStartExampleId(id)).toBe(true);
      expect(example.buggy).toEqual(SPECS[id].buggy);
      expect(example.fixed).toEqual(SPECS[id].fixed);
      expect(startExampleHref(id)).toBe(`/playground?preset=${id}`);
    }
    expect(startExampleById("last-ticket")).toBeUndefined();
  });

  test("the ids do not collide with the synced presets (the home page links to these URLs)", async () => {
    const catalog = parsePresetCatalog(await Bun.file(new URL("../../../../docs/presets.js", import.meta.url)).text());
    const synced = new Set([...catalog.presets.map((preset) => preset.id), ...catalog.groups.map((group) => group.id)]);
    for (const id of [...IDS, "start"]) expect({ id, collides: synced.has(id) }).toEqual({ id, collides: false });
  });

  test("each example has its description and breaks the rule its config names", () => {
    expect(startExampleById("oversell")?.description).toBe("One item left, two shoppers, and both get charged.");
    expect(startExampleById("retry")?.description).toBe("The app didn't get a reply, so it tried again. The payment went through twice.");
    expect(startExampleById("cache")?.description).toBe("The price is now $20. The shop still shows $10, because a slow request put the old price back.");
    expect(startExampleById("crash")?.description).toBe(
      "The app takes 10 from Alice's balance and crashes before adding it to Bob's. When it restarts, the money is missing.",
    );
    expect(startExampleById("lease")?.description).toBe(
      "Two servers take turns saving. One freezes, its turn runs out, and its old save lands on top of a newer one.",
    );
    const rules = Object.fromEntries(IDS.map((id) => [id, ruleOf(SPECS[id].buggy.cfg)]));
    expect(rules).toEqual({ oversell: "NoOversell", lease: "NoStaleWrite", retry: "ChargedAtMostOnce", cache: "CacheNotStale", crash: "MoneyConserved" });
  });

  test("each example tells its result in its own words: no rule name, no digits; its fix marks name definitions of the fixed spec", () => {
    expect(startExampleById("oversell")?.violatedSentence).toBe("Both shoppers paid for one item.");
    expect(startExampleById("oversell")?.passedSentence).toBe("With two shoppers and one item, only one shopper can pay.");
    for (const example of START_EXAMPLES) {
      const rule = ruleOf(example.buggy.cfg) ?? "";
      for (const sentence of [example.violatedSentence, example.passedSentence]) {
        expect({ id: example.id, sentence, rule: sentence.includes(rule), digits: /\d/.test(sentence), stop: sentence.endsWith(".") }).toEqual({
          id: example.id,
          sentence,
          rule: false,
          digits: false,
          stop: true,
        });
      }
      for (const name of example.fixMarks) {
        expect({ id: example.id, name, defined: new RegExp(`^${name}(?:\\([^)]*\\))?\\s*==`, "m").test(example.fixed.tla) }).toEqual({ id: example.id, name, defined: true });
      }
    }
  });
});

describe("result states: one table", () => {
  test("every state has its own kind, an upper-case tag and a paragraph", () => {
    const kinds = new Set(SAMPLE_STATES.map((state) => state.kind));
    expect(kinds.size).toBe(SAMPLE_STATES.length);
    for (const state of SAMPLE_STATES) {
      const copy = resultCopy(state);
      expect({ kind: state.kind, tag: /^[A-Z ]+$/.test(copy.tag), text: plainOf(copy.text).length > 0 }).toEqual({ kind: state.kind, tag: true, text: true });
    }
  });

  test('the result states read as design/COPY.md "Playground" sets them', () => {
    const text = (state: ResultState): string => {
      const copy = resultCopy(state);
      return `${copy.tag} | ${flat(plainOf(copy.text))}`;
    };
    expect(text({ kind: "notChecked" })).toBe(
      "NOT CHECKED | Press Check to run the spec in the editor, a TLA+ file that lists steps and rules. Edit it or paste your own. The checker runs in this tab.",
    );
    expect(resultCopy({ kind: "passed", distinct: 14, generated: 15, depth: 5 }).announce).toBe("Passed. 14 states checked.");
    expect(resultCopy({ kind: "violated", rule: "NoOversell", steps: 4, distinct: 12 }).announce).toBe("NoOversell is broken after 4 steps.");
    // The rule name is set in mono.
    expect(resultCopy({ kind: "violated", rule: "NoOversell", steps: 4, distinct: 12 }).text).toContainEqual({ code: "NoOversell" });
  });

  test("resultStateOf: a failed load is a real state, loading until the checker is ready, then not checked", () => {
    const base: ResultInput = { wasm: "loading", wasmError: "", assets: "loading", assetsError: "", checkPhase: "idle", checkFailure: "", checkModule: "", result: null };
    expect(resultStateOf(base).kind).toBe("loading");
    expect(resultStateOf({ ...base, assets: "ready" }).kind).toBe("loading");
    expect(resultStateOf({ ...base, assets: "ready", wasm: "ready" }).kind).toBe("notChecked");
    expect(resultStateOf({ ...base, wasm: "failed", wasmError: "boot failed" })).toEqual({ kind: "failedLoad", error: "boot failed" });
    expect(resultStateOf({ ...base, assets: "failed", assetsError: "no editor" }).kind).toBe("failedEditor");
    expect(resultStateOf({ ...base, assets: "ready", checkPhase: "checking", checkModule: "Oversell" }).kind).toBe("loading");
    expect(resultStateOf({ ...base, assets: "ready", wasm: "ready", checkPhase: "checking", checkModule: "Oversell" })).toEqual({ kind: "checking", module: "Oversell" });
    const summary = {
      status: "invariant",
      distinct: 12,
      generated: 13,
      depth: 5,
      violatedName: "NoOversell",
      message: null,
      errorLine: null,
      errorCol: null,
      traceStates: 5,
      symbolicProved: false,
      symbolicK: null,
    };
    expect(resultStateOf({ ...base, assets: "ready", wasm: "ready", checkPhase: "done", result: summary })).toEqual({
      kind: "violated",
      rule: "NoOversell",
      steps: 4,
      distinct: 12,
    });
  });

  test("the checker's parse message becomes line, column and plain words", () => {
    expect(parseErrorOf("Could not parse the TLA+ module: ExpectedDefinition at line 4, column 6.", null, null)).toEqual({
      line: 4,
      column: 6,
      message: "expected definition",
    });
    expect(parseErrorOf("Something else happened.", 2, 3)).toEqual({ line: 2, column: 3, message: "Something else happened" });
  });
});

const TRACE = {
  trace: {
    vars: ["stock", "charged"],
    rows: [
      { action: null, values: { stock: "1", charged: "{}" } },
      { action: "ReadStock(alice)", values: { stock: "1", charged: "{}" } },
      { action: "Checkout(alice)", values: { stock: "0", charged: "{alice}" } },
      { action: "Checkout(bob)", values: { stock: "0", charged: "{alice, bob}" } },
    ],
    loopTo: null,
  },
  step: 3,
  playing: false,
  lead: "Step through to see how.",
  brokenAt: { rule: "NoOversell", said: "NoOversell broken" },
};

describe("trace words", () => {
  test("step announcements say the position and the action, and the broken rule at the end", () => {
    expect(stepAnnouncement(TRACE, 0)).toBe("Start.");
    expect(stepAnnouncement(TRACE, 1)).toBe("Step 1 of 3: ReadStock(alice).");
    expect(stepAnnouncement(TRACE, 3)).toBe("Step 3 of 3: Checkout(bob), NoOversell broken.");
  });

  test("the graph's summary", () => {
    const violated: ResultState = { kind: "violated", rule: "NoOversell", steps: 4, distinct: 12 };
    expect(graphSummary({ state: violated, distinct: 12, drawn: true, hasPath: true })).toBe(
      "12 states found. The highlighted path is the shortest one that breaks the rule.",
    );
  });
});

describe("trace columns follow the spec's VARIABLES line", () => {
  test("declared order first, unknown names kept, comments ignored", async () => {
    const { declaredOrder } = await import("./trace.ts");
    expect(declaredOrder(SPECS.oversell.buggy.tla, ["seen", "step", "stock", "charged"])).toEqual(["stock", "step", "seen", "charged"]);
    expect(declaredOrder("---- MODULE M ----\nVARIABLES a, \\* the a\n  b\nInit == a = 1\n====", ["b", "a", "c"])).toEqual(["a", "b", "c"]);
    expect(declaredOrder("---- MODULE M ----\nVARIABLE x\nVARIABLE y\n====", ["y", "x"])).toEqual(["x", "y"]);
  });
});

describe("the broken rule's variables come first", () => {
  test("NoOversell reads charged; CacheNotStale reads cache and db, and through Quiet reader and writer", async () => {
    const { columnOrder, ruleVariables } = await import("./trace.ts");
    expect(columnOrder(SPECS.oversell.buggy.tla, ["seen", "step", "stock", "charged"], "NoOversell")).toEqual(["charged", "stock", "step", "seen"]);
    expect([...ruleVariables(SPECS.cache.buggy.tla, "CacheNotStale", ["readVal", "cache", "db", "writer", "reader"])].sort()).toEqual(["cache", "db", "reader", "writer"]);
    expect(columnOrder(SPECS.lease.buggy.tla, ["holder", "expires", "token", "pc", "storage", "mine", "clock"], "NoStaleWrite")[0]).toBe("storage");
  });
});

describe("graph node names use the page's counter", () => {
  test("'Step 5 of 5' (states) becomes 'Step 4 of 4' (steps); the start is 'Start'", async () => {
    const { pathNodeLabel } = await import("./studio.ts");
    expect(pathNodeLabel("Step 1 of 5")).toBe("Start");
    expect(pathNodeLabel("Step 5 of 5")).toBe("Step 4 of 4");
    expect(pathNodeLabel("Steps 2,5 of 5")).toBe("Step 1 and step 4 of 4");
    expect(pathNodeLabel("Initial state")).toBeNull();
    expect(pathNodeLabel("State at depth 3: x = 1")).toBeNull();
  });
});

describe("a synced preset's name", () => {
  test("comes from the Edge's title, never from the router's id title", () => {
    expect(nameFromTitle(SITE_TITLES.preset("Two buyers, one last ticket"), "last-ticket")).toBe("Two buyers, one last ticket");
    expect(nameFromTitle(SITE_TITLES.preset("last-ticket"), "last-ticket")).toBeNull();
    expect(nameFromTitle(SITE_TITLES.playground, "last-ticket")).toBeNull();
  });
});

describe("the /playground.md mirror", () => {
  test("byte for byte the mirror as captured in playground.golden.md (origin https://tiger-tla.dev, public/presets.js)", async () => {
    const catalog = parsePresetCatalog(await Bun.file(new URL("../../../public/presets.js", import.meta.url)).text());
    const golden = await Bun.file(new URL("./playground.golden.md", import.meta.url)).text();
    expect(playgroundMarkdown("https://tiger-tla.dev", catalog)).toBe(golden);
  });
});

describe("a spec link on the server", () => {
  test("the Worker renders /playground at its canonical path plus the spec the request carried", () => {
    expect(playgroundRenderPath("/playground", "?spec=abc_-")).toBe("/playground?spec=abc_-");
    expect(playgroundRenderPath("/playground?preset=lease", "?preset=lease&spec=abc")).toBe("/playground?preset=lease&spec=abc");
    expect(playgroundRenderPath("/playground", "?preset=nope")).toBe("/playground?preset=nope");
    expect(playgroundRenderPath("/playground", "?preset=%3Cscript%3E")).toBe("/playground");
    expect(playgroundRenderPath("/docs", "?spec=abc")).toBe("/docs");
  });

  test("and serves the spec it carries, its files in the editor's box", async () => {
    const spec = encodeHashSpec({ tla: "---- MODULE Linked ----\nVARIABLE x\n====\n", cfg: "INIT Init\n", flags: { deadlock: false, symbolic: false, symmetry: false } });
    const html = await renderAppHtml(playgroundRenderPath("/playground", `?spec=${spec}`), NO_SHARES_OR_PRESETS);
    expect(html).toContain("Linked.tla");
    expect(html).not.toContain("Oversell.tla");
  });
});

describe("the playground's head (QA: /playground carried the Sold twice blurb; one card for 54 presets; two share title patterns)", () => {
  const ORIGIN = "https://tiger-tla.test";
  const loaded = { share: { _tag: "Idle" }, preset: { _tag: "Idle" } } as const;

  test("/playground says what the playground is, with its own card", () => {
    const head = playgroundHead(AppRoute.Playground({ search: {} }), ORIGIN, loaded);
    expect(head).toMatchObject({ title: SITE_TITLES.playground, canonicalPath: "/playground", ogImagePath: "/og/page/playground.png" });
    expect(head.description).toBe(PLAYGROUND_SUMMARY);
  });

  test("a preset page is that example: its title, its blurb, its own card and canonical", () => {
    const head = playgroundHead(AppRoute.Playground({ search: { preset: "lease" } }), ORIGIN, loaded);
    const lease = startExampleById("lease");
    expect(head).toMatchObject({ title: SITE_TITLES.preset(lease?.title ?? ""), canonicalPath: "/playground?preset=lease", ogImagePath: "/og/preset/lease.png" });
    expect(head.description).toBe(lease?.description ?? "no lease example");
  });

  test("the default example's preset page is /playground under its canonical", () => {
    expect(playgroundHead(AppRoute.Playground({ search: { preset: "oversell" } }), ORIGIN, loaded).canonicalPath).toBe("/playground");
  });

  test("a share: one title pattern with the presets, one sentence with its card", () => {
    const head = playgroundHead(AppRoute.SharedPlayground({ params: { id: "abcdefghij" } }), ORIGIN, {
      share: { _tag: "Ready", value: { title: "Counter", tla: "", cfg: "", flags: { deadlock: true, symbolic: false, symmetry: false }, createdAt: "2026-12-15T00:00:00.000Z" } },
      preset: { _tag: "Idle" },
    } as never);
    expect(head.title).toBe("Counter · Playground · tiger-tla");
    expect(head.title).toBe(SITE_TITLES.preset("Counter"));
    expect(head.description).toBe(SHARE_SUMMARY);
  });
});

describe("a share that does not exist (QA: /p/doesnotexist loaded the playground and the checker for a 404)", () => {
  test("is the site's 404 page: no editor, no checker, no playground", async () => {
    const html = await renderAppHtml("/p/abcdefghij", NO_SHARES_OR_PRESETS);
    expect(html).toContain("There is no page at");
    expect(html).toContain("abcdefghij");
    expect(html).not.toContain("tiger-editor");
    expect(html).not.toContain('class="pg"');
  });
});

describe("what the tester found, served", () => {
  test("?preset=<an id nobody knows> serves the first example with the note that says so", async () => {
    const html = await renderAppHtml(playgroundRenderPath("/playground", "?preset=nope"), NO_SHARES_OR_PRESETS);
    expect(html).toContain("nope");
    expect(html).toContain("which does not exist");
    expect(html).toContain("Oversell.tla");
  });

  test("a symbolic run's graph pane says what is true: it lists no states", () => {
    const violated: ResultState = { kind: "violated", rule: "NoOverflow", steps: 3, distinct: 0 };
    expect(graphSummary({ state: violated, distinct: null, drawn: false, hasPath: false, symbolic: true })).toBe("Nothing to draw: a symbolic run checks with a solver and lists no states.");
    expect(graphSummary({ state: { kind: "proved", k: 2 }, distinct: null, drawn: false, hasPath: false, symbolic: true })).toContain("symbolic run");
    expect(graphSummary({ state: { kind: "parseError", line: 1, column: 1, message: "x" }, distinct: null, drawn: false, hasPath: false, symbolic: true })).toBe("Nothing to draw: the spec was not checked.");
  });
});

describe("every example, served (QA: without scripting the 54 examples were not in the page)", () => {
  test("the served page links every example, grouped as the picker groups them", async () => {
    const catalog = parsePresetCatalog(await Bun.file(new URL("../../../public/presets.js", import.meta.url)).text());
    const data = Layer.mergeAll(ShareSource.memory([]), PresetSource.memory(catalog), SiteOrigin.at("https://tiger-tla.test"), ChosenTheme.at(null), WasmClient.layer);
    const html = await renderAppHtml("/playground", data);
    for (const id of [...START_EXAMPLES.map((example) => example.id), ...catalog.presets.map((preset) => preset.id)]) {
      expect({ id, linked: html.includes(`href="/playground?preset=${id}"`) }).toEqual({ id, linked: true });
    }
    expect(html).toContain('class="pg-all-examples"');
  });
});
