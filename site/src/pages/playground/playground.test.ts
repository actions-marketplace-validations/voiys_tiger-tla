/**
 * The playground's DOM-free parts: the Start here examples, the table of result states, the
 * toolbar, the trace stepper, a Start here result in its own words, and the page the Worker serves
 * (the app's first frame). Run: `bun test src/pages/playground`.
 */
import { describe, expect, test } from "bun:test";

import { SPECS } from "../../figures/specs.gen.ts";
import { textOf, toHtml, walk, type UiElement, type UiNode } from "../../ui/tree.ts";
import { START_EXAMPLES, isStartExampleId, ruleOf, startExampleById, startExampleHref, type StartExampleId } from "./examples.ts";
import { toPresetCatalog } from "./legacy.ts";
import { SAMPLE_STATES, parseErrorOf, resultCopy, resultStateOf, type ResultInput, type ResultState } from "./states.ts";
import {
  PG_ACTIONS,
  STORY_ACTIONS,
  graphSummary,
  graphTree,
  playgroundTree,
  positionText,
  resultTree,
  stepAnnouncement,
  toolbarTree,
  traceLead,
  traceTree,
  type ToolbarInput,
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

/** The text a reader gets: what `aria-hidden` keeps out (the before-check box's other paragraph) is left out. */
const shownText = (node: UiNode): string =>
  node.kind === "text" ? node.text : node.kind === "el" && node.attrs["aria-hidden"] !== "true" ? node.children.map(shownText).join("") : "";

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
  test("every state renders its tag and its paragraph from resultCopy", () => {
    const kinds = new Set(SAMPLE_STATES.map((state) => state.kind));
    expect(kinds.size).toBe(SAMPLE_STATES.length);
    for (const state of SAMPLE_STATES) {
      const copy = resultCopy(state);
      expect(copy.tag).toMatch(/^[A-Z ]+$/);
      const pane = resultTree({ state, stale: false, counts: null, trace: null, gotoLine: null });
      const tags = elements(pane, "span").filter((node) => (node.attrs.class ?? "").includes("ui-tag"));
      expect({ kind: state.kind, tags: tags.map((node) => shownText(node)) }).toEqual({ kind: state.kind, tags: [copy.tag] });
      const paragraph = elements(pane, "p").find((node) => (node.attrs.class ?? "").includes("pg-verdict-text") && node.attrs["aria-hidden"] === undefined);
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
      return `${copy.tag} | ${flat(shownText(resultTree({ state, stale: false, counts: null, trace: null, gotoLine: null }).children[1] as UiNode).replace(copy.tag, ""))}`;
    };
    expect(text({ kind: "notChecked" })).toBe(
      "NOT CHECKED | Press Check to run the spec in the editor, a TLA+ file that lists steps and rules. Edit it or paste your own. The checker runs in this tab.",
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
      "PASSED | No rule was broken. This covers the limits in the Config tab and nothing larger.",
    );
    expect(text({ kind: "violated", rule: "NoOversell", steps: 4, distinct: 12 })).toBe(
      "VIOLATED | NoOversell is broken after 4 steps. The trace below shows those steps, and it is the shortest one.",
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

const TOOLBAR: ToolbarInput = { title: null, caption: null, marks: [], waiting: false, checkOff: false, pickerOpen: false, optionsOpen: false, dialogs: true };
const TOOLBARS: ReadonlyArray<ToolbarInput> = [
  TOOLBAR,
  { ...TOOLBAR, title: "Sold twice", caption: "One item left, two shoppers, and both get charged.", waiting: true },
  { ...TOOLBAR, title: "Sold twice", caption: "One item left, two shoppers, and both get charged.", marks: ["fixed", "edited"] },
  { ...TOOLBAR, title: "Bounded counter overflow", caption: "Opened from a shared link." },
];

describe("one h1 with text in every state", () => {
  test("toolbar + result pane + graph pane: exactly one h1, always 'Playground'", () => {
    for (const toolbar of TOOLBARS) {
      for (const state of SAMPLE_STATES) {
        const page: UiElement = {
          kind: "el",
          tag: "div",
          attrs: {},
          children: [
            toolbarTree(toolbar),
            resultTree({ state, stale: true, counts: null, trace: null, gotoLine: null }),
            graphTree({ state, distinct: null, drawn: false, hasPath: false, minWidth: 0 }),
          ],
        };
        const h1s = elements(page, "h1");
        expect({ state: state.kind, count: h1s.length, text: h1s.map((node) => textOf(node).trim()) }).toEqual({ state: state.kind, count: 1, text: ["Playground"] });
      }
    }
  });

  test("one band: the title and its sentence sit in the toolbar; the fixed version and an edit are said after the title", () => {
    const tree = toolbarTree(TOOLBARS[2] as ToolbarInput);
    const example = elements(tree, "button").find((node) => node.attrs.id === "pg-example-btn");
    expect(flat(textOf(example as UiElement))).toBe("Example: Sold twice · fixed version · edited");
    expect(elements(tree, "p").find((node) => node.attrs.id === "pg-caption")?.children.map((child) => (child.kind === "text" ? child.text : ""))).toEqual([
      "One item left, two shoppers, and both get charged.",
    ]);
    expect(textOf(tree)).not.toContain("Load the fixed version");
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

describe("the page the Worker serves is the app's first frame", () => {
  test("each Start here example: the toolbar, both files in the editor's box, the result pane while the checker loads, the graph pane", () => {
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
      // The same panes the app draws, the editor's box holding both files until CodeMirror is in.
      const classes = elements(tree, "section").map((node) => node.attrs.class);
      expect(classes).toEqual(["pg-pane pg-editor", "pg-pane pg-result", "pg-pane pg-graph"]);
      const host = elements(tree, "div").find((node) => node.attrs.id === "pg-editor-panel");
      expect(host?.attrs["data-tab"]).toBe("tla");
      expect(elements(host as UiElement, "div").map((node) => node.attrs["data-file"]).filter(Boolean)).toEqual(["tla", "cfg"]);
      // Every line of both files is in the page (line numbers are separate, aria-hidden spans).
      for (const line of example.buggy.tla.split("\n").filter((l) => l.trim() !== "")) expect(text).toContain(line);
      for (const line of example.buggy.cfg.split("\n").filter((l) => l.trim() !== "")) expect(text).toContain(line);
      // Controls in their places, off until the app mounts; the loading line, and the line for no JavaScript.
      const check = elements(tree, "button").find((node) => (node.attrs.class ?? "").includes("pg-check"));
      expect(check?.attrs["aria-disabled"]).toBe("true");
      expect(text).toContain("The checker is loading.");
      expect(text).toContain("needs JavaScript");
      expect(text).toContain("Every state the checker finds is drawn here.");
      expect(() => toHtml(tree)).not.toThrow();
    }
  });

  test("before a check the result pane holds the loading line and the not-checked paragraph in one box", () => {
    for (const kind of ["loading", "notChecked"] as const) {
      const tree = resultTree({ state: { kind }, stale: false, counts: null, trace: null, gotoLine: null });
      const paragraphs = elements(tree, "p").filter((node) => (node.attrs.class ?? "").includes("pg-before"));
      expect(paragraphs.map((node) => [(node.attrs.class ?? "").includes("pg-before--ghost"), node.attrs["aria-hidden"] ?? null])).toEqual(
        kind === "loading" ? [[false, null], [true, "true"]] : [[true, "true"], [false, null]],
      );
    }
  });
});

describe("a Start here result says it in the example's words first", () => {
  const violated: ResultState = { kind: "violated", rule: "NoOversell", steps: 3, distinct: 12 };
  const counts = { distinct: 12, generated: 13, depth: 5, time: "1 ms" };

  test("violated: the sentence, the drawing, the replay controls with Try the fix; the rule, counts and table under Details", () => {
    const figure = { status: "shown", id: "oversell", edited: false } as const;
    for (const detailsOpen of [true, false]) {
      const tree = resultTree({ state: violated, stale: false, counts, trace: { ...TRACE, figure }, gotoLine: null, story: { sentence: "Both shoppers paid for one item.", next: "fixed", detailsOpen } });
      const top = tree.children.filter((child): child is UiElement => child.kind === "el").map((child) => child.attrs.class ?? child.tag);
      expect(top).toEqual(["ui-label pg-pane-h", "pg-verdict", "pg-trace", "ui-details pg-details"]);
      const verdict = (tree.children[1] as UiElement).children.filter((child): child is UiElement => child.kind === "el");
      expect(verdict.map((child) => flat(textOf(child)))).toEqual(["VIOLATED", "Both shoppers paid for one item. Step through to see how."]);
      const stepper = elements(tree, "div").find((node) => node.attrs["data-pg-stepper"] !== undefined) as UiElement;
      const fix = elements(stepper, "button").find((node) => textOf(node) === STORY_ACTIONS.fixed);
      expect(fix?.attrs.on?.click).toEqual([PG_ACTIONS.variant, "fixed"]);
      const details = elements(tree, "details")[0] as UiElement;
      expect(details.attrs.open === true).toBe(detailsOpen);
      expect(textOf(details)).toContain("NoOversell");
      expect(elements(details, "table")).toHaveLength(1);
      expect(elements(details, "dl")).toHaveLength(1);
    }
  });

  test("violated without a drawing: the table stays under the replay controls (it is what they drive)", () => {
    const tree = resultTree({ state: violated, stale: false, counts, trace: TRACE, gotoLine: null, story: { sentence: "x.", next: "fixed", detailsOpen: false } });
    const details = elements(tree, "details")[0] as UiElement;
    expect(elements(details, "table")).toHaveLength(0);
    expect(elements(tree, "table")).toHaveLength(1);
  });

  test("passed: the sentence and Back to the bug; the general paragraph and counts under Details", () => {
    const passed: ResultState = { kind: "passed", distinct: 14, generated: 15, depth: 5 };
    const tree = resultTree({ state: passed, stale: false, counts, trace: null, gotoLine: null, story: { sentence: "With two shoppers and one item, only one shopper can pay.", next: "buggy", detailsOpen: false } });
    const verdict = (tree.children[1] as UiElement).children.filter((child): child is UiElement => child.kind === "el");
    expect(verdict.map((child) => flat(textOf(child)))).toEqual(["PASSED", "With two shoppers and one item, only one shopper can pay. The marked lines in the editor are the fix."]);
    const back = elements(tree, "button").find((node) => textOf(node) === STORY_ACTIONS.buggy);
    expect(back?.attrs.on?.click).toEqual([PG_ACTIONS.variant, "buggy"]);
    expect(textOf(elements(tree, "details")[0] as UiElement)).toContain("No rule was broken.");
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
  test("shown: the figures host's card without its own controls, before the stepper; unparsed: one plain line instead", async () => {
    const { FIGURE_UNPARSED } = await import("./tree.ts");
    const shown = traceTree({ ...TRACE, figure: { status: "shown", id: "oversell", edited: false } });
    const host = elements(shown, "div").find((node) => node.attrs["data-mount"] === "figure:oversell");
    expect(host?.attrs.class).toContain("pg-figure");
    expect(host?.attrs.inner?.html).toContain('data-figure="oversell"');
    expect(host?.attrs.inner?.html).toContain('data-controls="none"');
    expect(host?.attrs.inner?.html).not.toContain("fig-controls");
    const order = shown.children.map((child) => (child.kind === "el" ? (child.attrs["data-mount"] ?? child.attrs.class ?? child.tag) : "text"));
    expect(order.indexOf("figure:oversell")).toBeLessThan(order.indexOf("pg-stepper"));
    const unparsed = traceTree({ ...TRACE, figure: { status: "unparsed", id: "oversell" } });
    expect(textOf(unparsed)).toContain(FIGURE_UNPARSED);
    expect(elements(unparsed, "div").some((node) => node.attrs["data-mount"] !== undefined)).toBe(false);
  });
});

describe("the first frame holds the caption's box", () => {
  test("a synced preset's name comes from the Edge's title, never from the router's id title", async () => {
    const { nameFromTitle } = await import("./tree.ts");
    const { SITE_TITLES } = await import("../../contracts.ts");
    expect(nameFromTitle(SITE_TITLES.preset("Two buyers, one last ticket"), "last-ticket")).toBe("Two buyers, one last ticket");
    expect(nameFromTitle(SITE_TITLES.preset("last-ticket"), "last-ticket")).toBeNull();
    expect(nameFromTitle(SITE_TITLES.playground, "last-ticket")).toBeNull();
  });

  test("a reserved sentence renders its box before the text arrives; while the editor loads the controls are off and say why", async () => {
    const { WAIT_REASON, WAIT_REASON_ID } = await import("./tree.ts");
    const pending = toolbarTree({ ...TOOLBAR, title: "Two buyers, one last ticket", reserve: "preset", waiting: true });
    expect(elements(pending, "p").find((node) => node.attrs.id === "pg-caption")?.attrs.class).toContain("pg-caption--reserve-preset");
    const landed = toolbarTree({ ...TOOLBAR, title: "Two buyers, one last ticket", caption: "Both buyers see 1 ticket left.", reserve: "preset" });
    expect(elements(landed, "p").find((node) => node.attrs.id === "pg-caption")?.attrs.class).toContain("pg-caption--reserve-preset");
    const offNames = ["pg-example-btn", "pg-check", "pg-share-btn"];
    const off = (tree: UiElement): ReadonlyArray<UiElement> =>
      elements(tree, "button").filter((node) => offNames.some((name) => node.attrs.id === name || (node.attrs.class ?? "").includes(name)));
    for (const node of off(pending)) {
      expect({ name: textOf(node), disabled: node.attrs["aria-disabled"], why: node.attrs["aria-describedby"], click: node.attrs.on?.click ?? null }).toEqual({
        name: textOf(node),
        disabled: "true",
        why: WAIT_REASON_ID,
        click: null,
      });
    }
    expect(textOf(pending)).toContain(WAIT_REASON);
    for (const node of off(landed)) expect(node.attrs["aria-disabled"]).toBeUndefined();
  });
});
