/**
 * /playground, /playground?preset=<id> and /p/:id, as one Effect UI component.
 *
 * - The route arrives as a prop. The App keeps one instance for all three URLs (`pageOf`), so a route
 *   inside the page (a picked example, a created share) is a props change: `onPropsChange`.
 * - What is fetched is a query (queries.ts): a share and a synced preset render on the server with their
 *   real files and title; the picker's list loads in the browser when it opens.
 * - The Model is what the reader did (model.ts). Every side effect is a Command (commands.ts).
 * - CodeMirror, the state graph and the figure are drawn by their own code inside empty custom-element
 *   hosts; their mounts report through Messages (mounts.ts).
 *
 * `PlaygroundPageNoDeps` needs its Layers (page.ts provides them); tests drive it with a Story or a Scene.
 */
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Router } from "effect/ui";
import { Html, HtmlKeyboard, HtmlSubscription } from "effect/ui/html";

import { NotFound } from "../../components/shell/Shell.ts";
import { lazyParts } from "../../components/shell/lazyParts.ts";
import { kitFor } from "../../components/ui/kit.ts";
import { pageHead } from "../../head/pageHead.ts";
import { AppRoute, PageProps } from "../../routes.ts";
import { Announce } from "../../status/Announce.ts";
import { ClearResult, CopyShareLink, CreateShare, GoStep, GotoLine, MarkFix, PeekChecker, ReadLink, ResultHeading, ResultPane, RetryShare, RunCheck, SetPlaying, WatchChecker, revealResult, selectShareLink } from "./commands.ts";
import { EMPTY_SPEC } from "./commands.ts";
import { badLinkNote, widgetFailure } from "./copy.ts";
import { isStartExampleId, startExampleById } from "./examples.ts";
import { playgroundHead } from "./head.ts";
import {
  CLOSED_SHARE,
  DEFAULT_START_ID,
  Model,
  cleanTitle,
  cleared,
  filesOf,
  flagsOf,
  hasCounts,
  initialModel,
  moduleName,
  moduleTitle,
  presetIdForShare,
  resolveSource,
  resultStateFor,
  shareTitleFor,
  arrivalOf,
  storyOf,
  traceViewFor,
  type PlaygroundRoute,
  type Source,
  type SourceData,
} from "./model.ts";
import { PlaygroundEvents, PlaygroundMessage as Msg, type PlaygroundMessage } from "./messages.ts";
import { GetPreset, GetShare, ListPresets, loadedOf, type PresetList, type SharedSpec, type SyncedPreset } from "./queries.ts";
import { measureShare, shareOverLimit } from "./source.ts";
import { resultCopy } from "./states.ts";
import { stepAnnouncement } from "./trace.ts";
import { STEPPER_KEYS, TABLE_KEYS, allExamplesView, editorPaneView, graphView, namesOf, notesView, resultView, startNames, toolbarView } from "./views.ts";
import { EditorHost, GraphHost } from "./hosts.ts";
import { optionsView, pickerView, shareView } from "./dialogs.ts";

// ============================================================================
// Helpers
// ============================================================================

const MS_FINE = new Intl.NumberFormat("en-US", { style: "unit", unit: "millisecond", maximumFractionDigits: 2 });
const MS_COARSE = new Intl.NumberFormat("en-US", { style: "unit", unit: "millisecond", maximumFractionDigits: 1 });
const SECONDS = new Intl.NumberFormat("en-US", { style: "unit", unit: "second", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatMs = (ms: number): string => (ms < 10 ? MS_FINE.format(ms) : ms < 1000 ? MS_COARSE.format(ms) : SECONDS.format(ms / 1000));

const isPlaygroundRoute = (route: AppRoute): route is PlaygroundRoute => route._tag === "Playground" || route._tag === "SharedPlayground";

const playgroundRoute = (route: AppRoute): PlaygroundRoute => {
  if (!isPlaygroundRoute(route)) throw new Error(`[playground] the page was given the route ${route._tag}`);
  return route;
};

interface Queries {
  readonly share?: AsyncResult.AsyncResult<SharedSpec, { readonly _tag: string; readonly message?: string }>;
  readonly preset?: AsyncResult.AsyncResult<SyncedPreset, { readonly _tag: string; readonly message?: string }>;
}

/** The queries' results as the pure functions take them. */
const dataOf = (queries: Queries): SourceData => ({ share: loadedOf(queries.share), preset: loadedOf(queries.preset) });

/** One drawn graph layer per level, about 150 px each, plus the label allowances of the visualizer's camera. */
const graphMinWidth = (depth: number | null): number => ((depth ?? 0) > 0 ? (depth ?? 0) * 150 + 160 : 0);

const stepperKeys = { handler: HtmlKeyboard.shortcuts(STEPPER_KEYS), table: HtmlKeyboard.shortcuts(TABLE_KEYS) };

/** The picker's list query as the picker view takes it. */
const pickerList = (result: AsyncResult.AsyncResult<PresetList, { readonly message: string }> | undefined) =>
  result !== undefined && AsyncResult.isSuccess(result)
    ? ({ _tag: "Ready", value: result.value } as const)
    : result !== undefined && AsyncResult.isFailure(result)
      ? ({ _tag: "Failed", message: Option.match(AsyncResult.error(result), { onNone: () => "the list did not load", onSome: (error) => error.message }) } as const)
      : ({ _tag: "Loading" } as const);

// ============================================================================
// The update's shared moves
// ============================================================================

interface CheckPlan {
  readonly model: Model;
  /** The check to run, or null when the press is kept (editor not ready) or refused (a failed load). */
  readonly check: Parameters<typeof RunCheck.make>[0] | null;
  /** On a phone the result is under the editor: it comes on screen (and takes focus) as the check starts. */
  readonly reveal: boolean;
}

/**
 * Starts a check, or keeps the press until the editor is in. A check runs on the Model's text, so it
 * needs no read of the editor.
 */
const planCheck = (model: Model, data: SourceData, byReader: boolean): CheckPlan => {
  if (model.checker === "failed" || model.editor === "failed") return { model, check: null, reveal: false };
  const files = filesOf(model, data);
  if (model.editor !== "ready" || files === null) return { model: { ...model, pendingCheck: true, checkByReader: byReader }, check: null, reveal: false };
  // An empty spec is said at once, and nothing is sent (the checker would answer with a raw error).
  if (files.tla.trim() === "") return { model: { ...model, pendingCheck: false, autoCheck: false, checkPhase: "empty", result: null, figure: null, stale: false, playing: false }, check: null, reveal: byReader && !model.wide };
  const seq = model.checkSeq + 1;
  const resolved = resolveSource(model, data);
  const start = model.source._tag === "Start" ? startExampleById(model.source.id) : undefined;
  return {
    model: {
      ...model,
      pendingCheck: false,
      autoCheck: false,
      pickerOpen: false,
      checkByReader: byReader,
      checkSeq: seq,
      checkPhase: "checking",
      checkFailure: "",
      checkModule: moduleName(files.tla) ?? "the spec",
      checkedEdited: model.edited,
      checkedVariant: model.variant,
      stale: false,
      playing: false,
    },
    check: {
      seq,
      flags: flagsOf(model, data),
      presetId: presetIdForShare(model),
      title: resolved.title ?? "Untitled spec",
      tla: files.tla,
      cfg: files.cfg,
      figure: start === undefined ? null : { id: start.id, kind: model.variant },
    },
    reveal: byReader && !model.wide,
  };
};

/** The Commands a check plan issues. */
const checkCommands = (plan: CheckPlan) => [
  ...(plan.check === null ? [] : [RunCheck.make(plan.check)]),
  ...(plan.model.checkPhase === "empty" ? announceOf(plan.model) : []),
  ...(plan.reveal ? revealResult(true) : []),
];

/** A source change or Stop while a check runs: the runtime interrupts the run (its worker stops, WasmClient). */
const cancelRun = (model: Model) => (model.checkPhase === "checking" ? [Command.interrupt(RunCheck)] : []);

/** Loads a source into the editors: the last result and the reader's text go. */
const loadSource = (model: Model, source: Source, notes: ReadonlyArray<string> = []): Model => ({
  ...cleared(model),
  source,
  variant: "buggy",
  flags: null,
  notes: [...notes],
  pickerOpen: false,
  lastSharedId: null,
});

/** What the polite region says when the result pane reaches this state (nothing for some states). */
const announceOf = (model: Model) => {
  const said = resultCopy(resultStateFor(model)).announce;
  return said === null ? [] : [Announce.make({ text: said }).pipe(Command.asNoop)];
};

// ============================================================================
// The component
// ============================================================================

export const PlaygroundPageNoDeps = Html.component({
  name: "PlaygroundPage",
  props: PageProps,
  model: Model,
  message: Msg,
  events: PlaygroundEvents,
  queries: {
    share: {
      query: GetShare,
      args: ({ model }) => (model.source._tag === "Share" ? { id: model.source.id } : undefined),
      onChange: (result) =>
        Option.exists(AsyncResult.error(result), (error) => error._tag === "ShareNotFound") ? Msg.MissedShare({ id: Option.getOrThrow(AsyncResult.error(result)).id }) : undefined,
    },
    preset: { query: GetPreset, args: ({ model }) => (model.source._tag === "Preset" ? { id: model.source.id } : undefined) },
    // Always: the picker reads it, and the page serves every example as a link (allExamplesView).
    presets: { query: ListPresets, args: () => ({}) },
  },
}).make({
  init: ($) => {
    const route = playgroundRoute($.props.route);
    const model = initialModel(route);
    // Only the browser has the hash: a `#preset=` / `#spec=` link on a bare /playground.
    const bare = route._tag === "Playground" && route.search.preset === undefined && route.search.spec === undefined;
    // A share's checker waits for its editor (MountedEditor): a share that does not exist never loads one.
    const watch = model.source._tag === "Share" ? [] : [WatchChecker.make()];
    return $.set(model).run(PeekChecker.make(), ...watch, ...(bare ? [ReadLink.make()] : []));
  },
  onPropsChange: (props, previous) => (AppRoute.print(props.route) === AppRoute.print(previous.route) ? undefined : Msg.ChangedRoute({ route: props.route })),
  update: {
    ChangedRoute: ($, { route: next }) => {
      const route = playgroundRoute(next);
      // Focus stays where it is: a route inside this page leaves it in the page (App.ts `FocusPage`).
      const model = $.model;
      const data = dataOf($.queries);
      if (route._tag === "SharedPlayground") {
        const id = route.params.id;
        // The share this page just created: keep the editors as they are, and the dialog that shows the link.
        if (model.lastSharedId === id) return $.set({ ...model, source: { _tag: "Share", id }, edited: false, lastSharedId: null, docs: filesOf(model, data) });
        if (model.source._tag === "Share" && model.source.id === id) return $.set(model);
        return $.set({ ...loadSource(model, { _tag: "Share", id }), share: model.share.phase === "done" ? model.share : CLOSED_SHARE }).run(ClearResult.make(), ...cancelRun(model));
      }
      // The page shows what the URL says, Back and Forward included (plain /playground is the first example).
      const { source, notes } = arrivalOf(route);
      // The same example or spec, untouched: nothing to load.
      if (sameSource(model.source, source) && !model.edited) return $.set(model);
      return $.set({ ...loadSource(model, source, notes), share: CLOSED_SHARE }).run(ClearResult.make(), ...cancelRun(model));
    },
    ReadLink: ($, { link }) => {
      switch (link._tag) {
        case "None":
          return $.model;
        case "Preset":
          return $.set(loadSource($.model, isStartExampleId(link.id) ? { _tag: "Start", id: link.id } : { _tag: "Preset", id: link.id })).run(...cancelRun($.model));
        case "Spec":
          return $.set(loadSource($.model, { _tag: "Link", docs: { tla: link.tla, cfg: link.cfg }, flags: link.flags })).run(...cancelRun($.model));
        case "BadSpec":
          return $.set(loadSource($.model, { _tag: "Start", id: DEFAULT_START_ID }, [badLinkNote(link.reason)])).run(...cancelRun($.model));
      }
    },
    MissedShare: ($, { id }) => $.emit(PlaygroundEvents.Missing({ id })),
    PeekedChecker: ($, { warm }) => $.evolve({ checkerWarm: warm, autoCheck: warm && $.model.checkPhase === "idle" }),
    LoadedChecker: ($) => $.evolve({ checker: "ready" }),
    FailedChecker: ($, { message }) => {
      const next: Model = { ...$.model, checker: "failed", checkerError: message };
      return $.set(next).run(...announceOf(next));
    },
    ReadiedEditor: ($) => {
      const model: Model = { ...$.model, editor: "ready" };
      if (!model.pendingCheck && !model.autoCheck) return $.set(model);
      const plan = planCheck(model, dataOf($.queries), model.pendingCheck && model.checkByReader);
      return $.set(plan.model).run(...checkCommands(plan));
    },
    FailedEditor: ($, { message }) => {
      const next: Model = { ...$.model, editor: "failed", editorError: message };
      return $.set(next).run(...announceOf(next));
    },
    ChangedSpec: ($, { file, text }) => {
      const model = $.model;
      const files = filesOf(model, dataOf($.queries));
      if (files === null || files[file] === text) return $.model;
      // Any edit after a check started makes its answer stale.
      return $.set({
        ...model,
        docs: { ...files, [file]: text },
        edited: true,
        lastSharedId: null,
        stale: model.result !== null || model.checkPhase !== "idle",
      });
    },
    ChangedDiagnostics: ($, { file, errors, warnings }) => (file === "tla" ? $.evolve({ diagTla: { errors, warnings } }) : $.evolve({ diagCfg: { errors, warnings } })),
    PressedRunInEditor: ($) => {
      const plan = planCheck($.model, dataOf($.queries), true);
      return $.set(plan.model).run(...checkCommands(plan));
    },
    MovedStep: ($, { index, source }) => {
      const next: Model = { ...$.model, step: index };
      // The page's own moves after a check ("shell") are not news; the reader's are. A shown figure speaks
      // every step itself (its own polite region, in plain words), so the page stays quiet then.
      if (source === "shell" || next.checkPhase !== "done" || next.figure?.status === "shown") return $.set(next);
      const trace = traceViewFor(next, resultStateFor(next));
      if (trace === null || index >= trace.trace.rows.length) return $.set(next);
      return $.set(next).run(Announce.make({ text: stepAnnouncement(trace, index) }).pipe(Command.asNoop));
    },
    ChangedPlayback: ($, { playing }) => $.evolve({ playing }),
    ChangedScrolls: ($, { scrolls }) => $.evolve({ scrolls }),
    FailedFigureRun: ($) => ($.model.figure === null ? $.model : $.evolve({ figure: { status: "unparsed", id: $.model.figure.id } })),
    FailedWidget: ($, { widget, message }) => $.evolve({ widgetError: widgetFailure(widget, message) }),
    ClickedRetryChecker: ($) => ($.model.checker === "failed" ? $.set({ ...$.model, checker: "loading", checkerError: "" }).run(WatchChecker.make()) : $.model),
    MountedEditor: ($) => ($.model.source._tag === "Share" && $.model.checker === "loading" ? $.set($.model).run(WatchChecker.make()) : $.model),
    ClickedStop: ($) => {
      if ($.model.checkPhase !== "checking") return $.model;
      // The run is interrupted (WasmClient stops its worker); the pane says so, and focus goes to its heading.
      const next: Model = { ...$.model, checkPhase: "stopped", checkSeq: $.model.checkSeq + 1, result: null, figure: null, playing: false };
      return $.set(next).run(Command.interrupt(RunCheck), ClearResult.make(), ...announceOf(next), ...revealResult(!$.model.wide));
    },
    ClickedCheck: ($) => {
      const plan = planCheck($.model, dataOf($.queries), true);
      return $.set(plan.model).run(...checkCommands(plan));
    },
    PressedCheckKey: ($) => {
      const plan = planCheck($.model, dataOf($.queries), true);
      return $.set(plan.model).run(...checkCommands(plan));
    },
    CompletedCheck: ($, { seq, summary, figure }) => {
      const model = $.model;
      if (seq !== model.checkSeq) return $.model;
      const steps = summary.trace?.rows.length ?? 0;
      const next: Model = { ...model, checkPhase: "done", result: summary, figure, step: Math.max(0, steps - 1), playing: false, detailsOpen: model.wide, focusResult: false };
      const state = resultStateFor(next);
      const story = storyOf(next, state);
      const fix = story !== null && story.passed ? story.example.fixMarks : null;
      return $.set(next).run(...announceOf(next), ...(fix === null ? [] : [MarkFix.make({ names: [...fix] })]), ...(model.focusResult ? revealResult(!model.wide) : []));
    },
    FailedCheck: ($, { seq, message }) => {
      if (seq !== $.model.checkSeq) return $.model;
      const next: Model = { ...$.model, checkPhase: "failed", checkFailure: message, result: null, figure: null, playing: false };
      return $.set(next).run(...announceOf(next));
    },
    ClickedStep: ($, { index }) => {
      const rows = $.model.result?.trace?.rows.length ?? 0;
      if (index < 0 || index >= rows || index === $.model.step) return $.model;
      return $.run(GoStep.make({ index }).pipe(Command.asNoop));
    },
    PressedStepKey: ($, { key }) => {
      const rows = $.model.result?.trace?.rows.length ?? 0;
      if (rows === 0) return $.model;
      const at = $.model.step;
      const target = key === "first" ? 0 : key === "last" ? rows - 1 : key === "prev" ? at - 1 : at + 1;
      const index = Math.max(0, Math.min(rows - 1, target));
      return index === at ? $.model : $.run(GoStep.make({ index }).pipe(Command.asNoop));
    },
    ClickedPlay: ($) => $.run(SetPlaying.make({ on: !$.model.playing }).pipe(Command.asNoop)),
    ClickedGotoError: ($) => {
      const result = $.model.result;
      if (result === null || result.errorFile === null || result.errorLine === null) return $.model;
      return $.evolve({ tab: result.errorFile }).run(GotoLine.make({ file: result.errorFile, line: result.errorLine, col: result.errorCol }).pipe(Command.asNoop));
    },
    ClickedVersion: ($, { next: variant }) => {
      // Try the fix / Back to the bug, offered by a Start here result: load that version and check it.
      const model = $.model;
      if (model.source._tag !== "Start") throw new Error(`[playground] no Start here example to switch to ${variant}`);
      const loaded: Model = { ...cleared(model), variant, notes: [], focusResult: true };
      const plan = planCheck(loaded, dataOf($.queries), false);
      return $.set(plan.model).run(ClearResult.make(), ...checkCommands(plan));
    },
    ToggledDetails: ($, { open }) => $.evolve({ detailsOpen: open }),
    SelectedTab: ($, { tab }) => $.evolve({ tab }),
    ClickedOptions: ($) => $.evolve({ optionsOpen: (open) => !open }),
    ToggledFlag: ($, { flag }) => {
      const flags = flagsOf($.model, dataOf($.queries));
      // As an edit: a switch changed after a check started makes its answer stale.
      return $.evolve({ flags: { ...flags, [flag]: !flags[flag] }, stale: $.model.stale || $.model.result !== null || $.model.checkPhase !== "idle" });
    },
    RequestedPicker: ($, { open }) => (open && $.model.editor !== "ready" ? $.model : $.evolve({ pickerOpen: open, pickerQuery: "" })),
    UpdatedPickerQuery: ($, { query }) => $.evolve({ pickerQuery: query }),
    PickedExample: ($, { id }) => {
      const route = playgroundRoute($.props.route);
      const closed: Model = { ...$.model, pickerOpen: false, pickerQuery: "" };
      if (route._tag === "Playground" && route.search.preset === id) {
        const source: Source = isStartExampleId(id) ? { _tag: "Start", id } : { _tag: "Preset", id };
        return $.set(loadSource(closed, source)).run(ClearResult.make(), ...cancelRun(closed));
      }
      return $.set(closed).run(Router.push(AppRoute, AppRoute.Playground({ search: { preset: id } })).pipe(Command.asNoop));
    },
    ClickedShare: ($) => {
      const model = $.model;
      if (model.editor !== "ready") return $.model;
      const data = dataOf($.queries);
      const files = filesOf(model, data);
      if (files === null) return $.model;
      const title = shareTitleFor(model, data);
      return $.set({
        ...model,
        pickerOpen: false,
        share: { ...CLOSED_SHARE, phase: "editing", title, placeholder: moduleName(files.tla) ?? "Untitled spec", overLimit: shareOverLimit(measureShare(files.tla, files.cfg, cleanTitle(title))) },
      });
    },
    RequestedShareClose: ($) => ($.model.share.phase === "posting" ? $.model : $.evolve({ share: CLOSED_SHARE })),
    UpdatedShareTitle: ($, { title }) => {
      const files = filesOf($.model, dataOf($.queries));
      const share = $.model.share;
      return $.evolve({
        share: {
          ...share,
          title,
          phase: share.phase === "failed" ? "editing" : share.phase,
          overLimit: files === null ? share.overLimit : shareOverLimit(measureShare(files.tla, files.cfg, cleanTitle(title))),
        },
      });
    },
    SubmittedShare: ($) => {
      const model = $.model;
      if (model.share.phase !== "editing" && model.share.phase !== "failed") return $.model;
      const data = dataOf($.queries);
      const files = filesOf(model, data);
      if (files === null) return $.model;
      const cleaned = cleanTitle(model.share.title);
      const title = cleaned === "" ? moduleTitle(files.tla) : cleaned;
      const tooBig = shareOverLimit(measureShare(files.tla, files.cfg, title));
      if (tooBig !== null) return $.evolve({ share: { ...model.share, phase: "failed", error: tooBig } });
      if (files.tla.trim() === "") return $.evolve({ share: { ...model.share, phase: "failed", error: EMPTY_SPEC } });
      return $.evolve({ share: { ...model.share, phase: "posting", error: "" } }).run(
        CreateShare.make({ title, flags: flagsOf(model, data), presetId: presetIdForShare(model), tla: files.tla, cfg: files.cfg }),
      );
    },
    CreatedShare: ($, { id, url, title }) => {
      const model = $.model;
      const share = { ...model.share, phase: "done" as const, url, title, copy: "idle" as const };
      const route = playgroundRoute($.props.route);
      const data = dataOf($.queries);
      if (route._tag === "SharedPlayground" && route.params.id === id) {
        // Already on /p/<id> (the same content shared again): the router will not navigate.
        return $.set({ ...model, share, source: { _tag: "Share", id }, edited: false, docs: filesOf(model, data), lastSharedId: null }).run(CopyShareLink.make({ url }));
      }
      return $.set({ ...model, share, lastSharedId: id })
        .run(CopyShareLink.make({ url }))
        .run(Router.push(AppRoute, AppRoute.SharedPlayground({ params: { id } })).pipe(Command.asNoop));
    },
    FailedCreateShare: ($, { message }) => $.evolve({ share: { ...$.model.share, phase: "failed", error: message } }),
    ClickedCopyLink: ($) => ($.model.share.url === "" ? $.model : $.run(CopyShareLink.make({ url: $.model.share.url }))),
    CopiedLink: ($, { ok }) => {
      const next = $.evolve({ share: { ...$.model.share, copy: ok ? "copied" : "failed" } });
      return ok ? next : next.run(...selectShareLink());
    },
    ClickedRetryShare: ($) => ($.model.source._tag === "Share" ? $.set($.model).run(RetryShare.make({ id: $.model.source.id })) : $.model),
    ChangedWidth: ($, { wide }) => $.evolve({ wide }),
  },
  head: ({ props, queries }) => pageHead(playgroundHead(playgroundRoute(props.route), props.origin, dataOf(queries))),
  subscriptions: () => [
    HtmlSubscription.keySequences([{ key: "Enter", mod: true, whileTyping: true, message: Msg.PressedCheckKey() }]),
    HtmlSubscription.onMediaQuery("(min-width: 1024px)", (wide) => Msg.ChangedWidth({ wide })),
  ],
  view: (h, model) => {
    const k = kitFor(h);
    const data = dataOf(h.queries);
    // A share that does not exist is the site's 404 page (its head is the 404's: head.ts), with no editor or checker.
    if (model.source._tag === "Share" && data.share._tag === "Missing") return NotFound(k, `/p/${model.source.id}`);
    const resolved = resolveSource(model, data);
    const state = resultStateFor(model);
    const result = model.result;
    const done = model.checkPhase === "done" && result !== null;
    const trace = traceViewFor(model, state);
    const story = storyOf(model, state);
    const files = filesOf(model, data);
    const start = resolved.start;
    const names = files === null ? null : start !== null ? startNames(start, model.variant) : namesOf(files.tla, "Spec");
    const errorLine =
      done && result.errorLine !== null && result.errorFile !== null && (state.kind === "parseError" || state.kind === "configError") ? { file: result.errorFile, line: result.errorLine } : null;
    const drawn = done && result.stateCount !== null && result.stateCount > 0 && state.kind !== "parseError" && state.kind !== "configError";
    const marks: ReadonlyArray<"fixed" | "edited"> = [...(model.source._tag === "Start" && model.variant === "fixed" ? (["fixed"] as const) : []), ...(model.edited ? (["edited"] as const) : [])];
    const diag = (count: { readonly errors: number; readonly warnings: number }): string | null => {
      const parts: Array<string> = [];
      if (count.errors > 0) parts.push(`${count.errors} ${count.errors === 1 ? "error" : "errors"}`);
      if (count.warnings > 0) parts.push(`${count.warnings} ${count.warnings === 1 ? "warning" : "warnings"}`);
      return parts.length === 0 ? null : parts.join(", ");
    };
    return h.div.attrs({ class: "pg", "data-result": state.kind }).children(
      toolbarView(h, k, {
        title: resolved.title,
        caption: resolved.caption,
        marks,
        ...(resolved.reserve === undefined ? {} : { reserve: resolved.reserve }),
        waiting: model.editor === "loading",
        checkOff: model.checker === "failed" || model.editor === "failed",
        pickerOpen: model.pickerOpen,
        optionsOpen: model.optionsOpen,
      }),
      optionsView(h, { open: model.optionsOpen, flags: flagsOf(model, data), staleNote: model.result !== null && model.stale }),
      notesView(h, k, [...resolved.notes, ...model.notes], resolved.shareProblem),
      h.div.attrs({ class: "pg-panes" }).children(
        editorPaneView(h, k, {
          tab: model.tab,
          diagTla: diag(model.diagTla),
          diagCfg: diag(model.diagCfg),
          widgetError: model.widgetError,
          marks: story !== null && story.passed ? "fix" : null,
          files: files === null || names === null ? null : { ...files, names },
          editorReady: model.editor === "ready",
        // A share's editor (and so its checker: MountedEditor) comes once its files are in.
        }, model.source._tag === "Share" && files === null ? null : EditorHost(h, files)),
        resultView(h, k, {
          state,
          stale: model.stale && model.checkPhase === "done",
          counts: done && hasCounts(state) ? { distinct: result.distinct, generated: result.generated, depth: result.depth, time: formatMs(result.elapsedMs) } : null,
          trace,
          gotoLine: errorLine,
          story: story === null ? null : { sentence: story.passed ? story.example.passedSentence : story.example.violatedSentence, next: story.passed ? "buggy" : "fixed", detailsOpen: model.detailsOpen },
          keys: stepperKeys,
        }, model.figure !== null && model.figure.status === "shown" && trace !== null
          ? lazyParts.PlaygroundFigure(h, {
              key: `pg-figure-${model.figure.id}`,
              props: { id: model.figure.id, live: model.figure.live, step: trace.step },
              onEmit: {
                Stepped: ({ index }) => Msg.ClickedStep({ index }),
                FailedRun: ({ message }) => Msg.FailedFigureRun({ message }),
              },
            })
          : null, { pane: ResultPane, heading: ResultHeading }),
        graphView(h, k, {
          state,
          distinct: done ? result.distinct : null,
          drawn,
          hasPath: drawn && trace !== null,
          symbolic: done && result.symbolicActive,
          minWidth: drawn ? graphMinWidth(result.depth) : 0,
          scrolls: model.scrolls,
        }, GraphHost(h, drawn ? graphMinWidth(result.depth) : 0)),
      ),
      allExamplesView(k, pickerList(h.queries.presets)),
      pickerView(h, { open: model.pickerOpen, query: model.pickerQuery, list: pickerList(h.queries.presets), currentId: model.source._tag === "Start" || model.source._tag === "Preset" ? model.source.id : null }),
      shareView(h, model.share),
      // /visualizer.js writes step narration into #live by id. The page speaks its own trace steps (one
      // counter), so this stays the single #live element and is silent.
      k.el("div", { id: "live", class: "sr-only", "aria-hidden": "true" }),
    );
  },
});

const sameSource = (a: Source, b: Source): boolean => {
  if (a._tag === "Link" || b._tag === "Link") return a._tag === "Link" && b._tag === "Link" && a.docs.tla === b.docs.tla && a.docs.cfg === b.docs.cfg;
  return a._tag === b._tag && a.id === b.id;
};


export type { PlaygroundMessage };
