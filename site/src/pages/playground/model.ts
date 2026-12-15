/**
 * The playground's state, as Schemas, and the pure functions over it that `update`, `view`, `head` and the
 * tests share. Everything fetched (a share, a synced preset, the picker's list) is a query result, not a
 * field here: functions that need one take it as `SourceData`, which the page builds from its queries.
 *
 * DOM-free: the Worker renders the page, so nothing here reads the document.
 */
import { Schema } from "effect";

import { FigureIdSchema, FigureTraceSchema } from "../../figures/hostArgs.ts";

import { SHARE_LIMITS, SITE_TITLES } from "../../contracts.ts";
import type { AppRoute } from "../../routes.ts";
import { FLAG_NAMES, badLinkNote, LINK_DESCRIPTION, LINK_TITLE, PRESET_LOADING, SHARE, SHARE_DESCRIPTION, SHARE_FAILED, SHARE_LOADING, SHARE_MISSING, unknownExampleNote, type FlagName, type Flags } from "./copy.ts";
import { START_EXAMPLES, isStartExampleId, ruleOf, startExampleById, type StartExample, type StartExampleId } from "./examples.ts";
import { resultStateOf, type ResultState } from "./states.ts";
import { traceLead, type BrokenAt, type TraceData } from "./trace.ts";
import { decodeLegacySpec } from "./source.ts";

// ============================================================================
// Schemas
// ============================================================================

export const FlagsSchema = Schema.Struct({ deadlock: Schema.Boolean, symbolic: Schema.Boolean, symmetry: Schema.Boolean });
export const FlagNameSchema = Schema.Literals(["deadlock", "symbolic", "symmetry"]);
export const DEFAULT_FLAGS: Flags = { deadlock: true, symbolic: false, symmetry: false };

export const Docs = Schema.Struct({ tla: Schema.String, cfg: Schema.String });
export type Docs = typeof Docs.Type;

export const EditorFile = Schema.Literals(["tla", "cfg"]);
export type EditorFile = typeof EditorFile.Type;

export const Variant = Schema.Literals(["buggy", "fixed"]);
export type Variant = typeof Variant.Type;

const StartId = Schema.Literals(["oversell", "lease", "retry", "cache", "crash"]);

/**
 * What the editors were loaded from. Its words (title, sentence) and files come from examples.ts for a
 * Start here example, from the `GetPreset` / `GetShare` queries for a synced preset or a share, and from
 * the link itself for a legacy `#spec=` link (the server never sees a hash).
 */
export const Source = Schema.Union([
  Schema.TaggedStruct("Start", { id: StartId }),
  Schema.TaggedStruct("Preset", { id: Schema.String }),
  Schema.TaggedStruct("Share", { id: Schema.String }),
  Schema.TaggedStruct("Link", { docs: Docs, flags: FlagsSchema }),
]);
export type Source = typeof Source.Type;

export const TraceSchema = Schema.Struct({
  vars: Schema.Array(Schema.String),
  rows: Schema.Array(Schema.Struct({ action: Schema.NullOr(Schema.String), values: Schema.Record(Schema.String, Schema.String) })),
  loopTo: Schema.NullOr(Schema.Number),
});

/** What the page keeps of a finished check (studio.ts `summarize`): the counts, where an error is, and the trace. */
export const Summary = Schema.Struct({
  status: Schema.String,
  exitCode: Schema.Number,
  distinct: Schema.NullOr(Schema.Number),
  generated: Schema.NullOr(Schema.Number),
  depth: Schema.NullOr(Schema.Number),
  elapsedMs: Schema.Number,
  violatedName: Schema.NullOr(Schema.String),
  message: Schema.NullOr(Schema.String),
  errorFile: Schema.NullOr(EditorFile),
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
export type Summary = typeof Summary.Type;

/** The example's figure for the latest result: shown (its live model is the Studio's), or why it is hidden. */
export const FigureState = Schema.Union([
  /** `live`: the run the figure draws (the checker's trace as data, for `FigureHost`). */
  Schema.Struct({ status: Schema.Literal("shown"), id: FigureIdSchema, live: FigureTraceSchema }),
  Schema.Struct({ status: Schema.Literal("unparsed"), id: Schema.String }),
]);
export type FigureState = typeof FigureState.Type;

export const DiagCount = Schema.Struct({ errors: Schema.Number, warnings: Schema.Number });
export type DiagCount = typeof DiagCount.Type;

export const ShareState = Schema.Struct({
  phase: Schema.Literals(["closed", "editing", "posting", "done", "failed"]),
  title: Schema.String,
  error: Schema.String,
  url: Schema.String,
  copy: Schema.Literals(["idle", "copied", "failed"]),
  /** Shown in the empty Title field: the spec's MODULE name. */
  placeholder: Schema.String,
  overLimit: Schema.NullOr(Schema.String),
});
export type ShareState = typeof ShareState.Type;

export const CLOSED_SHARE: ShareState = { phase: "closed", title: "", error: "", url: "", copy: "idle", placeholder: "", overLimit: null };

export const Phase = Schema.Literals(["loading", "ready", "failed"]);

export const Model = Schema.Struct({
  source: Source,
  /** The reader's text, once it differs from what the source loaded; null shows the source's own files. */
  docs: Schema.NullOr(Docs),
  /** The text was edited since the source loaded (or since the last share was created). */
  edited: Schema.Boolean,
  /** Lines under the toolbar (an unknown example, a link that could not be read). */
  notes: Schema.Array(Schema.String),
  /** Start here examples: which of the two files is in the editor. */
  variant: Variant,
  tab: EditorFile,
  /** The checker switches the reader set; null keeps the source's own (a synced preset's or a share's). */
  flags: Schema.NullOr(FlagsSchema),
  optionsOpen: Schema.Boolean,
  /** CodeMirror (the editor mount reports it). */
  editor: Phase,
  editorError: Schema.String,
  /** The checker (WasmClient). */
  checker: Phase,
  checkerError: Schema.String,
  /** The checker was already loaded when the page mounted: arrival may check at once. */
  checkerWarm: Schema.Boolean,
  /** Arrival with a warm checker: check once the editor and the files are in. */
  autoCheck: Schema.Boolean,
  /** 1024 px and wider (HtmlSubscription.onMediaQuery). The server renders the wide layout's state. */
  wide: Schema.Boolean,
  /** Check was asked for (Ctrl/Cmd+Enter) before the editor was ready: it runs once it is. */
  pendingCheck: Schema.Boolean,
  checkPhase: Schema.Literals(["idle", "checking", "done", "failed"]),
  checkSeq: Schema.Number,
  checkFailure: Schema.String,
  checkModule: Schema.String,
  /** The reader asked for this check (bring the result into view on a phone). */
  checkByReader: Schema.Boolean,
  /** Try the fix / Back to the bug: focus the result's heading when the check they started is done. */
  focusResult: Schema.Boolean,
  checkedVariant: Variant,
  /** The latest result was checked on text the reader had edited. */
  checkedEdited: Schema.Boolean,
  /** A Start here result's Details: open on wide screens when the check finished, then the reader's. */
  detailsOpen: Schema.Boolean,
  result: Schema.NullOr(Summary),
  figure: Schema.NullOr(FigureState),
  /** The answer is older than the editors (or the options). */
  stale: Schema.Boolean,
  step: Schema.Number,
  playing: Schema.Boolean,
  /** The drawing is wider than its region (its zoom buttons hide then). */
  scrolls: Schema.Boolean,
  diagTla: DiagCount,
  diagCfg: DiagCount,
  widgetError: Schema.String,
  pickerOpen: Schema.Boolean,
  pickerQuery: Schema.String,
  share: ShareState,
  /** The share this page just created: the route change to it keeps the editors. */
  lastSharedId: Schema.NullOr(Schema.String),
  /** A pick in the picker navigated: focus goes back to the example button once the route has changed. */
  refocusExample: Schema.Boolean,
});
export type Model = typeof Model.Type;

// ============================================================================
// From the route
// ============================================================================

export type PlaygroundRoute = Extract<AppRoute, { readonly _tag: "Playground" | "SharedPlayground" }>;

const DEFAULT_EXAMPLE: StartExample = (() => {
  const first = START_EXAMPLES[0];
  if (first === undefined) throw new Error("[playground] no Start here example");
  return first;
})();

export const DEFAULT_START_ID: StartExampleId = DEFAULT_EXAMPLE.id;

/** What a route loads: a Start here example, a synced preset (any other `?preset=`), or a share. */
/** What a route opens, and the note said above the editors (a link that could not be read). */
export interface Arrival {
  readonly source: Source;
  readonly notes: ReadonlyArray<string>;
}

/** `?spec=` (a spec carried in the link) wins over `?preset=`; one that cannot be read opens the first example. */
export const arrivalOf = (route: PlaygroundRoute): Arrival => {
  if (route._tag === "SharedPlayground") return { source: { _tag: "Share", id: route.params.id }, notes: [] };
  const { spec, preset } = route.search;
  if (spec !== undefined) {
    try {
      const decoded = decodeLegacySpec(spec);
      return { source: { _tag: "Link", docs: { tla: decoded.tla, cfg: decoded.cfg }, flags: decoded.flags }, notes: [] };
    } catch (error) {
      return { source: { _tag: "Start", id: DEFAULT_START_ID }, notes: [badLinkNote(error instanceof Error ? error.message : String(error))] };
    }
  }
  if (preset === undefined) return { source: { _tag: "Start", id: DEFAULT_START_ID }, notes: [] };
  return { source: isStartExampleId(preset) ? { _tag: "Start", id: preset } : { _tag: "Preset", id: preset }, notes: [] };
};

export const sourceOfRoute = (route: PlaygroundRoute): Source => arrivalOf(route).source;

/**
 * The URL the Worker renders a playground request at: its canonical path (which never carries a spec, so
 * a spec link is not a page of its own), plus the `spec` the request carried, so a cold load of a spec
 * link is served with that spec (and nothing moves when the app takes over). Other paths are unchanged.
 */
export const playgroundRenderPath = (canonicalPath: string, search: string): string => {
  const spec = new URLSearchParams(search).get("spec");
  if (spec === null || new URL(canonicalPath, "http://x").pathname !== "/playground") return canonicalPath;
  return `${canonicalPath}${canonicalPath.includes("?") ? "&" : "?"}${new URLSearchParams({ spec }).toString()}`;
};

export const initialModel = (route: PlaygroundRoute): Model => ({
  source: sourceOfRoute(route),
  docs: null,
  edited: false,
  notes: [...arrivalOf(route).notes],
  variant: "buggy",
  tab: "tla",
  flags: null,
  optionsOpen: false,
  editor: "loading",
  editorError: "",
  checker: "loading",
  checkerError: "",
  checkerWarm: false,
  autoCheck: false,
  wide: true,
  pendingCheck: false,
  checkPhase: "idle",
  checkSeq: 0,
  checkFailure: "",
  checkModule: "",
  checkByReader: false,
  focusResult: false,
  checkedVariant: "buggy",
  checkedEdited: false,
  detailsOpen: true,
  result: null,
  figure: null,
  stale: false,
  step: 0,
  playing: false,
  scrolls: false,
  diagTla: { errors: 0, warnings: 0 },
  diagCfg: { errors: 0, warnings: 0 },
  widgetError: "",
  pickerOpen: false,
  pickerQuery: "",
  share: CLOSED_SHARE,
  lastSharedId: null,
  refocusExample: false,
});

/** The result of the last check and the editors' text go; what the reader chose (tab, options, dialogs) stays. */
export const cleared = (model: Model): Model => ({
  ...model,
  docs: null,
  edited: false,
  result: null,
  figure: null,
  checkPhase: "idle",
  checkFailure: "",
  stale: false,
  step: 0,
  playing: false,
  scrolls: false,
  focusResult: false,
});

// ============================================================================
// What the queries gave (the page converts AsyncResults to this)
// ============================================================================

export type Loaded<A> =
  | { readonly _tag: "Idle" }
  | { readonly _tag: "Loading" }
  | { readonly _tag: "Ready"; readonly value: A }
  | { readonly _tag: "Missing" }
  | { readonly _tag: "Failed"; readonly message: string };

export interface SharedSpec {
  readonly title: string;
  readonly tla: string;
  readonly cfg: string;
  readonly flags: Flags;
}

export interface SyncedPreset {
  readonly name: string;
  readonly note: string;
  readonly flags: Flags;
  readonly tla: string;
  readonly cfg: string;
}

export interface SourceData {
  readonly share: Loaded<SharedSpec>;
  readonly preset: Loaded<SyncedPreset>;
}


/** What the source shows, once its data is in: title, caption, files, flags, and why not when not. */
export interface Resolved {
  readonly title: string | null;
  readonly caption: string | null;
  /** A sentence on its way (a query in flight after a client navigation): its box is held. */
  readonly reserve?: "preset" | "share";
  /** The source's own files, or null while they load (or when there are none: a missing share). */
  readonly files: Docs | null;
  readonly flags: Flags;
  /** The Start here example this is, for its sentences, its fixed version and its figure. */
  readonly start: StartExample | null;
  /** Notes the source itself brings (an unknown example). */
  readonly notes: ReadonlyArray<string>;
  /** The share is missing (404) or failed to load: what the toolbar offers instead. */
  readonly shareProblem: "missing" | "failed" | null;
}

const filesOfStart = (example: StartExample, variant: Variant): Docs => {
  const files = variant === "fixed" ? example.fixed : example.buggy;
  return { tla: files.tla, cfg: files.cfg };
};

export const resolveSource = (model: Model, data: SourceData): Resolved => {
  const source = model.source;
  switch (source._tag) {
    case "Start": {
      const start = startExampleById(source.id);
      if (start === undefined) throw new Error(`[playground] no Start here example ${source.id}`);
      return { title: start.title, caption: start.description, files: filesOfStart(start, model.variant), flags: DEFAULT_FLAGS, start, notes: [], shareProblem: null };
    }
    case "Preset": {
      const preset = data.preset;
      switch (preset._tag) {
        case "Ready":
          return { title: preset.value.name, caption: preset.value.note, files: { tla: preset.value.tla, cfg: preset.value.cfg }, flags: preset.value.flags, start: null, notes: [], shareProblem: null };
        case "Missing":
          // An id nobody knows: the default example, said in a note (as the Worker serves it, with a 200).
          return {
            title: DEFAULT_EXAMPLE.title,
            caption: DEFAULT_EXAMPLE.description,
            files: filesOfStart(DEFAULT_EXAMPLE, "buggy"),
            flags: DEFAULT_FLAGS,
            start: DEFAULT_EXAMPLE,
            notes: [unknownExampleNote(source.id, DEFAULT_EXAMPLE.title)],
            shareProblem: null,
          };
        case "Idle":
        case "Loading":
        case "Failed":
          return { title: PRESET_LOADING, caption: null, reserve: "preset", files: null, flags: DEFAULT_FLAGS, start: null, notes: [], shareProblem: null };
      }
    }
    // falls through: TypeScript cannot see the inner switch is exhaustive
    case "Share": {
      const share = data.share;
      switch (share._tag) {
        case "Ready":
          return { title: share.value.title, caption: SHARE_DESCRIPTION, files: { tla: share.value.tla, cfg: share.value.cfg }, flags: share.value.flags, start: null, notes: [], shareProblem: null };
        case "Missing":
          return { title: SHARE_MISSING.title, caption: SHARE_MISSING.caption(source.id), files: null, flags: DEFAULT_FLAGS, start: null, notes: [], shareProblem: "missing" };
        case "Failed":
          return { title: SHARE_FAILED.title, caption: `${share.message}.`, files: null, flags: DEFAULT_FLAGS, start: null, notes: [], shareProblem: "failed" };
        case "Idle":
        case "Loading":
          return { title: SHARE_LOADING.title, caption: SHARE_LOADING.caption(source.id), reserve: "share", files: null, flags: DEFAULT_FLAGS, start: null, notes: [], shareProblem: null };
      }
    }
    // falls through: as above
    case "Link":
      return { title: LINK_TITLE, caption: LINK_DESCRIPTION, files: source.docs, flags: source.flags, start: null, notes: [], shareProblem: null };
  }
};

/** The checker switches in effect: the reader's, else the source's. */
export const flagsOf = (model: Model, data: SourceData): Flags => model.flags ?? resolveSource(model, data).flags;

/** What is in the editors: the reader's text, else the source's own files (null while they load). */
export const filesOf = (model: Model, data: SourceData): Docs | null => model.docs ?? resolveSource(model, data).files;

/** The synced preset a share of the unedited spec points back to (its "presetId"). */
export const presetIdForShare = (model: Model): string | null => {
  if (model.edited || model.docs !== null) return null;
  if (model.source._tag === "Preset") return model.source.id;
  if (model.source._tag === "Start" && model.variant === "buggy") return model.source.id;
  return null;
};

// ============================================================================
// Titles
// ============================================================================

/** The page title: what server/seo.ts writes for the route (stage 1 keeps them equal). */
export const titleFor = (route: PlaygroundRoute, data: SourceData): string => {
  if (route._tag === "SharedPlayground") {
    return SITE_TITLES.share(data.share._tag === "Ready" ? data.share.value.title : `Shared spec ${route.params.id}`);
  }
  const id = route.search.preset;
  // A spec carried in the link is the reader's own: the playground's title, as the Worker's (it never sees `spec`).
  if (id === undefined || route.search.spec !== undefined) return SITE_TITLES.playground;
  const start = startExampleById(id);
  if (start !== undefined) return SITE_TITLES.preset(start.title);
  return data.preset._tag === "Ready" ? SITE_TITLES.preset(data.preset.value.name) : SITE_TITLES.playground;
};

/**
 * A synced preset's name from the Edge's `<title>` (`SITE_TITLES.preset(name)`, the contract both sides
 * build titles with); null when the title is not a preset's or names only the id.
 */
export const nameFromTitle = (title: string, id: string): string | null => {
  const suffix = SITE_TITLES.preset("");
  if (!title.endsWith(suffix)) return null;
  const name = title.slice(0, title.length - suffix.length).trim();
  return name === "" || name === id ? null : name;
};

export const moduleName = (tla: string): string | null => /-{4,}\s*MODULE\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(tla)?.[1] ?? null;

/** First `max` code points, so a share title never trips the server's char cap. */
const clampChars = (text: string, max: number): string => Array.from(text).slice(0, max).join("");

export const moduleTitle = (tla: string): string => clampChars(moduleName(tla) ?? SHARE.untitled, SHARE_LIMITS.MAX_TITLE_CHARS);

export const cleanTitle = (title: string): string => title.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").replace(/\s+/g, " ").trim();

/** The share dialog's Title field starts with the source's name (a link or a missing share: empty). */
export const shareTitleFor = (model: Model, data: SourceData): string => {
  if (model.source._tag === "Link") return "";
  const resolved = resolveSource(model, data);
  return resolved.shareProblem !== null || resolved.files === null ? "" : (resolved.title ?? "");
};

// ============================================================================
// Result
// ============================================================================

export const resultStateFor = (model: Model): ResultState =>
  resultStateOf({
    wasm: model.checker,
    wasmError: model.checkerError,
    assets: model.editor,
    assetsError: model.editorError,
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

export const brokenRuleOf = (state: ResultState): BrokenAt | null =>
  state.kind === "violated" || state.kind === "liveness"
    ? { rule: state.rule, said: `${state.rule} broken` }
    : state.kind === "deadlock"
      ? // (not in COPY.md)
        { rule: "deadlock", said: "nothing can run after this" }
      : null;

export interface TraceView {
  readonly trace: TraceData;
  readonly step: number;
  readonly playing: boolean;
  readonly lead: string;
  readonly brokenAt: BrokenAt | null;
  readonly figure: (FigureState & { readonly edited: boolean }) | null;
}

export const traceViewFor = (model: Model, state: ResultState): TraceView | null => {
  const trace = model.result?.trace ?? null;
  const lead = traceLead(state);
  if (trace === null || lead === null || trace.rows.length === 0 || model.checkPhase !== "done") return null;
  return {
    trace,
    step: Math.max(0, Math.min(trace.rows.length - 1, model.step)),
    playing: model.playing,
    lead,
    brokenAt: brokenRuleOf(state),
    figure: model.figure === null ? null : { ...model.figure, edited: model.checkedEdited },
  };
};

export interface Story {
  readonly example: StartExample;
  readonly passed: boolean;
}

/**
 * A Start here result told in the example's own words: the unedited version with the bug broke the rule
 * its config names, or the unedited fixed version passed. Anything else is told the general way.
 */
export const storyOf = (model: Model, state: ResultState): Story | null => {
  if (model.checkPhase !== "done" || model.checkedEdited || model.source._tag !== "Start") return null;
  const example = startExampleById(model.source.id);
  if (example === undefined) return null;
  if (model.checkedVariant === "buggy") return state.kind === "violated" && state.rule === ruleOf(example.buggy.cfg) ? { example, passed: false } : null;
  return state.kind === "passed" ? { example, passed: true } : null;
};

/** The counts a finished check shows (the states that have them). */
export const hasCounts = (state: ResultState): boolean =>
  state.kind === "passed" || state.kind === "violated" || state.kind === "deadlock" || state.kind === "liveness" || state.kind === "assertion" || state.kind === "proved";


