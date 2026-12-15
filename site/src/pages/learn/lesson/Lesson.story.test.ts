/**
 * The lesson component's `update` (a Story: Commands are data, resolved by hand) with the REAL checker
 * (testDriver `realCheck`): each engine effect becomes the right Command or event, the component walks the
 * same story as the engine alone (engine.ts, modelled in TLA+), and what Back/forward restores never waits
 * on a Command that did not come along.
 */
import { describe, expect, test } from "bun:test";
import { Effect, type Scope } from "effect";
import { Story } from "effect/ui/testing";

import { SCRIPT } from "./ch02.ts";
import { RunLessonCheck, StartLesson, WaitForChange } from "./commands.ts";
import { FINAL, TIMING, requestFor } from "./engine.ts";
import { Lesson, focusPrimary, restoreModel, scrollToValues } from "./Lesson.ts";
import { panelView } from "./panel.ts";
import { LessonEvents, LessonMessage, type LessonModel } from "./schema.ts";
import { Driver, realCheck } from "./testDriver.ts";

const PROPS = { slug: "02-nondeterminism" } as const;
const run = <A>(effect: Effect.Effect<A, never, Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));
const begin = () => Story.start(Lesson, PROPS);
type Cursor = ReturnType<typeof begin>;

interface Issued {
  readonly name: string;
  readonly args: unknown;
}
const pendingOf = (s: Cursor): ReadonlyArray<Issued> => s.pending.filter((entry) => entry.status === "running").map((entry) => entry.command as Issued);

/** Every event the chapter heard, in order (settle acknowledges each as it comes). */
const heardBy = new WeakMap<Cursor, Array<typeof LessonEvents.Type>>();
const heard = (s: Cursor): ReadonlyArray<typeof LessonEvents.Type> => heardBy.get(s) ?? [];
const acknowledge = (s: Cursor): void => {
  const events = s.current.emitted;
  const [first, ...rest] = events;
  if (first === undefined) return;
  heardBy.set(s, [...heard(s), ...events]);
  s.emitted(first, ...rest);
};

/** Answers every Command in flight as the browser would: checks with the real checker, waits elapse, focus lands. */
const settle = (s: Cursor, limit = 400): Cursor => {
  for (let round = 0; round < limit; round += 1) {
    acknowledge(s);
    const next = pendingOf(s)[0];
    if (next === undefined) return s;
    if (next.name === "tiger/lesson/RunLessonCheck") {
      const { id, request } = next.args as { readonly id: number; readonly request: Parameters<typeof realCheck>[0] };
      s.resolve(RunLessonCheck, LessonMessage.SucceededCheck({ id, result: realCheck(request) }));
    } else if (next.name === "WaitForChange") s.resolve(WaitForChange, LessonMessage.ElapsedWait({ token: (next.args as { readonly token: number }).token }));
    else if (next.name === "StartLesson") s.resolve(StartLesson, LessonMessage.StartedLesson());
    else if (next.name === focusPrimary.name) s.resolve(focusPrimary, { found: true });
    else if (next.name === scrollToValues.name) s.resolve(scrollToValues, { found: true });
    else throw new Error(`settle: no answer for ${next.name}`);
  }
  throw new Error("the lesson did not settle");
};

const press = (s: Cursor): Cursor => settle(s.send(LessonMessage.ClickedPrimary()));

describe("Lesson (Story, real checker)", () => {
  test("the first frame asks for nothing but to start; the first tap asks the checker for the sale", () =>
    run(
      Effect.gen(function* () {
        const s = yield* Story.make(Lesson, PROPS);
        s.expectExact(StartLesson).resolve(StartLesson, LessonMessage.StartedLesson());
        expect(s.model.mounted).toBe(true);
        expect(s.model.busy.kind).toBe("idle");
        s.send(LessonMessage.ClickedPrimary()).expectExact(RunLessonCheck.make({ id: 1, request: requestFor(SCRIPT, [], null) }));
        // "Checking" cannot be pressed twice: no second check.
        s.keepPending(RunLessonCheck).send(LessonMessage.ClickedPrimary());
        expect(pendingOf(s).map((entry) => entry.name)).toEqual(["tiger/lesson/RunLessonCheck"]);
        s.resolve(RunLessonCheck, LessonMessage.SucceededCheck({ id: 1, result: realCheck(requestFor(SCRIPT, [], null)) }));
        // The run plays: one wait per change, the first one shorter.
        s.expectExact(WaitForChange.make({ token: 1, ms: TIMING.first }));
        settle(s);
        expect(s.model.rest).toBe(true);
        expect(panelView(SCRIPT, s.model).say?.text).toBe("ttla found this run. It breaks the rule at step 4: the count is −1.");
      }),
    ));

  test("a stale wait does nothing: pausing replaces the clock, and resuming starts a new one", () =>
    run(
      Effect.gen(function* () {
        const s = yield* Story.make(Lesson, PROPS);
        s.resolve(StartLesson, LessonMessage.StartedLesson()).send(LessonMessage.ClickedPrimary());
        s.resolve(RunLessonCheck, LessonMessage.SucceededCheck({ id: 1, result: realCheck(requestFor(SCRIPT, [], null)) }));
        s.keepPending(WaitForChange).send(LessonMessage.ClickedPrimary());
        expect(s.model.paused).toBe(true);
        const before = s.model;
        s.resolve(WaitForChange, LessonMessage.ElapsedWait({ token: 1 }));
        expect(s.model).toEqual(before);
        s.send(LessonMessage.ClickedPrimary()).expectExact(WaitForChange.make({ token: 2, ms: TIMING.step }));
        settle(s);
        expect(s.model.rest).toBe(true);
      }),
    ));

  test("the reader's own line passes: Solved, once; Next chapter tells the chapter to go on", () =>
    run(
      Effect.gen(function* () {
        const s = yield* Story.make(Lesson, PROPS);
        settle(s);
        press(s);
        press(s);
        press(s);
        // A first wrong line, then a right one.
        settle(s.send(LessonMessage.ChangedDraft({ text: "TRUE" })));
        press(s);
        expect(s.model.beat).not.toBe(FINAL);
        settle(s.send(LessonMessage.ChangedDraft({ text: "tickets = 1" })));
        s.send(LessonMessage.ClickedPrimary());
        settle(s);
        expect(s.model.beat).toBe(FINAL);
        expect(heard(s)).toEqual([LessonEvents.Solved()]);
        // Swap buyers asks the checker nothing.
        s.send(LessonMessage.ClickedSwap());
        expect(pendingOf(s).some((entry) => entry.name === "tiger/lesson/RunLessonCheck")).toBe(false);
        settle(s);
        s.send(LessonMessage.ClickedPrimary()).emitted(LessonEvents.Next());
        expect(pendingOf(s)).toEqual([]);
      }),
    ));

  test("Show the fix gives focus to the primary, plays the worked fix and emits Viewed, once", () =>
    run(
      Effect.gen(function* () {
        const s = yield* Story.make(Lesson, PROPS);
        settle(s);
        press(s);
        s.send(LessonMessage.ClickedShowFix());
        expect(pendingOf(s).map((entry) => entry.name)).toContain(focusPrimary.name);
        settle(s);
        expect(s.model.beat).toBe(FINAL);
        expect(s.model.mode).toBe("demo");
        expect(heard(s)).toEqual([LessonEvents.Viewed()]);
      }),
    ));

  test("a picked candidate closes the list and gives focus to the primary; a typed Enter checks like the button", () =>
    run(
      Effect.gen(function* () {
        const s = yield* Story.make(Lesson, PROPS);
        settle(s);
        press(s);
        press(s);
        press(s);
        // Enter on an empty blank does nothing (the button says why it is off).
        s.send(LessonMessage.PressedEnterInBlank());
        expect(pendingOf(s)).toEqual([]);
        s.send(LessonMessage.ClickedPick());
        expect(panelView(SCRIPT, s.model).picks).not.toBeNull();
        s.send(LessonMessage.ClickedCandidate({ index: 0 }));
        expect(pendingOf(s).map((entry) => entry.name)).toEqual(["tiger/lesson/RunLessonCheck", focusPrimary.name]);
        settle(s);
        expect(panelView(SCRIPT, s.model).picks).toBeNull();
        settle(s.send(LessonMessage.ChangedDraft({ text: "tickets > 0" })).send(LessonMessage.PressedEnterInBlank()));
        expect(s.model.beat).toBe(FINAL);
        expect(heard(s)).toEqual([LessonEvents.Solved()]);
      }),
    ));

  test("the keyboard over the blank folds the drawing and scrolls the values line up, once", () => {
    const s = settle(begin());
    s.send(LessonMessage.FocusedBlank());
    expect(pendingOf(s)).toEqual([]);
    s.send(LessonMessage.ChangedKeyboard({ open: true })).expectExact(scrollToValues).resolve(scrollToValues, { found: true });
    s.send(LessonMessage.ChangedKeyboard({ open: true }));
    expect(pendingOf(s)).toEqual([]);
    s.send(LessonMessage.BlurredBlank());
    expect(s.model.keyboard && s.model.blankFocused).toBe(false);
  });

  test("a failed check says why and Retry asks the same check again", () => {
    const s = settle(begin());
    s.send(LessonMessage.ClickedPrimary());
    s.resolve(RunLessonCheck, LessonMessage.FailedCheck({ id: 1, message: "the worker did not load", retry: true }));
    const view = panelView(SCRIPT, s.model);
    expect(view.layer).toBe("failed");
    expect(view.primary.label).toBe("Retry");
    s.send(LessonMessage.ClickedPrimary()).expectExact(RunLessonCheck.make({ id: 2, request: requestFor(SCRIPT, [], null) }));
    settle(s);
    expect(s.model.rest).toBe(true);
  });

  test("the component walks the same story as the engine alone", () => {
    const s = settle(begin());
    const d = new Driver(SCRIPT);
    for (const step of [press, press, press] as const) {
      step(s);
      d.press().settle();
    }
    settle(s.send(LessonMessage.ChangedDraft({ text: "tickets = 1" })));
    press(s);
    d.send({ kind: "draft", text: "tickets = 1" }).press().settle();
    expect(heard(s)).toEqual([LessonEvents.Solved()]);
    const engine = (state: LessonModel | Driver["state"]) => ({ beat: state.beat, mode: state.mode, lines: state.lines, answer: state.answer, outcome: state.outcome, shown: state.shown, reported: state.reported, results: state.results });
    expect(engine(s.model)).toEqual(engine(d.state));
  });
});

describe("restore (what Back and forward bring back)", () => {
  const stories = (): ReadonlyArray<Driver> => {
    const reader = new Driver(SCRIPT);
    reader.press().settle().press().settle().press().settle();
    reader.send({ kind: "draft", text: "TRUE" }).press().settle();
    reader.send({ kind: "draft", text: "tickets = 1" }).press().settle();
    const demo = new Driver(SCRIPT);
    demo.press().settle().send({ kind: "fix" });
    demo.settle();
    return [reader, demo];
  };

  test("every state the lesson reaches comes back with nothing in flight and a way forward", () => {
    const states = stories().flatMap((d) => d.states);
    expect(states.some((state) => state.busy.kind === "checking")).toBe(true);
    expect(states.some((state) => state.timer !== 0)).toBe(true);
    for (const state of states) {
      const restored = restoreModel({ ...state, keyboard: true, blankFocused: true, mounted: true, figureNote: "x" });
      expect(restored.timer).toBe(0);
      expect(restored.busy.kind).not.toBe("checking");
      expect(restored.mounted).toBe(false);
      const view = panelView(SCRIPT, restored);
      // A way forward: the primary acts, or the blank takes the reader's line.
      expect(!view.primary.disabled || view.lines?.blank?.editable === true).toBe(true);
      if (view.primary.disabled) continue;
      // And it goes on from there with the real checker.
      const d = new Driver(SCRIPT);
      d.state = restored;
      d.press().settle();
    }
  });

  test("a check in flight comes back as a failure the reader retries; a playing run comes back paused", () => {
    const d = new Driver(SCRIPT);
    d.press();
    const checking = restoreModel({ ...d.state, keyboard: false, blankFocused: false, mounted: true, figureNote: null });
    expect(checking.busy.kind).toBe("failed");
    expect(panelView(SCRIPT, checking).primary.label).toBe("Retry");
    d.deliver();
    const playing = restoreModel({ ...d.state, keyboard: false, blankFocused: false, mounted: true, figureNote: null });
    expect(playing.paused).toBe(true);
    expect(panelView(SCRIPT, playing).primary.label).toBe("Play the rest");
  });
});
