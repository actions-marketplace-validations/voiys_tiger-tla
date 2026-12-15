/**
 * Fig 4 · oversell, beyond the shared contract test: the figure must pose and describe EVERY reachable
 * state and step of both specs (the playground drives it from live checker output, in any order), not
 * only the ten states on the canned traces. The state graphs come from the real checker (WASM).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "../../../scripts/build-traces.ts";
import { modelFromTrace } from "../runtime/trace.ts";
import type { FigureContext, Trace, TraceState } from "../runtime/types.ts";
import { spokenText } from "../runtime/chrome.ts";
import { ART } from "./oversell.art.ts";
import { CARD, DROP, FIGURE, GATE_TRAVEL, MODELS, RISE, SHUT, WORDS, type View } from "./model.ts";
import { TRACES } from "./trace.gen.ts";

const SPEC = join(import.meta.dir, "spec");
/** The cfg of buggy.cfg / fixed.cfg without the invariant, so the checker walks the whole reachable graph. */
const ALL_STATES = "CONSTANTS\n  Buyers = {alice, bob}\n  InitialStock = 1\nINIT Init\nNEXT Next\nCHECK_DEADLOCK FALSE\n";

const varsOf = (text: string): Record<string, string> => {
  const vars: Record<string, string> = {};
  let current = "";
  for (const line of text.split("\n")) {
    const match = line.match(/^\/\\ (\w+) = (.*)$/);
    if (match) vars[(current = match[1]!)] = match[2]!;
    else if (current) vars[current] += `\n${line}`;
    else throw new Error(`unparsed line ${line}`);
  }
  return vars;
};

/** A two-state trace `from -action-> to`, as the playground would hand it over. */
function edgeTrace(spec: "buggy" | "fixed", from: Record<string, string>, to: Record<string, string>, action: string, violated: boolean): Trace {
  const states: TraceState[] = [
    { step: 0, action: null, changed: [], vars: from },
    { step: 1, action, changed: Object.keys(to).filter((name) => to[name] !== from[name]), vars: to },
  ];
  return {
    id: `oversell.${spec}`,
    spec: "Oversell",
    verdict: violated ? "invariant" : "ok",
    violated: violated ? "NoOversell" : null,
    violatedAtStep: violated ? 1 : null,
    states,
    totals: { generated: 0, distinct: 0, depth: 2, levelCounts: [] },
    purpose: violated ? "counterexample" : "witness",
  };
}

function checkPose(view: View, ctx: FigureContext): void {
  const pose = FIGURE.poseOf(view, ctx);
  expect(pose.text.counter).toBe(String(view.stock));
  const dropped = view.charged.length > 0;
  expect(pose.move.item).toEqual(dropped ? [0, 0, -DROP] : [0, 0, 0]);
  expect(pose.move.gate).toEqual(dropped ? [GATE_TRAVEL, 0, 0] : [0, 0, 0]);
  for (const b of ["alice", "bob"] as const) {
    expect(pose.move[`receipt-${b}`]).toEqual(view.step[b] === "paid" ? [0, 0, RISE] : [0, 0, 0]);
    expect(pose.move[`receipt-${b}-ink`]).toEqual(pose.move[`receipt-${b}`]!);
    expect(pose.move[`shutter-${b}`]).toEqual(view.step[b] === "sold out" ? [0, SHUT, 0] : [0, 0, 0]);
    // The display shows what the checkout read, never the live stock: the stale 1 is the bug.
    expect(pose.text[`display-${b}`]).toBe(view.step[b] === "browsing" ? "" : String(view.seen[b]));
  }
}

for (const spec of ["buggy", "fixed"] as const) {
  describe(`oversell: every reachable step of ${spec}.tla`, () => {
    const result = check(readFileSync(join(SPEC, `${spec}.tla`), "utf8"), ALL_STATES);
    const graph = result.graph!;
    const states = (result.states_text ?? []).map(varsOf);
    test("the checker walked the whole graph", () => {
      expect(result.status).toBe("ok");
      expect(states.length).toBe(result.distinct);
      expect(states.length).toBe(spec === "buggy" ? 13 : 14);
    });
    test("every state reads and poses", () => {
      for (const vars of states) {
        const view = FIGURE.read(vars);
        const trace = edgeTrace(spec, vars, vars, "ReadStock(alice)", false);
        checkPose(view, { state: trace.states[0]!, trace });
      }
    });
    test("every step is described in one sentence, red only on a buggy step that breaks NoOversell", () => {
      let edges = 0;
      let red = 0;
      for (let from = 0; from < graph.state_count; from++) {
        for (let at = graph.offsets[from]!; at < graph.offsets[from + 1]!; at++) {
          const to = graph.edges[at]!;
          const action = result.actions![graph.edge_acts[at]!]!;
          const after = FIGURE.read(states[to]!);
          const violated = spec === "buggy" && after.charged.length > 1;
          const trace = edgeTrace(spec, states[from]!, states[to]!, action, violated);
          const ctx: FigureContext = { state: trace.states[1]!, trace };
          const info = FIGURE.infoOf(after, ctx);
          expect(info.spoken).toMatch(/^[A-Z][^\n]+\.$/);
          expect(info.readout).toBe(`${action}${violated ? " · NoOversell broken" : ""}`);
          expect(info.position).toBe("Step 1 of 1");
          expect(info.violated).toBe(violated);
          const pose = FIGURE.poseOf(after, ctx);
          checkPose(after, ctx);
          const buyer = action.match(/\((\w+)\)/)![1]!;
          expect(pose.on.lamp).toBe(violated);
          for (const b of ["alice", "bob"]) expect(pose.on[`receipt-${b}`]).toBe(violated && b === buyer);
          if (violated) red++;
          edges++;
        }
      }
      expect(edges).toBe(graph.edges.length);
      expect(red).toBe(spec === "buggy" ? 2 : 0);
    });
  });
}

describe("oversell: the canned traces say exactly the COPY.md v5 sentences", () => {
  const spoken = (model: typeof MODELS.default): string[] => Array.from({ length: model.count }, (_, step) => model.infoAt(step).spoken);
  const shared = [
    "One item is left and nobody has paid yet.",
    "Alice's checkout sees one item left.",
    "Bob's checkout sees one left too, because Alice's order hasn't gone through yet.",
  ];
  test("Use the earlier count", () => {
    expect(spoken(MODELS.default)).toEqual([
      ...shared,
      "Alice's checkout marks the last item sold and charges her card.",
      "Bob's checkout trusts the old count and sells the item again, so both shoppers pay for it.",
    ]);
    expect(MODELS.default.infoAt(4).readout).toBe("Checkout(bob) · NoOversell broken");
    expect(MODELS.default.infoAt(2).readout).toBe("ReadStock(bob)");
    expect(MODELS.default.infoAt(0).readout).toBe("Init");
  });
  test("Check and take in one step", () => {
    expect(spoken(MODELS.fixed!)).toEqual([
      ...shared,
      "Alice's checkout checks and takes the last item in one step, then charges her card.",
      'Bob\'s checkout finds nothing left, so he sees "Sold out" and pays nothing.',
    ]);
    for (let step = 0; step < MODELS.fixed!.count; step++) expect(MODELS.fixed!.infoAt(step).violated).toBe(false);
  });
  test("one counter: Start, then Step n of 4, spoken as `position: sentence`", () => {
    for (const model of [MODELS.default, MODELS.fixed!]) {
      expect(Array.from({ length: model.count }, (_, step) => model.infoAt(step).position)).toEqual(["Start", "Step 1 of 4", "Step 2 of 4", "Step 3 of 4", "Step 4 of 4"]);
    }
    expect(spokenText(MODELS.default.infoAt(0), 0, MODELS.default.count)).toBe("Start: One item is left and nobody has paid yet.");
    expect(spokenText(MODELS.default.infoAt(4), 4, MODELS.default.count)).toBe("Step 4 of 4: Bob's checkout trusts the old count and sells the item again, so both shoppers pay for it.");
  });
  test("card words: per-variant labels, captions and legends; the drawing label is the art's; no figure label", () => {
    expect(CARD.variants?.default.label).toBe("Use the earlier count");
    expect(CARD.variants?.fixed?.label).toBe("Check and take in one step");
    expect(CARD.variants?.fixed?.keys).toEqual(["number on a reader · what that checkout last saw", "closed shutter · sold out, no charge"]);
    expect(ART.svg).toContain(`aria-label="${CARD.label}"`);
    expect(CARD.stageLabel).toBe("Last item example, 4 steps. Arrow keys step, Home and End jump to the ends, Space plays.");
    expect(CARD.fig).toBeUndefined();
  });
  test("last step: two receipts up, one item in the tray, counter 0, both readers still show 1", () => {
    const pose = MODELS.default.stateAt(4);
    expect(pose.text).toEqual({ counter: "0", "display-alice": "1", "display-bob": "1" });
    expect(pose.move["receipt-alice"]).toEqual([0, 0, RISE]);
    expect(pose.move["receipt-bob"]).toEqual([0, 0, RISE]);
    expect(pose.on).toMatchObject({ lamp: true, "receipt-bob": true, "receipt-alice": false });
    const fixed = MODELS.fixed!.stateAt(4);
    expect(fixed.text).toEqual({ counter: "0", "display-alice": "1", "display-bob": "1" });
    expect(fixed.move["shutter-bob"]).toEqual([0, SHUT, 0]);
    expect(fixed.move["receipt-bob"]).toEqual([0, 0, 0]);
    expect(Object.values(fixed.on).some(Boolean)).toBe(false);
  });
  test("numbers in the words come from the traces", () => {
    expect(WORDS.caption.default).toContain(`found this one in ${TRACES.buggy.states.length - 1} steps.`);
    expect(WORDS.drawing).toContain(`It shows the ${TRACES.buggy.states.length - 1} steps`);
  });
});

describe("oversell: off-trace orders, as the playground may send them", () => {
  const S = (alice: string, bob: string): string => `(alice :> "${alice}" @@ bob :> "${bob}")`;
  const N = (alice: number, bob: number): string => `(alice :> ${alice} @@ bob :> ${bob})`;
  const state = (stock: number, step: string, seen: string, charged: string) => ({ stock: String(stock), step, seen, charged });
  const traceOf = (id: string, purpose: Trace["purpose"], steps: Array<[string | null, Record<string, string>]>): Trace => {
    let previous: Record<string, string> | null = null;
    const states = steps.map(([action, vars], step) => {
      const changed = previous ? Object.keys(vars).filter((name) => vars[name] !== previous![name]) : [];
      previous = vars;
      return { step, action, changed, vars };
    });
    const last = states.length - 1;
    return { id, spec: "Oversell", verdict: "invariant", violated: purpose === "counterexample" ? "NoOversell" : "NoLateRefusalYet", violatedAtStep: last, states, totals: { generated: 0, distinct: 0, depth: states.length, levelCounts: [] }, purpose };
  };
  const init = state(1, S("browsing", "browsing"), N(0, 0), "{}");

  test("Bob first: Alice's receipt is the red one", () => {
    const model = modelFromTrace(
      FIGURE,
      traceOf("oversell.buggy", "counterexample", [
        [null, init],
        ["ReadStock(bob)", state(1, S("browsing", "read"), N(0, 1), "{}")],
        ["ReadStock(alice)", state(1, S("read", "read"), N(1, 1), "{}")],
        ["Checkout(bob)", state(0, S("read", "paid"), N(1, 1), "{bob}")],
        ["Checkout(alice)", state(0, S("paid", "paid"), N(1, 1), "{alice, bob}")],
      ]),
    );
    expect(model.infoAt(1).spoken).toBe("Bob's checkout sees one item left.");
    expect(model.infoAt(2).spoken).toBe("Alice's checkout sees one left too, because Bob's order hasn't gone through yet.");
    expect(model.infoAt(3).spoken).toBe("Bob's checkout marks the last item sold and charges his card.");
    expect(model.infoAt(4).spoken).toBe("Alice's checkout trusts the old count and sells the item again, so both shoppers pay for it.");
    expect(model.stateAt(4).on).toMatchObject({ "receipt-alice": true, "receipt-bob": false, lamp: true });
  });
  test("Alice sold out on the buggy spec: she read 0 after Bob bought", () => {
    const model = modelFromTrace(
      FIGURE,
      traceOf("oversell.buggy-sold-out", "witness", [
        [null, init],
        ["ReadStock(bob)", state(1, S("browsing", "read"), N(0, 1), "{}")],
        ["Checkout(bob)", state(0, S("browsing", "paid"), N(0, 1), "{bob}")],
        ["ReadStock(alice)", state(0, S("read", "paid"), N(0, 1), "{bob}")],
        ["SoldOut(alice)", state(0, S("sold out", "paid"), N(0, 1), "{bob}")],
      ]),
    );
    expect(model.infoAt(3).spoken).toBe("Alice's checkout sees nothing left.");
    expect(model.infoAt(4).spoken).toBe('Alice\'s checkout saw nothing left, so it shows "Sold out" and charges nothing.');
    expect(model.stateAt(4).text["display-alice"]).toBe("0");
    expect(model.stateAt(4).move["shutter-alice"]).toEqual([0, SHUT, 0]);
  });
  test("Alice refused on the fixed spec keeps showing the 1 she read", () => {
    const model = modelFromTrace(
      FIGURE,
      traceOf("oversell.fixed-witness", "witness", [
        [null, init],
        ["ReadStock(bob)", state(1, S("browsing", "read"), N(0, 1), "{}")],
        ["ReadStock(alice)", state(1, S("read", "read"), N(1, 1), "{}")],
        ["Checkout(bob)", state(0, S("read", "paid"), N(1, 1), "{bob}")],
        ["SoldOut(alice)", state(0, S("sold out", "paid"), N(1, 1), "{bob}")],
      ]),
    );
    expect(model.infoAt(3).spoken).toBe("Bob's checkout checks and takes the last item in one step, then charges his card.");
    expect(model.infoAt(4).spoken).toBe('Alice\'s checkout finds nothing left, so she sees "Sold out" and pays nothing.');
    expect(model.stateAt(4).text["display-alice"]).toBe("1");
  });
  test("states no spec can reach are refused loudly", () => {
    expect(() => FIGURE.read(state(0, S("sold out", "sold out"), N(0, 0), "{}"))).toThrow(/does not fit one item/);
    expect(() => FIGURE.read(state(1, S("paid", "browsing"), N(1, 0), "{}"))).toThrow(/not charged/);
    expect(() => FIGURE.read(state(2, S("browsing", "browsing"), N(0, 0), "{}"))).toThrow(/stock is 0 or 1/);
    expect(() => FIGURE.read({ ...init, extra: "1" })).toThrow(/expected the variables/);
    expect(() => FIGURE.read({ ...init, step: `(alice :> "browsing" @@ carol :> "browsing")` })).toThrow(/exactly the buyers/);
    expect(() => FIGURE.read({ ...init, step: S("browsing", "queued") })).toThrow(/expected one of/);
  });
});
