/**
 * The engine's transitions under every interleaving the brief names (the TLA+ model's invariants, as tests):
 * a check in flight while the reader edits, taps again, starts "Show the fix", or the checker fails; a
 * timer that fires after a pause or an edit; the reader taking the drawing; progress at most once per level.
 * Checks are answered by the real checker, at the moment each test chooses.
 */
import { describe, expect, test } from "bun:test";

import { SCRIPT } from "./ch02.ts";
import { FINAL, isMoving, keyOf, step } from "./engine.ts";
import { panelView } from "./panel.ts";
import { Driver, realCheck } from "./testDriver.ts";

/** A driver at the reader's blank (after the sale, Bob's guard and the Bob-first break). */
const atBlank = (): Driver => new Driver(SCRIPT).press().settle().press().settle().press().settle();

/** The invariant of the model: a result on screen is for the spec on screen. */
const expectNoStale = (d: Driver): void => {
  d.states.forEach((state, index) => {
    if (state.shown?.lit === true) expect(state.shown.key, `state ${index}: the lit run belongs to the spec in force`).toBe(keyOf(state));
    if (state.results !== null && state.busy.kind === "idle" && state.shown?.lit === true) expect(state.results.key, `state ${index}: results`).toBe(keyOf(state));
    if (state.outcome !== null) expect(state.results?.key, `state ${index}: the outcome is for the spec in force`).toBe(keyOf(state));
  });
};

describe("a check in flight", () => {
  test("is not requested before the first tap, and cannot be started twice", () => {
    const d = new Driver(SCRIPT);
    expect(d.asked).toHaveLength(0);
    d.press().press().press();
    expect(d.asked).toHaveLength(1);
    expect(d.view().primary).toEqual({ label: "Checking", disabled: true, why: null });
  });

  test("an edit drops it: the answer for the old line never lights anything", () => {
    const d = atBlank();
    d.send({ kind: "draft", text: "TRUE" }).press();
    expect(d.checks).toHaveLength(1);
    d.send({ kind: "draft", text: "tickets > 0" });
    expect(d.state.busy.kind).toBe("idle");
    expect(d.view().primary).toEqual({ label: "Check my change", disabled: false, why: null });
    const before = d.state;
    d.deliver(); // the answer for TRUE arrives late
    expect(d.state).toBe(before);
    expect(d.view().say).toBeNull();
    expect(d.state.shown?.lit).toBe(false);
    d.press().settle();
    expect(d.state.beat).toBe(FINAL);
    expectNoStale(d);
  });

  test("clearing the blank while a check runs: dropped, and the button says why it cannot check", () => {
    const d = atBlank();
    d.send({ kind: "draft", text: "TRUE" }).press().send({ kind: "draft", text: "" });
    d.deliver();
    expect(d.view().primary).toEqual({ label: "Check my change", disabled: true, why: SCRIPT.emptyBlank });
    expect(d.view().say).toBeNull();
    expectNoStale(d);
  });

  test('"Show the fix" while it runs: the old answer is dropped and the worked example plays to the end', () => {
    const d = atBlank();
    d.send({ kind: "draft", text: "TRUE" }).press();
    const stale = d.checks.shift();
    d.send({ kind: "fix" });
    expect(d.state.mode).toBe("demo");
    if (stale === undefined) throw new Error("no stale check");
    const before = d.state;
    d.send({ kind: "checked", id: stale.id, result: realCheck(stale.request) });
    expect(d.state).toBe(before);
    d.settle();
    expect(d.state.beat).toBe(FINAL);
    expect(d.reports).toEqual(["viewed"]);
    expectNoStale(d);
  });

  test("a pick while a check runs replaces it", () => {
    const d = atBlank();
    d.send({ kind: "draft", text: "TRUE" }).press();
    d.send({ kind: "pick" }).send({ kind: "choose", index: 1 });
    expect(d.checks).toHaveLength(2);
    d.deliver(); // TRUE: dropped
    expect(d.state.busy.kind).toBe("checking");
    d.settle();
    expect(d.state.beat).toBe(FINAL);
    expect(d.reports).toEqual(["solved"]);
    expectNoStale(d);
  });

  test("the checker fails: the real error, Retry re-runs the same spec, then the lesson goes on", () => {
    const d = new Driver(SCRIPT).press();
    const first = d.checks.shift();
    if (first === undefined) throw new Error("no check");
    d.send({ kind: "failed", id: first.id, message: "tiger-tla worker error: failed to load /worker.js", retry: true });
    let view = d.view();
    expect(view.layer).toBe("failed");
    expect(view.say?.text).toBe("ttla could not run.");
    expect(view.detail).toBe("tiger-tla worker error: failed to load /worker.js");
    expect(view.primary).toEqual({ label: "Retry", disabled: false, why: null });
    expect(view.announce).toBe("ttla could not run. tiger-tla worker error: failed to load /worker.js");
    expect(view.secondary).toEqual([]);
    d.press();
    expect(d.asked).toHaveLength(2);
    expect(d.asked[1]).toEqual(first.request);
    d.settle();
    view = d.view();
    expect(view.say?.text).toBe("ttla found this run. It breaks the rule at step 4: the count is -1.");
  });

  test("a failure for a check that was already dropped changes nothing", () => {
    const d = atBlank();
    d.send({ kind: "draft", text: "TRUE" }).press();
    const old = d.checks.shift();
    d.send({ kind: "draft", text: "tickets > 1" });
    if (old === undefined) throw new Error("no check");
    const before = d.state;
    d.send({ kind: "failed", id: old.id, message: "boom", retry: true });
    expect(d.state).toBe(before);
  });

  test("Bob's guard fails while the whole graph is fetched: Retry asks again for the graph, not the verdict", () => {
    const d = new Driver(SCRIPT).press().settle().press();
    d.deliver(); // the verdict
    const graph = d.checks.shift();
    if (graph === undefined) throw new Error("no graph check");
    expect(graph.request.cfg).not.toContain("INVARIANT");
    d.send({ kind: "failed", id: graph.id, message: "boom", retry: true }).press();
    expect(d.asked.at(-1)).toEqual(graph.request);
    d.settle();
    expect(d.view().say?.text).toBe("Alice buys first. Bob can't buy at 0.");
  });
});

describe("timers", () => {
  test("pause stops the run, a timer from before the pause is stale, resume goes on", () => {
    const d = new Driver(SCRIPT).press();
    d.deliver();
    d.fire().fire();
    const at = d.state.shown?.step;
    d.press(); // pause
    expect(d.view().primary.label).toBe("Play the rest");
    while (d.timers.length > 0) d.fire();
    expect(d.state.shown?.step).toBe(at);
    d.press(); // resume
    expect(d.view().primary.label).toBe("Pause");
    d.fire();
    expect(d.state.shown?.step).toBe((at ?? 0) + 1);
    expect(isMoving(d.state)).toBe(true);
  });

  test("an edit while the reader's counterexample plays stops it and clears it", () => {
    const d = atBlank();
    d.send({ kind: "draft", text: "TRUE" }).press();
    d.deliver();
    expect(d.state.shown?.play).toBe("running");
    const pending = d.timers.length;
    d.send({ kind: "draft", text: "TRUE " });
    expect(d.state.shown?.lit).toBe(false);
    for (let index = 0; index < pending; index += 1) d.fire();
    expect(d.state.shown?.lit).toBe(false);
    expect(d.view().say).toBeNull();
    expectNoStale(d);
  });

  test("the reader takes the drawing: a running play stops where they put it", () => {
    const d = new Driver(SCRIPT).press();
    d.deliver();
    d.fire();
    d.send({ kind: "seek", step: 3 });
    expect(d.state.shown?.step).toBe(3);
    expect(d.state.paused).toBe(true);
    expect(d.view().primary.label).toBe("Play the rest");
    d.send({ kind: "seek", step: 4 });
    expect(d.state.rest).toBe(true);
    expect(d.view().primary.label).toBe("Try it for Bob");
  });
});

describe("the rules the model checks", () => {
  test('"Let Bob buy first" refuses to replay a counterexample of another spec', () => {
    const d = new Driver(SCRIPT).press().settle().press().settle();
    const forged = { ...d.state, results: d.state.results === null ? null : { ...d.state.results, key: "another spec" } };
    expect(() => step(SCRIPT, forged, { kind: "primary" })).toThrow("not for the spec in force");
  });

  test("a line break is refused: the button says why and nothing is checked", () => {
    const d = atBlank();
    const asked = d.asked.length;
    d.send({ kind: "draft", text: "tickets > 0\n/\\ TRUE" }).press();
    expect(d.asked).toHaveLength(asked);
    expect(d.view().primary).toEqual({ label: "Check my change", disabled: true, why: SCRIPT.oneLine });
  });

  test("progress is reported at most once per level", () => {
    const d = atBlank();
    const already = { ...d.state, reported: { viewed: false, solved: true } };
    d.state = already;
    d.send({ kind: "draft", text: "tickets > 0" }).press().settle();
    expect(d.state.beat).toBe(FINAL);
    expect(d.reports).toEqual([]);
  });

  test("Show the fix is offered only after the first run has played, and never on the pass", () => {
    const d = new Driver(SCRIPT);
    expect(d.view().secondary).toEqual([]);
    d.press();
    d.deliver();
    expect(d.view().secondary).toEqual([]);
    d.settle();
    expect(d.view().secondary.map((action) => action.id)).toEqual(["fix"]);
    d.press().settle().press().settle().send({ kind: "draft", text: "tickets > 0" }).press().settle();
    expect(d.view().secondary.map((action) => action.id)).toEqual(["swap"]);
    d.send({ kind: "fix" });
    expect(d.state.mode).toBe("reader");
  });

  test("every state of a full run has a way forward (a button that does something, a check coming, or a timer)", () => {
    const d = atBlank();
    d.send({ kind: "draft", text: "TRUE" }).press().settle().send({ kind: "pick" }).send({ kind: "choose", index: 2 }).settle();
    d.send({ kind: "draft", text: "tickets > 0" }).press().settle();
    d.states.forEach((state, index) => {
      const view = panelView(SCRIPT, state);
      const forward = !view.primary.disabled || state.busy.kind === "checking" || state.timer !== 0 || view.lines?.blank?.editable === true;
      expect(forward, `state ${index} (${view.layer}) has no way forward`).toBe(true);
    });
  });
});
