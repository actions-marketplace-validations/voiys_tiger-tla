/**
 * ticket (Learn chapter 2): the figure is driven by LIVE results of whatever the reader typed, so it must pose
 * and describe every state and step of every variant the lesson can produce, in any order. The graphs come from
 * the real checker (WASM), each run with the rule taken out of the config so the whole graph is walked.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderArtModule } from "../../../scripts/build-figures.ts";
import { check } from "../../../scripts/build-traces.ts";
import { CHAPTER_02 } from "../../pages/learn/chapters/ch02.ts";
import { specTla } from "../../pages/learn/engine/spec.ts";
import { modelFromTrace } from "../runtime/trace.ts";
import type { FigureArt, FigureContext, Trace, TraceState } from "../runtime/types.ts";
import { BUYERS, countText, FIGURE, MODELS, RISE, SINK, WORDS, type View } from "./model.ts";
import { TRACES } from "./trace.gen.ts";

const SPEC = join(import.meta.dir, "spec");
const read = (name: string): string => readFileSync(join(SPEC, name), "utf8");

/**
 * The drawing's source: build.ts once ticket is registered (then `bun run figures` writes ticket.art.ts and
 * figures:check guards it), draw.ts until registry.ts lists the id (ticket.art.ts is written from it by the same
 * renderArtModule, and the test below guards it).
 */
const SOURCE = existsSync(join(import.meta.dir, "build.ts")) ? "build.ts" : "draw.ts";
const { ART } = (await import("./ticket.art.ts")) as { ART: FigureArt };

/** The config without its INVARIANT line: the checker walks every reachable state. */
const ALL_STATES = read("buggy.cfg").replace(/^INVARIANT .*\n/m, "");
/** Add `/\ condition` to a Buy step, right under its `/\ who = "buying"` line, as the lesson's blank does. */
function guarded(tla: string, action: "AliceBuys" | "BobBuys", condition: string): string {
  const head = `${action} ==\n  /\\ ${action === "AliceBuys" ? "alice" : "bob"} = "buying"\n`;
  if (!tla.includes(head)) throw new Error(`${action}: header not found`);
  return tla.replace(head, `${head}  /\\ ${condition}\n`);
}

const AS_WRITTEN = read("buggy.tla");
const BOB_GUARD = guarded(AS_WRITTEN, "BobBuys", "tickets > 0");
const VARIANTS: ReadonlyArray<{ readonly name: string; readonly tla: string; readonly red: ReadonlyArray<string> }> = [
  { name: "as written", tla: AS_WRITTEN, red: ["alice", "bob"] },
  { name: "the guard on Bob only", tla: BOB_GUARD, red: ["alice"] },
  { name: "the guard on both (the chapter's fix)", tla: read("fixed.tla"), red: [] },
  { name: "AliceBuys: tickets >= 0", tla: guarded(BOB_GUARD, "AliceBuys", "tickets >= 0"), red: ["alice"] },
  { name: "AliceBuys: tickets > 1", tla: guarded(BOB_GUARD, "AliceBuys", "tickets > 1"), red: [] },
  { name: "AliceBuys: tickets = 1", tla: guarded(BOB_GUARD, "AliceBuys", "tickets = 1"), red: [] },
  { name: 'AliceBuys: bob /= "done"', tla: guarded(BOB_GUARD, "AliceBuys", 'bob /= "done"'), red: [] },
];

const varsOf = (text: string): Record<string, string> => {
  const vars: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const match = line.match(/^\/\\ (\w+) = (.*)$/);
    if (!match) throw new Error(`unparsed state line ${line}`);
    vars[match[1]!] = match[2]!;
  }
  return vars;
};

/** A two-state run `from -action-> to`, as the lesson hands one step over; a counterexample if it breaks the rule. */
function stepTrace(from: Record<string, string>, to: Record<string, string>, action: string, violated: boolean): Trace {
  const states: TraceState[] = [
    { step: 0, action: null, changed: [], vars: from },
    { step: 1, action, changed: Object.keys(to).filter((name) => to[name] !== from[name]), vars: to },
  ];
  return {
    id: "ticket.buggy-live",
    spec: "LastTicket",
    verdict: violated ? "invariant" : "ok",
    violated: violated ? "NeverOversold" : null,
    violatedAtStep: violated ? 1 : null,
    states,
    totals: { generated: 0, distinct: 0, depth: 2, levelCounts: [] },
    purpose: violated ? "counterexample" : "witness",
  };
}

const RED_KEYS = ["lamp", "counter", "stub-alice", "stub-bob"];
const SENTENCES = new Set<string>([WORDS.start, ...BUYERS.flatMap((b) => [WORDS.checks(b), WORDS.checksToo(b), WORDS.buys(b), WORDS.buysMissing(b)])]);

function checkPose(view: View, ctx: FigureContext, parts: ReadonlySet<string>, texts: ReadonlySet<string>): ReturnType<typeof FIGURE.poseOf> {
  const pose = FIGURE.poseOf(view, ctx);
  for (const key of [...Object.keys(pose.move), ...Object.keys(pose.on)]) expect(parts.has(key), `no <g data-part="${key}"> in the art`).toBe(true);
  for (const key of Object.keys(pose.text)) expect(texts.has(key), `no <text data-text="${key}"> in the art`).toBe(true);
  expect(pose.text.counter).toBe(countText(view.tickets));
  expect(pose.move.ticket).toEqual(view.tickets === 1 ? [0, 0, 0] : [0, 0, -SINK]);
  for (const b of BUYERS) {
    expect(pose.move[`stub-${b}`]).toEqual(view.status[b] === "done" ? [0, 0, RISE] : [0, 0, 0]);
    expect(pose.on[`head-${b}`]).toBe(view.status[b] === "buying");
    expect(pose.on[`screen-${b}`]).toBe(view.status[b] === "buying");
  }
  return pose;
}

describe("ticket: the shipped art is the drawing", () => {
  test(`ticket.art.ts is a fresh render of ${SOURCE}`, async () => {
    const draw = ((await import(join(import.meta.dir, SOURCE))) as { default: () => FigureArt }).default;
    const fresh = renderArtModule({ id: "ticket", dir: import.meta.dir, fixture: false }, draw());
    const shipped = readFileSync(join(import.meta.dir, "ticket.art.ts"), "utf8");
    const body = (text: string): string => text.slice(text.indexOf("import type"));
    expect(body(shipped), "stale: regenerate ticket.art.ts").toBe(body(fresh));
  });
});

describe("ticket: the spec is chapter 2's, byte for byte", () => {
  test("buggy.tla, fixed.tla and both cfgs equal what the chapter teaches", () => {
    expect(read("buggy.tla")).toBe(specTla(CHAPTER_02.starterSpec));
    expect(read("fixed.tla")).toBe(specTla(CHAPTER_02.fixedSpec));
    expect(read("buggy.cfg")).toBe(CHAPTER_02.starterSpec.cfg);
    expect(read("fixed.cfg")).toBe(CHAPTER_02.fixedSpec.cfg);
    expect(CHAPTER_02.challenge.solutionCfg).toBe(CHAPTER_02.starterSpec.cfg);
  });
});

describe("ticket: every state and every step of every variant the reader can make", () => {
  const parts = new Set([...ART.svg.matchAll(/<g data-part="([^"]+)"/g)].map((m) => m[1]!));
  const texts = new Set([...ART.svg.matchAll(/<text[^>]* data-text="([^"]+)"/g)].map((m) => m[1]!));
  const redSeen = new Set<string>();
  for (const variant of VARIANTS) {
    test(variant.name, () => {
      const result = check(variant.tla, ALL_STATES);
      expect(result.status).toBe("ok");
      const graph = result.graph!;
      const states = (result.states_text ?? []).map(varsOf);
      expect(states.length).toBe(result.distinct);
      // every state, posed outside any violation: never red
      for (const vars of states) {
        const view = FIGURE.read(vars);
        const trace = stepTrace(vars, vars, "AliceChecks", false);
        const pose = checkPose(view, { state: trace.states[0]!, trace }, parts, texts);
        for (const key of RED_KEYS) expect(pose.on[key], `${key} red outside a violation`).toBe(false);
      }
      // every step, described from its two states; red only on a step into tickets < 0, on its buyer
      const red = new Set<string>();
      let edges = 0;
      for (let from = 0; from < graph.state_count; from++) {
        for (let at = graph.offsets[from]!; at < graph.offsets[from + 1]!; at++) {
          const action = result.actions![graph.edge_acts[at]!]!;
          const before = FIGURE.read(states[from]!);
          const after = FIGURE.read(states[graph.edges[at]!]!);
          const violated = after.tickets < 0;
          const trace = stepTrace(states[from]!, states[graph.edges[at]!]!, action, violated);
          const ctx: FigureContext = { state: trace.states[1]!, trace };
          const info = FIGURE.infoOf(after, ctx);
          expect(SENTENCES.has(info.spoken), info.spoken).toBe(true);
          expect(info.violated).toBe(violated);
          expect(info.readout).toBe(`${action}${violated ? " · NeverOversold broken" : ""}`);
          const pose = checkPose(after, ctx, parts, texts);
          const became = BUYERS.filter((b) => before.status[b] !== "done" && after.status[b] === "done");
          expect(pose.on.lamp).toBe(violated);
          expect(pose.on.counter).toBe(violated);
          for (const b of BUYERS) expect(pose.on[`stub-${b}`]).toBe(violated && became.includes(b));
          for (const b of BUYERS) if (pose.on[`stub-${b}`]) red.add(b);
          // the same step outside a counterexample (a passing run's example path) is never red
          const calm = stepTrace(states[from]!, states[graph.edges[at]!]!, action, false);
          const calmPose = FIGURE.poseOf(after, { state: calm.states[1]!, trace: calm });
          for (const key of RED_KEYS) expect(calmPose.on[key]).toBe(false);
          edges++;
        }
      }
      expect(edges).toBe(graph.edges.length);
      expect([...red].sort()).toEqual([...variant.red]);
      for (const b of red) redSeen.add(b);
    });
  }
  test("either buyer can be the red one", () => {
    expect([...redSeen].sort()).toEqual(["alice", "bob"]);
  });
});

describe("ticket: the canned run and the live orders", () => {
  test("the canned trace says exactly the lesson's sentences", () => {
    const model = MODELS.default;
    expect(Array.from({ length: model.count }, (_, step) => model.infoAt(step).spoken)).toEqual([
      "One ticket left. Alice and Bob are both browsing.",
      "Alice saw a ticket. Looking didn't reserve it.",
      "Bob saw it too. Still one left.",
      "Alice bought it. The count is 0.",
      "Bob bought a ticket that wasn't there. The count is −1.",
    ]);
    expect(model.infoAt(0).position).toBe("Start");
    expect(model.infoAt(4).position).toBe("Step 4 of 4");
    expect(model.stateAt(4).text.counter).toBe("−1");
    expect(model.stateAt(4).on).toMatchObject({ lamp: true, counter: true, "stub-bob": true, "stub-alice": false });
    expect(TRACES.buggy.states.map((state) => state.action)).toEqual([null, "AliceChecks", "BobChecks", "AliceBuys", "BobBuys"]);
  });
  test("with the guard on Bob only, the checker's run makes Alice's stub the red one", () => {
    const result = check(BOB_GUARD, read("buggy.cfg"));
    expect(result.status).toBe("invariant");
    const states = result.trace_text!.trim().split(/\n\n(?=State \d+:)/).map((block, step) => {
      const [head, ...lines] = block.split("\n");
      const action = head!.includes("Initial predicate") ? null : head!.match(/^State \d+: <(\w+)/)![1]!;
      return { step, action, changed: [], vars: varsOf(lines.join("\n")) };
    });
    const trace: Trace = { id: "ticket.buggy-live", spec: "LastTicket", verdict: "invariant", violated: "NeverOversold", violatedAtStep: states.length - 1, states, totals: { generated: 0, distinct: 0, depth: states.length, levelCounts: [] }, purpose: "counterexample" };
    const model = modelFromTrace(FIGURE, trace);
    const last = model.count - 1;
    expect(states.map((state) => state.action)).toEqual([null, "AliceChecks", "BobChecks", "BobBuys", "AliceBuys"]);
    expect(model.infoAt(3).spoken).toBe("Bob bought it. The count is 0.");
    expect(model.infoAt(last).spoken).toBe("Alice bought a ticket that wasn't there. The count is −1.");
    expect(model.stateAt(last).on).toMatchObject({ "stub-alice": true, "stub-bob": false, lamp: true });
  });
  test("read refuses loudly what the drawing cannot show", () => {
    const start = { tickets: "1", alice: '"browsing"', bob: '"browsing"' };
    expect(() => FIGURE.read({ ...start, tickets: "2" })).toThrow(/1, 0 or/);
    expect(() => FIGURE.read({ ...start, alice: '"paid"' })).toThrow(/expected one of/);
    expect(() => FIGURE.read({ tickets: "1", alice: '"browsing"' })).toThrow(/expected the variables/);
    expect(() => FIGURE.read({ ...start, carol: '"browsing"' })).toThrow(/expected the variables/);
  });
  test("a step the spec cannot take is refused, not narrated", () => {
    const start = { tickets: "1", alice: '"browsing"', bob: '"browsing"' };
    const both = { tickets: "1", alice: '"buying"', bob: '"buying"' };
    const trace = stepTrace(start, both, "AliceChecks", false);
    expect(() => FIGURE.infoOf(FIGURE.read(both), { state: trace.states[1]!, trace })).toThrow(/exactly one buyer/);
    const wrongLabel = stepTrace(start, { ...start, alice: '"buying"' }, "BobChecks", false);
    expect(() => FIGURE.infoOf(FIGURE.read(wrongLabel.states[1]!.vars), { state: wrongLabel.states[1]!, trace: wrongLabel })).toThrow(/labelled BobChecks/);
  });
});
