/**
 * The lesson's view (a Scene: the real view, driven the way a reader drives it) with the REAL checker
 * (testDriver `realCheck`). A Scene runs nothing, so each Command is answered by hand (`settle`) and each
 * mount the view starts is named. The drawing mount's args are the run on screen: a `Driver` (the engine
 * alone, same events) says which run and step the view rendered.
 */
import { describe, expect, test } from "bun:test";
import { Effect, type Scope } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { VirtualKeyboard } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";

import { AttachFigure } from "../../../components/ui/FigureHost.ts";
import { TrackOverflow } from "../../../components/ui/TrackOverflow.ts";
import { SCRIPT } from "./ch02.ts";
import { KeepLesson, RunLessonCheck, StartLesson, WaitForChange } from "./commands.ts";
import { requestFor } from "./engine.ts";
import { Lesson, focusPrimary, scrollToValues } from "./Lesson.ts";
import { restingForm } from "./restore.ts";
import { traceOfRun } from "./runs.ts";
import { LessonMessage } from "./schema.ts";
import { Driver } from "./testDriver.ts";

const PROPS = { slug: "02-nondeterminism" } as const;
const run = <A>(effect: Effect.Effect<A, never, Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));

type Scene = HtmlScene.Steps<typeof Lesson>;
/** The scene, and the engine alone fed the same events (it knows the run on screen). */
interface Harness {
  readonly s: Scene;
  readonly d: Driver;
}

const ls = (name: string) => Locator.attr("data-ls", name);
const PRIMARY = ls("primary");
const BLANK = HtmlLocator.label("Your condition");
const ROOT = Locator.className("ls-root");

/** The `pre` regions of the full spec (`TrackOverflow`), in document order: the same four for the whole lesson. */
const scrollRegion = (index: number) => Locator.make(`scroll region #${index}`, (root) => Locator.all(root, Locator.attr("data-scroll-region")).slice(index, index + 1));

/** The drawing's mount: the shared figure host, told the run on screen as a trace and its step. */
const drawingMount = (d: Driver) => {
  const drawing = d.view().drawing;
  if (drawing === null) throw new Error("the lesson always shows a run on the drawing");
  const live = traceOfRun(drawing.run, SCRIPT.figure.id, SCRIPT.spec.file.replace(/\.tla$/, ""), drawing.kind);
  return AttachFigure({ id: SCRIPT.figure.id as "ticket", load: "eager", plate: false, stageLabel: SCRIPT.figure.label, step: drawing.step, live });
};

/** The drawing mount the view is running now (the run and step the view rendered); it is re-rendered with every change. */
const nameMounts = ({ s, d }: Harness): void => {
  s.expectMount(drawingMount(d));
};

/** The spec's scroll regions and the keyboard's band: mounts that start with the first frame and stay for the lesson. */
const nameFirstMounts = ({ s, d }: Harness): void => {
  s.expectMount(VirtualKeyboard.TrackKeyboard());
  // This tab's memory of the lesson: live once the lesson has started, keeping the engine's resting state.
  s.expectMount(KeepLesson({ slug: SCRIPT.slug, live: true, state: restingForm(d.state) }));
  s.all(Locator.attr("data-scroll-region")).forEach((_, index) => s.mounted(scrollRegion(index), TrackOverflow));
};

/** The first frame: what the server renders, with every Command and mount of `init` still waiting. */
const first = (): Effect.Effect<Harness, never, Scope.Scope> =>
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(Lesson, PROPS);
    return { s, d: new Driver(SCRIPT) };
  });

/** The lesson started: the controls are live and the mounts are named. */
const started = (): Effect.Effect<Harness, never, Scope.Scope> =>
  Effect.gen(function* () {
    const h = yield* first();
    h.s.resolve(StartLesson, LessonMessage.StartedLesson({ saved: null }));
    nameFirstMounts(h);
    nameMounts(h);
    return h;
  });

interface Issued {
  readonly name: string;
  readonly args: unknown;
}
const pendingOf = (s: Scene): ReadonlyArray<Issued> => s.pending.filter((entry) => entry.status === "running").map((entry) => entry.command as Issued);

/** Answers every Command in flight as the browser would: checks with the real checker, waits elapse, focus lands. */
const settle = (h: Harness, limit = 400): Harness => {
  const { s, d } = h;
  for (let round = 0; round < limit; round += 1) {
    const events = s.current.emitted;
    const [head, ...rest] = events;
    if (head !== undefined) s.emitted(head, ...rest);
    const next = pendingOf(s)[0];
    if (next === undefined) {
      nameMounts(h);
      return h;
    }
    if (next.name === "tiger/lesson/RunLessonCheck") {
      const { id } = next.args as { readonly id: number };
      expect(d.checks[0]?.id).toBe(id);
      s.resolve(RunLessonCheck, LessonMessage.SucceededCheck({ id, result: d.deliver() }));
    } else if (next.name === "WaitForChange") {
      const { token } = next.args as { readonly token: number };
      expect(d.timers[0]?.token).toBe(token);
      d.fire();
      s.resolve(WaitForChange, LessonMessage.ElapsedWait({ token }));
    } else if (next.name === focusPrimary.name) s.resolve(focusPrimary, { found: true });
    else if (next.name === scrollToValues.name) s.resolve(scrollToValues, { found: true });
    else throw new Error(`settle: no answer for ${next.name}`);
    nameMounts(h);
  }
  throw new Error("the lesson did not settle");
};

/** A tap on the primary, then the checker and the clock answer until the lesson rests. */
const press = (h: Harness): Harness => {
  h.s.click(PRIMARY);
  h.d.press();
  return settle(h);
};

/** The blank beat: the sale ran, Bob's turn ran, and the reader holds the pen. */
const atBlank = (): Effect.Effect<Harness, never, Scope.Scope> =>
  Effect.gen(function* () {
    const h = yield* started();
    press(h);
    press(h);
    press(h);
    return h;
  });

describe("Lesson (Scene, real checker)", () => {
  test("the served frame is inert and not mounted; starting the lesson brings the body and the step row alive", () =>
    run(
      Effect.gen(function* () {
        const { s } = yield* first();
        s.expect(ROOT).toHaveAttribute("data-mounted", false)
          .expect(Locator.className("ls-body")).toHaveAttribute("inert")
          .expect(Locator.className("ls-steps")).toHaveAttribute("inert")
          .expect(PRIMARY).toHaveText("Run the sale");
        const h = { s, d: new Driver(SCRIPT) };
        s.resolve(StartLesson, LessonMessage.StartedLesson({ saved: null }));
        nameFirstMounts(h);
        nameMounts(h);
        s.expect(ROOT).toHaveAttribute("data-mounted")
          .expect(Locator.className("ls-body")).toHaveAttribute("inert", false)
          .expect(Locator.className("ls-steps")).toHaveAttribute("inert", false)
          .expect(PRIMARY).toHaveText("Run the sale");
      }),
    ));

  test("the primary is one button across beats: Checking while the checker runs, then the next beat's words", () =>
    run(
      Effect.gen(function* () {
        const h = yield* started();
        const { s, d } = h;
        s.expect(ls("primary")).toHaveCount(1);
        s.click(PRIMARY).expectExact(RunLessonCheck.make({ id: 1, request: requestFor(SCRIPT, [], null) }));
        d.press();
        s.expect(PRIMARY).toHaveText("Checking").expect(PRIMARY).toHaveAttribute("aria-disabled", "true");
        settle(h);
        s.expect(ls("primary")).toHaveCount(1).expect(PRIMARY).toHaveText("Try it for Bob").expect(PRIMARY).toHaveAttribute("aria-disabled", false);
      }),
    ));

  test("typing in the blank shows the draft; an empty blank says why the primary is off; Enter checks like the button", () =>
    run(
      Effect.gen(function* () {
        const h = yield* atBlank();
        const { s, d } = h;
        s.expect(ls("blank")).toHaveAttribute("hidden", false);
        // Off until there is text, and it says why: the hint is the button's description.
        s.expect(PRIMARY).toHaveAttribute("aria-disabled", "true").expect(PRIMARY).toHaveAttribute("aria-describedby", `ls-${SCRIPT.slug}-why`);
        s.expect(ls("why")).toHaveText("Type a condition in the blank, or pick one.").expect(ls("why")).toHaveAttribute("hidden", false);
        s.type(BLANK, "tickets > 0").expect(BLANK).toHaveValue("tickets > 0");
        d.send({ kind: "draft", text: "tickets > 0" });
        s.expect(PRIMARY).toHaveAttribute("aria-disabled", false).expect(ls("why")).toHaveAttribute("hidden");
        s.keydown(BLANK, "Enter").expectDefaultPrevented();
        d.press();
        const check = d.checks[0];
        expect(check).toBeDefined();
        s.expectExact(RunLessonCheck.make({ id: check?.id ?? 0, request: check?.request ?? requestFor(SCRIPT, [], null) }));
        s.expect(PRIMARY).toHaveText("Checking");
        settle(h);
      }),
    ));

  test("the step buttons are off before a run; after the sale Back steps back and Forward is off at the end", () =>
    run(
      Effect.gen(function* () {
        const h = yield* started();
        const { s, d } = h;
        const back = ls("back");
        const forward = ls("forward");
        s.expect(back).toHaveAttribute("data-off").expect(forward).toHaveAttribute("data-off");
        s.expect(back).toHaveAttribute("aria-label", "Previous change").expect(forward).toHaveAttribute("aria-label", "Next change");
        press(h);
        s.expect(ls("counter")).toHaveText("4 of 4")
          .expect(back).toHaveAttribute("data-off", false).expect(back).toHaveAttribute("aria-disabled", false)
          .expect(forward).toHaveAttribute("aria-disabled", "true");
        s.click(back);
        d.send({ kind: "seek", step: 3 });
        nameMounts(h);
        s.expect(ls("counter")).toHaveText("3 of 4").expect(forward).toHaveAttribute("aria-disabled", false);
        s.click(forward);
        d.send({ kind: "seek", step: 4 });
        nameMounts(h);
        s.expect(ls("counter")).toHaveText("4 of 4").expect(forward).toHaveAttribute("aria-disabled", "true");
      }),
    ));

  test("the drawing mount follows the run on screen, and a step on the drawing moves the lesson to it", () =>
    run(
      Effect.gen(function* () {
        const h = yield* started();
        const { s, d } = h;
        // Before a run: the start, not lit.
        expect(d.view().drawing?.lit).toBe(false);
        s.expectMount(drawingMount(d));
        press(h);
        const shown = d.view().drawing;
        expect(shown?.lit).toBe(true);
        expect(shown?.step).toBe(4);
        s.expectMount(drawingMount(d)).expect(ls("counter")).toHaveText("4 of 4");
        // The reader's own step on the drawing (its slider's keys) comes back as the step reached.
        s.mounted(AttachFigure, { _tag: "Stepped", step: 2, by: "reader" });
        d.send({ kind: "seek", step: 2 });
        s.expectMount(drawingMount(d)).expect(ls("counter")).toHaveText("2 of 4");
        expect(d.view().drawing?.step).toBe(2);
        nameMounts(h);
      }),
    ));

  test("the keyboard over the blank folds the drawing (data-keyboard) and scrolls the values line; closing it unfolds", () =>
    run(
      Effect.gen(function* () {
        const h = yield* atBlank();
        const { s } = h;
        s.focus(BLANK).expect(ROOT).toHaveAttribute("data-keyboard", false);
        s.mounted(VirtualKeyboard.TrackKeyboard, { top: 0, bottom: 400, inset: 300, resizing: false })
          .expectExact(scrollToValues)
          .expect(ROOT).toHaveAttribute("data-keyboard")
          .resolve(scrollToValues, { found: true });
        s.mounted(VirtualKeyboard.TrackKeyboard, null).expect(ROOT).toHaveAttribute("data-keyboard", false);
        s.expectNone();
      }),
    ));

  test("Pick a condition opens the candidates; choosing one closes them, checks it and gives the primary focus", () =>
    run(
      Effect.gen(function* () {
        const h = yield* atBlank();
        const { s, d } = h;
        const pick = ls("pick");
        s.expect(pick).toHaveAttribute("hidden", false).expect(pick).toHaveAttribute("aria-expanded", "false")
          .expect(ls("picks")).toHaveAttribute("hidden").expect(ROOT).toHaveAttribute("data-picking", false);
        s.click(pick).expect(pick).toHaveAttribute("aria-expanded", "true")
          .expect(ls("picks")).toHaveAttribute("hidden", false).expect(ROOT).toHaveAttribute("data-picking");
        d.send({ kind: "pick" });
        s.expect(ls("choose")).toHaveCount(SCRIPT.candidates.length);
        s.click(Locator.and(ls("choose"), Locator.attr("data-index", "0")));
        d.send({ kind: "choose", index: 0 });
        const check = d.checks[0];
        expect(check).toBeDefined();
        s.expectExact(RunLessonCheck.make({ id: check?.id ?? 0, request: check?.request ?? requestFor(SCRIPT, [], null) }), focusPrimary);
        s.expect(ls("picks")).toHaveAttribute("hidden").expect(ROOT).toHaveAttribute("data-picking", false);
        settle(h);
      }),
    ));

  test("a drawing that cannot show the run says so in the figure note, and its next landing clears it", () =>
    run(
      Effect.gen(function* () {
        const h = yield* started();
        const { s } = h;
        const note = ls("figure-note");
        s.expect(note).toHaveAttribute("hidden");
        s.mounted(AttachFigure, { _tag: "Failed", reason: "live", message: "x" });
        s.expect(note).toHaveAttribute("hidden", false).expect(note).toHaveText("The drawing cannot show this state, so only the values are shown.");
        nameMounts(h);
        s.mounted(AttachFigure, { _tag: "Landed", step: 0 });
        s.expect(note).toHaveAttribute("hidden");
        nameMounts(h);
      }),
    ));
});
