/**
 * The playground's views over Effect UI's `h` and the site's kit (`kitFor(h)`): the toolbar, the notes,
 * the editor pane, the result pane (verdict, story, trace, Details) and the state graph pane. The same
 * markup and classes the page always had (test/golden), now one view for the server and the browser.
 *
 * Three regions are drawn by their own code inside empty custom-element hosts:
 * `tiger-editor` (CodeMirror), `tiger-graph` (the visualizer) and the figure. Their mounts come from the
 * page (`EditorMounts`), so these views stay free of services.
 */
import type { Renderer, View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Button } from "../../components/ui/Button.ts";
import { TrackOverflow } from "../../components/ui/TrackOverflow.ts";
import { Tabs, tabIdOf } from "../../components/ui/Tabs.ts";
import { kitFor, type Child, type Node } from "../../components/ui/kit.ts";
import { highlightLines, type Token } from "../../ui/highlight.ts";
import { cx } from "../../ui/cx.ts";
import {
  CHANGED_MARK,
  DETAILS_LABEL,
  EDITOR_HINT,
  EXAMPLE_PREFIX,
  FIGURE_UNPARSED,
  FIX_MARKS_NOTE,
  GRAPH_LEGEND,
  NO_EXAMPLE,
  NO_SCRIPT_LINE,
  SHARE_FAILED,
  SHARE_MISSING,
  STALE_NOTE,
  STEPPER_HINT,
  STEP_THROUGH,
  STORY_ACTIONS,
  TITLE_MARKS,
  TRACE_CAPTION,
  TRACE_KEY,
  WAIT_REASON,
  WAIT_REASON_ID,
  ALL_EXAMPLES,
  gotoLabel,
} from "./copy.ts";
import { ExampleButton } from "./commands.ts";
import { START_EXAMPLES, START_GROUP, fileNames, type StartExample } from "./examples.ts";
import { PlaygroundMessage as Msg, type PlaygroundMessage, type StepKey } from "./messages.ts";
import type { Docs, EditorFile, Resolved, TraceView, Variant } from "./model.ts";
import { formatCount, resultCopy, richWith, type ResultState } from "./states.ts";
import { graphSummary, playLabel, positionText, valuePieces } from "./trace.ts";
import type { PresetList } from "./queries.ts";

type M = PlaygroundMessage;
type H = Html.H<M>;
type K = ReturnType<typeof kitFor<M>>;

export const PG_IDS = {
  exampleButton: "pg-example-btn",
  caption: "pg-caption",
  picker: "pg-picker",
  share: "pg-share",
  options: "pg-options",
  tabs: "pg",
  editorPanel: "pg-editor-panel",
  /** The editor keeps Tab for indenting: the way out is its description (the editor mount sets it). */
  editorHint: "pg-editor-hint",
  result: "pg-result",
  resultHeading: "pg-result-h",
  traceHeading: "pg-trace-h",
  stepperHint: "pg-stepper-hint",
  graphHeading: "pg-graph-h",
  graphSummary: "pg-graph-summary",
} as const;

// ============================================================================
// Toolbar
// ============================================================================

export interface ToolbarView {
  readonly title: string | null;
  readonly caption: string | null;
  readonly marks: ReadonlyArray<"fixed" | "edited">;
  readonly reserve?: "preset" | "share";
  /** The editor is still loading: the example button, Check and Share are off and say why. */
  readonly waiting: boolean;
  /** The checker or the editor failed to load: Check is off (the result pane says why). */
  readonly checkOff: boolean;
  readonly pickerOpen: boolean;
  readonly optionsOpen: boolean;
}

const ICON_CHEVRON = "M4 6l4 4 4-4";

export const toolbarView = (h: H, k: K, v: ToolbarView): Node<M> => {
  const why = v.waiting ? WAIT_REASON_ID : undefined;
  return k.el("div", { class: "pg-toolbar", role: "group", "aria-label": "Playground controls" }, [
    k.el("div", { class: "pg-toolbar-title" }, [
      k.el("h1", { class: "ui-label pg-h1" }, ["Playground"]),
      Button(h, {
        variant: "bare",
        class: "pg-example-btn",
        id: PG_IDS.exampleButton,
        ref: ExampleButton,
        onPress: Msg.RequestedPicker({ open: true }),
        disabled: v.waiting,
        ...(why === undefined ? {} : { describedBy: why }),
        attrs: { "aria-haspopup": "dialog", "aria-expanded": v.pickerOpen ? "true" : "false" },
        label: [
          // (not in COPY.md) The button's name: "Example: Sold twice".
          k.srOnly([EXAMPLE_PREFIX]),
          k.el("span", { class: "pg-example-name" }, [v.title ?? NO_EXAMPLE]),
          ...v.marks.map((mark) => k.el("span", { class: "pg-title-mark" }, [` · ${TITLE_MARKS[mark]}`])),
          k.el("svg", { class: "pg-chevron", viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false" }, [
            k.el("path", { d: ICON_CHEVRON, fill: "none", stroke: "currentColor", "stroke-width": "1", "vector-effect": "non-scaling-stroke" }),
          ]),
        ],
      }),
      v.caption === null && v.reserve === undefined
        ? null
        : k.el("p", { class: cx("pg-caption", v.reserve !== undefined && `pg-caption--reserve-${v.reserve}`), id: PG_IDS.caption }, [v.caption ?? ""]),
    ]),
    k.el("div", { class: "pg-toolbar-actions", "data-requires-js": "" }, [
      // A checker that failed to load cannot check: the result pane says why.
      Button(h, {
        variant: "solid",
        class: "pg-check",
        label: "Check",
        onPress: Msg.ClickedCheck(),
        disabled: v.waiting || v.checkOff,
        keyshortcuts: "Control+Enter Meta+Enter",
        ...(v.checkOff || why === undefined ? {} : { describedBy: why }),
      }),
      Button(h, {
        variant: "line",
        class: "pg-share-btn",
        label: "Share",
        onPress: Msg.ClickedShare(),
        disabled: v.waiting,
        ...(why === undefined ? {} : { describedBy: why }),
        attrs: { "aria-haspopup": "dialog" },
      }),
      Button(h, {
        variant: "line",
        class: "pg-options-btn",
        label: "Options",
        onPress: Msg.ClickedOptions(),
        attrs: { "aria-expanded": v.optionsOpen ? "true" : "false", "aria-controls": PG_IDS.options },
      }),
    ]),
    // Kept once the wait is over (empty, and nothing points at it), so nothing in the page moves when it ends.
    k.srOnly(v.waiting ? [WAIT_REASON] : [], "p", { id: WAIT_REASON_ID }),
  ]);
};

/** Lines under the toolbar, and the way on from a share that did not load. */
export const notesView = (h: H, k: K, notes: ReadonlyArray<string>, problem: Resolved["shareProblem"]): Node<M> | null => {
  const action =
    problem === "missing"
      ? k.button({ label: SHARE_MISSING.action, variant: "line", href: "/playground" })
      : problem === "failed"
        ? Button(h, { variant: "line", label: SHARE_FAILED.action, onPress: Msg.ClickedRetryShare() })
        : null;
  if (notes.length === 0 && action === null) return null;
  return k.el("div", { class: "pg-notes" }, [...notes.map((note) => k.el("p", { class: "ui-small pg-note" }, [note])), action]);
};

// ============================================================================
// Editor pane
// ============================================================================

const tokenView = (k: K, token: Token): Child<M> => (token.kind === "plain" ? token.text : k.el("span", { class: `syn-${token.kind}` }, [token.text]));

/**
 * One file as the editor draws it (line numbers, the site's token colours), for the frames before
 * CodeMirror is in: the server's, and the first one after a client navigation.
 */
const staticFile = (k: K, file: EditorFile, name: string, source: string): Node<M> => {
  const lines = highlightLines(source.endsWith("\n") ? source.slice(0, -1) : source, file);
  return k.el("div", { class: "pg-static-file", "data-file": file }, [
    // Shown only without JavaScript, where both files stand one under the other.
    k.el("p", { class: "pg-static-name" }, [name]),
    k.el("pre", { class: "pg-static-pre", vars: { "--ln-digits": String(String(lines.length).length) } }, [
      k.el(
        "code",
        { class: "pg-static-code" },
        lines.map((tokens, index) =>
          k.el("span", { class: "pg-static-line" }, [
            k.el("span", { class: "pg-static-ln", "aria-hidden": "true" }, [String(index + 1)]),
            k.el("span", { class: "pg-static-text" }, tokens.map((token) => tokenView(k, token))),
            index === lines.length - 1 ? null : "\n",
          ]),
        ),
      ),
    ]),
  ]);
};

export interface EditorPaneView {
  readonly tab: EditorFile;
  readonly diagTla: string | null;
  readonly diagCfg: string | null;
  readonly widgetError: string;
  /** The fixed version passed: the editor's marks are the lines the fix changed. */
  readonly marks: "fix" | null;
  /** The files, drawn as code until CodeMirror is in; null while a source still loads. */
  readonly files: (Docs & { readonly names: { readonly tla: string; readonly cfg: string } }) | null;
  readonly editorReady: boolean;
}

/** The editor pane around the `tiger-editor` host (drawn by the page: its mount needs the page's Studio). */
export const editorPaneView = <R>(h: H, k: K, v: EditorPaneView, host: View.Content<M, R> | null) => {
  const tabLabel = (text: string, diag: string | null): string => (diag === null ? text : `${text} ${diag}`);
  return h.section.attrs({ class: "pg-pane pg-editor", "aria-label": "Editor" }).children(
    h.div.attrs({ class: "pg-editor-body" }).children(
      Tabs(h, {
        id: PG_IDS.tabs,
        label: "Files",
        value: v.tab,
        panel: { id: PG_IDS.editorPanel },
        class: "pg-tabs",
        listAttrs: { "data-requires-js": "" },
        items: [
          { value: "tla", label: tabLabel("Spec", v.diagTla), class: "pg-tab" },
          { value: "cfg", label: tabLabel("Config", v.diagCfg), class: "pg-tab" },
        ],
        onSelect: (tab) => Msg.SelectedTab({ tab }),
      }),
      h.div
        .attrs({
          class: "pg-editor-host",
          id: PG_IDS.editorPanel,
          role: "tabpanel",
          "aria-labelledby": tabIdOf(PG_IDS.tabs, v.tab),
          "data-tab": v.tab,
          "data-marks": v.marks ?? undefined,
        })
        .children(
          ...(v.editorReady || v.files === null ? [] : [staticFile(k, "tla", v.files.names.tla, v.files.tla), staticFile(k, "cfg", v.files.names.cfg, v.files.cfg)]),
          host,
        ),
      k.el("p", { class: "ui-small pg-editor-hint", id: PG_IDS.editorHint, "data-requires-js": "" }, [EDITOR_HINT]),
      v.widgetError === "" ? null : k.el("p", { class: "ui-small pg-widget-error", role: "status" }, [v.widgetError]),
    ),
  );
};

/** `Oversell.tla` / `Oversell.cfg`, from the spec's MODULE line (a share or a synced preset). */
export const namesOf = (tla: string, fallback: string): { readonly tla: string; readonly cfg: string } => {
  const module = /-{4,}\s*MODULE\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(tla)?.[1] ?? fallback;
  return { tla: `${module}.tla`, cfg: `${module}.cfg` };
};

export const startNames = (example: StartExample, variant: Variant): { readonly tla: string; readonly cfg: string } =>
  fileNames(variant === "fixed" ? example.fixed : example.buggy);

// ============================================================================
// Trace
// ============================================================================

/** The figures' step icons (src/figures/runtime/chrome.ts ICONS): thin chevrons, 1px non-scaling strokes. */
const STEP_ICONS: Readonly<Record<StepKey, ReadonlyArray<string>>> = {
  first: ["M4.5 3.5v9", "M11.5 3.5 7 8l4.5 4.5"],
  prev: ["M10 3.5 5.5 8l4.5 4.5"],
  next: ["M6 3.5l4.5 4.5L6 12.5"],
  last: ["M11.5 3.5v9", "M4.5 3.5 9 8l-4.5 4.5"],
};

const STEP_LABELS: Readonly<Record<StepKey, string>> = { first: "First step", prev: "Previous step", next: "Next step", last: "Last step" };

const stepIcon = (k: K, name: StepKey): Node<M> =>
  k.el(
    "svg",
    {
      class: "ui-icon pg-step-icon",
      viewBox: "0 0 16 16",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1",
      "stroke-linecap": "square",
      "stroke-linejoin": "miter",
      "aria-hidden": "true",
      focusable: "false",
    },
    STEP_ICONS[name].map((d) => k.el("path", { d, "vector-effect": "non-scaling-stroke" })),
  );

/** Arrow keys step, Home and End jump to the ends (COPY.md, Fig 1 plate), on every control of the stepper. */
const STEPPER_KEYS = [
  { key: "ArrowLeft", message: Msg.PressedStepKey({ key: "prev" }) },
  { key: "ArrowUp", message: Msg.PressedStepKey({ key: "prev" }) },
  { key: "ArrowRight", message: Msg.PressedStepKey({ key: "next" }) },
  { key: "ArrowDown", message: Msg.PressedStepKey({ key: "next" }) },
  { key: "Home", message: Msg.PressedStepKey({ key: "first" }) },
  { key: "End", message: Msg.PressedStepKey({ key: "last" }) },
] as const;

export interface StepperKeys {
  readonly handler: (payload: Html.KeyPayload) => M | undefined;
  /** The trace table's: Up and Down step, Home and End jump (Left and Right still scroll a wide table). */
  readonly table: (payload: Html.KeyPayload) => M | undefined;
}

/** With focus in the trace table: rows run down, so Up and Down step; Left and Right are left to scroll it. */
export const TABLE_KEYS = [
  { key: "ArrowUp", message: Msg.PressedStepKey({ key: "prev" }) },
  { key: "ArrowDown", message: Msg.PressedStepKey({ key: "next" }) },
  { key: "Home", message: Msg.PressedStepKey({ key: "first" }) },
  { key: "End", message: Msg.PressedStepKey({ key: "last" }) },
] as const;

const stepButton = (h: H, k: K, keys: StepperKeys, name: StepKey, target: number, disabled: boolean): Child<M> =>
  Button(h, {
    variant: "line",
    class: "pg-step-btn",
    label: [stepIcon(k, name)],
    ariaLabel: STEP_LABELS[name],
    onPress: Msg.ClickedStep({ index: target }),
    disabled,
    attrs: { "data-control": name },
  }).on("keydown", keys.handler, { preventDefault: true });

const stepperView = (h: H, k: K, keys: StepperKeys, t: TraceView, extra: Child<M> | null): ReadonlyArray<Child<M>> => {
  const count = t.trace.rows.length;
  const atStart = t.step === 0;
  const atEnd = t.step === count - 1;
  return [
    k.el("div", { class: "pg-stepper", role: "group", "aria-label": "Trace steps", "aria-describedby": PG_IDS.stepperHint, "data-pg-stepper": "" }, [
      stepButton(h, k, keys, "first", 0, atStart),
      stepButton(h, k, keys, "prev", t.step - 1, atStart),
      Button(h, {
        variant: "line",
        class: "pg-play",
        label: playLabel(t.playing, atEnd),
        onPress: Msg.ClickedPlay(),
        attrs: { "data-playing": t.playing ? "true" : "false" },
      }).on("keydown", keys.handler, { preventDefault: true }),
      stepButton(h, k, keys, "next", t.step + 1, atEnd),
      stepButton(h, k, keys, "last", count - 1, atEnd),
      k.el("p", { class: "pg-position" }, [positionText(t.step, count)]),
      extra,
    ]),
    k.srOnly([STEPPER_HINT], "p", { id: PG_IDS.stepperHint }),
  ];
};

const valueCell = (k: K, value: string | undefined, changed: boolean): Node<M> =>
  k.el("td", { class: "pg-val", ...(changed ? { "data-changed": "" } : {}) }, [
    value === undefined
      ? null
      : k.el(
          "code",
          { class: "pg-val-text" },
          valuePieces(value).flatMap((piece, index) => [index === 0 ? null : " ", k.el("span", { class: "pg-val-piece" }, [piece])]),
        ),
    changed ? k.srOnly([CHANGED_MARK]) : null,
  ]);

/** Every variable at every step, and the key under it. */
const traceTableView = (h: H, k: K, keys: StepperKeys, t: TraceView) => {
  const { trace } = t;
  const lastIndex = trace.rows.length - 1;
  return [
    // The keys step with focus anywhere in the table (as the hint says), and a click on a row goes to that step.
    h.div
      .attrs({ class: "pg-table-scroll", tabindex: "0", role: "region", "aria-label": "Trace table", "data-scroll-region": "" })
      .on("keydown", keys.table, { preventDefault: true })
      // Always a tab stop (it steps the trace), so the mount only tracks its fades (`region: false`).
      .onMount(TrackOverflow({ region: false }))
      .children(
      k.el("table", { class: "pg-trace-table" }, [
        k.el("caption", { class: "sr-only" }, [TRACE_CAPTION]),
        k.el("thead", {}, [
          k.el("tr", {}, [
            k.el("th", { scope: "col", class: "pg-col-step" }, ["Step"]),
            ...trace.vars.map((name) => k.el("th", { scope: "col", class: "pg-col-var" }, [k.el("code", {}, [name])])),
          ]),
        ]),
        k.el(
          "tbody",
          {},
          trace.rows.map((row, index) => {
            const previous = index === 0 ? null : (trace.rows[index - 1] ?? null);
            const broken = index === lastIndex && t.brokenAt !== null;
            return h.tr
              .attrs({
                "data-step": String(index),
                "aria-current": index === t.step ? "step" : undefined,
                "data-violated": broken ? "" : undefined,
                "data-loop": trace.loopTo === index ? "" : undefined,
              })
              .on("click", Msg.ClickedStep({ index }))
              .children(
                k.el("th", { scope: "row", class: "pg-col-step" }, [
                  k.el("span", { class: "pg-step-n" }, [index === 0 ? "Start" : `Step ${formatCount(index)}`]),
                  row.action === null ? null : k.el("code", { class: "pg-step-act" }, [row.action]),
                  broken ? k.tag("Rule broken", "violated") : null,
                ]),
                ...trace.vars.map((name) => valueCell(k, row.values[name], previous !== null && previous.values[name] !== row.values[name])),
              );
          }),
        ),
      ]),
    ),
    k.el("p", { class: "ui-small pg-trace-key" }, [k.el("span", { class: "pg-key-box", "aria-hidden": "true" }), TRACE_KEY]),
  ];
};

/** The figure, or the line said in its place after an edit changed what it reads. */
const figureView = <R>(k: K, t: TraceView, figure: View.Content<M, R> | null): View.Input<M, R> => {
  if (t.figure === null) return null;
  if (t.figure.status === "unparsed") return k.el("p", { class: "pg-figure-note" }, [FIGURE_UNPARSED]);
  return figure;
};

/** The trace, told the general way: its heading, one line, the figure, the stepper and the table. */
const traceView = <R>(h: H, k: K, keys: StepperKeys, t: TraceView, figure: View.Content<M, R> | null) =>
  h.div.attrs({ class: "pg-trace", role: "group", "aria-labelledby": PG_IDS.traceHeading }).children(
    k.el("h3", { class: "ui-label pg-trace-h", id: PG_IDS.traceHeading }, ["Trace"]),
    k.el("p", { class: "pg-trace-lead" }, [t.lead]),
    figureView(k, t, figure),
    ...stepperView(h, k, keys, t, null),
    ...traceTableView(h, k, keys, t),
  );

// ============================================================================
// Result pane
// ============================================================================

export interface Counts {
  readonly distinct: number | null;
  readonly generated: number | null;
  readonly depth: number | null;
  /** Already formatted ("0.7 ms"). */
  readonly time: string | null;
}

export interface StoryView {
  readonly sentence: string;
  /** The version the button loads and checks: "fixed" after the bug, "buggy" after the fix. */
  readonly next: Variant;
  readonly detailsOpen: boolean;
}

export interface ResultView {
  readonly state: ResultState;
  readonly stale: boolean;
  readonly counts: Counts | null;
  readonly trace: TraceView | null;
  readonly gotoLine: { readonly file: EditorFile; readonly line: number } | null;
  readonly story: StoryView | null;
  readonly keys: StepperKeys;
}

const countItem = (k: K, label: string, value: number | string | null): Node<M> | null =>
  value === null
    ? null
    : k.el("div", { class: "pg-count" }, [k.el("dt", { class: "ui-label" }, [label]), k.el("dd", { class: "ui-num" }, [typeof value === "number" ? formatCount(value) : value])]);

const countsView = (k: K, counts: Counts): Node<M> =>
  k.el("dl", { class: "pg-counts" }, [
    countItem(k, "States checked", counts.distinct),
    countItem(k, "Generated", counts.generated),
    countItem(k, "Levels deep", counts.depth),
    countItem(k, "Time", counts.time),
  ]);

/**
 * Before a check: the box holds both the loading line and the not-checked paragraph (one shows, the other
 * keeps its height), so the pane does not change size when the checker arrives.
 */
const beforeCheckText = (k: K, state: ResultState): Node<M> => {
  const shown = state.kind === "loading" ? "loading" : "notChecked";
  const paragraph = (kind: "loading" | "notChecked"): Node<M> =>
    k.el(
      "p",
      { class: cx("pg-verdict-text", "pg-before", kind !== shown && "pg-before--ghost"), ...(kind !== shown ? { "aria-hidden": "true" } : {}) },
      richWith(k, resultCopy({ kind }).text),
    );
  return k.el("div", { class: "pg-before-stack" }, [paragraph("loading"), paragraph("notChecked")]);
};

/** The tag before a check, as wide as the wider of LOADING and NOT CHECKED (the other word holds the box). */
const beforeCheckTag = (k: K, state: ResultState): Node<M> => {
  const shown = state.kind === "loading" ? "loading" : "notChecked";
  const word = (kind: "loading" | "notChecked"): Node<M> =>
    k.el("span", { class: cx(kind !== shown && "pg-before--ghost"), ...(kind !== shown ? { "aria-hidden": "true" } : {}) }, [resultCopy({ kind }).tag]);
  return k.el("span", { class: "ui-tag pg-before-tag" }, [word("loading"), word("notChecked")]);
};

const storyButton = (h: H, story: StoryView): Child<M> =>
  Button(h, { variant: "line", class: "pg-story-btn", label: STORY_ACTIONS[story.next], onPress: Msg.ClickedVersion({ next: story.next }) });

const storyResult = <R>(h: H, k: K, v: ResultView, story: StoryView, figure: View.Content<M, R> | null) => {
  const copy = resultCopy(v.state);
  const t = v.trace;
  const figureShown = t !== null && t.figure !== null && t.figure.status === "shown";
  const details = h.details
    .attrs({ class: "ui-details pg-details" })
    .open(story.detailsOpen)
    .on("toggle", ({ open }) => Msg.ToggledDetails({ open }))
    .children(
      k.el("summary", { class: "ui-details-summary" }, [k.el("span", {}, [DETAILS_LABEL]), k.el("span", { class: "ui-details-mark", "aria-hidden": "true" })]),
      k.el("div", { class: "ui-details-body pg-details-body" }, [
        k.el("p", { class: "pg-verdict-text" }, richWith(k, copy.text)),
        v.counts === null ? null : countsView(k, v.counts),
        // With the figure on screen the wide table is a detail; without one it is the drawing, above.
        t !== null && figureShown ? h.div.attrs({ class: "pg-trace pg-trace--details" }).children(...traceTableView(h, k, v.keys, t)) : null,
      ]),
    );
  return [
    k.el("div", { class: "pg-verdict" }, [
      k.tag(copy.tag, copy.tone),
      k.el("p", { class: "pg-story" }, t === null ? [story.sentence, " ", FIX_MARKS_NOTE] : [story.sentence, " ", STEP_THROUGH]),
      v.stale ? k.el("p", { class: "pg-stale" }, [STALE_NOTE]) : null,
    ]),
    t === null
      ? k.el("div", { class: "pg-story-actions" }, [storyButton(h, story)])
      : h.div.attrs({ class: "pg-trace", role: "group", "aria-label": "Trace" }).children(
          figureView(k, t, figure),
          ...stepperView(h, k, v.keys, t, storyButton(h, story)),
          ...(figureShown ? [] : traceTableView(h, k, v.keys, t)),
        ),
    details,
  ] as const;
};

/**
 * The result pane: the tag, the paragraph, the counts and the trace (a Start here example: its story
 * first). `figure` is the figure's host, drawn by the page (its mount is the page's).
 */
export const resultView = <R>(h: H, k: K, v: ResultView, figure: View.Content<M, R> | null, refs: { readonly pane: Renderer.Ref<HTMLElement>; readonly heading: Renderer.Ref<HTMLHeadingElement> }) => {
  const copy = resultCopy(v.state);
  const before = v.state.kind === "loading" || v.state.kind === "notChecked";
  return h.section
    .ref(refs.pane)
    .attrs({
      class: "pg-pane pg-result",
      id: PG_IDS.result,
      "aria-labelledby": PG_IDS.resultHeading,
      "data-result": v.state.kind,
      "data-story": v.story === null ? undefined : "",
    })
    .children(
      // Focus lands here after a check on a phone, and after Try the fix / Back to the bug.
      h.h2.ref(refs.heading).attrs({ class: "ui-label pg-pane-h", id: PG_IDS.resultHeading, tabindex: "-1" }).children("Result"),
      ...(v.story !== null
        ? storyResult(h, k, v, v.story, figure)
        : [
            k.el("div", { class: "pg-verdict", ...(before ? { "data-requires-js": "" } : {}) }, [
              before ? beforeCheckTag(k, v.state) : k.tag(copy.tag, copy.tone),
              before ? beforeCheckText(k, v.state) : k.el("p", { class: "pg-verdict-text" }, richWith(k, copy.text)),
              v.stale ? k.el("p", { class: "pg-stale" }, [STALE_NOTE]) : null,
              // A check that runs long (or never ends) can be stopped: the run is interrupted, its worker stops.
              v.state.kind === "checking" ? Button(h, { variant: "line", class: "pg-stop", label: "Stop", onPress: Msg.ClickedStop() }) : null,
              v.state.kind === "failedLoad" ? Button(h, { variant: "line", class: "pg-retry", label: "Try again", onPress: Msg.ClickedRetryChecker() }) : null,
              v.gotoLine === null
                ? null
                : Button(h, { variant: "line", class: "pg-goto", label: gotoLabel(v.gotoLine.file, formatCount(v.gotoLine.line)), onPress: Msg.ClickedGotoError() }),
            ]),
            before ? k.el("p", { class: "pg-nojs" }, [NO_SCRIPT_LINE]) : null,
            v.counts === null ? null : countsView(k, v.counts),
            v.trace === null ? null : traceView(h, k, v.keys, v.trace, figure),
          ]),
    );
};

// ============================================================================
// State graph pane
// ============================================================================

export interface GraphView {
  readonly state: ResultState;
  readonly distinct: number | null;
  readonly drawn: boolean;
  readonly hasPath: boolean;
  /** The run was symbolic (no states to draw). */
  readonly symbolic: boolean;
  /** Minimum width of the drawing, so a long path scrolls instead of being cut off. */
  readonly minWidth: number;
  /** The drawing is wider than its region: its zoom buttons hide. */
  readonly scrolls: boolean;
}

/** The state graph pane around the `tiger-graph` host (drawn by the page: its mount needs the page's Studio). */
export const graphView = <R>(h: H, k: K, v: GraphView, host: View.Content<M, R>) =>
  h.section.attrs({ class: "pg-pane pg-graph", "aria-labelledby": PG_IDS.graphHeading, "data-has-path": v.hasPath ? "" : undefined }).children(
    k.el("h2", { class: "ui-label pg-pane-h", id: PG_IDS.graphHeading }, ["State graph"]),
    k.el("p", { class: "pg-graph-summary", id: PG_IDS.graphSummary }, [graphSummary(v)]),
    v.drawn && v.hasPath
      ? k.el("ul", { class: "pg-legend" }, [
          k.el("li", {}, [k.el("span", { class: "pg-swatch pg-swatch--path", "aria-hidden": "true" }), GRAPH_LEGEND.path]),
          k.el("li", {}, [k.el("span", { class: "pg-swatch pg-swatch--other", "aria-hidden": "true" }), GRAPH_LEGEND.other]),
        ])
      : null,
    // The frame holds the ink border; the region inside scrolls (and fades at an edge with more beyond).
    h.div.attrs({ class: "pg-graph-frame", hidden: v.drawn ? undefined : "" }).children(
      h.div
        .attrs({
          class: "pg-graph-scroll",
          role: "region",
          "aria-label": "State graph drawing",
          "aria-describedby": PG_IDS.graphSummary,
          tabindex: "0",
          "data-scroll-region": "",
          "data-scrolls": v.scrolls ? "" : undefined,
        })
        .onMount(TrackOverflow({ region: true }))
        .children(host),
    ),
  );

export { STEPPER_KEYS };

// ============================================================================
// Every example, served
// ============================================================================

/**
 * Every example as a link to its `?preset=` page, grouped as the picker groups them: in the served page
 * for a reader without scripting and for a crawler (with scripting it is not shown: the picker is the
 * list). Nothing is drawn until the list is in.
 */
export const allExamplesView = (k: K, list: { readonly _tag: "Loading" } | { readonly _tag: "Failed"; readonly message: string } | { readonly _tag: "Ready"; readonly value: PresetList }): Node<M> | null => {
  if (list._tag !== "Ready") return null;
  const groups = [
    { id: START_GROUP.id, label: START_GROUP.label, items: START_EXAMPLES.map((example) => ({ id: example.id, name: example.title, note: example.description })) },
    ...list.value.groups.map((group) => ({ id: group.id, label: group.label, items: list.value.presets.filter((preset) => preset.group === group.id).map(({ id, name, note }) => ({ id, name, note })) })),
  ].filter((group) => group.items.length > 0);
  return k.el("nav", { class: "pg-all-examples", "aria-labelledby": "pg-all-examples-h" }, [
    k.el("h2", { class: "ui-label", id: "pg-all-examples-h" }, [ALL_EXAMPLES]),
    ...groups.flatMap((group) => [
      k.el("h3", { class: "pg-all-examples-group" }, [group.label]),
      k.el(
        "ul",
        { class: "pg-all-examples-list" },
        group.items.map((item) => k.el("li", {}, [k.link({ href: `/playground?preset=${encodeURIComponent(item.id)}`, label: item.name }), ` ${item.note}`])),
      ),
    ]),
  ]);
};
