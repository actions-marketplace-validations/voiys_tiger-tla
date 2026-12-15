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
import { LESSON_COPY } from "./script.ts";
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

  test("the checker fails: plain words (no raw error, no checker box), Retry re-runs the same spec, then the lesson goes on", () => {
    const d = new Driver(SCRIPT).press();
    const first = d.checks.shift();
    if (first === undefined) throw new Error("no check");
    // What RunLessonCheck sends for a worker that did not load (commands.ts): the plain sentence, never the raw error.
    d.send({ kind: "failed", id: first.id, message: LESSON_COPY.checkerFailed.boot, retry: true });
    let view = d.view();
    expect(view.layer).toBe("failed");
    expect(view.say?.text).toBe("ttla could not run. The checker did not load. Check your connection and try again.");
    expect(view.detail).toBeNull();
    expect(view.primary).toEqual({ label: "Retry", disabled: false, why: null });
    expect(view.announce).toBe(view.say?.text ?? "");
    expect(view.secondary).toEqual([]);
    d.press();
    expect(d.asked).toHaveLength(2);
    expect(d.asked[1]).toEqual(first.request);
    d.settle();
    view = d.view();
    expect(view.say?.text).toBe("ttla found this run. It breaks the rule at step 4: the count is \u22121.");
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
    // While the run plays, only Skip is on offer.
    expect(d.view().secondary).toEqual([{ id: "skip", label: "Skip to the end" }]);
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

describe("round 2", () => {
  test("a leading /\\ typed into the blank is dropped before the line goes into the spec", () => {
    const d = atBlank();
    d.send({ kind: "draft", text: "  /\\ tickets > 0" });
    expect(d.state.answer).toBe("tickets > 0");
    expect(d.view().lines?.blank?.value).toBe("  /\\ tickets > 0");
    d.press().settle();
    expect(d.state.beat).toBe(FINAL);
    expect(d.reports).toEqual(["solved"]);
    const bare = atBlank().send({ kind: "draft", text: "/\\ " });
    expect(bare.view().primary).toEqual({ label: "Check my change", disabled: true, why: SCRIPT.emptyBlank });
  });

  test("Write it yourself: after Show the fix, back to the blank; Viewed until the reader's own line passes", () => {
    const d = new Driver(SCRIPT).press().settle().send({ kind: "fix" }).settle();
    expect(d.state.beat).toBe(FINAL);
    expect(d.view().secondary.map((action) => action.id)).toEqual(["swap", "write"]);
    d.send({ kind: "write" });
    expect(d.focusPrimary.length).toBe(2);
    let view = d.view();
    expect(d.state.mode).toBe("reader");
    expect(view.layer).toBe("write");
    expect(view.lines?.blank).toEqual({ prefix: "  /\\ ", value: "", editable: true });
    expect(view.primary).toEqual({ label: "Check my change", disabled: true, why: SCRIPT.emptyBlank });
    expect(view.secondary.map((action) => action.id)).toEqual(["pick", "fix"]);
    expect(d.state.shown?.lit).toBe(false);
    expect(view.values.map((part) => `${part.name} ${part.value}`).join(" · ")).toBe("tickets 0 · alice buying · bob done");
    expect(d.reports).toEqual(["viewed"]);
    d.send({ kind: "draft", text: "tickets >= 0" }).press().settle();
    expect(d.reports).toEqual(["viewed"]);
    d.send({ kind: "draft", text: 'bob /= "done"' }).press().settle();
    view = d.view();
    expect(d.state.beat).toBe(FINAL);
    expect(view.claims.map((claim) => claim.tag.text)).toEqual(["Checked", "Solved"]);
    expect(d.reports).toEqual(["viewed", "solved"]);
    expectNoStale(d);
  });

  test("the step buttons: back through a finished run shows that change again; the primary keeps its job", () => {
    const d = new Driver(SCRIPT).press().settle();
    let view = d.view();
    expect(view.steps).toEqual({ counter: "4 of 4", on: true, back: true, forward: false });
    d.send({ kind: "seek", step: 3 });
    view = d.view();
    expect(view.layer).toBe("play");
    expect(view.steps).toEqual({ counter: "3 of 4", on: true, back: true, forward: true });
    expect(view.say?.text).toBe("Alice bought it. The mark ' means the count after this step.");
    expect(view.lines?.before[0]?.text).toBe("  /\\ tickets' = tickets - 1");
    expect(view.primary).toEqual({ label: "Try it for Bob", disabled: false, why: null });
    expect(view.announce).toBe("3 of 4: Alice bought it. The mark ' means the count after this step.");
    d.send({ kind: "seek", step: 0 });
    expect(d.view().steps).toEqual({ counter: "Start", on: true, back: false, forward: true });
    d.send({ kind: "seek", step: 4 });
    view = d.view();
    expect(view.layer).toBe("rest");
    expect(view.say?.text).toBe("ttla found this run. It breaks the rule at step 4: the count is \u22121.");
    // Before any run, and on a still (after an edit), the buttons keep their place but are off.
    expect(new Driver(SCRIPT).view().steps).toEqual({ counter: "Start", on: false, back: false, forward: false });
    expect(atBlank().send({ kind: "draft", text: "x" }).view().steps.on).toBe(false);
  });

  test("stepping pauses a running run; stepping during the demo's hold pauses the demo", () => {
    const d = new Driver(SCRIPT).press();
    d.deliver();
    d.fire();
    d.send({ kind: "seek", step: 0 });
    expect(d.state.paused).toBe(true);
    expect(d.view().primary.label).toBe("Play the rest");
    const demo = new Driver(SCRIPT).press().settle().send({ kind: "fix" });
    demo.deliver();
    demo.deliver();
    while (demo.state.shown?.play === "running") demo.fire();
    expect(demo.state.rest).toBe(true);
    demo.send({ kind: "seek", step: 1 });
    expect(demo.state.paused).toBe(true);
    while (demo.timers.length > 0) demo.fire();
    expect(demo.state.beat).toBe("bob");
    demo.press().settle();
    expect(demo.state.beat).toBe(FINAL);
  });
});


describe("Skip (LessonEngine.tla `Skip`)", () => {
  test("jumps the playing run to its end: its words at once, and the timer it was waiting on is stale", () => {
    const d = new Driver(SCRIPT).press();
    d.deliver();
    expect(d.state.shown?.play).toBe("running");
    const waiting = d.timers.length;
    d.send({ kind: "skip" });
    expect(d.state.shown?.play).toBe("done");
    expect(d.state.shown?.step).toBe((d.state.shown?.run.steps.length ?? 0) - 1);
    expect(d.state.rest).toBe(true);
    expect(d.view().say?.text).toBe("ttla found this run. It breaks the rule at step 4: the count is −1.");
    expect(d.view().secondary.some((action) => action.id === "skip")).toBe(false);
    // The old timer fires into nothing.
    const before = d.state;
    for (let fired = 0; fired < waiting; fired += 1) d.fire();
    expect(d.state).toEqual(before);
  });

  test("in Show the fix, skipping each run still tells the whole story to the pass, and Viewed", () => {
    const d = new Driver(SCRIPT).press().settle().send({ kind: "fix" });
    for (let round = 0; round < 50 && d.state.beat !== FINAL; round += 1) {
      if (d.checks.length > 0) d.deliver();
      else if (d.state.shown?.play === "running") d.send({ kind: "skip" });
      else d.fire();
    }
    d.settle();
    expect(d.state.beat).toBe(FINAL);
    expect(d.reports).toEqual(["viewed"]);
  });

  test("at rest it is not offered and does nothing; while paused it ends the run and unpauses", () => {
    const d = new Driver(SCRIPT).press().settle();
    const rest = d.state;
    d.send({ kind: "skip" });
    expect(d.state).toBe(rest);
    const p = new Driver(SCRIPT).press();
    p.deliver();
    p.press(); // Pause
    expect(p.state.paused).toBe(true);
    p.send({ kind: "skip" });
    expect(p.state.paused).toBe(false);
    expect(p.state.shown?.play).toBe("done");
  });
});
