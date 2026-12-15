/**
 * The drawing (FIGURES.ticket, through the registry, as the shared figure host loads it) against every run the lesson
 * shows: the reader's way, "Show the fix", every row of the brief's table, and the stills an edit leaves.
 * Each must pose and describe every step without throwing, red only on a real counterexample's last state,
 * and the figure's own sentence is what a non-canonical change says.
 */
import { beforeAll, describe, expect, test } from "bun:test";

import { FIGURES, type FigureModule } from "../../../figures/registry.ts";
import { modelFromTrace } from "../../../figures/runtime/trace.ts";
import { SCRIPT } from "./ch02.ts";
import { requestFor } from "./engine.ts";
import { panelView, type FigureWords } from "./panel.ts";
import { counterexampleOf, traceOfRun, type Run } from "./runs.ts";
import { Driver, realCheck } from "./testDriver.ts";

let figure: NonNullable<FigureModule["FIGURE"]>;

beforeAll(async () => {
  const entry = FIGURES[SCRIPT.figure.id];
  if (entry === undefined) throw new Error(`FIGURES.${SCRIPT.figure.id} is not registered`);
  const module = await entry.module();
  if (module.FIGURE === undefined) throw new Error("the figure exports no FIGURE");
  figure = module.FIGURE;
});

const draw = (run: Run, kind: "buggy" | "fixed") => {
  const model = modelFromTrace(figure, traceOfRun(run, SCRIPT.figure.id, "LastTicket", kind));
  return Array.from({ length: model.count }, (_, step) => ({ pose: model.stateAt(step), info: model.infoAt(step) }));
};

const words: FigureWords = (run, step, kind) => draw(run, kind)[step]?.info.spoken ?? null;

const everyRun = (d: Driver): ReadonlyArray<{ readonly run: Run; readonly kind: "buggy" | "fixed" }> => {
  const seen = new Map<Run, "buggy" | "fixed">();
  for (const state of d.states) if (state.shown !== null) seen.set(state.shown.run, state.shown.kind);
  return [...seen].map(([run, kind]) => ({ run, kind }));
};

describe("the ticket figure draws every run the lesson shows", () => {
  test("the reader's way, with wrong answers, a pass and a swap", () => {
    const d = new Driver(SCRIPT).press().settle().press().settle().press().settle();
    for (const line of ["TRUE", "tickets >= 0", "tickets > 1", "tickets >", "tickets > 0"]) d.send({ kind: "draft", text: line }).press().settle();
    d.send({ kind: "swap" }).settle();
    const runs = everyRun(d);
    expect(runs.length).toBeGreaterThan(6);
    for (const { run, kind } of runs) {
      const frames = draw(run, kind);
      frames.forEach((frame, step) => {
        const red = run.kind === "counterexample" && step === run.violatedAt;
        expect(frame.info.violated, `${run.steps.map((s) => s.action).join(",")} step ${step}`).toBe(red);
        expect(frame.pose.on.lamp === true).toBe(red);
      });
    }
  });

  test("Show the fix", () => {
    const d = new Driver(SCRIPT).press().settle().send({ kind: "fix" }).settle();
    for (const { run, kind } of everyRun(d)) expect(() => draw(run, kind)).not.toThrow();
  });

  test("every counterexample in the brief's table", () => {
    for (const answer of [null, "tickets >= 0", "TRUE", 'alice = "buying"']) {
      const result = realCheck(requestFor(SCRIPT, answer === null ? [] : ["bob"], answer));
      const frames = draw(counterexampleOf(result), "buggy");
      expect(frames.at(-1)?.info.violated).toBe(true);
    }
  });

  test("a change outside the canonical run says the figure's own sentence; the canonical run keeps the brief's captions", () => {
    const d = new Driver(SCRIPT).press().settle().press().settle();
    const example = panelView(SCRIPT, { ...d.state, rest: false, shown: d.state.shown === null ? null : { ...d.state.shown, step: 3, play: "running" } }, words);
    expect(example.say?.text).toBe("Alice bought it. The count is 0.");
    const sale = new Driver(SCRIPT).press();
    sale.deliver();
    sale.fire().fire();
    const canonical = panelView(SCRIPT, sale.state, words);
    expect(canonical.say?.text).toBe("Bob saw it too. Still one left.");
  });
});
