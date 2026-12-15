/**
 * The Effect UI figure host's DOM-free half and its runtime half: the args and the host's attributes
 * (hostArgs.ts), the first frame (frame.ts, fill.ts), and what the mount runs (attach.ts) in the fake DOM.
 * The view and the mount themselves are tested in src/components/ui/FigureHost.test.ts.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { LOAD_WORDS } from "../ui/failure.ts";
import { attachFigure, type FigureEvent } from "./attach.ts";
import { fillFigure } from "./fill.ts";
import { figureFrameHtml } from "./frame.ts";
import { checkFigureArgs, figureArgsOfAttrs, figureHostAttrs, type FigureHostArgs, type FigureTrace, type ServedFigureArgs } from "./hostArgs.ts";
import { TRACES as LEASE } from "./lease/trace.gen.ts";
import { TRACES as OVERSELL } from "./oversell/trace.gen.ts";
import { FIGURE_IDS, isFigureReady, manifestOf, providedParts } from "./parts.ts";
import { FIGURES } from "./registry.ts";
import { readoutText } from "./runtime/chrome.ts";
import { FakeWorld, parseHtml, type FakeElement } from "./runtime/__fixtures__/fake-dom.ts";
import { TRACES as TICKET } from "./ticket/trace.gen.ts";

const READY_IDS = FIGURE_IDS.filter((id) => isFigureReady(id));
const attrsOf = (args: ServedFigureArgs): Record<string, string> =>
  Object.fromEntries(Object.entries(figureHostAttrs(args)).filter((entry): entry is [string, string] => entry[1] !== undefined));
/** The stage (and its SVG) cut out: what must be equal between a posed and a reserved frame. */
const withoutStage = (html: string): string => html.replace(/<div class="fig-stage"[^>]*>[\s\S]*?<\/svg><\/div>/, "<STAGE>");
const live = (trace: FigureTrace, figure: string): FigureTrace => ({ ...trace, id: `${figure}.buggy-live` });

const HOME: ReadonlyArray<ServedFigureArgs> = [
  { id: "oversell", fig: "Fig 1", load: "eager" },
  { id: "lease", fig: "Fig 2", load: "near", caption: "ttla found these 7 steps. No shorter order breaks the rule." },
  { id: "checker", fig: "Fig 3", load: "near" },
  { id: "oracle", fig: "Fig 4", load: "near" },
];

describe("hostArgs: the host's attributes", () => {
  test("every page's args come back from the attributes the view writes", () => {
    const samples: ReadonlyArray<ServedFigureArgs> = [
      ...HOME,
      { id: "oracle", fig: "Fig 1", load: "near", step: 3, variant: "fixed" },
      { id: "oversell", load: "none", controls: false, step: 2 },
      { id: "ticket", load: "eager", plate: false, stageLabel: "The ticket machine, step by step", step: 0 },
    ];
    for (const args of samples) expect(figureArgsOfAttrs({ class: "fig-host", ...attrsOf(args) })).toEqual(args);
    expect(attrsOf({ id: "oversell", load: "none", controls: false })["data-first-frame"]).toBe("view");
    expect(attrsOf({ id: "oversell", load: "near" })["data-first-frame"]).toBeUndefined();
  });

  test("args no host can draw throw, with the reason", () => {
    const bad: ReadonlyArray<[Record<string, string>, RegExp]> = [
      [{ "data-figure": "nope", "data-load": "eager" }, /not a figure/],
      [{ "data-figure": "lease", "data-load": "soon" }, /eager, near or none/],
      [{ "data-figure": "lease", "data-load": "eager", "data-colour": "red" }, /does not know/],
      [{ "data-figure": "lease", "data-load": "none" }, /data-first-frame/],
      [{ "data-figure": "lease", "data-load": "near", "data-first-frame": "view" }, /data-first-frame/],
      [{ "data-figure": "lease", "data-load": "eager", "data-step": "8" }, /out of range for 8 steps/],
      [{ "data-figure": "lease", "data-load": "eager", "data-step": "-1" }, /data-step/],
      [{ "data-figure": "ticket", "data-load": "eager", "data-variant": "fixed" }, /no fixed variant/],
      [{ "data-figure": "ticket", "data-load": "eager", "data-plate": "none" }, /stageLabel/],
      [{ "data-figure": "ticket", "data-load": "eager", "data-plate": "none", "data-stage-label": "x", "data-fig": "Fig 1" }, /no label, caption or controls/],
      [{ "data-figure": "lease", "data-load": "eager", "data-controls": "false" }, /only "none"/],
    ];
    for (const [attrs, reason] of bad) expect(() => figureArgsOfAttrs(attrs)).toThrow(reason);
    // A live run needs a host that does not draw the figure's own switch.
    expect(() => checkFigureArgs({ id: "oversell", load: "near" }, true)).toThrow(/controls: false or plate: false/);
    expect(() => checkFigureArgs({ id: "oversell", load: "near", controls: false, variant: "fixed" }, false)).toThrow(/one model/);
    // A live run's step is checked against the run, not the figure's own.
    expect(() => checkFigureArgs({ id: "oversell", load: "none", controls: false, step: 40 }, true)).not.toThrow();
  });
});

describe("the first frame (fill.ts, frame.ts)", () => {
  test("eager is posed, near reserves the drawing's box with every word: the same frame outside the stage", () => {
    for (const id of READY_IDS) {
      for (const variant of ["default", "fixed"] as const) {
        if (variant === "fixed" && manifestOf(id).steps.fixed === undefined) continue;
        const posed = fillFigure(attrsOf({ id, fig: "Fig 2", load: "eager", variant }));
        const reserved = fillFigure(attrsOf({ id, fig: "Fig 2", load: "near", variant }));
        expect(posed).toContain('<g data-part="');
        expect(posed).not.toContain("data-reserve");
        expect(reserved).toContain("data-reserve");
        expect(withoutStage(reserved)).toBe(withoutStage(posed));
      }
    }
    expect(() => fillFigure({ "data-figure": "oversell", "data-load": "none", "data-first-frame": "view" })).toThrow(/empty on purpose/);
  });

  test("posed at the step it is given (default the last): words, readout and the ends of the controls", () => {
    const steps = manifestOf("lease").steps.default;
    const first = fillFigure(attrsOf({ id: "lease", load: "eager", step: 0 }));
    expect(first).toContain(`data-readout>${readoutText(steps[0]!.readout)}<`);
    expect(first).toContain(`data-say>${steps[0]!.spoken.replace(/'/g, "'")}<`);
    expect(first).toMatch(/data-control="first" aria-label="[^"]+" aria-disabled="true"/);
    const last = fillFigure(attrsOf({ id: "lease", load: "eager" }));
    expect(last).toContain(`data-readout>${readoutText(steps.at(-1)!.readout)}<`);
    expect(last).toMatch(/data-control="last" aria-label="[^"]+" aria-disabled="true"/);
  });

  test("controls: false draws no hint, controls, switch, legend or canned caption; the page's caption alone", () => {
    for (const load of ["eager", "near"] as const) {
      const bare = fillFigure(attrsOf({ id: "oversell", load, controls: false }));
      for (const absent of ["fig-controls", "fig-hint", "fig-variants", "fig-keys", "<figcaption"]) expect(bare).not.toContain(absent);
      for (const present of ['data-controls="none"', "fig-says", "data-readout", 'role="status"']) expect(bare).toContain(present);
      const captioned = fillFigure(attrsOf({ id: "oversell", load, controls: false, caption: "Your run, step by step." }));
      expect(captioned).toContain('<figcaption class="fig-caption"><p>Your run, step by step.</p></figcaption>');
    }
  });

  test("plate: false is the drawing alone: no chrome, caption or live region; posed and reserved share the box", () => {
    const args: ServedFigureArgs = { id: "ticket", load: "eager", plate: false, stageLabel: "The ticket machine", step: 0 };
    const posed = fillFigure(attrsOf(args));
    const reserved = fillFigure(attrsOf({ ...args, load: "near" }));
    expect(posed.startsWith('<div class="iso fig-root fig-root--stage" data-figure="ticket" data-plate="none"')).toBe(true);
    expect(posed).toContain('data-label="The ticket machine"');
    expect(posed).toContain('<g data-part="');
    for (const absent of ["fig-plate", "fig-head", "fig-foot", "fig-says", "data-status", "data-readout", "<figcaption", "fig-controls"]) expect(posed).not.toContain(absent);
    expect(reserved).toContain("data-reserve");
    expect(withoutStage(reserved)).toBe(withoutStage(posed));
  });
});

describe.if(READY_IDS.includes("oversell") && READY_IDS.includes("ticket"))("attach.ts: the mount's work, in the fake DOM", () => {
  let world: FakeWorld;
  beforeEach(() => {
    world = new FakeWorld().install();
  });
  afterEach(() => world.uninstall());

  /** A `tiger-figure` host as hydration leaves it: the served frame inside, or empty. */
  const host = (args: ServedFigureArgs, served: boolean): FakeElement =>
    world.render(`<tiger-figure class="fig-host"${Object.entries(attrsOf(args)).map(([name, value]) => ` ${name}="${value}"`).join("")}>${served ? fillFigure(attrsOf(args)) : ""}</tiger-figure>`);
  const attach = (node: FakeElement, args: FigureHostArgs) => {
    const events: FigureEvent[] = [];
    const figure = attachFigure(node as unknown as HTMLElement, args, { emit: (event) => events.push(event) });
    return { figure, events };
  };
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
  const count = manifestOf("oversell").steps.default.length;

  test("a served posed frame: the runtime attaches to its nodes (the same SVG), and the figure is ready at once", () => {
    const args: FigureHostArgs = { id: "oversell", fig: "Fig 1", load: "eager" };
    const node = host(args, true);
    const svg = node.querySelector("svg.iso-svg");
    const markup = node.innerHTML;
    const { figure, events } = attach(node, args);
    expect(node.querySelector("svg.iso-svg")).toBe(svg);
    expect(events).toEqual([{ _tag: "Ready", step: count - 1, count, variant: "default" }]);
    expect(node.querySelector(".fig-root")!.hasAttribute("data-mounted")).toBe(true);
    figure.destroy();
    // Destroyed: back to the served card, inert.
    expect(node.querySelector(".fig-root")!.hasAttribute("data-mounted")).toBe(false);
    expect(node.innerHTML).toBe(markup);
  });

  test("an empty host (a client navigation) gets the same first frame the Worker serves, then attaches", () => {
    for (const args of [HOME[0]!, { id: "oversell", load: "eager", step: 1, controls: false } as const]) {
      const node = host(args, false);
      expect(node.firstElementChild).toBeNull();
      const { figure } = attach(node, args);
      const served = world.doc.createElement("div");
      for (const child of parseHtml(fillFigure(attrsOf(args)), world.doc)) served.append(child);
      // Same markup but what mounting writes (data-mounted, the slider's attributes, the controls switched on).
      figure.destroy();
      expect(node.innerHTML).toBe(served.innerHTML);
    }
  });

  test("the page's step: Stepped (by the page) at once, Landed when the drawing rests; the reader's keys are the reader's", () => {
    const args: FigureHostArgs = { id: "oversell", load: "eager", controls: false, step: 4 };
    const { figure, events } = attach(host(args, true), args);
    events.length = 0;
    figure.update({ ...args, step: 1 });
    // Offscreen in the fake DOM: the move lands at once.
    expect(events).toEqual([
      { _tag: "Stepped", step: 1, by: "page" },
      { _tag: "Landed", step: 1 },
    ]);
    events.length = 0;
    // The same step again: nothing to do.
    figure.update({ ...args, step: 1 });
    expect(events).toEqual([]);
    world.doc.querySelector("[data-stage]")!.dispatch("keydown", { key: "ArrowRight" });
    expect(events).toEqual([
      { _tag: "Stepped", step: 2, by: "reader" },
      { _tag: "Landed", step: 2 },
    ]);
    expect(() => figure.update({ ...args, id: "lease" })).toThrow(/key a new host/);
    expect(() => figure.update({ ...args, controls: true })).toThrow(/key a new host/);
    figure.destroy();
  });

  test("a tween lands after it ends: Landed comes when the parts rest, not when the move was asked for", () => {
    const args: FigureHostArgs = { id: "oversell", load: "eager", controls: false, step: 4 };
    const { figure, events } = attach(host(args, true), args);
    world.intersect(true);
    events.length = 0;
    figure.update({ ...args, step: 3 });
    expect(events).toEqual([{ _tag: "Stepped", step: 3, by: "page" }]);
    world.advance(2000);
    expect(events).toEqual([
      { _tag: "Stepped", step: 3, by: "page" },
      { _tag: "Landed", step: 3 },
    ]);
    figure.destroy();
  });

  test("near: the reserved frame waits for the viewport (600 px), then the drawing swaps in", async () => {
    const args: FigureHostArgs = { id: "lease", fig: "Fig 2", load: "near" };
    const node = host(args, true);
    expect(node.querySelector("svg[data-reserve]")).not.toBeNull();
    const { figure, events } = attach(node, args);
    expect(events).toEqual([]);
    expect(world.observerOptions.at(-1)).toEqual({ rootMargin: "600px 0px" });
    world.intersect(true);
    await settle();
    expect(events.map((event) => event._tag)).toEqual(["Ready"]);
    expect(node.querySelector("svg[data-reserve]")).toBeNull();
    expect(node.querySelector('g[data-part]')).not.toBeNull();
    figure.destroy();
  });

  test("a live run replaces the figure's own: its length, its words; a run the figure cannot draw is Failed, once", async () => {
    const run = live(OVERSELL.buggy, "oversell");
    const args: FigureHostArgs = { id: "oversell", load: "none", controls: false, live: run };
    const node = host(args, false);
    const { figure, events } = attach(node, args);
    await settle();
    expect(events).toEqual([{ _tag: "Ready", step: run.states.length - 1, count: run.states.length, variant: "default" }]);
    // A new run arrives: the figure shows it from the step the page asks for.
    events.length = 0;
    const shorter = { ...run, states: run.states.slice(0, 3), violatedAtStep: null, verdict: "ok" as const, violated: null };
    figure.update({ ...args, live: shorter, step: 0 });
    expect(events[0]).toEqual({ _tag: "Stepped", step: 0, by: "page" });
    expect(world.doc.querySelector("[data-stage]")!.getAttribute("aria-valuemax")).toBe("3");
    // A run the figure cannot read: said once, and the figure keeps the run it had.
    events.length = 0;
    const broken = { ...run, states: run.states.map((state) => ({ ...state, vars: {} })) };
    const errors: unknown[] = [];
    const saved = console.error;
    console.error = (...parts: unknown[]) => errors.push(parts.join(" "));
    try {
      figure.update({ ...args, live: broken });
      figure.update({ ...args, live: broken, step: 1 });
    } finally {
      console.error = saved;
    }
    expect(events.filter((event) => event._tag === "Failed")).toHaveLength(1);
    expect(events[0]).toMatchObject({ _tag: "Failed", reason: "live" });
    expect(errors).toHaveLength(1);
    expect(world.doc.querySelector("[data-stage]")!.getAttribute("aria-valuemax")).toBe("3");
    figure.destroy();
  });

  test("a drawing that does not load says so in plain words with Reload; the raw cause goes to the console, not the reader", async () => {
    // The lease's chunk (a live run asks for the module) is the one that fails; the entry's loader is put back after.
    const entry = FIGURES.lease;
    if (entry === undefined) throw new Error("the lease is not in registry.ts");
    const cause = "Failed to fetch dynamically imported module: http://localhost/assets/lease-3f9a.js";
    const original = Object.getOwnPropertyDescriptor(entry, "module");
    Object.defineProperty(entry, "module", { value: () => Promise.reject(new TypeError(cause)), configurable: true });
    const args: FigureHostArgs = { id: "lease", load: "none", controls: false, live: live(LEASE.buggy, "lease") };
    const node = host(args, false);
    const errors: unknown[][] = [];
    const saved = console.error;
    console.error = (...parts: unknown[]) => errors.push(parts);
    let events: FigureEvent[];
    let figure: ReturnType<typeof attach>["figure"];
    try {
      ({ figure, events } = attach(node, args));
      await settle();
    } finally {
      console.error = saved;
      if (original !== undefined) Object.defineProperty(entry, "module", original);
    }
    const shown = node.querySelector(".fig-error");
    expect(shown?.getAttribute("role")).toBe("alert");
    expect(shown?.textContent).toContain(`The drawing did not load. ${LOAD_WORDS}`);
    expect(shown?.textContent).not.toContain("http");
    expect(shown?.textContent).not.toContain("Failed to fetch");
    expect(node.hasAttribute("data-figure-error")).toBe(true);
    expect(node.querySelector(".fig-reload")?.textContent).toBe("Reload");
    expect(events).toEqual([{ _tag: "Failed", reason: "load", message: cause }]);
    // One console line, with the figure's id and the cause itself.
    expect(errors).toHaveLength(1);
    expect(String(errors[0]?.[0])).toContain("lease");
    const logged = errors[0]?.[1];
    expect(logged instanceof TypeError ? logged.message : null).toBe(cause);
    figure.destroy();
  });

  test("plate: false (a lesson): the served stage at the start, the page's run, no live region; keys still move it", () => {
    const run = live(TICKET.buggy, "ticket");
    const args: FigureHostArgs = { id: "ticket", load: "eager", plate: false, stageLabel: "The ticket machine", step: 0, live: run };
    const { live: _live, ...served } = args;
    const node = host(served, true);
    const svg = node.querySelector("svg.iso-svg");
    expect(providedParts("ticket")).not.toBeNull();
    const { figure, events } = attach(node, args);
    return settle().then(() => {
      expect(events).toEqual([{ _tag: "Ready", step: 0, count: run.states.length, variant: "default" }]);
      expect(node.querySelector("svg.iso-svg")).toBe(svg);
      const stage = node.querySelector("[data-stage]")!;
      expect(stage.getAttribute("role")).toBe("slider");
      expect(stage.getAttribute("aria-label")).toBe("The ticket machine");
      expect(node.querySelector("[data-status]")).toBeNull();
      events.length = 0;
      stage.dispatch("keydown", { key: "ArrowRight" });
      expect(events).toEqual([
        { _tag: "Stepped", step: 1, by: "reader" },
        { _tag: "Landed", step: 1 },
      ]);
      figure.destroy();
    });
  });
});

describe("terms: one word, two registers (home \"snapshot\", docs \"state\")", () => {
  test("every first frame of every figure, in every set and load, has no slot left; only the checker's words change", () => {
    for (const id of READY_IDS) {
      for (const terms of ["snapshot", "state"] as const) {
        for (const load of ["eager", "near"] as const) {
          const html = fillFigure(attrsOf({ id, load, terms }));
          expect(html).not.toContain("{{");
          if (id !== "checker") expect(html).toBe(fillFigure(attrsOf({ id, load })));
        }
      }
    }
  });

  test("the checker in docs says state: caption, legend, the drawing's label, the step line and its sizers", () => {
    for (const load of ["eager", "near"] as const) {
      const state = fillFigure(attrsOf({ id: "checker", load, terms: "state" }));
      const snapshot = fillFigure(attrsOf({ id: "checker", load }));
      expect(state).not.toMatch(/snapshot/i);
      expect(snapshot).toMatch(/snapshot/);
      expect(state).toContain("Each card is one state of the two servers");
      expect(state).toContain("how many new states are on it");
      expect(state).toContain("The starting state goes on the top shelf");
      // The same boxes: only words of the same kind changed.
      expect(withoutStage(state).replace(/states?/g, "W")).toBe(withoutStage(snapshot).replace(/snapshots?/g, "W"));
    }
    expect(fillFigure(attrsOf({ id: "checker", load: "eager", terms: "state" }))).toContain("until a state on shelf");
  });

  test("the mounted checker speaks state, and the drawing that arrives later is labelled in state", async () => {
    const world = new FakeWorld().install();
    try {
      const args: FigureHostArgs = { id: "checker", load: "near", terms: "state" };
      const node = world.render(`<tiger-figure class="fig-host">${fillFigure(attrsOf(args))}</tiger-figure>`);
      const events: FigureEvent[] = [];
      const figure = attachFigure(node as unknown as HTMLElement, args, { emit: (event) => events.push(event) });
      world.intersect(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(events.map((event) => event._tag)).toEqual(["Ready"]);
      expect(node.querySelector("svg.iso-svg")!.getAttribute("aria-label")).toContain("until a state on shelf");
      figure.update({ ...args, step: 0 });
      expect(node.querySelector("[data-say]")!.textContent).toBe("The starting state goes on the top shelf: no tickets, nothing saved.");
      expect(node.querySelector("[data-stage]")!.getAttribute("aria-valuetext")).toBe("Start: The starting state goes on the top shelf: no tickets, nothing saved.");
      expect(() => figure.update({ ...args, terms: "snapshot" })).toThrow(/key a new host/);
      figure.destroy();
    } finally {
      world.uninstall();
    }
  });
});

test("figureFrameHtml: a pending live run shows the figure's own run, its last step past the end", () => {
  const steps = manifestOf("oversell").steps.default;
  const html = figureFrameHtml({ id: "oversell", load: "none", controls: false, step: 40 }, null, "pending");
  expect(html).toContain(`data-readout>${readoutText(steps.at(-1)!.readout)}<`);
  expect(() => figureFrameHtml({ id: "oversell", load: "none", controls: false, step: 40 }, null)).toThrow(/out of range/);
});
