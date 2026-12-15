/**
 * The lease bench is a pure function of ANY reachable state of either spec, not only of the canned
 * traces (the playground will drive it from live checker output). figures.test.ts walks the traces;
 * this file feeds it states off the traces, a live-looking trace, and states `read` must refuse.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "../../../scripts/build-traces.ts";
import { spokenText } from "../runtime/chrome.ts";
import { modelFromLive } from "../runtime/trace.ts";
import type { FigureContext, Pose, Trace, TraceState } from "../runtime/types.ts";
import { ART } from "./lease.art.ts";
import { CLOCK_STEP, DOCK_DY, HOLDER_SHIFT, MID_DY, NOTCH, POCKET_DX, SHUTTER_DROP, STOP_DY, TICKET_RISE } from "./layout.ts";
import { CARD, FIGURE, GATE_PARTS, MODELS, WORDS, betweenLease, readLease } from "./model.ts";
import { TRACES } from "./trace.gen.ts";

const BASE: Record<string, string> = {
  holder: '"none"',
  expires: "0",
  token: "0",
  pc: '(n1 :> "idle" @@ n2 :> "idle")',
  storage: "<<>>",
  mine: "(n1 :> 0 @@ n2 :> 0)",
  clock: "0",
};

function context(vars: Record<string, string>, { id = "lease.live", purpose = "witness" as Trace["purpose"], action = null as string | null, last = true } = {}): FigureContext {
  const state: TraceState = { step: 1, action, changed: [], vars };
  const first: TraceState = { step: 0, action: null, changed: [], vars: BASE };
  const trace: Trace = {
    id,
    spec: "Lease",
    verdict: purpose === "pass" ? "ok" : "invariant",
    violated: purpose === "counterexample" ? "NoStaleWrite" : null,
    violatedAtStep: last ? 1 : null,
    states: [first, state],
    totals: { generated: 0, distinct: 0, depth: 2, levelCounts: [] },
    purpose,
  };
  return { state, trace };
}

const poseOf = (vars: Record<string, string>, options?: Parameters<typeof context>[1]): Pose => FIGURE.poseOf(readLease(vars), context(vars, options));

describe("lease: off-trace states pose the same bench", () => {
  test("both nodes idle, clock 3: carts home, cursor at 3, stop pin at 0, no lamp, no gate", () => {
    const pose = poseOf({ ...BASE, clock: "3" });
    expect(pose.move["cart-n1"]).toEqual([0, 0, 0]);
    expect(pose.move["cart-n2"]).toEqual([0, 0, 0]);
    expect(pose.move.cursor).toEqual([3 * CLOCK_STEP, 0, 0]);
    expect(pose.move.stop).toEqual([0, 0, 0]);
    expect(pose.move.holder).toEqual([0, 0, 0]);
    expect(pose.on["lamp-n1"]).toBe(false);
    expect(pose.on["lamp-n2"]).toBe(false);
    for (const id of GATE_PARTS) expect(pose.on[id]).toBe(false);
    expect(pose.text["token-digit"]).toBe("0");
    expect(pose.text["ticket-n1-digit"]).toBe("");
  });

  test("node 2 refused instead of node 1 (fixed spec): node 2's shutter drops, its cart goes to its own pocket", () => {
    const vars = { ...BASE, holder: "n1", expires: "3", token: "2", clock: "2", pc: '(n1 :> "done" @@ n2 :> "rejected")', storage: "<<2>>", mine: "(n1 :> 2 @@ n2 :> 1)", maxSeen: "2" };
    const pose = poseOf(vars);
    expect(pose.move["cart-n1"]).toEqual([0, DOCK_DY, 0]);
    expect(pose.move["cart-n2"]).toEqual([-POCKET_DX, STOP_DY, 0]);
    expect(pose.move["shutter-n2"]).toEqual([0, 0, -SHUTTER_DROP]);
    expect(pose.move["shutter-n1"]).toEqual([0, 0, 0]);
    expect(pose.move.holder).toEqual([-HOLDER_SHIFT, 0, 0]);
    expect(pose.move.strip).toEqual([0, 0, NOTCH]);
    for (const id of GATE_PARTS) expect(pose.on[id]).toBe(true);
    expect(pose.text["max-seen-digit"]).toBe("2");
    expect(pose.text["row-1-digit"]).toBe("2");
    expect(pose.text["row-2-digit"]).toBe("");
    expect(pose.on.alarm).toBe(false);
  });

  test("writing puts the cart mid-track and keeps the lamp on; a ticket rises once a token is given", () => {
    const pose = poseOf({ ...BASE, holder: "n2", expires: "2", token: "1", clock: "1", pc: '(n1 :> "idle" @@ n2 :> "writing")', mine: "(n1 :> 0 @@ n2 :> 1)" });
    expect(pose.move["cart-n2"]).toEqual([0, MID_DY, 0]);
    expect(pose.on["lamp-n2"]).toBe(true);
    expect(pose.move["ticket-n2"]).toEqual([0, 0, TICKET_RISE]);
    expect(pose.move["ticket-n1"]).toEqual([0, 0, 0]);
    expect(pose.text["cart-n2-digit"]).toBe("1");
  });

  test("red only on a counterexample's violating state, and only on the row lower than the one before it", () => {
    const vars = { ...BASE, holder: "n2", expires: "2", token: "2", clock: "1", pc: '(n1 :> "done" @@ n2 :> "done")', storage: "<<2, 1>>", mine: "(n1 :> 1 @@ n2 :> 2)" };
    const red = poseOf(vars, { purpose: "counterexample", action: "Write(n1)" });
    expect(red.on.alarm).toBe(true);
    expect(red.on["row-1"]).toBe(false);
    expect(red.on["row-2"]).toBe(true);
    const witness = poseOf(vars, { purpose: "witness", action: "Write(n1)" });
    expect(witness.on.alarm).toBe(false);
    expect(witness.on["row-2"]).toBe(false);
    const ordered = poseOf({ ...vars, storage: "<<1, 2>>" }, { purpose: "counterexample" });
    expect(ordered.on["row-2"]).toBe(false);
  });
});

describe("lease: read refuses what the bench cannot show", () => {
  const bad: Array<[string, Record<string, string>]> = [
    ["an unknown variable", { ...BASE, owner: "n1" }],
    ["a missing variable", Object.fromEntries(Object.entries(BASE).filter(([name]) => name !== "clock"))],
    ["a clock past the rail", { ...BASE, clock: "5" }],
    ["a third node", { ...BASE, pc: '(n1 :> "idle" @@ n2 :> "idle" @@ n3 :> "idle")' }],
    ["an unknown pc", { ...BASE, pc: '(n1 :> "sleeping" @@ n2 :> "idle")' }],
    ["an unknown holder", { ...BASE, holder: "n3" }],
    ["three writes", { ...BASE, storage: "<<1, 2, 2>>" }],
    ["a refusal without a gate", { ...BASE, pc: '(n1 :> "rejected" @@ n2 :> "idle")' }],
    ["a two-digit token", { ...BASE, token: "10" }],
  ];
  for (const [what, vars] of bad) test(what, () => expect(() => readLease(vars)).toThrow());
});

describe("lease: words", () => {
  test("canned traces speak their WORDS; a live trace gets the templates", () => {
    expect(MODELS.default.infoAt(7).spoken).toBe(WORDS.buggy[7]!.sentence);
    expect(MODELS.fixed!.infoAt(7).spoken).toBe(WORDS.fixed[7].sentence);
    expect(MODELS.fixed!.infoAt(3).spoken).toBe(WORDS.buggy[3]!.sentence);
    expect(MODELS.default.infoAt(0).readout).toBe("Init");
    expect(MODELS.default.infoAt(3).readout).toBe("Tick");
    expect(MODELS.default.infoAt(7).readout).toBe("Write(n1) · NoStaleWrite broken");
    expect(MODELS.fixed!.infoAt(7).readout).toBe("Write(n1)");
    expect(WORDS.position(0, 7)).toBe("Start");
    expect(WORDS.position(3, 7)).toBe("Step 3 of 7");
    const vars = { ...BASE, holder: "n2", expires: "3", token: "1", clock: "2", pc: '(n1 :> "idle" @@ n2 :> "leased")', mine: "(n1 :> 0 @@ n2 :> 1)" };
    const info = FIGURE.infoOf(readLease(vars), context(vars, { action: "Acquire(n2)" }));
    expect(info.spoken).toBe("Server 2 gets ticket 1, good until the clock hits 3.");
    const tick = { ...vars, clock: "3" };
    expect(FIGURE.infoOf(readLease(tick), context(tick, { action: "Tick" })).spoken).toBe("The clock hits 3 and ticket 1 expires.");
    const late = { ...BASE, holder: "n2", expires: "2", token: "2", clock: "1", pc: '(n1 :> "done" @@ n2 :> "done")', storage: "<<2, 1>>", mine: "(n1 :> 1 @@ n2 :> 2)" };
    expect(FIGURE.infoOf(readLease(late), context(late, { purpose: "counterexample", action: "Write(n1)" })).spoken).toBe("Server 1's changes arrive late and are saved after a newer ticket, so the tickets read 2, then 1.");
  });
});

describe("lease: in-flight paths", () => {
  test("a refused cart runs along its track to the stop, then sideways into its pocket", () => {
    const from: Pose = { move: { "cart-n1": [0, MID_DY, 0] }, on: {}, text: {} };
    const to: Pose = { move: { "cart-n1": [POCKET_DX, STOP_DY, 0] }, on: {}, text: {} };
    expect(betweenLease(from, to, 0)["cart-n1"]).toEqual([0, MID_DY, 0]);
    expect(betweenLease(from, to, 1)["cart-n1"]).toEqual([POCKET_DX, STOP_DY, 0]);
    for (let t = 0; t <= 1; t += 0.02) {
      const [x, y] = betweenLease(from, to, t)["cart-n1"]!;
      // Never off the track before the stop row: x stays 0 until y reaches the stop.
      if (y < STOP_DY - 1e-6) expect(x).toBe(0);
    }
  });
  test("every transition of both traces stays finite and lands on the next pose", () => {
    for (const model of [MODELS.default, MODELS.fixed!]) {
      for (let step = 0; step + 1 < model.count; step++) {
        const a = model.stateAt(step);
        const b = model.stateAt(step + 1);
        for (let t = 0; t <= 1; t += 0.05) for (const offset of Object.values(betweenLease(a, b, t))) expect(offset.every(Number.isFinite)).toBe(true);
        expect(betweenLease(a, b, 1)).toEqual(b.move);
      }
    }
  });
  test("the canned traces are the ones the words were written for", () => {
    expect(TRACES.buggy.states.map((state) => state.action)).toEqual(WORDS.buggy.map((step) => step.action));
    expect(TRACES["fixed-witness"].states.map((state) => state.action)).toEqual(WORDS.buggy.map((step) => step.action));
  });
});

describe('lease: the card (design/COPY.md "Fig 2 plate")', () => {
  test("one counter: Start, then Step n of 7, spoken `position: sentence`; readouts carry no counter", () => {
    for (const model of [MODELS.default, MODELS.fixed!]) {
      expect(Array.from({ length: model.count }, (_, step) => model.infoAt(step).position)).toEqual(["Start", ...Array.from({ length: 7 }, (_, i) => `Step ${i + 1} of 7`)]);
      for (let step = 0; step < model.count; step++) expect(model.infoAt(step).readout).not.toMatch(/step \d+ of|violated/i);
    }
    expect(spokenText(MODELS.default.infoAt(0), 0, MODELS.default.count)).toBe("Start: Neither server has a ticket yet, and nothing has been saved.");
    expect(MODELS.default.infoAt(7).readout).toBe("Write(n1) · NoStaleWrite broken");
  });
  test("card words: the variants' labels, captions and legends; the drawing label is the art's; no figure label", () => {
    expect(CARD.fig).toBeUndefined();
    expect(CARD.variants?.default.label).toBe("Save every change");
    expect(CARD.variants?.fixed?.label).toBe("Reject older tickets");
    expect(CARD.variants?.fixed?.caption).toBe(WORDS.captionFixed);
    expect(CARD.variants?.fixed?.keys).toEqual(["lit cartridge · server 1's save, still on its way", "closed shutter · a save that storage turned away"]);
    expect(CARD.hintTouch).toBe("USE THE BUTTONS TO STEP");
    expect(CARD.stageLabel).toBe("Late save example, 7 steps. Arrow keys step, Home and End jump to the ends, Space plays.");
    expect(ART.svg).toContain(`aria-label="${CARD.label}"`);
  });
  test("a live run of the real buggy spec (`lease.buggy-live`) speaks the live sentences, red only at its violation", () => {
    const spec = join(import.meta.dir, "spec");
    const model = modelFromLive(FIGURE, "buggy", check(readFileSync(join(spec, "buggy.tla"), "utf8"), readFileSync(join(spec, "buggy.cfg"), "utf8")), { spec: "Lease" });
    const last = model.count - 1;
    expect(model.infoAt(last).violated).toBe(true);
    expect(model.infoAt(last).readout).toBe(`${TRACES.buggy.states[last]!.action} · NoStaleWrite broken`);
    expect(model.infoAt(0).position).toBe("Start");
    for (let step = 0; step < model.count; step++) expect(model.infoAt(step).spoken).toMatch(/^[A-Z][^\n]+\.$/);
  });
});
