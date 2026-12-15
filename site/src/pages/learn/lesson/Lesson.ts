/**
 * A chapter's lesson as an Effect UI component: one machine, one button at a time, driven by the real checker.
 * The chapter places it in its flush cell and maps its two events to learn's progress:
 *
 *   import { Lesson, hasLesson } from "./lesson/Lesson.ts"
 *   hasLesson(slug) && Lesson(h, { key: slug, props: { slug }, onEmit: { Viewed: …, Solved: …, Next: … } })
 *
 * - The Model is the engine's state (engine.ts, modelled in TLA+) plus the page's facts (schema.ts). `update`
 *   is one call to the engine's `step`, and each effect it asks for becomes a Command or an event:
 *     check -> RunLessonCheck · wait -> WaitForChange · report -> Viewed | Solved · navigate -> Next (the
 *     chapter pushes the route) · focus-primary -> HtmlCommand.focus(PrimaryRef)
 *   It needs no service of the app: the chapter can place it as a kit child.
 * - The first check is the reader's first tap: the server renders the start from the build-time run, and no
 *   worker starts before a tap.
 * - Back, forward and a reload bring back where the reader was (`restore`; this tab's sessionStorage through
 *   `StartLesson`/`KeepLesson`): a run that was playing is paused there, and a check that was cut off is asked
 *   again (restore.ts), never shown as a failure.
 * - The engine throws on a bug in a script: the lesson is the chapter's child, so it fails alone, loudly.
 */
import { Component } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Layer, Schema } from "effect";

import { WasmClient } from "../../../wasm/WasmClient.ts";
import { PrimaryRef, RunLessonCheck, StartLesson, ValuesRef, WaitForChange, lessonMemoryLayer } from "./commands.ts";
import { initialState, step, type LessonEffect, type LessonEvent } from "./engine.ts";
import { LessonSlug, hasLesson, scriptFor } from "./lessons.ts";
import { panelView, type FigureWords } from "./panel.ts";
import { LessonEvents, LessonMessage, LessonModel } from "./schema.ts";
import { LESSON_COPY, type LessonScript } from "./script.ts";
import { restingForm, restoreModel } from "./restore.ts";
import { startRun } from "./start.ts";
import { isFolded, lessonView } from "./view.ts";
import { figureWordsFor } from "./words.ts";

export { hasLesson, LessonEvents, LessonSlug };

export const LessonProps = Schema.Struct({ slug: LessonSlug });

/** The figure's words for each lesson (pure: the server's frame says what the browser's does). */
const wordsOf = new Map<string, FigureWords>();
const figureWords = (script: LessonScript): FigureWords => {
  const known = wordsOf.get(script.slug);
  if (known !== undefined) return known;
  const made = figureWordsFor(script.figure.id, script.spec.file.replace(/\.tla$/, ""));
  wordsOf.set(script.slug, made);
  return made;
};

/** The Command for one effect the engine asked for (a report and a navigation are events, not Commands). */
const commandOf = (effect: Exclude<LessonEffect, { readonly kind: "report" | "navigate" }>) => {
  switch (effect.kind) {
    case "check":
      return RunLessonCheck.make({ id: effect.id, request: effect.request });
    case "wait":
      return WaitForChange.make({ token: effect.token, ms: effect.ms });
    case "focus-primary":
      return focusPrimary;
  }
};

export const focusPrimary = HtmlCommand.focus(PrimaryRef, () => LessonMessage.CompletedFocusPrimary());
export const scrollToValues = HtmlCommand.scrollIntoView(ValuesRef, () => LessonMessage.CompletedScrollToValues(), { block: "start" });

type LessonCommand = ReturnType<typeof commandOf> | typeof scrollToValues;

/** What one Message does: the next Model, the Commands to run, the events for the chapter. */
interface Planned {
  readonly model: LessonModel;
  readonly commands: ReadonlyArray<LessonCommand>;
  readonly events: ReadonlyArray<typeof LessonEvents.Type>;
}

/** The secondary control a press came from: when the press makes it vanish, focus goes to the primary. */
type Control = "skip" | "fix" | "pick" | "swap" | "write" | "choose";

/** Runs the engine on `event` and turns its effects into Commands and events. */
export const planEvent = (script: LessonScript, model: LessonModel, event: LessonEvent, from: Control | null = null): Planned => {
  const next = step(script, model, event);
  const after: LessonModel = { ...model, ...next.state };
  const commands: Array<LessonCommand> = [];
  const events: Array<typeof LessonEvents.Type> = [];
  for (const effect of next.effects) {
    if (effect.kind === "report") events.push(effect.progress === "viewed" ? LessonEvents.Viewed() : LessonEvents.Solved());
    else if (effect.kind === "navigate") events.push(LessonEvents.Next());
    else commands.push(commandOf(effect));
  }
  // Focus never stays on a control that just went away: it goes to the primary (one element for the whole lesson).
  if (from !== null && !next.effects.some((effect) => effect.kind === "focus-primary")) {
    const view = panelView(script, after, figureWords(script));
    const gone = from === "choose" ? view.picks === null : !view.secondary.some((action) => action.id === from);
    if (gone) commands.push(focusPrimary);
  }
  return { model: after, commands, events };
};

const only = (model: LessonModel): Planned => ({ model, commands: [], events: [] });

/**
 * A check that was cut off (a reload, Back, a stopped worker) is asked again, the same request under the same id:
 * the reader sees it answer, never a failure for a run that was only interrupted. Once: a check stopped again
 * after that says so, with Retry (`LESSON_COPY.checkerFailed.stopped`).
 */
const resume = (model: LessonModel): Planned => {
  const busy = model.busy;
  if (busy.kind !== "checking") return only(model);
  const request = busy.requests[busy.got.length];
  if (request === undefined) throw new Error(`[lesson] check ${busy.id} is in flight with no request left to ask`);
  return { model: { ...model, resumed: busy.id }, commands: [RunLessonCheck.make({ id: busy.id, request })], events: [] };
};

/** The page's facts: the drawing folds away (and the values line scrolls up) when the keyboard opens over the blank. */
const planFold = (model: LessonModel, next: LessonModel): Planned =>
  !isFolded(model) && isFolded(next) ? { model: next, commands: [scrollToValues], events: [] } : only(next);

/** One Message: the engine's events through `step`, the page's facts into the Model. */
export const plan = (script: LessonScript, model: LessonModel, message: LessonMessage): Planned =>
  LessonMessage.match(message, {
    ClickedPrimary: () => planEvent(script, model, { kind: "primary" }),
    PressedEnterInBlank: () => (panelView(script, model, figureWords(script)).primary.disabled ? only(model) : planEvent(script, model, { kind: "primary" })),
    ClickedShowFix: () => planEvent(script, model, { kind: "fix" }, "fix"),
    ClickedPick: () => planEvent(script, model, { kind: "pick" }, "pick"),
    ClickedCandidate: ({ index }) => planEvent(script, model, { kind: "choose", index }, "choose"),
    ClickedSwap: () => planEvent(script, model, { kind: "swap" }, "swap"),
    ClickedWrite: () => planEvent(script, model, { kind: "write" }, "write"),
    ClickedSkip: () => planEvent(script, model, { kind: "skip" }, "skip"),
    ClickedStep: ({ delta }) => (model.shown === null ? only(model) : planEvent(script, model, { kind: "seek", step: model.shown.step + delta })),
    SteppedDrawing: ({ step: at }) => planEvent(script, model, { kind: "seek", step: at }),
    ChangedDraft: ({ text }) => planEvent(script, model, { kind: "draft", text }),
    SucceededCheck: ({ id, result }) => planEvent(script, model, { kind: "checked", id, result }),
    FailedCheck: ({ id, message: text, retry }) => planEvent(script, model, { kind: "failed", id, message: text, retry }),
    ElapsedWait: ({ token }) => planEvent(script, model, { kind: "tick", token }),
    ChangedKeyboard: ({ open }) => (open === model.keyboard ? only(model) : planFold(model, { ...model, keyboard: open })),
    FocusedBlank: () => planFold(model, { ...model, blankFocused: true }),
    BlurredBlank: () => only({ ...model, blankFocused: false }),
    // From where this tab left the lesson (its resting form), and a check that was in flight asked again.
    StartedLesson: ({ saved }) => resume({ ...(saved === null ? model : { ...model, ...restingForm(saved) }), mounted: true }),
    CancelledCheck: ({ id }) =>
      model.busy.kind !== "checking" || model.busy.id !== id
        ? only(model)
        : model.resumed === id
          ? planEvent(script, model, { kind: "failed", id, message: LESSON_COPY.checkerFailed.stopped, retry: true })
          : resume(model),
    ReportedDrawing: ({ note }) => only({ ...model, figureNote: note }),
    CompletedFocusPrimary: () => only(model),
    CompletedScrollToValues: () => only(model),
  });

/** The Model a lesson starts from: the build-time start, no check asked. */
export const initialModel = (script: LessonScript): LessonModel => ({ ...initialState(script, startRun()), keyboard: false, blankFocused: false, mounted: false, figureNote: null, resumed: null });

export { restoreModel };

const LessonNoDeps = Html.component({
  name: "Lesson",
  props: LessonProps,
  model: LessonModel,
  message: LessonMessage,
  events: LessonEvents,
  restore: restoreModel,
}).make({
  init: ($) => $.set(initialModel(scriptFor($.props.slug))).run(StartLesson.make({ slug: $.props.slug })),
  update: ($, message) => {
    const next = plan(scriptFor($.props.slug), $.model, message);
    return $.set(next.model)
      .run(...next.commands)
      .emit(...next.events);
  },
  view: (h, model) => {
    const script = scriptFor(h.props.slug);
    return lessonView(h, script, model, figureWords(script));
  },
});

/** The lesson brings its own checker Layer (it builds without starting a worker; the first check starts it), so the chapter provides nothing. */
export const Lesson = LessonNoDeps.pipe(
  Component.provide(Layer.mergeAll(RunLessonCheck.layer.pipe(Layer.provide(WasmClient.layer)), StartLesson.layer).pipe(Layer.provideMerge(lessonMemoryLayer))),
);
