/**
 * The playground's Messages: facts, verb first in the past tense (the Effect UI naming guide). They come from
 * the reader (Clicked…, Pressed…, Toggled…, Selected…, Updated…, Submitted…), from the route (ChangedRoute,
 * ReadLink), from the mounts (the editor, the graph, the figure), from Commands (Completed…, Failed…,
 * Loaded…) and from Subscriptions (ChangedWidth, PressedCheckKey).
 */
import { Schema } from "effect";
import { UiSchema } from "effect/ui";

import { AppRoute } from "../../routes.ts";
import { EditorFile, FigureState, FlagNameSchema, FlagsSchema, Summary, Variant } from "./model.ts";

/** What a `#…` link asked for (read in the browser: the server never sees a hash). */
export const LinkRead = Schema.Union([
  Schema.TaggedStruct("None", {}),
  Schema.TaggedStruct("Preset", { id: Schema.String }),
  Schema.TaggedStruct("Spec", { tla: Schema.String, cfg: Schema.String, flags: FlagsSchema }),
  Schema.TaggedStruct("BadSpec", { reason: Schema.String }),
]);
export type LinkRead = typeof LinkRead.Type;

export const StepKey = Schema.Literals(["first", "prev", "next", "last"]);
export type StepKey = typeof StepKey.Type;

export const PlaygroundMessage = UiSchema.TaggedEnum({
  // Route and arrival
  ChangedRoute: { route: AppRoute },
  ReadLink: { link: LinkRead },
  MissedShare: { id: Schema.String },
  PeekedChecker: { warm: Schema.Boolean },
  LoadedChecker: {},
  FailedChecker: { message: Schema.String },
  // The editor mount
  ReadiedEditor: {},
  FailedEditor: { message: Schema.String },
  ChangedSpec: { file: EditorFile, text: Schema.String },
  ChangedDiagnostics: { file: EditorFile, errors: Schema.Number, warnings: Schema.Number },
  PressedRunInEditor: {},
  // The graph and figure mounts
  MovedStep: { index: Schema.Number, source: Schema.String },
  ChangedPlayback: { playing: Schema.Boolean },
  ChangedScrolls: { scrolls: Schema.Boolean },
  FailedWidget: { widget: Schema.Literals(["graph", "lsp", "figure"]), message: Schema.String },
  /** The figure cannot draw this run (an edit changed what it reads): the page says so in its place. */
  FailedFigureRun: { message: Schema.String },
  // Checking
  ClickedCheck: {},
  /** "Try again" after the checker could not start: a fresh worker (WasmClient is not sticky). */
  ClickedRetryChecker: {},
  /** The editor's host is on the page: a share's checker loads from here (a missing share never gets one). */
  MountedEditor: {},
  /** Stop, while a check runs: the runtime interrupts RunCheck, which stops the worker (WasmClient). */
  ClickedStop: {},
  PressedCheckKey: {},
  CompletedCheck: { seq: Schema.Number, summary: Summary, figure: Schema.NullOr(FigureState) },
  FailedCheck: { seq: Schema.Number, message: Schema.String },
  // The result pane
  ClickedStep: { index: Schema.Number },
  PressedStepKey: { key: StepKey },
  ClickedPlay: {},
  ClickedGotoError: {},
  ClickedVersion: { next: Variant },
  ToggledDetails: { open: Schema.Boolean },
  // The editor pane and the options
  SelectedTab: { tab: EditorFile },
  ClickedOptions: {},
  ToggledFlag: { flag: FlagNameSchema },
  // The picker
  RequestedPicker: { open: Schema.Boolean },
  UpdatedPickerQuery: { query: Schema.String },
  PickedExample: { id: Schema.String },
  // Sharing
  ClickedShare: {},
  RequestedShareClose: {},
  UpdatedShareTitle: { title: Schema.String },
  SubmittedShare: {},
  CreatedShare: { id: Schema.String, url: Schema.String, title: Schema.String },
  FailedCreateShare: { message: Schema.String },
  ClickedCopyLink: {},
  CopiedLink: { ok: Schema.Boolean },
  ClickedRetryShare: {},
  // Layout
  ChangedWidth: { wide: Schema.Boolean },
});
export type PlaygroundMessage = typeof PlaygroundMessage.Type;

/** The page tells the App a share is missing (the App answers 404 once heads move into pages). */
export const PlaygroundEvents = UiSchema.TaggedEnum({ Missing: { id: Schema.String } });
