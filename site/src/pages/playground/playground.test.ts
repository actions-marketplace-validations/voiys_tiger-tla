/**
 * The playground's DOM-free parts: the Start here examples, the table of result states, the
 * heading, the trace stepper and the Worker's static page. Run: `bun test src/pages/playground`.
 */
import { describe, expect, test } from "bun:test";

import { SPECS } from "../../figures/specs.gen.ts";
import { textOf, toHtml, walk, type UiElement, type UiNode } from "../../ui/tree.ts";
import { START_EXAMPLES, isStartExampleId, ruleOf, startExampleById, startExampleHref, type StartExampleId } from "./examples.ts";
import { toPresetCatalog } from "./legacy.ts";
import { SAMPLE_STATES, parseErrorOf, resultCopy, resultStateOf, type ResultInput, type ResultState } from "./states.ts";
import {
  graphSummary,
  graphTree,
  headTree,
  playgroundTree,
  positionText,
  resultTree,
  stepAnnouncement,
  traceLead,
  traceTree,
  type HeadInput,
  type TraceInput,
} from "./tree.ts";

const IDS: ReadonlyArray<StartExampleId> = ["oversell", "lease", "retry", "cache", "crash"];

const elements = (root: UiNode, tag: string): Array<UiElement> => {
  const found: Array<UiElement> = [];
  walk(root, (node) => {
    if (node.kind === "el" && node.tag === tag) found.push(node);
  });
  return found;
};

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
    const href = new URL("../../../../docs/presets.js", import.meta.url).href;
    const catalog = toPresetCatalog((await import(href)) as Record<string, unknown>);
    const synced = new Set([...catalog.presets.map((preset) => preset.id), ...catalog.groups.map((group) => group.id)]);
    for (const id of [...IDS, "start"]) expect({ id, collides: synced.has(id) }).toEqual({ id, collides: false });
  });

  test("each example has a COPY.md description and breaks the rule its config names", () => {
    expect(startExampleById("oversell")?.description).toBe("One item left, two shoppers. Press Check to see how both get charged.");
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
});

describe("result states: one table", () => {
  test("every state renders its tag and its paragraph from resultCopy", () => {
    const kinds = new Set(SAMPLE_STATES.map((state) => state.kind));
    expect(kinds.size).toBe(SAMPLE_STATES.length);
    for (const state of SAMPLE_STATES) {
      const copy = resultCopy(state);
      expect(copy.tag).toMatch(/^[A-Z ]+$/);
      const pane = resultTree({ state, stale: false, counts: null, trace: null, gotoLine: null });
      const tags = elements(pane, "span").filter((node) => (node.attrs.class ?? "").includes("ui-tag"));
      expect({ kind: state.kind, tags: tags.map((node) => textOf(node)) }).toEqual({ kind: state.kind, tags: [copy.tag] });
      const paragraph = elements(pane, "p").find((node) => node.attrs.class === "pg-verdict-text");
      expect(paragraph).toBeDefined();
      if (paragraph === undefined) continue;
      expect(flat(textOf(paragraph))).toBe(flat(textOf({ kind: "el", tag: "p", attrs: {}, children: copy.text.map((child) => (typeof child === "string" ? { kind: "text", text: child } : (child as UiNode))) })));
      expect(pane.attrs["data-result"]).toBe(state.kind);
      const tone = tags[0]?.attrs.class ?? "";
      if (copy.tone === "violated") expect(tone).toContain("ui-tag--violated");
      if (copy.tone === "pass") expect(tone).toContain("ui-tag--pass");
    }
  });

  test("the COPY.md states read exactly as COPY.md writes them", () => {
    const text = (state: ResultState): string => {
      const copy = resultCopy(state);
      return `${copy.tag} | ${flat(textOf(resultTree({ state, stale: false, counts: null, trace: null, gotoLine: null }).children[1] as UiNode).replace(copy.tag, ""))}`;
    };
    expect(text({ kind: "notChecked" })).toBe(
      "NOT CHECKED | Pick an example or paste a spec, a TLA+ file that lists steps and rules, then press Check. The checker runs in this tab. Your spec leaves the tab only if you press Share.",
    );
    expect(text({ kind: "loading" })).toBe("LOADING | The checker is loading. It is downloaded once.");
    expect(text({ kind: "failedLoad", error: "worker error." })).toBe(
      "NOT LOADED | The checker did not load: worker error. Your spec is still in the editor. Reload the page to try again.",
    );
    expect(text({ kind: "checking", module: "Oversell" })).toBe("CHECKING | Checking Oversell.");
    expect(text({ kind: "parseError", line: 4, column: 6, message: "expected definition" })).toBe(
      "PARSE ERROR | The spec did not parse. Line 4, column 6: expected definition. Nothing was checked.",
    );
    expect(text({ kind: "passed", distinct: 14, generated: 15, depth: 5 })).toBe(
      "PASSED | No rule was broken. 14 states checked, 15 generated, 5 levels deep. This covers the limits in the Config tab and nothing larger.",
    );
    expect(text({ kind: "violated", rule: "NoOversell", steps: 4, distinct: 12 })).toBe(
      "VIOLATED | NoOversell is broken after 4 steps. The trace below is the shortest one. 12 states were checked before it was found.",
    );
    expect(resultCopy({ kind: "passed", distinct: 14, generated: 15, depth: 5 }).announce).toBe("Passed. 14 states checked.");
    expect(resultCopy({ kind: "violated", rule: "NoOversell", steps: 4, distinct: 12 }).announce).toBe("NoOversell is broken after 4 steps.");
    // The rule name is set in mono.
    const violated = resultTree({ state: { kind: "violated", rule: "NoOversell", steps: 4, distinct: 12 }, stale: false, counts: null, trace: null, gotoLine: null });
    expect(elements(violated, "code").map((node) => textOf(node))).toContain("NoOversell");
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

const HEADS: ReadonlyArray<HeadInput> = [
  { title: null, description: null, variant: null, edited: false, notes: [] },
  { title: "One item, two buyers", description: "One item left, two shoppers. Press Check to see how both get charged.", variant: "buggy", edited: false, notes: [] },
  { title: "One item, two buyers", description: "This is the fixed version.", variant: "fixed", edited: true, notes: ["A note."] },
  { title: "Bounded counter overflow", description: "Shared.", variant: null, edited: false, notes: [] },
];

describe("one h1 with text in every state", () => {
  test("heading + result pane + graph pane: exactly one h1, always 'Playground'", () => {
    for (const head of HEADS) {
      for (const state of SAMPLE_STATES) {
        const page: UiElement = {
          kind: "el",
          tag: "div",
          attrs: {},
          children: [
            headTree(head),
            resultTree({ state, stale: true, counts: null, trace: null, gotoLine: null }),
            graphTree({ state, distinct: null, drawn: false, hasPath: false, minWidth: 0 }),
          ],
        };
        const h1s = elements(page, "h1");
        expect({ state: state.kind, count: h1s.length, text: h1s.map((node) => textOf(node).trim()) }).toEqual({ state: state.kind, count: 1, text: ["Playground"] });
      }
    }
  });

  test("the Start here example offers its fixed version, and the way back", () => {
    const buggy = headTree(HEADS[1] as HeadInput);
    expect(textOf(buggy)).toContain("Load the fixed version");
    const fixed = headTree(HEADS[2] as HeadInput);
    expect(textOf(fixed)).toContain("Load the version with the bug");
  });
});

const TRACE: TraceInput = {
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

describe("trace stepper and table", () => {
  test("one counter ('Start', then 'Step n of N') and the figures' control names", () => {
    expect(positionText(0, 4)).toBe("Start");
    expect(positionText(2, 4)).toBe("Step 2 of 3");
    const tree = traceTree(TRACE);
    const names = elements(tree, "button").map((node) => node.attrs["aria-label"] ?? textOf(node));
    expect(names).toEqual(["First step", "Previous step", "Replay", "Next step", "Last step"]);
    expect(textOf(traceTree({ ...TRACE, step: 1 }))).toContain("Play");
    expect(textOf(traceTree({ ...TRACE, playing: true }))).toContain("Pause");
    expect(traceLead({ kind: "violated", rule: "NoOversell", steps: 4, distinct: 12 })).toBe("Step through to see how.");
  });

  test("the active row is current, the broken row carries words, a changed value is marked in text", () => {
    const html = toHtml(traceTree(TRACE));
    expect(html).toContain('aria-current="step"');
    expect(html).toContain("Rule broken");
    const rows = elements(traceTree(TRACE), "tr").filter((row) => row.attrs["data-step"] !== undefined);
    expect(rows.map((row) => row.attrs["aria-current"] ?? null)).toEqual([null, null, null, "step"]);
    const changed = elements(rows[2] as UiElement, "td").filter((cell) => cell.attrs["data-changed"] !== undefined);
    expect(changed.map((cell) => flat(textOf(cell)))).toEqual(["0 (changed)", "{alice} (changed)"]);
    expect(elements(rows[1] as UiElement, "td").filter((cell) => cell.attrs["data-changed"] !== undefined)).toEqual([]);
  });

  test("step announcements say the position and the action, and the broken rule at the end", () => {
    expect(stepAnnouncement(TRACE, 0)).toBe("Start.");
    expect(stepAnnouncement(TRACE, 1)).toBe("Step 1 of 3: ReadStock(alice).");
    expect(stepAnnouncement(TRACE, 3)).toBe("Step 3 of 3: Checkout(bob), NoOversell broken.");
  });

  test("the graph's summary and legend", () => {
    const violated: ResultState = { kind: "violated", rule: "NoOversell", steps: 4, distinct: 12 };
    expect(graphSummary({ state: violated, distinct: 12, drawn: true, hasPath: true })).toBe(
      "12 states found. The highlighted path is the shortest one that breaks the rule.",
    );
    const tree = graphTree({ state: violated, distinct: 12, drawn: true, hasPath: true, minWidth: 900 });
    expect(textOf(tree)).toContain("grey: states the checker also visited");
    const region = elements(tree, "div").find((node) => node.attrs.role === "region");
    expect(region?.attrs["aria-label"]).toBe("State graph drawing");
    expect(region?.attrs.tabindex).toBe(0);
  });
});

describe("static page for the Worker", () => {
  test("each Start here example: heading, description, both files, the JavaScript line", () => {
    for (const id of IDS) {
      const example = startExampleById(id);
      if (example === undefined) throw new Error(`no example ${id}`);
      const tree = playgroundTree(example);
      const text = textOf(tree);
      expect(elements(tree, "h1").map((node) => textOf(node))).toEqual(["Playground"]);
      expect(text).toContain(example.title);
      expect(text).toContain(example.description);
      expect(text).toContain(`${example.buggy.module}.tla`);
      expect(text).toContain(`${example.buggy.module}.cfg`);
      const regions = elements(tree, "pre").map((node) => node.attrs["aria-label"]);
      expect(regions).toEqual([`${example.buggy.module}.tla`, `${example.buggy.module}.cfg`]);
      // Every line of both files is in the page (line numbers are separate, aria-hidden spans).
      for (const line of example.buggy.tla.split("\n").filter((l) => l.trim() !== "")) expect(text).toContain(line);
      for (const line of example.buggy.cfg.split("\n").filter((l) => l.trim() !== "")) expect(text).toContain(line);
      expect(text).toContain("needs JavaScript");
      expect(() => toHtml(tree)).not.toThrow();
    }
  });
});

describe("trace columns follow the spec's VARIABLES line", () => {
  test("declared order first, unknown names kept, comments ignored", async () => {
    const { declaredOrder } = await import("./tree.ts");
    expect(declaredOrder(SPECS.oversell.buggy.tla, ["seen", "step", "stock", "charged"])).toEqual(["stock", "step", "seen", "charged"]);
    expect(declaredOrder("---- MODULE M ----\nVARIABLES a, \\* the a\n  b\nInit == a = 1\n====", ["b", "a", "c"])).toEqual(["a", "b", "c"]);
    expect(declaredOrder("---- MODULE M ----\nVARIABLE x\nVARIABLE y\n====", ["y", "x"])).toEqual(["x", "y"]);
  });
});

describe("the broken rule's variables come first", () => {
  test("NoOversell reads charged; CacheNotStale reads cache and db, and through Quiet reader and writer", async () => {
    const { columnOrder, ruleVariables } = await import("./tree.ts");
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

describe("the example's figure in the trace", () => {
  test("shown: a keyed figure host with the card, before the stepper; unparsed: one plain line instead", async () => {
    const { FIGURE_UNPARSED } = await import("./tree.ts");
    const shown = traceTree({ ...TRACE, figure: { status: "shown", id: "oversell", html: '<figure class="iso fig-root" data-figure="oversell"></figure>', edited: false } });
    const host = elements(shown, "div").find((node) => node.attrs["data-mount"] === "figure:oversell");
    expect(host?.attrs.key).toBe("pg-figure-oversell");
    expect(host?.attrs.inner?.html).toContain('data-figure="oversell"');
    const order = shown.children.map((child) => (child.kind === "el" ? (child.attrs["data-mount"] ?? child.attrs.class ?? child.tag) : "text"));
    expect(order.indexOf("figure:oversell")).toBeLessThan(order.indexOf("pg-stepper"));
    const unparsed = traceTree({ ...TRACE, figure: { status: "unparsed", id: "oversell" } });
    expect(textOf(unparsed)).toContain(FIGURE_UNPARSED);
    expect(elements(unparsed, "div").some((node) => node.attrs["data-mount"] !== undefined)).toBe(false);
  });
});

describe("the first frame holds the heading's box", () => {
  test("a synced preset's name comes from the Edge's title, never from the router's id title", async () => {
    const { nameFromTitle } = await import("./tree.ts");
    const { SITE_TITLES } = await import("../../contracts.ts");
    expect(nameFromTitle(SITE_TITLES.preset("Two buyers, one last ticket"), "last-ticket")).toBe("Two buyers, one last ticket");
    expect(nameFromTitle(SITE_TITLES.preset("last-ticket"), "last-ticket")).toBeNull();
    expect(nameFromTitle(SITE_TITLES.playground, "last-ticket")).toBeNull();
  });

  test("a reserved sentence renders its box before the text arrives; waiting makes the variant button inert and say why", async () => {
    const { WAIT_REASON, WAIT_REASON_ID } = await import("./tree.ts");
    const pending = headTree({ title: "Two buyers, one last ticket", description: null, variant: null, edited: false, notes: [], reserve: "preset", waiting: true });
    const desc = elements(pending, "p").find((node) => (node.attrs.class ?? "").includes("pg-desc"));
    expect(desc?.attrs.class).toContain("pg-desc--reserve-preset");
    const landed = headTree({ title: "Two buyers, one last ticket", description: "Both buyers see 1 ticket left.", variant: null, edited: false, notes: [], reserve: "preset" });
    expect(elements(landed, "p").find((node) => (node.attrs.class ?? "").includes("pg-desc"))?.attrs.class).toContain("pg-desc--reserve-preset");
    const start = headTree({ title: "One item, two buyers", description: "One item left.", variant: "buggy", edited: false, notes: [], waiting: true });
    const button = elements(start, "button")[0];
    expect(button?.attrs["aria-disabled"]).toBe("true");
    expect(button?.attrs["aria-describedby"]).toBe(WAIT_REASON_ID);
    expect(elements(start, "p").find((node) => node.attrs.id === WAIT_REASON_ID) !== undefined).toBe(true);
    expect(textOf(start)).toContain(WAIT_REASON);
    const ready = headTree({ title: "One item, two buyers", description: "One item left.", variant: "buggy", edited: false, notes: [] });
    expect(elements(ready, "button")[0]?.attrs["aria-disabled"]).toBeUndefined();
  });
});
