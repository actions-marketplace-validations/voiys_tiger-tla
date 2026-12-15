/**
 * The lesson's Model, Messages and events as Schemas (Effect UI: a component's Model must encode, for the
 * server's state and for what Back and forward restore). DOM-free.
 *
 * The Model IS the engine's `LessonState` (engine.ts): the type checks at the bottom hold the two
 * assignable both ways, so `update` hands the Model to `step` and takes its state back with no mapping,
 * and the engine (and its TLA+ model and tests) stays exactly as it is.
 *
 * A check's request and result are the shared `WasmCheckRequest`/`WasmCheckResult` (src/wasm/schema.ts),
 * the Schema `WasmClient.check` decodes every answer with.
 */
import { Schema } from "effect";
import { UiSchema } from "effect/ui";

import { WasmCheckRequest, WasmCheckResult } from "../../../wasm/schema.ts";
import type { LessonState } from "./engine.ts";
import type { Run } from "./runs.ts";
import type { Outcome } from "./script.ts";

// ---------------------------------------------------------------------------------------------
// Runs and outcomes
// ---------------------------------------------------------------------------------------------

const Vars = Schema.Record(Schema.String, Schema.String);

export const RunSchema = Schema.Struct({
  kind: Schema.Literals(["counterexample", "example"]),
  steps: Schema.Array(Schema.Struct({ action: Schema.NullOr(Schema.String), vars: Vars })),
  violatedAt: Schema.NullOr(Schema.Number),
  violated: Schema.NullOr(Schema.String),
  status: Schema.NullOr(Schema.Literals(["invariant", "deadlock", "property"])),
});

export const OutcomeSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("breaks"), run: RunSchema }),
  Schema.Struct({ kind: Schema.Literal("unreadable"), message: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("error"), message: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("starves"), who: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("forbidden"), sentence: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("solved"), states: Schema.Number }),
]);

// ---------------------------------------------------------------------------------------------
// The engine's state (= engine.ts LessonState), and the Model: that state plus what only the page knows
// ---------------------------------------------------------------------------------------------

const Purpose = Schema.Literals(["counterexample", "example", "answer"]);
const Requests = Schema.Array(WasmCheckRequest);
const Results = Schema.Array(WasmCheckResult);

export const BusySchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("idle") }),
  Schema.Struct({ kind: Schema.Literal("checking"), id: Schema.Number, key: Schema.String, purpose: Purpose, requests: Requests, got: Results }),
  Schema.Struct({ kind: Schema.Literal("failed"), key: Schema.String, purpose: Purpose, requests: Requests, got: Results, message: Schema.String, retry: Schema.Boolean }),
]);

export const ShownSchema = Schema.Struct({
  key: Schema.String,
  run: RunSchema,
  step: Schema.Number,
  play: Schema.Literals(["running", "done"]),
  lit: Schema.Boolean,
  kind: Schema.Literals(["buggy", "fixed"]),
});

export const EngineModel = Schema.Struct({
  beat: Schema.String,
  mode: Schema.Literals(["reader", "demo"]),
  lines: Schema.Array(Schema.String),
  answer: Schema.NullOr(Schema.String),
  draft: Schema.String,
  busy: BusySchema,
  results: Schema.NullOr(Schema.Struct({ key: Schema.String, list: Results })),
  shown: Schema.NullOr(ShownSchema),
  outcome: Schema.NullOr(OutcomeSchema),
  which: Schema.Number,
  picking: Schema.Boolean,
  rest: Schema.Boolean,
  paused: Schema.Boolean,
  timer: Schema.Number,
  nextId: Schema.Number,
  nextToken: Schema.Number,
  reported: Schema.Struct({ viewed: Schema.Boolean, solved: Schema.Boolean }),
});
export type EngineModel = typeof EngineModel.Type;

/**
 * The component's Model: the engine's state, untouched (`update` hands it to `step` and takes the next
 * one back), plus what only the page knows: whether the on-screen keyboard is up and the blank has focus
 * (both together fold the drawing away, so the blank, its lines and the button stay above the keyboard),
 * and whether the lesson runs yet.
 */
export const LessonModel = Schema.Struct({
  ...EngineModel.fields,
  keyboard: Schema.Boolean,
  blankFocused: Schema.Boolean,
  /** False in the Worker's render and the frame it hydrates (the controls are drawn, inert); true once the lesson runs. */
  mounted: Schema.Boolean,
  /** The one sentence over the drawing when the figure cannot draw the run on screen (it reported so). */
  figureNote: Schema.NullOr(Schema.String),
  /** The check the lesson asked again after it was cut off (a reload, Back, a stopped worker): asked again once. */
  resumed: Schema.NullOr(Schema.Number),
});
export type LessonModel = typeof LessonModel.Type;

// ---------------------------------------------------------------------------------------------
// Messages (facts, verb first, past tense) and the events the chapter maps
// ---------------------------------------------------------------------------------------------

export const LessonMessage = UiSchema.TaggedEnum({
  ClickedPrimary: {},
  ClickedShowFix: {},
  ClickedPick: {},
  ClickedCandidate: { index: Schema.Number },
  ClickedSwap: {},
  ClickedWrite: {},
  /** "Skip to the end" while a run plays. */
  ClickedSkip: {},
  /** A step button under the drawing: -1 back, +1 forward. */
  ClickedStep: { delta: Schema.Number },
  ChangedDraft: { text: Schema.String },
  /** Enter in the blank: the same as the primary button. */
  PressedEnterInBlank: {},
  /** The drawing's own keys (its slider) moved it to a step. */
  SteppedDrawing: { step: Schema.Number },
  /** The figure cannot draw the run on screen (a note), or it came to rest on one again (none). */
  ReportedDrawing: { note: Schema.NullOr(Schema.String) },
  SucceededCheck: { id: Schema.Number, result: WasmCheckResult },
  FailedCheck: { id: Schema.Number, message: Schema.String, retry: Schema.Boolean },
  /** The check was cut off (its worker was stopped): not a failure, the lesson asks it again. */
  CancelledCheck: { id: Schema.Number },
  ElapsedWait: { token: Schema.Number },
  /** The on-screen keyboard opened or closed (kit `VirtualKeyboard.TrackKeyboard`). */
  ChangedKeyboard: { open: Schema.Boolean },
  FocusedBlank: {},
  BlurredBlank: {},
  /** The lesson runs in the browser (an init Command): its controls work from here on, from where this tab left it. */
  StartedLesson: { saved: Schema.NullOr(EngineModel) },
  CompletedFocusPrimary: {},
  CompletedScrollToValues: {},
});
export type LessonMessage = typeof LessonMessage.Type;

export const LessonEvents = UiSchema.TaggedEnum({
  /** Watched the worked example to the end (Show the fix). At most once per lesson. */
  Viewed: {},
  /** The reader's own line passed. At most once per lesson. */
  Solved: {},
  /** The reader pressed Next chapter: the chapter goes to the next one (learn owns the routes). */
  Next: {},
});

// ---------------------------------------------------------------------------------------------
// The Model and the engine's state are one type (assignable both ways): `update` passes it through.
// ---------------------------------------------------------------------------------------------

/** Assignable both ways and the same keys (mutual assignability alone lets an optional field slip). */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? ([keyof A] extends [keyof B] ? ([keyof B] extends [keyof A] ? true : false) : false) : false) : false;
type Assignable<A, B> = [A] extends [B] ? true : false;
type BusyOf<K, T> = Extract<T, { readonly kind: K }>;
type State = LessonState;
type Model = EngineModel;
export const SCHEMA_MATCHES_ENGINE: ReadonlyArray<true> = [
  true satisfies Same<Model, State>,
  true satisfies Same<NonNullable<Model["shown"]>, NonNullable<State["shown"]>>,
  true satisfies Same<NonNullable<Model["results"]>, NonNullable<State["results"]>>,
  true satisfies Same<Model["reported"], State["reported"]>,
  true satisfies Same<BusyOf<"checking", Model["busy"]>, BusyOf<"checking", State["busy"]>>,
  true satisfies Same<BusyOf<"failed", Model["busy"]>, BusyOf<"failed", State["busy"]>>,
  true satisfies Same<typeof RunSchema.Type, Run>,
  true satisfies Assignable<typeof OutcomeSchema.Type, Outcome>,
  true satisfies Assignable<Outcome, typeof OutcomeSchema.Type>,
];
