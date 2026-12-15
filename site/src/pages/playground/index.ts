/**
 * /playground, /playground?preset=<id> and /p/:id.
 *
 * One embedded Foldkit runtime per mount owns every piece of UI state. The
 * markup comes from DOM-free trees (tree.ts: heading, result pane, trace,
 * state graph pane; built here: toolbar, editor pane, dialogs), rendered with
 * `toFoldkit`, so the Worker's no-JS page and this view share their parts.
 *
 * The third-party widgets (CodeMirror 6 + LSP, the visualizer's state graph)
 * live in a Studio (./studio.ts) whose hosts are keyed, childless elements
 * with Mounts, so Foldkit never diffs inside them. Widget events arrive
 * through the inbound `studio` Port, route changes through `route`.
 *
 * Share flow: POST /api/share -> copy link -> `ctx.navigate("/p/<id>")`; the
 * router calls `updateRoute`, which recognizes the id it just created and
 * keeps the editors as they are (no refetch).
 */
import "./playground.css";
import "./visualizer-overrides.css";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Command, Dom, Mount, Port, Runtime, Subscription, type Update } from "foldkit";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineMessageUnion } from "foldkit/message";

import {
  SHARE_LIMITS,
  SITE_TITLES,
  setPageTitle,
  type PageContext,
  type PageView,
  type ShareFlags,
  type ShareRecord,
  type SiteRoute,
} from "../../contracts.ts";
import { announce } from "../../ui/behaviors.ts";
import { button, checkbox, input as textInput } from "../../ui/components.ts";
import { toFoldkit } from "../../ui/foldkit.ts";
import { el, type Child, type UiElement } from "../../ui/tree.ts";
import { START_EXAMPLES, START_GROUP, startExampleById, type StartExample } from "./examples.ts";
import type { PresetCatalog } from "./legacy.ts";
import { createShare, fetchShare, measureShare, readEmbeddedShare, readHashSource, shareOverLimit, type ShareFetch } from "./source.ts";
import { resultCopy, resultStateOf, type ResultState } from "./states.ts";
import { EDITOR_HINT_ID, Studio, type ResultSummary, type StudioEvent } from "./studio.ts";
import {
  WAIT_REASON_ID,
  nameFromTitle,
  FIXED_DESCRIPTION,
  PG_ACTIONS,
  PG_INPUTS,
  PG_MOUNTS,
  graphTree,
  headTree,
  resultTree,
  stepAnnouncement,
  traceLead,
  type HeadInput,
  type TraceInput,
} from "./tree.ts";

// ============================================================================
// Formatting (module scope: first Intl use initialises ICU, too slow for update)
// ============================================================================

const MS_FINE = new Intl.NumberFormat("en-US", { style: "unit", unit: "millisecond", maximumFractionDigits: 2 });
const MS_COARSE = new Intl.NumberFormat("en-US", { style: "unit", unit: "millisecond", maximumFractionDigits: 1 });
const SECONDS = new Intl.NumberFormat("en-US", { style: "unit", unit: "second", minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatMs = (ms: number): string => (ms < 10 ? MS_FINE.format(ms) : ms < 1000 ? MS_COARSE.format(ms) : SECONDS.format(ms / 1000));

// ============================================================================
// Model
// ============================================================================

const FlagsSchema = Schema.Struct({ deadlock: Schema.Boolean, symbolic: Schema.Boolean, symmetry: Schema.Boolean });
type Flags = typeof FlagsSchema.Type;
const FlagName = Schema.Literals(["deadlock", "symbolic", "symmetry"]);
type FlagName = typeof FlagName.Type;

const PresetInfo = Schema.Struct({ id: Schema.String, group: Schema.String, name: Schema.String, note: Schema.String, flags: FlagsSchema });
type PresetInfo = typeof PresetInfo.Type;
const GroupInfo = Schema.Struct({ id: Schema.String, label: Schema.String });

const RouteState = Schema.Union([
  Schema.TaggedStruct("Playground", { presetId: Schema.NullOr(Schema.String) }),
  Schema.TaggedStruct("Shared", { id: Schema.String }),
]);
type RouteState = typeof RouteState.Type;

const SourceState = Schema.Union([
  Schema.TaggedStruct("None", {}),
  Schema.TaggedStruct("Preset", { id: Schema.String, name: Schema.String, note: Schema.String }),
  /** A synced preset named by the route before /presets.js is in: its name if the Edge's title gave it. */
  Schema.TaggedStruct("Pending", { id: Schema.String, name: Schema.NullOr(Schema.String) }),
  Schema.TaggedStruct("Share", { id: Schema.String, title: Schema.String }),
  Schema.TaggedStruct("Link", {}),
]);
type SourceState = typeof SourceState.Type;

const LoadState = Schema.Union([
  Schema.TaggedStruct("Idle", {}),
  Schema.TaggedStruct("LoadingShare", { id: Schema.String }),
  Schema.TaggedStruct("MissingShare", { id: Schema.String }),
  Schema.TaggedStruct("ShareFailed", { id: Schema.String, message: Schema.String }),
]);

const TraceSchema = Schema.Struct({
  vars: Schema.Array(Schema.String),
  rows: Schema.Array(Schema.Struct({ action: Schema.NullOr(Schema.String), values: Schema.Record(Schema.String, Schema.String) })),
  loopTo: Schema.NullOr(Schema.Number),
});

const Summary = Schema.Struct({
  status: Schema.String,
  exitCode: Schema.Number,
  distinct: Schema.NullOr(Schema.Number),
  generated: Schema.NullOr(Schema.Number),
  depth: Schema.NullOr(Schema.Number),
  elapsedMs: Schema.Number,
  violatedName: Schema.NullOr(Schema.String),
  message: Schema.NullOr(Schema.String),
  errorFile: Schema.NullOr(Schema.Literals(["tla", "cfg"])),
  errorLine: Schema.NullOr(Schema.Number),
  errorCol: Schema.NullOr(Schema.Number),
  traceSteps: Schema.Number,
  traceKind: Schema.NullOr(Schema.String),
  stateCount: Schema.NullOr(Schema.Number),
  symbolicActive: Schema.Boolean,
  symbolicProved: Schema.Boolean,
  symbolicK: Schema.NullOr(Schema.Number),
  symmetryActive: Schema.Boolean,
  symmetryFallback: Schema.NullOr(Schema.String),
  pluscal: Schema.Boolean,
  trace: Schema.NullOr(TraceSchema),
});
type Summary = typeof Summary.Type;

const FigureState = Schema.Union([
  Schema.Struct({ status: Schema.Literal("shown"), id: Schema.String, html: Schema.String }),
  Schema.Struct({ status: Schema.Literal("unparsed"), id: Schema.String }),
]);

const DiagCount = Schema.Struct({ errors: Schema.Number, warnings: Schema.Number });

const ShareState = Schema.Struct({
  phase: Schema.Literals(["closed", "editing", "posting", "done", "failed"]),
  title: Schema.String,
  error: Schema.String,
  url: Schema.String,
  copy: Schema.Literals(["idle", "copied", "failed"]),
  /** Shown in the empty Title field: the spec's MODULE name. */
  placeholder: Schema.String,
  overLimit: Schema.NullOr(Schema.String),
});

const Model = Schema.Struct({
  assets: Schema.Literals(["loading", "ready", "failed"]),
  assetsError: Schema.String,
  wasm: Schema.Literals(["loading", "ready", "failed"]),
  wasmError: Schema.String,
  presets: Schema.Array(PresetInfo),
  groups: Schema.Array(GroupInfo),
  defaultPresetId: Schema.String,
  route: RouteState,
  source: SourceState,
  load: LoadState,
  /** Bumped per LoadShare; only the latest answer may touch the editors. */
  loadSeq: Schema.Number,
  edited: Schema.Boolean,
  notes: Schema.Array(Schema.String),
  /** The heading's box held from the first frame for a sentence still on its way (see tree.ts HeadInput). */
  headReserve: Schema.Literals(["none", "preset", "share"]),
  /** Check was pressed before the editor was ready: it runs once the example is in. */
  pendingCheck: Schema.Boolean,
  /** Start here examples: which of the two files is in the editor. */
  variant: Schema.Literals(["buggy", "fixed"]),
  tab: Schema.Literals(["tla", "cfg"]),
  flags: FlagsSchema,
  optionsOpen: Schema.Boolean,
  checkPhase: Schema.Literals(["idle", "checking", "done", "failed"]),
  checkSeq: Schema.Number,
  checkFailure: Schema.String,
  checkModule: Schema.String,
  /** The reader asked for this check (scroll the result into view on narrow screens). */
  checkByReader: Schema.Boolean,
  result: Schema.NullOr(Summary),
  /** The example's figure for the latest result (Start here examples with a finished figure). */
  figure: Schema.NullOr(FigureState),
  /** The latest result was checked on text the reader had edited. */
  checkedEdited: Schema.Boolean,
  stale: Schema.Boolean,
  step: Schema.Number,
  playing: Schema.Boolean,
  diagTla: DiagCount,
  diagCfg: DiagCount,
  widgetError: Schema.String,
  pickerOpen: Schema.Boolean,
  pickerQuery: Schema.String,
  share: ShareState,
  lastSharedId: Schema.NullOr(Schema.String),
});
type Model = typeof Model.Type;

const StudioEventSchema = Schema.Union([
  Schema.TaggedStruct("Edited", {}),
  Schema.TaggedStruct("Diagnostics", { file: Schema.Literals(["tla", "cfg"]), errors: Schema.Number, warnings: Schema.Number }),
  Schema.TaggedStruct("Playback", { playing: Schema.Boolean, speed: Schema.Number, canPlay: Schema.Boolean }),
  Schema.TaggedStruct("Step", { index: Schema.Number, source: Schema.String }),
  Schema.TaggedStruct("Shortcut", { play: Schema.Boolean }),
  Schema.TaggedStruct("WidgetFailed", { widget: Schema.Literals(["editor", "graph", "lsp", "figure"]), message: Schema.String }),
]);

const ports = {
  inbound: { route: Port.inbound(RouteState), studio: Port.inbound(StudioEventSchema) },
  outbound: {},
};

// ============================================================================
// Messages
// ============================================================================

const Message = defineMessageUnion({
  LoadedAssets: { presets: Schema.Array(PresetInfo), groups: Schema.Array(GroupInfo), defaultPresetId: Schema.String },
  FailedAssets: { message: Schema.String },
  LoadedWasm: {},
  FailedWasm: { message: Schema.String },
  ChangedRoute: { route: RouteState },
  GotStudioEvent: { event: StudioEventSchema },
  AppliedDocs: { run: Schema.Boolean },
  /** A `PG_ACTIONS` click from a tree. */
  Clicked: { name: Schema.String, arg: Schema.String },
  /** A `PG_INPUTS` value from a tree. */
  Typed: { name: Schema.String, value: Schema.String },
  PressedCheckKey: {},
  PressedEscape: {},
  PreparedCheck: { module: Schema.String, tla: Schema.String, cfg: Schema.String },
  CompletedCheck: { seq: Schema.Number, summary: Summary, figure: Schema.NullOr(FigureState) },
  FailedCheck: { seq: Schema.Number, message: Schema.String },
  MeasuredShare: { placeholder: Schema.String, overLimit: Schema.NullOr(Schema.String) },
  CreatedShare: { id: Schema.String, url: Schema.String, title: Schema.String },
  FailedCreateShare: { message: Schema.String },
  CopiedLink: { ok: Schema.Boolean },
  LoadedShare: {
    seq: Schema.Number,
    id: Schema.String,
    title: Schema.String,
    spec: Schema.String,
    cfg: Schema.String,
    flags: FlagsSchema,
    presetId: Schema.NullOr(Schema.String),
  },
  MissingShare: { seq: Schema.Number, id: Schema.String },
  FailedLoadShare: { seq: Schema.Number, id: Schema.String, message: Schema.String },
  Completed: {},
});
type Message = typeof Message.Type;
type CheckOutcome = ReturnType<typeof Message.CompletedCheck> | ReturnType<typeof Message.FailedCheck>;

// ============================================================================
// Helpers
// ============================================================================

const DEFAULT_FLAGS: Flags = { deadlock: true, symbolic: false, symmetry: false };

/** The Start here examples as picker rows (ahead of the synced presets). */
const START_PRESETS: ReadonlyArray<PresetInfo> = START_EXAMPLES.map((example) => ({
  id: example.id,
  group: START_GROUP.id,
  name: example.title,
  note: example.description,
  flags: DEFAULT_FLAGS,
}));

interface FirstHead {
  readonly source: SourceState;
  readonly notes: ReadonlyArray<string>;
  readonly reserve: "none" | "preset" | "share";
  readonly flags: Flags;
}

const startSource = (example: StartExample): SourceState => ({ _tag: "Preset", id: example.id, name: example.title, note: example.description });

/**
 * What the heading shows on the very first frame, before the editor and /presets.js are in: the five
 * Start here examples, the default example, a legacy #spec= link and an embedded share are all known
 * locally; a synced preset or a share fetched later get a reserved box instead (tree.ts HeadInput).
 */
const firstHead = (route: RouteState, hash: string, doc: Document): FirstHead => {
  const fallback = START_EXAMPLES[0];
  if (fallback === undefined) throw new Error("playground: no Start here example");
  const plain = { notes: [], reserve: "none", flags: DEFAULT_FLAGS } as const;
  const byId = (id: string): FirstHead => {
    const start = startExampleById(id);
    return start !== undefined
      ? { ...plain, source: startSource(start) }
      : { ...plain, source: { _tag: "Pending", id, name: nameFromTitle(doc.title, id) }, reserve: "preset" };
  };
  if (route._tag === "Shared") {
    let record: ShareRecord | null = null;
    try {
      record = readEmbeddedShare(doc, route.id);
    } catch (error) {
      // A broken embedded payload is a server bug: LoadShare reads it again and shows the failure.
      console.error("[tiger-tla] the embedded share could not be read:", error);
    }
    return record === null
      ? { ...plain, source: { _tag: "None" }, reserve: "share" }
      : { ...plain, source: { _tag: "Share", id: record.id, title: record.title }, flags: record.flags };
  }
  if (route.presetId !== null) return byId(route.presetId);
  const parsed = readHashSource(hash);
  switch (parsed._tag) {
    case "Preset":
      return byId(parsed.id);
    case "Spec":
      return { ...plain, source: { _tag: "Link" }, flags: parsed.spec.flags };
    case "BadSpec":
      // (not in COPY.md)
      return { ...plain, source: startSource(fallback), notes: [`This shared link could not be read (${parsed.reason}). Showing the first example instead.`] };
    case "None":
      return { ...plain, source: startSource(fallback) };
  }
};

const toRouteState = (route: SiteRoute): RouteState =>
  route._tag === "SharedPlayground"
    ? { _tag: "Shared", id: route.id }
    : { _tag: "Playground", presetId: route._tag === "Playground" ? (route.presetId ?? null) : null };

const findPresetInfo = (model: Model, id: string): PresetInfo | undefined => model.presets.find((preset) => preset.id === id);

const titleFor = (model: Model): string => {
  if (model.route._tag === "Shared") {
    return SITE_TITLES.share(model.source._tag === "Share" && model.source.id === model.route.id ? model.source.title : `Shared spec ${model.route.id}`);
  }
  if (model.route.presetId !== null) {
    const preset = findPresetInfo(model, model.route.presetId);
    return preset === undefined ? SITE_TITLES.playground : SITE_TITLES.preset(preset.name);
  }
  return SITE_TITLES.playground;
};

const sourceLabel = (source: SourceState): string => {
  switch (source._tag) {
    case "None":
      return "Untitled spec";
    case "Preset":
      return source.name;
    case "Pending":
      return source.name ?? source.id;
    case "Share":
      return source.title;
    case "Link":
      return "From a shared link";
  }
};

const moduleName = (tla: string): string | null => /-{4,}\s*MODULE\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(tla)?.[1] ?? null;

/** First `max` code points, so a share title never trips the server's char cap. */
const clampChars = (text: string, max: number): string => Array.from(text).slice(0, max).join("");

const moduleTitle = (tla: string): string => clampChars(moduleName(tla) ?? "Untitled spec", SHARE_LIMITS.MAX_TITLE_CHARS);

const isDisposedLease = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { readonly reason?: unknown }).reason === "disposed";

const cleanTitle = (title: string): string => title.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").replace(/\s+/g, " ").trim();

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const CLOSED_SHARE: Model["share"] = { phase: "closed", title: "", error: "", url: "", copy: "idle", placeholder: "", overLimit: null };

const matchesQuery = (preset: PresetInfo, groupLabel: string, query: string): boolean => {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  return [preset.name, preset.id, preset.note, groupLabel].some((text) => text.toLowerCase().includes(needle));
};

const isFlagName = (value: string): value is FlagName => value === "deadlock" || value === "symbolic" || value === "symmetry";

/** The result pane's state for this model. */
const resultStateFor = (model: Model): ResultState =>
  resultStateOf({
    wasm: model.wasm,
    wasmError: model.wasmError,
    assets: model.assets,
    assetsError: model.assetsError,
    checkPhase: model.checkPhase,
    checkFailure: model.checkFailure,
    checkModule: model.checkModule,
    result:
      model.result === null
        ? null
        : {
            status: model.result.status,
            distinct: model.result.distinct,
            generated: model.result.generated,
            depth: model.result.depth,
            violatedName: model.result.violatedName,
            message: model.result.message,
            errorLine: model.result.errorLine,
            errorCol: model.result.errorCol,
            traceStates: model.result.traceSteps,
            symbolicProved: model.result.symbolicProved,
            symbolicK: model.result.symbolicK,
          },
  });

const brokenRuleOf = (state: ResultState): TraceInput["brokenAt"] =>
  state.kind === "violated" || state.kind === "liveness"
    ? { rule: state.rule, said: `${state.rule} broken` }
    : state.kind === "deadlock"
      ? // (not in COPY.md)
        { rule: "deadlock", said: "nothing can run after this" }
      : null;

const traceInputFor = (model: Model, state: ResultState): TraceInput | null => {
  const trace = model.result?.trace ?? null;
  const lead = traceLead(state);
  if (trace === null || lead === null || trace.rows.length === 0 || model.checkPhase !== "done") return null;
  const figure = model.figure;
  return {
    trace,
    step: model.step,
    playing: model.playing,
    lead,
    brokenAt: brokenRuleOf(state),
    ...(figure === null ? {} : { figure: figure.status === "shown" ? { ...figure, edited: model.checkedEdited } : figure }),
  };
};

// ============================================================================
// Program
// ============================================================================

const PICKER_ID = "pg-picker";
const PICKER_SEARCH_ID = "pg-picker-search";
const SHARE_ID = "pg-share";
const SHARE_TITLE_ID = "pg-share-title";
const SHARE_LINK_ID = "pg-share-link";
const SHARE_COPY_ID = "pg-share-copy";
const OPTIONS_ID = "pg-options";

interface ProgramDeps {
  readonly container: HTMLElement;
  readonly ctx: PageContext;
  readonly studio: Studio;
  /** True when the checker was already loaded when the page mounted (then arrival may check at once). */
  readonly warmAtMount: () => boolean;
}

const makeProgram = ({ container, ctx, studio, warmAtMount }: ProgramDeps) => {
  // --- Commands --------------------------------------------------------------

  const BootAssets = Command.define("BootAssets", {
    messages: [Message.LoadedAssets, Message.FailedAssets],
    execute: Effect.tryPromise({ try: () => studio.boot(), catch: (error) => error }).pipe(
      Effect.map((catalog: PresetCatalog) =>
        Message.LoadedAssets({
          presets: [
            ...START_PRESETS,
            ...catalog.presets.map(({ id, group, name, note, deadlock, symbolic, symmetry }) => ({ id, group, name, note, flags: { deadlock, symbolic, symmetry } })),
          ],
          groups: [START_GROUP, ...catalog.groups.map(({ id, label }) => ({ id, label }))],
          defaultPresetId: START_PRESETS[0]?.id ?? catalog.defaultPresetId,
        }),
      ),
      Effect.catch((error) => {
        console.error("[tiger-tla] playground assets failed:", error);
        return Effect.succeed(Message.FailedAssets({ message: messageOf(error) }));
      }),
    ),
  });

  const WatchWasm = Command.define("WatchWasm", {
    messages: [Message.LoadedWasm, Message.FailedWasm],
    execute: Effect.tryPromise({ try: () => ctx.wasm.whenReady(), catch: (error) => error }).pipe(
      Effect.as(Message.LoadedWasm()),
      Effect.catch((error) => {
        if (!isDisposedLease(error)) console.error("[tiger-tla] playground checker failed to load:", error);
        return Effect.succeed(Message.FailedWasm({ message: messageOf(error) }));
      }),
    ),
  });

  /** Puts a preset (or a Start here example's chosen file pair) into the editors; `run` checks it right after. */
  const ApplyPreset = Command.define("ApplyPreset", {
    args: { id: Schema.String, variant: Schema.Literals(["buggy", "fixed"]), run: Schema.Boolean },
    messages: [Message.AppliedDocs],
    execute: ({ id, variant, run }) =>
      Effect.tryPromise({ try: () => studio.boot(), catch: (error) => error }).pipe(
        Effect.map((catalog) => {
          const start = startExampleById(id);
          if (start !== undefined) {
            const files = variant === "fixed" ? start.fixed : start.buggy;
            studio.setDocs(files.tla, files.cfg);
          } else {
            const preset = catalog.presets.find((entry) => entry.id === id);
            if (preset === undefined) throw new Error(`playground: no preset ${id}`);
            studio.setDocs(preset.tla, preset.cfg);
          }
          studio.clearResult();
          return Message.AppliedDocs({ run });
        }),
        Effect.orDie,
      ),
  });

  /** Puts docs the update already accepted (legacy link, loaded share) into the editors. */
  const ApplyDocs = Command.define("ApplyDocs", {
    args: { tla: Schema.String, cfg: Schema.String, run: Schema.Boolean },
    messages: [Message.AppliedDocs],
    execute: ({ tla, cfg, run }) =>
      Effect.sync(() => {
        studio.setDocs(tla, cfg);
        studio.clearResult();
        return Message.AppliedDocs({ run });
      }),
  });

  /** Snapshots the editors for a check (the update then owns the module name and the text). */
  const PrepareCheck = Command.define("PrepareCheck", {
    messages: [Message.PreparedCheck],
    execute: Effect.sync(() => {
      // The check owns this snapshot: the next keystroke reports Edited again (stale).
      studio.markClean();
      const docs = studio.getDocs();
      return Message.PreparedCheck({ module: moduleName(docs.tla) ?? "the spec", tla: docs.tla, cfg: docs.cfg });
    }),
  });

  const RunCheck = Command.define("RunCheck", {
    args: {
      seq: Schema.Number,
      flags: FlagsSchema,
      presetId: Schema.NullOr(Schema.String),
      title: Schema.String,
      tla: Schema.String,
      cfg: Schema.String,
      /** A Start here example that may have a figure, and which of its specs this is. */
      figure: Schema.NullOr(Schema.Struct({ id: Schema.String, kind: Schema.Literals(["buggy", "fixed"]) })),
    },
    messages: [Message.CompletedCheck, Message.FailedCheck],
    execute: ({ seq, flags, presetId, title, tla, cfg, figure }) => {
      latestCheckSeq = seq;
      return Effect.tryPromise({
        try: () => ctx.wasm.check({ tla, cfg, deadlock: flags.deadlock, symbolic: flags.symbolic, symmetry: flags.symmetry, graph: true }),
        catch: (error) => error,
      }).pipe(
        Effect.flatMap((result): Effect.Effect<CheckOutcome> => {
          if (seq !== latestCheckSeq) return Effect.succeed(Message.FailedCheck({ seq, message: "superseded" }));
          const summary: ResultSummary = studio.showResult(result, { presetId, title, tla, cfg });
          // A figure draws a path: only a run that broke a rule has one.
          if (figure === null || summary.trace === null || result.status === "ok") return Effect.succeed(Message.CompletedCheck({ seq, summary, figure: null }));
          return Effect.tryPromise({ try: () => studio.prepareFigure(figure.id, figure.kind, result), catch: (error) => error }).pipe(
            Effect.catch((error) => {
              console.error(`[tiger-tla] the ${figure.id} figure could not be prepared:`, error);
              return Effect.succeed(null);
            }),
            Effect.map((prepared) => Message.CompletedCheck({ seq, summary, figure: prepared })),
          );
        }),
        Effect.catch((error) => {
          // A disposed lease means the page is gone: nothing to report or clear.
          if (seq === latestCheckSeq && !isDisposedLease(error)) {
            console.error("[tiger-tla] playground check failed:", error);
            studio.clearResult();
          }
          return Effect.succeed(Message.FailedCheck({ seq, message: messageOf(error) }));
        }),
      );
    },
  });
  let latestCheckSeq = 0;

  /** Fetches a share but never touches the editors: `LoadedShare` carries the docs. */
  const LoadShare = Command.define("LoadShare", {
    args: { id: Schema.String, seq: Schema.Number },
    messages: [Message.LoadedShare, Message.MissingShare, Message.FailedLoadShare],
    execute: ({ id, seq }) =>
      Effect.tryPromise({
        try: async (): Promise<ShareFetch> => {
          const embedded = readEmbeddedShare(document, id);
          if (embedded !== null) return { _tag: "Found", record: embedded };
          return fetchShare(id);
        },
        catch: (error) => error,
      }).pipe(
        Effect.flatMap((outcome) => Effect.tryPromise({ try: () => studio.boot(), catch: (error) => error }).pipe(Effect.as(outcome))),
        Effect.map((outcome) => {
          switch (outcome._tag) {
            case "Missing":
              return Message.MissingShare({ seq, id });
            case "Failed":
              return Message.FailedLoadShare({ seq, id, message: outcome.message });
            case "Found": {
              const { record } = outcome;
              return Message.LoadedShare({
                seq,
                id: record.id,
                title: record.title,
                spec: record.spec,
                cfg: record.cfg,
                flags: record.flags,
                presetId: record.presetId ?? null,
              });
            }
          }
        }),
        Effect.catch((error) => {
          console.error(`[tiger-tla] loading share ${id} failed:`, error);
          return Effect.succeed(Message.FailedLoadShare({ seq, id, message: messageOf(error) }));
        }),
      ),
  });

  const MeasureShare = Command.define("MeasureShare", {
    args: { title: Schema.String },
    messages: [Message.MeasuredShare],
    execute: ({ title }) =>
      Effect.sync(() => {
        const docs = studio.getDocs();
        return Message.MeasuredShare({
          placeholder: moduleName(docs.tla) ?? "Untitled spec",
          overLimit: shareOverLimit(measureShare(docs.tla, docs.cfg, cleanTitle(title))),
        });
      }),
  });

  const PostShare = Command.define("PostShare", {
    args: { title: Schema.String, flags: FlagsSchema, presetId: Schema.NullOr(Schema.String) },
    messages: [Message.CreatedShare, Message.FailedCreateShare],
    execute: ({ title, flags, presetId }) => {
      // The share owns this snapshot: the next keystroke marks the page edited again.
      studio.markClean();
      const docs = studio.getDocs();
      const cleaned = cleanTitle(title);
      const finalTitle = cleaned === "" ? moduleTitle(docs.tla) : cleaned;
      const tooBig = shareOverLimit(measureShare(docs.tla, docs.cfg, finalTitle));
      if (tooBig !== null) return Effect.succeed(Message.FailedCreateShare({ message: tooBig }));
      // (not in COPY.md)
      if (docs.tla.trim() === "") return Effect.succeed(Message.FailedCreateShare({ message: "The spec is empty." }));
      const shareFlags: ShareFlags = flags;
      return Effect.promise(() =>
        createShare({ title: finalTitle, spec: docs.tla, cfg: docs.cfg, flags: shareFlags, ...(presetId === null ? {} : { presetId }) }),
      ).pipe(
        Effect.map((outcome) =>
          outcome._tag === "Created"
            ? Message.CreatedShare({ id: outcome.response.id, url: outcome.response.url, title: finalTitle })
            : Message.FailedCreateShare({ message: outcome.message }),
        ),
      );
    },
  });

  const CopyText = Command.define("CopyText", {
    args: { text: Schema.String },
    messages: [Message.CopiedLink],
    execute: ({ text }) =>
      Effect.tryPromise({ try: () => navigator.clipboard.writeText(text), catch: (error) => error }).pipe(
        Effect.as(Message.CopiedLink({ ok: true })),
        Effect.catch((error) => {
          console.error("[tiger-tla] clipboard write failed:", error);
          return Effect.succeed(Message.CopiedLink({ ok: false }));
        }),
      ),
  });

  const Navigate = Command.define("Navigate", {
    args: { href: Schema.String },
    messages: [Message.Completed],
    execute: ({ href }) =>
      Effect.sync(() => {
        ctx.navigate(href);
        return Message.Completed();
      }),
  });

  const SetTitle = Command.define("SetTitle", {
    args: { title: Schema.String },
    messages: [Message.Completed],
    execute: ({ title }) =>
      Effect.sync(() => {
        setPageTitle(title);
        return Message.Completed();
      }),
  });

  const SetPlaying = Command.define("SetPlaying", {
    args: { on: Schema.Boolean },
    messages: [Message.Completed],
    execute: ({ on }) =>
      Effect.sync(() => {
        studio.setPlaying(on);
        return Message.Completed();
      }),
  });

  const GoStep = Command.define("GoStep", {
    args: { index: Schema.Number },
    messages: [Message.Completed],
    execute: ({ index }) =>
      Effect.sync(() => {
        studio.goStep(index);
        return Message.Completed();
      }),
  });

  const GotoLine = Command.define("GotoLine", {
    args: { file: Schema.Literals(["tla", "cfg"]), line: Schema.Number, col: Schema.NullOr(Schema.Number) },
    messages: [Message.Completed],
    execute: ({ file, line, col }) =>
      Effect.sync(() => {
        studio.gotoLine(file, line, col);
        return Message.Completed();
      }),
  });

  /** Speaks through the shell's polite region (cleared first, so a repeat is heard). */
  const Announce = Command.define("Announce", {
    args: { text: Schema.String },
    messages: [Message.Completed],
    execute: ({ text }) =>
      Effect.sync(() => {
        announce(text);
        return Message.Completed();
      }),
  });

  /** Once the drawing is on screen, scroll its region to the step on screen (the last one after a check). */
  const FollowStep = Command.define("FollowStep", {
    messages: [Message.Completed],
    execute: Effect.sync(() => {
      window.setTimeout(() => studio.followStep(), 120);
      return Message.Completed();
    }),
  });

  /**
   * The share's navigation to /p/<id> settles with the router focusing main#page-host; the dialog is
   * still open (it shows the link), so focus goes back into it, onto "Copy link".
   */
  const RefocusShare = Command.define("RefocusShare", {
    messages: [Message.Completed],
    execute: Effect.sync(() => {
      window.setTimeout(() => {
        const dialog = container.ownerDocument.getElementById(SHARE_ID);
        const target = container.ownerDocument.getElementById(SHARE_COPY_ID);
        if (dialog instanceof HTMLDialogElement && dialog.open && target instanceof HTMLElement) target.focus();
      }, 150);
      return Message.Completed();
    }),
  });

  /** On a stacked layout the result sits under the editor: bring it into view after a check. */
  const RevealResult = Command.define("RevealResult", {
    messages: [Message.Completed],
    execute: Effect.sync(() => {
      if (window.matchMedia("(max-width: 1023px)").matches) {
        container.ownerDocument.getElementById("pg-result")?.scrollIntoView({ block: "start" });
      }
      return Message.Completed();
    }),
  });

  const OpenDialog = Command.define("OpenDialog", {
    args: { id: Schema.String, focus: Schema.String },
    messages: [Message.Completed],
    execute: ({ id, focus }) => Dom.showDialog(`#${id}`, { isModal: true, focusSelector: `#${focus}` }).pipe(Effect.orDie, Effect.as(Message.Completed())),
  });

  const CloseDialog = Command.define("CloseDialog", {
    args: { id: Schema.String },
    messages: [Message.Completed],
    execute: ({ id }) => Dom.closeDialog(`#${id}`).pipe(Effect.orDie, Effect.as(Message.Completed())),
  });

  // --- Update ----------------------------------------------------------------

  type UpdateReturn = Update.Return<Model, Message>;

  const cleared = (model: Model): Model => ({
    ...model,
    result: null,
    figure: null,
    checkPhase: "idle",
    checkFailure: "",
    stale: false,
    step: 0,
    playing: false,
    edited: false,
  });

  const startCheck = (model: Model, byReader: boolean): UpdateReturn => {
    if (model.wasm === "failed" || model.assets === "failed") return { model };
    // Pressed before the editor is in: kept, and run once the example's files are in the editor.
    if (model.assets !== "ready") return { model: { ...model, pendingCheck: true, checkByReader: byReader } };
    return { model: { ...model, pickerOpen: false, checkByReader: byReader }, commands: [PrepareCheck()] };
  };

  /** Loads an example by id (the route already says so); unknown ids fall back to the default with a note. */
  const loadPreset = (
    model: Model,
    id: string,
    opts: { readonly arrival: boolean; readonly notes?: ReadonlyArray<string>; readonly variant?: "buggy" | "fixed" },
  ): UpdateReturn => {
    const preset = findPresetInfo(model, id);
    const fallback = findPresetInfo(model, model.defaultPresetId);
    const target = preset ?? fallback;
    if (target === undefined) return { model };
    const extraNotes =
      // (not in COPY.md)
      preset === undefined ? [`This link asks for an example called “${id}”, which does not exist. Showing ${target.name} instead.`] : [];
    const next: Model = {
      ...cleared(model),
      source: { _tag: "Preset", id: target.id, name: target.name, note: target.note },
      load: { _tag: "Idle" },
      lastSharedId: null,
      variant: preset !== undefined ? (opts.variant ?? "buggy") : "buggy",
      flags: target.flags,
      notes: [...(opts.notes ?? []), ...extraNotes],
      pickerOpen: false,
    };
    // Arrival checks at once only when the checker was already loaded; otherwise the reader presses Check.
    const run = opts.arrival && warmAtMount();
    return { model: next, commands: [ApplyPreset({ id: target.id, variant: next.variant, run }), SetTitle({ title: titleFor(next) })] };
  };

  /** Resolve what to show for a route once the assets are in. */
  const enterRoute = (model: Model, route: RouteState, isBoot: boolean): UpdateReturn => {
    // `lastSharedId` is good for exactly the next route change: consume it here.
    const withRoute: Model = { ...model, route, lastSharedId: null };
    if (route._tag === "Shared") {
      if (model.lastSharedId === route.id) {
        // We just created this share and navigated here: keep the editors as they are.
        const next = ownShare(withRoute, route.id, model.share.title);
        return { model: next, commands: [SetTitle({ title: titleFor(next) })] };
      }
      if (model.source._tag === "Share" && model.source.id === route.id && model.load._tag === "Idle") {
        return { model: withRoute, commands: [SetTitle({ title: titleFor(withRoute) })] };
      }
      return requestShare(withRoute, route.id);
    }
    if (route.presetId !== null) {
      if (!isBoot && model.source._tag === "Preset" && model.source.id === route.presetId && !model.edited) {
        return { model: withRoute, commands: [SetTitle({ title: titleFor(withRoute) })] };
      }
      return loadPreset(withRoute, route.presetId, { arrival: isBoot, ...(isBoot ? { variant: keptVariant(model, route.presetId) } : {}) });
    }
    if (!isBoot && model.source._tag !== "None") {
      // Plain /playground after client navigation: keep whatever is in the editors.
      const next: Model = { ...withRoute, load: { _tag: "Idle" } };
      return { model: next, commands: [SetTitle({ title: titleFor(next) })] };
    }
    if (!isBoot) return loadPreset(withRoute, model.defaultPresetId, { arrival: false });
    const hash = readHashSource(window.location.hash);
    switch (hash._tag) {
      case "Preset":
        return loadPreset(withRoute, hash.id, { arrival: true, variant: keptVariant(model, hash.id) });
      case "Spec": {
        const next: Model = { ...cleared(withRoute), source: { _tag: "Link" }, flags: hash.spec.flags, notes: [] };
        return { model: next, commands: [ApplyDocs({ tla: hash.spec.tla, cfg: hash.spec.cfg, run: warmAtMount() }), SetTitle({ title: titleFor(next) })] };
      }
      case "BadSpec":
        return loadPreset(withRoute, model.defaultPresetId, {
          arrival: true,
          // (not in COPY.md)
          notes: [`This shared link could not be read (${hash.reason}). Showing the first example instead.`],
        });
      case "None":
        return loadPreset(withRoute, model.defaultPresetId, { arrival: true, variant: keptVariant(model, model.defaultPresetId) });
    }
  };

  /** The variant the reader chose on the first frame (before the editor was in) for example `id`. */
  const keptVariant = (model: Model, id: string): "buggy" | "fixed" =>
    model.source._tag === "Preset" && model.source.id === id ? model.variant : "buggy";

  /** The editors hold share `id` (we just created it): adopt it as the source without refetching. */
  const ownShare = (model: Model, id: string, shareTitle: string): Model => ({
    ...model,
    source: { _tag: "Share", id, title: shareTitle === "" ? sourceLabel(model.source) : shareTitle },
    edited: false,
    load: { _tag: "Idle" },
    lastSharedId: null,
  });

  const requestShare = (model: Model, id: string): UpdateReturn => {
    const seq = model.loadSeq + 1;
    const next: Model = { ...model, loadSeq: seq, load: { _tag: "LoadingShare", id }, notes: [] };
    return { model: next, commands: [LoadShare({ id, seq }), SetTitle({ title: titleFor(next) })] };
  };

  const onStudioEvent = (model: Model, event: StudioEvent): UpdateReturn => {
    switch (event._tag) {
      case "Edited":
        // Any edit after a check started makes its answer stale.
        return { model: { ...model, edited: true, lastSharedId: null, stale: model.result !== null || model.checkPhase !== "idle" } };
      case "Diagnostics": {
        const count = { errors: event.errors, warnings: event.warnings };
        return { model: event.file === "tla" ? { ...model, diagTla: count } : { ...model, diagCfg: count } };
      }
      case "Playback":
        return { model: { ...model, playing: event.playing } };
      case "Step": {
        const next: Model = { ...model, step: event.index };
        // The page's own moves after a check ("shell") are not news; the reader's moves are. A shown figure
        // speaks every step itself (its own polite region, in plain words), so the page stays quiet then.
        if (event.source === "shell" || model.checkPhase !== "done" || model.figure?.status === "shown") return { model: next };
        const state = resultStateFor(next);
        const trace = traceInputFor(next, state);
        if (trace === null || event.index >= trace.trace.rows.length) return { model: next };
        return { model: next, commands: [Announce({ text: stepAnnouncement(trace, event.index) })] };
      }
      case "Shortcut":
        return startCheck(model, true);
      case "WidgetFailed":
        return {
          model: {
            ...model,
            widgetError:
              // (not in COPY.md)
              event.widget === "lsp"
                ? `Error marks in the editor are off: the checker did not start (${event.message}).`
                : `The ${event.widget === "editor" ? "editor" : event.widget === "figure" ? "drawing" : "state graph"} could not start: ${event.message}`,
          },
        };
    }
  };

  const pickPreset = (model: Model, id: string): UpdateReturn => {
    const closed: Model = { ...model, pickerOpen: false, pickerQuery: "" };
    const close = CloseDialog({ id: PICKER_ID });
    if (model.route._tag === "Playground" && model.route.presetId === id) {
      const loaded = loadPreset(closed, id, { arrival: false });
      return { model: loaded.model, commands: [close, ...(loaded.commands ?? [])] };
    }
    return { model: closed, commands: [close, Navigate({ href: `/playground?preset=${encodeURIComponent(id)}` })] };
  };

  const onClick = (model: Model, name: string, arg: string): UpdateReturn => {
    switch (name) {
      case PG_ACTIONS.check:
        return startCheck(model, true);
      case PG_ACTIONS.picker:
        if (model.assets !== "ready") return { model };
        return { model: { ...model, pickerOpen: true, pickerQuery: "" }, commands: [OpenDialog({ id: PICKER_ID, focus: PICKER_SEARCH_ID })] };
      case PG_ACTIONS.pick:
        return pickPreset(model, arg);
      case PG_ACTIONS.clearSearch:
        return { model: { ...model, pickerQuery: "" } };
      case PG_ACTIONS.options:
        return { model: { ...model, optionsOpen: !model.optionsOpen } };
      case PG_ACTIONS.flag:
        if (!isFlagName(arg)) throw new Error(`playground: unknown flag ${arg}`);
        return { model: { ...model, flags: { ...model.flags, [arg]: !model.flags[arg] }, stale: model.result !== null } };
      case PG_ACTIONS.tab:
        if (arg !== "tla" && arg !== "cfg") throw new Error(`playground: unknown tab ${arg}`);
        return { model: { ...model, tab: arg } };
      case PG_ACTIONS.variant: {
        if (arg !== "buggy" && arg !== "fixed") throw new Error(`playground: unknown variant ${arg}`);
        if (model.source._tag !== "Preset" || startExampleById(model.source.id) === undefined) return { model };
        // Before the editor is in, the choice is kept and applied when the example loads (enterRoute).
        if (model.assets !== "ready") return { model: { ...model, variant: arg } };
        const next: Model = { ...cleared(model), variant: arg, notes: [] };
        return { model: next, commands: [ApplyPreset({ id: model.source.id, variant: arg, run: false })] };
      }
      case PG_ACTIONS.step: {
        const index = Number(arg);
        if (!Number.isInteger(index)) throw new Error(`playground: bad step ${arg}`);
        const rows = model.result?.trace?.rows.length ?? 0;
        if (index < 0 || index >= rows || index === model.step) return { model };
        return { model, commands: [GoStep({ index })] };
      }
      case PG_ACTIONS.play:
        return { model, commands: [SetPlaying({ on: !model.playing })] };
      case PG_ACTIONS.gotoError: {
        const result = model.result;
        if (result === null || result.errorFile === null || result.errorLine === null) return { model };
        return { model: { ...model, tab: result.errorFile }, commands: [GotoLine({ file: result.errorFile, line: result.errorLine, col: result.errorCol })] };
      }
      case PG_ACTIONS.share: {
        if (model.assets !== "ready") return { model };
        const title = model.source._tag === "None" || model.source._tag === "Link" ? "" : sourceLabel(model.source);
        return {
          model: { ...model, pickerOpen: false, share: { ...CLOSED_SHARE, phase: "editing", title } },
          commands: [MeasureShare({ title }), OpenDialog({ id: SHARE_ID, focus: SHARE_TITLE_ID })],
        };
      }
      case PG_ACTIONS.createShare: {
        if (model.share.phase !== "editing" && model.share.phase !== "failed") return { model };
        const presetId = model.source._tag === "Preset" && !model.edited && model.variant === "buggy" ? model.source.id : null;
        return {
          model: { ...model, share: { ...model.share, phase: "posting", error: "" } },
          commands: [PostShare({ title: model.share.title, flags: model.flags, presetId })],
        };
      }
      case PG_ACTIONS.copyLink:
        return model.share.url === "" ? { model } : { model, commands: [CopyText({ text: model.share.url })] };
      case PG_ACTIONS.closeDialog:
        return closeDialogs(model);
      case PG_ACTIONS.retryShare:
        return model.route._tag === "Shared" && model.load._tag === "ShareFailed" ? requestShare(model, model.route.id) : { model };
      default:
        throw new Error(`playground: unknown action ${name}`);
    }
  };

  const closeDialogs = (model: Model): UpdateReturn => {
    const commands = [
      ...(model.pickerOpen ? [CloseDialog({ id: PICKER_ID })] : []),
      ...(model.share.phase !== "closed" && model.share.phase !== "posting" ? [CloseDialog({ id: SHARE_ID })] : []),
    ];
    return {
      model: { ...model, pickerOpen: false, pickerQuery: "", share: model.share.phase === "posting" ? model.share : CLOSED_SHARE },
      commands,
    };
  };

  const update = (model: Model, message: Message): UpdateReturn =>
    Message.match<UpdateReturn>(message, {
      LoadedAssets: ({ presets, groups, defaultPresetId }) => {
        const ready: Model = { ...model, assets: "ready", presets: [...presets], groups: [...groups], defaultPresetId };
        return enterRoute(ready, model.route, true);
      },
      FailedAssets: ({ message: reason }) => {
        const next: Model = { ...model, assets: "failed", assetsError: reason };
        const said = resultCopy(resultStateFor(next)).announce;
        return { model: next, commands: said === null ? [] : [Announce({ text: said })] };
      },
      LoadedWasm: () => ({ model: { ...model, wasm: "ready" } }),
      FailedWasm: ({ message: reason }) => {
        const next: Model = { ...model, wasm: "failed", wasmError: reason };
        const said = resultCopy(resultStateFor(next)).announce;
        return { model: next, commands: said === null ? [] : [Announce({ text: said })] };
      },
      ChangedRoute: ({ route }) => {
        // A press kept for the page the reader is leaving does not carry over; the reserved box goes too.
        const moved: Model = { ...model, pendingCheck: false, headReserve: "none" };
        if (model.assets !== "ready") return { model: { ...moved, route } };
        return enterRoute({ ...moved, share: model.share.phase === "done" ? model.share : CLOSED_SHARE }, route, false);
      },
      GotStudioEvent: ({ event }) => onStudioEvent(model, event),
      AppliedDocs: ({ run }) =>
        run || model.pendingCheck ? startCheck({ ...model, pendingCheck: false }, model.pendingCheck && model.checkByReader) : { model },
      Clicked: ({ name, arg }) => onClick(model, name, arg),
      Typed: ({ name, value }) => {
        if (name === PG_INPUTS.pickerQuery) return { model: { ...model, pickerQuery: value } };
        if (name === PG_INPUTS.shareTitle) {
          return {
            model: { ...model, share: { ...model.share, title: value, phase: model.share.phase === "failed" ? "editing" : model.share.phase } },
            commands: [MeasureShare({ title: value })],
          };
        }
        throw new Error(`playground: unknown input ${name}`);
      },
      PressedCheckKey: () => startCheck(model, true),
      PressedEscape: () => (model.pickerOpen || model.share.phase !== "closed" ? closeDialogs(model) : { model }),
      PreparedCheck: ({ module, tla, cfg }) => {
        const seq = model.checkSeq + 1;
        const presetId = model.source._tag === "Preset" && !model.edited ? model.source.id : null;
        const start = model.source._tag === "Preset" ? startExampleById(model.source.id) : undefined;
        const figure = start === undefined ? null : { id: start.id, kind: model.variant };
        return {
          model: { ...model, checkSeq: seq, checkPhase: "checking", checkFailure: "", checkModule: module, checkedEdited: model.edited, stale: false, playing: false },
          commands: [RunCheck({ seq, flags: model.flags, presetId, title: sourceLabel(model.source), tla, cfg, figure })],
        };
      },
      CompletedCheck: ({ seq, summary, figure }) => {
        if (seq !== model.checkSeq) return { model };
        const steps = summary.trace?.rows.length ?? 0;
        const next: Model = { ...model, checkPhase: "done", result: summary, figure, step: Math.max(0, steps - 1), playing: false };
        const said = resultCopy(resultStateFor(next)).announce;
        return {
          model: next,
          commands: [...(said === null ? [] : [Announce({ text: said })]), FollowStep(), ...(model.checkByReader ? [RevealResult()] : [])],
        };
      },
      FailedCheck: ({ seq, message: reason }) => {
        if (seq !== model.checkSeq) return { model };
        const next: Model = { ...model, checkPhase: "failed", checkFailure: reason, result: null, figure: null, playing: false };
        const said = resultCopy(resultStateFor(next)).announce;
        return { model: next, commands: said === null ? [] : [Announce({ text: said })] };
      },
      MeasuredShare: ({ placeholder, overLimit }) => ({ model: { ...model, share: { ...model.share, placeholder, overLimit } } }),
      CreatedShare: ({ id, url, title }) => {
        const share: Model["share"] = { ...model.share, phase: "done", url, title, copy: "idle" };
        if (model.route._tag === "Shared" && model.route.id === id) {
          // Already on /p/<id> (same content shared again): the router will not navigate.
          const next = ownShare({ ...model, share }, id, title);
          return { model: next, commands: [CopyText({ text: url }), SetTitle({ title: titleFor(next) })] };
        }
        return { model: { ...model, lastSharedId: id, share }, commands: [CopyText({ text: url }), Navigate({ href: `/p/${id}` }), RefocusShare()] };
      },
      FailedCreateShare: ({ message: reason }) => ({ model: { ...model, share: { ...model.share, phase: "failed", error: reason } } }),
      CopiedLink: ({ ok }) => ({ model: { ...model, share: { ...model.share, copy: ok ? "copied" : "failed" } } }),
      LoadedShare: ({ seq, id, title, spec, cfg, flags }) => {
        if (!isCurrentLoad(model, seq, id)) return { model };
        const next: Model = {
          ...cleared(model),
          source: { _tag: "Share", id, title },
          load: { _tag: "Idle" },
          lastSharedId: null,
          flags,
          // The heading already showed this share on the first frame: nothing may be added under it now.
          notes: [],
        };
        return { model: next, commands: [ApplyDocs({ tla: spec, cfg, run: warmAtMount() }), SetTitle({ title: titleFor(next) })] };
      },
      MissingShare: ({ seq, id }) =>
        isCurrentLoad(model, seq, id) ? { model: { ...model, load: { _tag: "MissingShare", id } }, commands: [SetTitle({ title: SITE_TITLES.notFound })] } : { model },
      FailedLoadShare: ({ seq, id, message: reason }) =>
        isCurrentLoad(model, seq, id) ? { model: { ...model, load: { _tag: "ShareFailed", id, message: reason } } } : { model },
      Completed: () => ({ model }),
    });

  const isCurrentLoad = (model: Model, seq: number, id: string): boolean =>
    seq === model.loadSeq && model.route._tag === "Shared" && model.route.id === id;

  // --- Mounts ----------------------------------------------------------------

  const MountWorkspace = Mount.define("MountWorkspace", {
    messages: [Message.Completed],
    execute: ({ element }) =>
      Effect.acquireRelease(
        Effect.sync(() => studio.attachWorkspace(element)),
        () => Effect.sync(() => studio.detachWorkspace()),
      ).pipe(Effect.as(Message.Completed())),
  });

  const MountFigure = Mount.define("MountFigure", {
    messages: [Message.Completed],
    execute: ({ element }) =>
      Effect.acquireRelease(
        Effect.sync(() => studio.attachFigure(element)),
        () => Effect.sync(() => studio.detachFigure()),
      ).pipe(Effect.as(Message.Completed())),
  });

  const MountVisualizer = Mount.define("MountVisualizer", {
    messages: [Message.Completed],
    execute: ({ element }) =>
      Effect.acquireRelease(
        Effect.sync(() => studio.attachVisualizer(element)),
        () => Effect.sync(() => studio.detachVisualizer()),
      ).pipe(Effect.as(Message.Completed())),
  });

  // --- Subscriptions ---------------------------------------------------------

  const subscriptions = Subscription.make<Model, Message>()(() => ({
    route: Port.subscriptionEntry(ports.inbound.route, (route) => Message.ChangedRoute({ route })),
    studio: Port.subscriptionEntry(ports.inbound.studio, (event) => Message.GotStudioEvent({ event })),
    keys: Subscription.persistentEntry(
      Dom.streamFromKeyBindings<Message>({
        bindings: [
          { keys: "Mod+Enter", whileTyping: "Allow", mapEvent: () => Message.PressedCheckKey() },
          { keys: "Escape", whileTyping: "Allow", preventDefault: false, mapEvent: () => Message.PressedEscape() },
        ],
      }),
    ),
  }));

  // --- Init ------------------------------------------------------------------

  const init = (): UpdateReturn => {
    const route = toRouteState(ctx.route);
    const first = firstHead(route, window.location.hash, document);
    return {
      model: {
        assets: "loading",
        assetsError: "",
        wasm: "loading",
        wasmError: "",
        presets: [],
        groups: [],
        defaultPresetId: "",
        route,
        source: first.source,
        load: route._tag === "Shared" ? { _tag: "LoadingShare", id: route.id } : { _tag: "Idle" },
        loadSeq: 0,
        edited: false,
        notes: [...first.notes],
        headReserve: first.reserve,
        pendingCheck: false,
        variant: "buggy",
        tab: "tla",
        flags: first.flags,
        optionsOpen: false,
        checkPhase: "idle",
        checkSeq: 0,
        checkFailure: "",
        checkModule: "",
        checkByReader: false,
        result: null,
        figure: null,
        checkedEdited: false,
        stale: false,
        step: 0,
        playing: false,
        diagTla: { errors: 0, warnings: 0 },
        diagCfg: { errors: 0, warnings: 0 },
        widgetError: "",
        pickerOpen: false,
        pickerQuery: "",
        share: CLOSED_SHARE,
        lastSharedId: null,
      },
      commands: [BootAssets(), WatchWasm()],
    };
  };

  return Runtime.makeElement({
    Model,
    init,
    update,
    view: (model: Model, h: HtmlBuilder<Message>) => view(model, h, { MountWorkspace, MountVisualizer, MountFigure }),
    subscriptions,
    ports,
    container,
  });
};

// ============================================================================
// View
// ============================================================================

interface Mounts {
  readonly MountWorkspace: () => Parameters<HtmlBuilder<Message>["OnMount"]>[0];
  readonly MountVisualizer: () => Parameters<HtmlBuilder<Message>["OnMount"]>[0];
  readonly MountFigure: () => Parameters<HtmlBuilder<Message>["OnMount"]>[0];
}

const headInputFor = (model: Model): HeadInput => {
  const notes: Array<string> = [...model.notes];
  const base = {
    edited: model.edited,
    notes,
    waiting: model.assets === "loading",
    ...(model.headReserve === "none" ? {} : { reserve: model.headReserve }),
  };
  switch (model.load._tag) {
    case "LoadingShare":
      // The Edge embedded this share: its heading is final from the first frame.
      if (model.source._tag === "Share" && model.source.id === model.load.id) break;
      // (not in COPY.md) Replaced in place by the share's title and sentence.
      return { ...base, title: "Shared spec", description: `Loading the shared spec ${model.load.id}.`, variant: null };
    case "MissingShare":
      // (not in COPY.md)
      return { ...base, title: "No such shared spec", description: `There is no shared spec called ${model.load.id}. Check the link, or pick an example.`, variant: null };
    case "ShareFailed":
      // (not in COPY.md)
      return { ...base, title: "The shared spec did not load", description: `${model.load.message}.`, variant: null };
    case "Idle":
      break;
  }
  switch (model.source._tag) {
    case "Preset": {
      const start = startExampleById(model.source.id);
      if (start !== undefined) {
        return { ...base, title: start.title, description: model.variant === "fixed" ? FIXED_DESCRIPTION : start.description, variant: model.variant };
      }
      return { ...base, title: model.source.name, description: model.source.note, variant: null };
    }
    case "Pending":
      // (not in COPY.md) Only when the Edge's title did not name the preset (a legacy #preset= link).
      return { ...base, title: model.source.name ?? "Loading the example", description: null, variant: null };
    case "Share":
      // (not in COPY.md)
      return { ...base, title: model.source.title, description: "Opened from a shared link. Your edits stay in this tab until you press Share.", variant: null };
    case "Link":
      // (not in COPY.md)
      return { ...base, title: "Shared spec", description: "Opened from an older shared link. Your edits stay in this tab until you press Share.", variant: null };
    case "None":
      return { ...base, title: null, description: null, variant: null };
  }
};

const ICON_CHEVRON = "M4 6l4 4 4-4";

const toolbarTree = (model: Model, headTitle: string | null): UiElement => {
  const ready = model.assets === "ready";
  const notReady = ready ? {} : { "aria-disabled": "true" };
  return el("div", { class: "pg-toolbar", role: "group", "aria-label": "Playground controls" }, [
    el(
      "button",
      {
        class: "pg-example-btn",
        type: "button",
        id: "pg-example-btn",
        "aria-haspopup": "dialog",
        "aria-expanded": model.pickerOpen ? "true" : "false",
        "aria-controls": PICKER_ID,
        ...notReady,
        on: { click: [PG_ACTIONS.picker, ""] },
      },
      [
        el("span", { class: "ui-label pg-example-label" }, ["Example"]),
        // (not in COPY.md) Before an example is chosen.
        el("span", { class: "pg-example-name" }, [headTitle ?? "Choose one"]),
        el("svg", { class: "pg-chevron", viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false" }, [
          el("path", { d: ICON_CHEVRON, fill: "none", stroke: "currentColor", "stroke-width": "1.5" }),
        ]),
      ],
    ),
    el("div", { class: "pg-toolbar-actions" }, [
      el(
        "button",
        {
          class: "ui-btn ui-btn--solid pg-check",
          type: "button",
          "aria-keyshortcuts": "Control+Enter Meta+Enter",
          // A checker that failed to load cannot check: the result pane says why. While the editor loads
          // the button is inert too, says why, and a press is kept (startCheck).
          ...(model.wasm === "failed" || model.assets === "failed" ? { "aria-disabled": "true" } : {}),
          ...(model.assets === "loading" && model.wasm !== "failed" ? { "aria-disabled": "true", "aria-describedby": WAIT_REASON_ID } : {}),
          on: { click: [PG_ACTIONS.check, ""] },
        },
        ["Check"],
      ),
      el(
        "button",
        { class: "ui-btn ui-btn--line pg-share-btn", type: "button", "aria-haspopup": "dialog", "aria-controls": SHARE_ID, ...notReady, on: { click: [PG_ACTIONS.share, ""] } },
        ["Share"],
      ),
      el(
        "button",
        {
          class: "ui-btn ui-btn--line pg-options-btn",
          type: "button",
          "aria-expanded": model.optionsOpen ? "true" : "false",
          "aria-controls": OPTIONS_ID,
          on: { click: [PG_ACTIONS.options, ""] },
        },
        ["Options"],
      ),
    ]),
  ]);
};

/** (not in COPY.md) The three checker switches, in plain words. */
const OPTION_TEXT: ReadonlyArray<{ readonly flag: FlagName; readonly label: string; readonly hint: string }> = [
  { flag: "deadlock", label: "Check for deadlock", hint: "Report a state where no step can run." },
  { flag: "symbolic", label: "Prove the rules", hint: "Try to prove each rule for every step, without listing every state." },
  { flag: "symmetry", label: "Use symmetry", hint: "Count states that differ only by swapping interchangeable values once." },
];

const optionsTree = (model: Model): UiElement =>
  el("div", { class: "pg-options", id: OPTIONS_ID, ...(model.optionsOpen ? {} : { hidden: true }) }, [
    el(
      "ul",
      { class: "pg-options-list", "aria-label": "Checker options" },
      OPTION_TEXT.map((option) =>
        el("li", { class: "pg-option" }, [
          checkbox({ id: `pg-opt-${option.flag}`, label: option.label, checked: model.flags[option.flag], on: [PG_ACTIONS.flag, option.flag] }),
          el("p", { class: "ui-small pg-option-hint" }, [option.hint]),
        ]),
      ),
    ),
    // (not in COPY.md)
    model.result !== null && model.stale ? el("p", { class: "ui-small" }, ["Press Check to use the new options."]) : null,
  ]);

const diagText = (count: { readonly errors: number; readonly warnings: number }): string | null => {
  const parts: Array<string> = [];
  if (count.errors > 0) parts.push(`${count.errors} ${count.errors === 1 ? "error" : "errors"}`);
  if (count.warnings > 0) parts.push(`${count.warnings} ${count.warnings === 1 ? "warning" : "warnings"}`);
  return parts.length === 0 ? null : parts.join(", ");
};

const editorTree = (model: Model): UiElement => {
  const tab = (file: "tla" | "cfg", text: string, count: Model["diagTla"]): UiElement => {
    const diag = diagText(count);
    return el(
      "button",
      {
        class: "ui-tab pg-tab",
        type: "button",
        role: "tab",
        id: `pg-tab-${file}`,
        "aria-selected": model.tab === file ? "true" : "false",
        "aria-controls": "pg-editor-panel",
        tabindex: model.tab === file ? 0 : -1,
        on: { click: [PG_ACTIONS.tab, file] },
      },
      [text, diag === null ? null : el("span", { class: "pg-diag" }, [diag])],
    );
  };
  // One block that keeps its own height: beside a long result it stays in view (sticky in its pane)
  // instead of stretching into an empty editor.
  return el("section", { class: "pg-pane pg-editor", "aria-label": "Editor" }, [
    el("div", { class: "pg-editor-body" }, [
      el("div", { class: "ui-tablist pg-tabs", role: "tablist", "aria-label": "Files" }, [tab("tla", "Spec", model.diagTla), tab("cfg", "Config", model.diagCfg)]),
      el("div", {
        class: "pg-editor-host",
        id: "pg-editor-panel",
        role: "tabpanel",
        "aria-labelledby": `pg-tab-${model.tab}`,
        "data-tab": model.tab,
        "data-mount": PG_MOUNTS.editor,
        key: "pg-editor-host",
      }),
      // (not in COPY.md) The editor keeps Tab for indenting.
      el("p", { class: "ui-small pg-editor-hint", id: EDITOR_HINT_ID }, ["In the editor, Tab indents. Press Escape, then Tab, to move on."]),
      model.widgetError === "" ? null : el("p", { class: "ui-small pg-widget-error", role: "status" }, [model.widgetError]),
    ]),
  ]);
};

const pickerTree = (model: Model): UiElement => {
  const groupLabel = new Map(model.groups.map((group) => [group.id, group.label]));
  const currentId = model.source._tag === "Preset" ? model.source.id : null;
  const sections = model.groups
    .map((group) => {
      const items = model.presets.filter((preset) => preset.group === group.id && matchesQuery(preset, group.label, model.pickerQuery));
      if (items.length === 0) return null;
      return el("li", { class: "pg-pick-group" }, [
        el("h3", { class: "ui-label pg-pick-group-h", id: `pg-group-${group.id}` }, [group.label]),
        el(
          "ul",
          { class: "pg-pick-list", "aria-labelledby": `pg-group-${group.id}` },
          items.map((preset) =>
            el("li", {}, [
              el(
                "button",
                {
                  class: "pg-pick",
                  type: "button",
                  ...(preset.id === currentId ? { "aria-current": "true" } : {}),
                  on: { click: [PG_ACTIONS.pick, preset.id] },
                },
                [el("span", { class: "pg-pick-name" }, [preset.name]), el("span", { class: "pg-pick-note" }, [preset.note])],
              ),
            ]),
          ),
        ),
      ]);
    })
    .filter((section): section is UiElement => section !== null);
  const total = model.presets.filter((preset) => matchesQuery(preset, groupLabel.get(preset.group) ?? "", model.pickerQuery)).length;
  return el("dialog", { class: "pg-dialog pg-picker", id: PICKER_ID, "aria-labelledby": "pg-picker-h" }, [
    el("div", { class: "pg-dialog-head" }, [
      // (not in COPY.md)
      el("h2", { class: "ui-h3", id: "pg-picker-h" }, ["Pick an example"]),
      button({ label: "Close", variant: "line", on: [PG_ACTIONS.closeDialog, ""] }),
    ]),
    el("div", { class: "pg-dialog-body pg-picker-search" }, [
      // (not in COPY.md)
      textInput({ id: PICKER_SEARCH_ID, label: "Search examples", type: "search", value: model.pickerQuery, autocomplete: "off", onInput: PG_INPUTS.pickerQuery }),
      el("p", { class: "ui-small pg-picker-count", role: "status" }, [`${total} ${total === 1 ? "example" : "examples"}`]),
    ]),
    total === 0
      ? el("div", { class: "pg-dialog-body pg-picker-empty" }, [
          // (not in COPY.md)
          el("p", {}, ["No example matches that search."]),
          button({ label: "Clear search", variant: "line", on: [PG_ACTIONS.clearSearch, ""] }),
        ])
      : el("ul", { class: "pg-pick-groups" }, sections),
  ]);
};

const shareTree = (model: Model): UiElement => {
  const share = model.share;
  const body: Array<Child> = [];
  if (share.phase === "done") {
    body.push(
      el("p", { class: "pg-share-status", role: "status" }, [
        // (not in COPY.md)
        share.copy === "copied" ? "Link created and copied." : share.copy === "failed" ? "Link created. Copying failed: select the link and copy it." : "Link created.",
      ]),
      el("div", { class: "ui-field" }, [
        el("label", { class: "ui-field-label", for: SHARE_LINK_ID }, ["Link"]),
        el("input", { class: "ui-input ui-input--mono", id: SHARE_LINK_ID, type: "text", readonly: true, value: share.url }),
      ]),
      el("div", { class: "ui-actions" }, [
        button({ label: "Copy link", variant: "solid", id: SHARE_COPY_ID, on: [PG_ACTIONS.copyLink, ""] }),
        button({ label: "Close", variant: "line", on: [PG_ACTIONS.closeDialog, ""] }),
      ]),
    );
  } else {
    const error = share.error !== "" ? share.error : share.overLimit;
    body.push(
      textInput({
        id: SHARE_TITLE_ID,
        // (not in COPY.md)
        label: "Title",
        hint: "Shown on the link's preview card.",
        value: share.title,
        placeholder: share.placeholder,
        onInput: PG_INPUTS.shareTitle,
        ...(error === null ? {} : { error }),
        ...(share.phase === "posting" ? { disabled: true } : {}),
      }),
      el("div", { class: "ui-actions" }, [
        el(
          "button",
          {
            class: "ui-btn ui-btn--solid",
            type: "button",
            ...(share.phase === "posting" || share.overLimit !== null ? { "aria-disabled": "true" } : {}),
            on: { click: [PG_ACTIONS.createShare, ""] },
          },
          // (not in COPY.md)
          [share.phase === "posting" ? "Creating link" : "Create link"],
        ),
        button({ label: "Cancel", variant: "line", on: [PG_ACTIONS.closeDialog, ""] }),
      ]),
    );
  }
  return el("dialog", { class: "pg-dialog pg-share", id: SHARE_ID, "aria-labelledby": "pg-share-h", "aria-describedby": "pg-share-what" }, [
    el("div", { class: "pg-dialog-head" }, [el("h2", { class: "ui-h3", id: "pg-share-h" }, ["Share"])]),
    el("div", { class: "pg-dialog-body ui-flow" }, [
      el("p", { id: "pg-share-what" }, ['"Share" stores the spec and config on tiger-tla.dev and gives you a link. Anyone with the link can read them.']),
      ...body,
    ]),
  ]);
};

const graphMinWidth = (model: Model): number => {
  const depth = model.result?.depth ?? 0;
  // One drawn layer per level, about 150 px each, plus the label allowances of the visualizer's camera.
  return depth > 0 ? depth * 150 + 160 : 0;
};

const view = (model: Model, h: HtmlBuilder<Message>, mounts: Mounts): Html => {
  const state = resultStateFor(model);
  const head = headInputFor(model);
  const result = model.result;
  const done = model.checkPhase === "done" && result !== null;
  const trace = traceInputFor(model, state);
  const errorLine =
    done && result.errorLine !== null && result.errorFile !== null && (state.kind === "parseError" || state.kind === "configError")
      ? { file: result.errorFile, line: result.errorLine }
      : null;
  const drawn = done && result.stateCount !== null && result.stateCount > 0 && state.kind !== "parseError" && state.kind !== "configError";
  const tree = el("div", { class: "pg", "data-result": state.kind }, [
    el("div", { class: "cell cell--tight pg-head-cell" }, [
      headTree(head),
      model.load._tag === "ShareFailed"
        ? button({ label: "Try again", variant: "line", on: [PG_ACTIONS.retryShare, ""] })
        : model.load._tag === "MissingShare"
          ? button({ label: "Open the playground", variant: "line", href: "/playground" })
          : null,
    ]),
    toolbarTree(model, head.title),
    optionsTree(model),
    el("div", { class: "pg-panes" }, [
      editorTree(model),
      resultTree({
        state,
        stale: model.stale && model.checkPhase === "done",
        counts:
          done && (state.kind === "passed" || state.kind === "violated" || state.kind === "deadlock" || state.kind === "liveness" || state.kind === "assertion" || state.kind === "proved")
            ? { distinct: result.distinct, generated: result.generated, depth: result.depth, time: formatMs(result.elapsedMs) }
            : null,
        trace,
        gotoLine: errorLine,
      }),
      graphTree({
        state,
        distinct: done ? result.distinct : null,
        drawn,
        hasPath: drawn && trace !== null,
        minWidth: drawn ? graphMinWidth(model) : 0,
      }),
    ]),
    // Dom.showDialog opens with show(), which draws no ::backdrop: this one dims the (inert) page.
    el("div", { class: "pg-backdrop", "aria-hidden": "true", ...(model.pickerOpen || model.share.phase !== "closed" ? {} : { hidden: true }) }),
    pickerTree(model),
    shareTree(model),
    // /visualizer.js writes step narration into #live by id. The page speaks its own trace steps (one
    // counter), so this stays the single #live element and is silent.
    el("div", { id: "live", class: "sr-only", "aria-hidden": "true" }),
  ]);
  const node = toFoldkit(h, tree, {
    action: (name, arg) => (name === PG_INPUTS.pickerQuery || name === PG_INPUTS.shareTitle ? Message.Typed({ name, value: arg }) : Message.Clicked({ name, arg })),
    mount: (name) => {
      if (name === PG_MOUNTS.editor) return h.OnMount(mounts.MountWorkspace());
      if (name === PG_MOUNTS.graph) return h.OnMount(mounts.MountVisualizer());
      if (name.startsWith("figure:")) return h.OnMount(mounts.MountFigure());
      throw new Error(`playground: unknown mount ${name}`);
    },
  });
  if (typeof node === "string") throw new Error("playground: the view rendered text");
  return node;
};

// ============================================================================
// Keyboard: the trace stepper and the example list
// ============================================================================

/** Arrow keys on the stepper step the trace; Home and End jump to the ends. */
const onStepperKey = (event: KeyboardEvent, studio: Studio): boolean => {
  const stepper = event.target instanceof Element ? event.target.closest("[data-pg-stepper]") : null;
  if (stepper === null || event.altKey || event.ctrlKey || event.metaKey) return false;
  const at = studio.activeStep();
  switch (event.key) {
    case "ArrowLeft":
    case "ArrowUp":
      studio.goStep(at - 1);
      return true;
    case "ArrowRight":
    case "ArrowDown":
      studio.goStep(at + 1);
      return true;
    case "Home":
      studio.goStep(0);
      return true;
    case "End":
      // The bus truncates with `| 0`: pass the real last index, never a huge number.
      studio.goStep(studio.traceLength() - 1);
      return true;
    default:
      return false;
  }
};

/** Up and Down move between the examples in the picker (it holds dozens of buttons). */
const onPickerKey = (event: KeyboardEvent): boolean => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return false;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return false;
  const dialog = target.closest(`#${PICKER_ID}`);
  if (dialog === null) return false;
  const items = [...dialog.querySelectorAll<HTMLElement>(".pg-pick")];
  if (items.length === 0) return false;
  const index = items.indexOf(target);
  const next = index < 0 ? (event.key === "ArrowDown" ? items[0] : undefined) : items[index + (event.key === "ArrowDown" ? 1 : -1)];
  if (next === undefined) return false;
  next.focus();
  return true;
};

// ============================================================================
// PageView
// ============================================================================

export const playgroundPage: PageView = {
  id: "playground",
  mount: (container, ctx) => {
    let send: ((event: StudioEvent) => void) | null = null;
    const backlog: StudioEvent[] = [];
    const studio = new Studio(ctx.wasm, (event) => {
      if (send === null) backlog.push(event);
      else send(event);
    });
    // Was the checker already loaded when this page mounted? An already-resolved promise settles in
    // microtasks, before this timer: only then may arrival check at once.
    let warm = false;
    let probing = true;
    ctx.wasm.whenReady().then(
      () => {
        if (probing) warm = true;
      },
      () => undefined,
    );
    const probe = window.setTimeout(() => {
      probing = false;
    }, 0);
    const handle = Runtime.embed(makeProgram({ container, ctx, studio, warmAtMount: () => warm }));
    send = (event) => handle.ports.studio.send(event);
    for (const event of backlog.splice(0)) send(event);
    // On the document: Foldkit renders the view in place of `container`, so a listener there would be
    // left on a detached node. Both handlers act only on targets inside the stepper or the picker.
    const doc = container.ownerDocument;
    const onKey = (event: KeyboardEvent): void => {
      if (onStepperKey(event, studio) || onPickerKey(event)) event.preventDefault();
    };
    doc.addEventListener("keydown", onKey);
    return {
      updateRoute: (route) => {
        if (route._tag !== "Playground" && route._tag !== "SharedPlayground") return;
        handle.ports.route.send(toRouteState(route));
      },
      dispose: () => {
        send = null;
        window.clearTimeout(probe);
        doc.removeEventListener("keydown", onKey);
        try {
          handle.dispose();
        } finally {
          studio.dispose();
        }
      },
    };
  },
};
