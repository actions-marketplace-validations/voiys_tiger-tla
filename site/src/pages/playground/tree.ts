/**
 * The playground's markup as DOM-free trees (src/ui/tree.ts): the toolbar,
 * the editor pane, the result pane (verdict, counts, trace), the state graph
 * pane, and the whole page the Worker serves.
 *
 * The Worker's page is the app's first frame (POLISH, "the first frame is the
 * page"): `playgroundTree` renders the same toolbar and panes the client
 * renders before its editor has loaded, so every box has its final size when
 * the app mounts over it. The editor's box holds the spec as highlighted code
 * until CodeMirror replaces it; what only works without JavaScript sits under
 * `@media (scripting: none)` (playground.css), never under `.edge-fallback`.
 *
 * The client renders the same trees through `toFoldkit`; actions are named in
 * `PG_ACTIONS` and mapped to Messages by index.ts.
 *
 * DOM-free and CSS-free: the Worker imports `playgroundTree` from here.
 */
import { figureHostTree, isFigureId } from "../../figures/host.ts";
import { button, checkbox, srOnly, tag } from "../../ui/components.ts";
import { highlightLines, tokenNode } from "../../ui/highlight.ts";
import { SITE_TITLES } from "../../contracts.ts";
import { cx, el, type Attrs, type Child, type UiElement } from "../../ui/tree.ts";
import { fileNames, type StartExample } from "./examples.ts";
import { formatCount, resultCopy, stepsOf, type ResultState } from "./states.ts";

// ---------------------------------------------------------------------------------------------
// Actions and ids
// ---------------------------------------------------------------------------------------------

export const PG_ACTIONS = {
  check: "pg:check",
  share: "pg:share",
  options: "pg:options",
  picker: "pg:picker",
  pick: "pg:pick",
  tab: "pg:tab",
  flag: "pg:flag",
  /** "Try the fix" / "Back to the bug": arg is the version to load and check ("fixed" | "buggy"). */
  variant: "pg:variant",
  step: "pg:step",
  play: "pg:play",
  gotoError: "pg:goto-error",
  closeDialog: "pg:close-dialog",
  createShare: "pg:create-share",
  copyLink: "pg:copy-link",
  clearSearch: "pg:clear-search",
  retryShare: "pg:retry-share",
} as const;

export const PG_INPUTS = { pickerQuery: "pg:picker-query", shareTitle: "pg:share-title" } as const;

export const PG_IDS = {
  exampleButton: "pg-example-btn",
  caption: "pg-caption",
  picker: "pg-picker",
  share: "pg-share",
  options: "pg-options",
  editorPanel: "pg-editor-panel",
  /** The editor keeps Tab for indenting: the way out is its description (studio.ts sets it). */
  editorHint: "pg-editor-hint",
  result: "pg-result",
  resultHeading: "pg-result-h",
  traceHeading: "pg-trace-h",
  stepperHint: "pg-stepper-hint",
  graphHeading: "pg-graph-h",
  graphSummary: "pg-graph-summary",
} as const;

/** Mount names for the imperative hosts (CodeMirror workspace, visualizer graph). */
export const PG_MOUNTS = { editor: "pg:editor", graph: "pg:graph" } as const;

/** (not in COPY.md) The caption of a spec opened from a share link. The Worker's page says the same (server/seo.ts). */
export const SHARE_DESCRIPTION = "Opened from a shared link.";

/** id of the visually hidden line that says why the controls are inert while the editor loads. */
export const WAIT_REASON_ID = "pg-wait-reason";
/** (not in COPY.md) */
export const WAIT_REASON = "The editor is still loading.";

/** (not in COPY.md) The caption of a spec opened from a `#spec=` link (a lesson hands its spec over this way). */
export const LINK_TITLE = "Your spec";
export const LINK_DESCRIPTION = "Opened from a link.";

/** A kit node with ARIA the kit's options do not cover (a key shortcut, the dialog a button opens). */
const withAttrs = (node: UiElement, attrs: Attrs): UiElement => ({ ...node, attrs: { ...node.attrs, ...attrs } });

/**
 * A synced preset's name from the Edge's `<title>` (`SITE_TITLES.preset(name)`, the contract both sides
 * build titles with). Only a cold load has it: after a client navigation the router's title names the id.
 */
export const nameFromTitle = (title: string, id: string): string | null => {
  const suffix = SITE_TITLES.preset("");
  if (!title.endsWith(suffix)) return null;
  const name = title.slice(0, title.length - suffix.length).trim();
  return name === "" || name === id ? null : name;
};

// ---------------------------------------------------------------------------------------------
// Toolbar: one band (Playground, the example and its sentence, then Check, Share, Options)
// ---------------------------------------------------------------------------------------------

export interface ToolbarInput {
  /** The example's title, a share's title, or null while nothing is chosen. */
  readonly title: string | null;
  /** The example's sentence beside it, or null. */
  readonly caption: string | null;
  /** Said after the title: the fixed version of a Start here example is loaded; the text was edited. */
  readonly marks: ReadonlyArray<"fixed" | "edited">;
  /**
   * A sentence still on its way (a synced preset's after a client navigation, a share fetched after
   * one) keeps its box, so its arrival moves nothing below.
   */
  readonly reserve?: "preset" | "share";
  /** The editor is not ready yet: the example button, Check and Share are off and say why (kit `button({ disabled })`). */
  readonly waiting: boolean;
  /** The checker or the editor failed to load: Check is off (the result pane says why). */
  readonly checkOff: boolean;
  readonly pickerOpen: boolean;
  readonly optionsOpen: boolean;
  /** The picker and share dialogs are in this tree (the Worker's page has neither). */
  readonly dialogs: boolean;
}

/** (not in COPY.md) Said after the example's title in the toolbar. */
export const TITLE_MARKS = { fixed: "fixed version", edited: "edited" } as const;

const ICON_CHEVRON = "M4 6l4 4 4-4";

export const toolbarTree = (input: ToolbarInput): UiElement => {
  const why = input.waiting ? WAIT_REASON_ID : undefined;
  return el("div", { class: "pg-toolbar", role: "group", "aria-label": "Playground controls" }, [
    el("div", { class: "pg-toolbar-title" }, [
      el("h1", { class: "ui-label pg-h1" }, ["Playground"]),
      el(
        "button",
        {
          class: "pg-example-btn",
          type: "button",
          id: PG_IDS.exampleButton,
          "aria-haspopup": "dialog",
          "aria-expanded": input.pickerOpen ? "true" : "false",
          ...(input.dialogs ? { "aria-controls": PG_IDS.picker } : {}),
          ...(input.waiting ? { "aria-disabled": "true", "aria-describedby": WAIT_REASON_ID } : { on: { click: [PG_ACTIONS.picker, ""] } }),
        },
        [
          // (not in COPY.md) The button's name: "Example: Sold twice".
          srOnly(["Example: "]),
          // (not in COPY.md) Before an example is chosen.
          el("span", { class: "pg-example-name" }, [input.title ?? "Choose an example"]),
          ...input.marks.map((mark) => el("span", { class: "pg-title-mark" }, [` · ${TITLE_MARKS[mark]}`])),
          el("svg", { class: "pg-chevron", viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false" }, [
            el("path", { d: ICON_CHEVRON, fill: "none", stroke: "currentColor", "stroke-width": "1", "vector-effect": "non-scaling-stroke" }),
          ]),
        ],
      ),
      input.caption === null && input.reserve === undefined
        ? null
        : el("p", { class: cx("pg-caption", input.reserve !== undefined && `pg-caption--reserve-${input.reserve}`), id: PG_IDS.caption }, [input.caption ?? ""]),
    ]),
    el("div", { class: "pg-toolbar-actions", "data-requires-js": "" }, [
      // A checker that failed to load cannot check: the result pane says why.
      withAttrs(
        button({ label: "Check", variant: "solid", class: "pg-check", disabled: input.waiting || input.checkOff, describedBy: input.checkOff ? undefined : why, on: [PG_ACTIONS.check, ""] }),
        { "aria-keyshortcuts": "Control+Enter Meta+Enter" },
      ),
      withAttrs(button({ label: "Share", variant: "line", class: "pg-share-btn", disabled: input.waiting, describedBy: why, on: [PG_ACTIONS.share, ""] }), {
        "aria-haspopup": "dialog",
        ...(input.dialogs ? { "aria-controls": PG_IDS.share } : {}),
      }),
      withAttrs(button({ label: "Options", variant: "line", class: "pg-options-btn", on: [PG_ACTIONS.options, ""] }), {
        "aria-expanded": input.optionsOpen ? "true" : "false",
        "aria-controls": PG_IDS.options,
      }),
    ]),
    input.waiting ? srOnly([WAIT_REASON], "p", { id: WAIT_REASON_ID }) : null,
  ]);
};

export type FlagName = "deadlock" | "symbolic" | "symmetry";
export type Flags = Readonly<Record<FlagName, boolean>>;

/** (not in COPY.md) The three checker switches, in plain words. */
const OPTION_TEXT: ReadonlyArray<{ readonly flag: FlagName; readonly label: string; readonly hint: string }> = [
  { flag: "deadlock", label: "Check for deadlock", hint: "Report a state where no step can run." },
  { flag: "symbolic", label: "Prove the rules", hint: "Try to prove each rule for every step, without listing every state." },
  { flag: "symmetry", label: "Use symmetry", hint: "Count states that differ only by swapping interchangeable values once." },
];

/** The checker switches, a disclosure under the toolbar (closed on the first frame). */
export const optionsTree = (input: { readonly open: boolean; readonly flags: Flags; readonly staleNote: boolean }): UiElement =>
  el("div", { class: "pg-options", id: PG_IDS.options, ...(input.open ? {} : { hidden: true }) }, [
    el(
      "ul",
      { class: "pg-options-list", "aria-label": "Checker options" },
      OPTION_TEXT.map((option) =>
        el("li", { class: "pg-option" }, [
          checkbox({ id: `pg-opt-${option.flag}`, label: option.label, checked: input.flags[option.flag], on: [PG_ACTIONS.flag, option.flag] }),
          el("p", { class: "ui-small pg-option-hint" }, [option.hint]),
        ]),
      ),
    ),
    // (not in COPY.md)
    input.staleNote ? el("p", { class: "ui-small" }, ["Press Check to use the new options."]) : null,
  ]);

// ---------------------------------------------------------------------------------------------
// Editor pane
// ---------------------------------------------------------------------------------------------

export interface EditorInput {
  readonly tab: "tla" | "cfg";
  /** "1 error, 2 warnings" on a tab, or null. */
  readonly diagTla: string | null;
  readonly diagCfg: string | null;
  readonly widgetError: string;
  /** The fixed version passed: the editor's marks are the lines the fix changed (both marks read alike). */
  readonly marks: "fix" | null;
  /** The Worker's first frame: both files as highlighted code in the editor's box, until the editor mounts. */
  readonly staticFiles?: { readonly tla: string; readonly cfg: string; readonly names: { readonly tla: string; readonly cfg: string } };
}

/** (not in COPY.md) The editor keeps Tab for indenting. */
export const EDITOR_HINT = "In the editor, Tab indents. Press Escape, then Tab, to move on.";

/** One file as the editor draws it (line numbers, the site's token colours), for the first frame. */
const staticFile = (file: "tla" | "cfg", name: string, source: string): UiElement => {
  const lines = highlightLines(source.endsWith("\n") ? source.slice(0, -1) : source, file);
  return el("div", { class: "pg-static-file", "data-file": file }, [
    // Shown only without JavaScript, where both files stand one under the other.
    el("p", { class: "pg-static-name" }, [name]),
    el(
      "pre",
      { class: "pg-static-pre", vars: { "--ln-digits": String(String(lines.length).length) } },
      [
        el(
          "code",
          { class: "pg-static-code" },
          lines.map((tokens, index) =>
            el("span", { class: "pg-static-line" }, [
              el("span", { class: "pg-static-ln", "aria-hidden": "true" }, [String(index + 1)]),
              el("span", { class: "pg-static-text" }, tokens.map(tokenNode)),
              index === lines.length - 1 ? null : "\n",
            ]),
          ),
        ),
      ],
    ),
  ]);
};

/**
 * Tabs, the editor's host and the hint, in one block that keeps its own height: beside a long result
 * it stays in view (sticky in its pane) instead of stretching into an empty editor.
 */
export const editorTree = (input: EditorInput): UiElement => {
  const tab = (file: "tla" | "cfg", text: string, diag: string | null): UiElement =>
    el(
      "button",
      {
        class: "ui-tab pg-tab",
        type: "button",
        role: "tab",
        id: `pg-tab-${file}`,
        "aria-selected": input.tab === file ? "true" : "false",
        "aria-controls": PG_IDS.editorPanel,
        tabindex: input.tab === file ? 0 : -1,
        on: { click: [PG_ACTIONS.tab, file] },
      },
      [text, diag === null ? null : el("span", { class: "pg-diag" }, [diag])],
    );
  const files = input.staticFiles;
  return el("section", { class: "pg-pane pg-editor", "aria-label": "Editor" }, [
    el("div", { class: "pg-editor-body" }, [
      el("div", { class: "ui-tablist pg-tabs", role: "tablist", "aria-label": "Files", "data-requires-js": "" }, [
        tab("tla", "Spec", input.diagTla),
        tab("cfg", "Config", input.diagCfg),
      ]),
      files === undefined
        ? el("div", {
            class: "pg-editor-host",
            id: PG_IDS.editorPanel,
            role: "tabpanel",
            "aria-labelledby": `pg-tab-${input.tab}`,
            "data-tab": input.tab,
            ...(input.marks === null ? {} : { "data-marks": input.marks }),
            "data-mount": PG_MOUNTS.editor,
            key: "pg-editor-host",
          })
        : el("div", { class: "pg-editor-host", id: PG_IDS.editorPanel, role: "tabpanel", "aria-labelledby": `pg-tab-${input.tab}`, "data-tab": input.tab }, [
            staticFile("tla", files.names.tla, files.tla),
            staticFile("cfg", files.names.cfg, files.cfg),
          ]),
      el("p", { class: "ui-small pg-editor-hint", id: PG_IDS.editorHint, "data-requires-js": "" }, [EDITOR_HINT]),
      input.widgetError === "" ? null : el("p", { class: "ui-small pg-widget-error", role: "status" }, [input.widgetError]),
    ]),
  ]);
};

// ---------------------------------------------------------------------------------------------
// Trace
// ---------------------------------------------------------------------------------------------

export interface TraceRow {
  /** The action that led here; null for the start. */
  readonly action: string | null;
  readonly values: Readonly<Record<string, string>>;
}

export interface TraceData {
  readonly vars: ReadonlyArray<string>;
  readonly rows: ReadonlyArray<TraceRow>;
  /** 0-based row the trace loops back to (liveness), or null. */
  readonly loopTo: number | null;
}

export interface TraceInput {
  readonly trace: TraceData;
  /** 0-based active row. */
  readonly step: number;
  readonly playing: boolean;
  /** The one line above the stepper. */
  readonly lead: string;
  /** What the last row breaks (it is marked), and how the announcement says it; null when nothing breaks. */
  readonly brokenAt: { readonly rule: string; readonly said: string } | null;
  /** The example's figure, driven by this trace, or why it is hidden. */
  readonly figure?:
    | { readonly status: "shown"; readonly id: string; readonly edited: boolean }
    | { readonly status: "unparsed"; readonly id: string };
}

/** (not in COPY.md) Said in place of the figure when an edit changed what the drawing reads. */
export const FIGURE_UNPARSED = "Your edit changed the variables this drawing reads, so the drawing is hidden. The trace below still shows every step.";

/**
 * The figure without its own controls (the trace stepper drives it, one counter): the figures host's card,
 * with each step's sentence under the drawing.
 */
const figureSlot = (figure: NonNullable<TraceInput["figure"]>): UiElement => {
  if (figure.status === "unparsed") return el("p", { class: "pg-figure-note" }, [FIGURE_UNPARSED]);
  if (!isFigureId(figure.id)) throw new Error(`playground: no figure called ${figure.id}`);
  const host = figureHostTree(figure.id, { controls: false });
  return withAttrs(host, { class: cx(host.attrs.class, "pg-figure", figure.edited && "pg-figure--edited") });
};

/**
 * The trace table's columns in the order the spec declares them (`VARIABLES stock, step, ...`), so
 * the author's first variable comes first. Variables the declaration does not name keep the checker's
 * order, after the declared ones.
 */
export const declaredOrder = (tla: string, vars: ReadonlyArray<string>): ReadonlyArray<string> => {
  const declared: Array<string> = [];
  const pattern = /^\s*VARIABLES?\b([\s\S]*?)(?=^\s*$|^\s*[A-Za-z_][A-Za-z0-9_]*(?:\([^)]*\))?\s*==|^\s*(?:CONSTANTS?|VARIABLES?|ASSUME|EXTENDS)\b|^={4,})/gm;
  for (const match of tla.matchAll(pattern)) {
    const body = (match[1] ?? "").replace(/\\\*.*$/gm, "").replace(/\(\*[\s\S]*?\*\)/g, "");
    for (const name of body.split(/[\s,]+/)) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) declared.push(name);
  }
  const known = new Set(vars);
  const first = declared.filter((name, index) => known.has(name) && declared.indexOf(name) === index);
  return [...first, ...vars.filter((name) => !first.includes(name))];
};

/** The body of a top-level definition `name == ...` (its indented continuation lines included), or null. */
const definitionBody = (tla: string, name: string): string | null => {
  const lines = tla.split("\n");
  const head = new RegExp(`^${name}(?:\\([^)]*\\))?\\s*==(.*)$`);
  for (let index = 0; index < lines.length; index += 1) {
    const match = head.exec(lines[index] ?? "");
    if (match === null) continue;
    const body = [match[1] ?? ""];
    for (let next = index + 1; next < lines.length && /^\s+\S/.test(lines[next] ?? ""); next += 1) body.push(lines[next] ?? "");
    return body.join("\n").replace(/\\\*.*$/gm, "");
  }
  return null;
};

/**
 * The variables a rule reads, following the definitions it uses two levels down
 * (`CacheNotStale == Quiet => ...` reads Quiet's variables too).
 */
export const ruleVariables = (tla: string, rule: string, vars: ReadonlyArray<string>): ReadonlyArray<string> => {
  const known = new Set(vars);
  const found = new Set<string>();
  let frontier = [rule];
  for (let depth = 0; depth < 3 && frontier.length > 0; depth += 1) {
    const next: Array<string> = [];
    for (const name of frontier) {
      const body = definitionBody(tla, name);
      if (body === null) continue;
      for (const word of body.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []) {
        if (known.has(word)) found.add(word);
        else if (word !== name && /^[A-Z]/.test(word)) next.push(word);
      }
    }
    frontier = next;
  }
  return vars.filter((name) => found.has(name));
};

/** Table columns: the broken rule's variables first, then the rest, each group in declared order. */
export const columnOrder = (tla: string, vars: ReadonlyArray<string>, rule: string | null): ReadonlyArray<string> => {
  const declared = declaredOrder(tla, vars);
  if (rule === null) return declared;
  const inRule = new Set(ruleVariables(tla, rule, vars));
  return [...declared.filter((name) => inRule.has(name)), ...declared.filter((name) => !inRule.has(name))];
};

/** "Start" for the first row, then "Step n of N": the one counter (COPY.md, Fig 1 plate). */
export const positionText = (step: number, rows: number): string =>
  step === 0 ? "Start" : `Step ${formatCount(step)} of ${formatCount(stepsOf(rows))}`;

/** What the polite region says when the reader moves to `step`. */
export const stepAnnouncement = (input: Pick<TraceInput, "trace" | "brokenAt">, step: number): string => {
  const row = input.trace.rows[step];
  if (row === undefined) throw new Error(`playground: no trace row ${step}`);
  const position = positionText(step, input.trace.rows.length);
  const last = step === input.trace.rows.length - 1;
  const what = row.action === null ? position : `${position}: ${row.action}`;
  return last && input.brokenAt !== null ? `${what}, ${input.brokenAt.said}.` : `${what}.`;
};

/** (not in COPY.md, the copy editor's trace line) Said after the verdict, before the stepper. */
export const STEP_THROUGH = "Step through to see how.";

/**
 * The line above a trace. The verdict a few lines up already names the rule and the step count, so this
 * only says what the stepper is for.
 */
export const traceLead = (state: ResultState): string | null => {
  switch (state.kind) {
    case "violated":
    case "deadlock":
    case "liveness":
    case "assertion":
      return STEP_THROUGH;
    default:
      return null;
  }
};

/** The figures' step icons (src/figures/runtime/chrome.ts ICONS): thin chevrons, 1px non-scaling strokes. */
const STEP_ICONS: Readonly<Record<"first" | "prev" | "next" | "last", ReadonlyArray<string>>> = {
  first: ["M4.5 3.5v9", "M11.5 3.5 7 8l4.5 4.5"],
  prev: ["M10 3.5 5.5 8l4.5 4.5"],
  next: ["M6 3.5l4.5 4.5L6 12.5"],
  last: ["M11.5 3.5v9", "M4.5 3.5 9 8l-4.5 4.5"],
};

const stepIcon = (name: keyof typeof STEP_ICONS): UiElement =>
  el(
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
    STEP_ICONS[name].map((d) => el("path", { d, "vector-effect": "non-scaling-stroke" })),
  );

const stepButton = (name: keyof typeof STEP_ICONS, label: string, target: number, disabled: boolean): UiElement =>
  el(
    "button",
    {
      class: "ui-btn ui-btn--line pg-step-btn",
      type: "button",
      "aria-label": label,
      "aria-disabled": disabled ? "true" : "false",
      "data-control": name,
      on: { click: [PG_ACTIONS.step, String(target)] },
    },
    [stepIcon(name)],
  );

/** Play / Pause / Replay (Replay when the last step is showing), as on the figures. */
export const playLabel = (playing: boolean, atEnd: boolean): "Play" | "Pause" | "Replay" => (playing ? "Pause" : atEnd ? "Replay" : "Play");

/**
 * A TLA+ value split where it may wrap: after `@@` and after a comma, never inside `alice :> 1`.
 * Each piece is unbreakable; the spaces between pieces are the only break points.
 */
export const valuePieces = (value: string): ReadonlyArray<string> => value.split(/(?<=@@|,) /);

const valueCell = (value: string | undefined, changed: boolean): UiElement =>
  el("td", { class: "pg-val", ...(changed ? { "data-changed": "" } : {}) }, [
    value === undefined
      ? null
      : el(
          "code",
          { class: "pg-val-text" },
          valuePieces(value).flatMap((piece, index) => [index === 0 ? null : " ", el("span", { class: "pg-val-piece" }, [piece])]),
        ),
    // (not in COPY.md)
    changed ? srOnly([" (changed)"]) : null,
  ]);

const clampStep = (input: TraceInput): number => Math.max(0, Math.min(input.trace.rows.length - 1, input.step));

/** The replay controls and the counter; `extra` sits at the row's end (Try the fix). */
const stepperTree = (input: TraceInput, extra: UiElement | null): ReadonlyArray<UiElement> => {
  const count = input.trace.rows.length;
  const step = clampStep(input);
  const atStart = step === 0;
  const atEnd = step === count - 1;
  return [
    el("div", { class: "pg-stepper", role: "group", "aria-label": "Trace steps", "aria-describedby": PG_IDS.stepperHint, "data-pg-stepper": "" }, [
      stepButton("first", "First step", 0, atStart),
      stepButton("prev", "Previous step", step - 1, atStart),
      el(
        "button",
        { class: "ui-btn ui-btn--line pg-play", type: "button", "data-playing": input.playing ? "true" : "false", on: { click: [PG_ACTIONS.play, ""] } },
        [playLabel(input.playing, atEnd)],
      ),
      stepButton("next", "Next step", step + 1, atEnd),
      stepButton("last", "Last step", count - 1, atEnd),
      el("p", { class: "pg-position" }, [positionText(step, count)]),
      extra,
    ]),
    // COPY.md, Fig 1 plate: the stepper's key hint.
    srOnly(["Arrow keys step, Home and End jump to the ends."], "p", { id: PG_IDS.stepperHint }),
  ];
};

/** Every variable at every step, and the key under it. */
const traceTableTree = (input: TraceInput): ReadonlyArray<UiElement> => {
  const { trace } = input;
  const step = clampStep(input);
  const lastIndex = trace.rows.length - 1;
  return [
    el(
      "div",
      { class: "pg-table-scroll", tabindex: 0, role: "region", "aria-label": "Trace table", "data-scroll-region": "" },
      [
        el("table", { class: "pg-trace-table" }, [
          // (not in COPY.md)
          el("caption", { class: "sr-only" }, ["Every variable at each step of the trace. Changed values are marked."]),
          el("thead", {}, [
            el("tr", {}, [
              el("th", { scope: "col", class: "pg-col-step" }, ["Step"]),
              ...trace.vars.map((name) => el("th", { scope: "col", class: "pg-col-var" }, [el("code", {}, [name])])),
            ]),
          ]),
          el(
            "tbody",
            {},
            trace.rows.map((row, index) => {
              const previous = index === 0 ? null : (trace.rows[index - 1] ?? null);
              const broken = index === lastIndex && input.brokenAt !== null;
              return el(
                "tr",
                {
                  "data-step": String(index),
                  ...(index === step ? { "aria-current": "step" } : {}),
                  ...(broken ? { "data-violated": "" } : {}),
                  ...(trace.loopTo === index ? { "data-loop": "" } : {}),
                },
                [
                  el("th", { scope: "row", class: "pg-col-step" }, [
                    el("span", { class: "pg-step-n" }, [index === 0 ? "Start" : `Step ${formatCount(index)}`]),
                    row.action === null ? null : el("code", { class: "pg-step-act" }, [row.action]),
                    broken ? tag("Rule broken", "violated") : null,
                  ]),
                  ...trace.vars.map((name) => valueCell(row.values[name], previous !== null && previous.values[name] !== row.values[name])),
                ],
              );
            }),
          ),
        ]),
      ],
    ),
    // (not in COPY.md)
    el("p", { class: "ui-small pg-trace-key" }, [el("span", { class: "pg-key-box", "aria-hidden": "true" }), " A boxed value changed in that step."]),
  ];
};

/** The trace: one line, the figure, the stepper, and every variable at every step. */
export const traceTree = (input: TraceInput): UiElement => {
  if (input.trace.rows.length === 0) throw new Error("playground: a trace needs at least one row");
  return el("div", { class: "pg-trace", role: "group", "aria-labelledby": PG_IDS.traceHeading }, [
    el("h3", { class: "ui-label pg-trace-h", id: PG_IDS.traceHeading }, ["Trace"]),
    el("p", { class: "pg-trace-lead" }, [input.lead]),
    input.figure === undefined ? null : figureSlot(input.figure),
    ...stepperTree(input, null),
    ...traceTableTree(input),
  ]);
};

// ---------------------------------------------------------------------------------------------
// Result pane
// ---------------------------------------------------------------------------------------------

export interface Counts {
  readonly distinct: number | null;
  readonly generated: number | null;
  readonly depth: number | null;
  /** Already formatted ("0.7 ms"). */
  readonly time: string | null;
}

/** (not in COPY.md) The two buttons that move a Start here example between its versions. */
export const STORY_ACTIONS = { fixed: "Try the fix", buggy: "Back to the bug" } as const;
/** (not in COPY.md) After the fixed version passes, what the editor's marks are. */
export const FIX_MARKS_NOTE = "The marked lines in the editor are the fix.";
/** (not in COPY.md) The disclosure that holds the rule's name, the counts and the table. */
export const DETAILS_LABEL = "Details";

/**
 * A Start here example's result in its own words: the version with the bug broke its rule, or the fixed
 * version passed. The sentence comes first; the rule's name, the counts and the table go under Details.
 */
export interface StoryInput {
  readonly sentence: string;
  /** The version the button loads and checks: "fixed" after the bug, "buggy" after the fix. */
  readonly next: "fixed" | "buggy";
  /** Details starts open (wide screens) or closed (under 1024 px). */
  readonly detailsOpen: boolean;
}

export interface ResultInputTree {
  readonly state: ResultState;
  /** The check's answer is older than the editors. */
  readonly stale: boolean;
  readonly counts: Counts | null;
  readonly trace: TraceInput | null;
  /** A parse or config error with a line to jump to. */
  readonly gotoLine: { readonly file: "tla" | "cfg"; readonly line: number } | null;
  readonly story?: StoryInput | null;
}

const countItem = (label: string, value: number | string | null): UiElement | null =>
  value === null ? null : el("div", { class: "pg-count" }, [el("dt", { class: "ui-label" }, [label]), el("dd", { class: "ui-num" }, [typeof value === "number" ? formatCount(value) : value])]);

const countsTree = (counts: Counts): UiElement =>
  el("dl", { class: "pg-counts" }, [
    countItem("States checked", counts.distinct),
    countItem("Generated", counts.generated),
    countItem("Levels deep", counts.depth),
    countItem("Time", counts.time),
  ]);

// (not in COPY.md)
const STALE_NOTE = "You changed the spec after this check. Press Check to check it again.";

/**
 * Before a check: the box holds both the loading line and the not-checked paragraph (one shows, the other
 * keeps its height), so the pane does not change size when the checker arrives. Without JavaScript the
 * page says what it needs instead (playground.css, `scripting: none`).
 */
const beforeCheckText = (state: ResultState): UiElement => {
  const shown = state.kind === "loading" ? "loading" : "notChecked";
  const paragraph = (kind: "loading" | "notChecked"): UiElement =>
    el(
      "p",
      { class: cx("pg-verdict-text", "pg-before", kind !== shown && "pg-before--ghost"), ...(kind !== shown ? { "aria-hidden": "true" } : {}) },
      resultCopy({ kind }).text,
    );
  return el("div", { class: "pg-before-stack" }, [paragraph("loading"), paragraph("notChecked")]);
};

/** The tag before a check, as wide as the wider of LOADING and NOT CHECKED (the other word holds the box). */
const beforeCheckTag = (state: ResultState): UiElement => {
  const shown = state.kind === "loading" ? "loading" : "notChecked";
  const word = (kind: "loading" | "notChecked"): UiElement =>
    el("span", { class: cx(kind !== shown && "pg-before--ghost"), ...(kind !== shown ? { "aria-hidden": "true" } : {}) }, [resultCopy({ kind }).tag]);
  return el("span", { class: "ui-tag pg-before-tag" }, [word("loading"), word("notChecked")]);
};

/** (not in COPY.md) The result pane without JavaScript. */
export const NO_SCRIPT_LINE = "The checker runs in this page and needs JavaScript. Turn it on to edit and check this spec.";

const storyButton = (story: StoryInput): UiElement =>
  el("button", { class: "ui-btn ui-btn--line pg-story-btn", type: "button", on: { click: [PG_ACTIONS.variant, story.next] } }, [STORY_ACTIONS[story.next]]);

const storyResult = (input: ResultInputTree, story: StoryInput, copy: ReturnType<typeof resultCopy>): ReadonlyArray<Child> => {
  const trace = input.trace;
  const figureShown = trace?.figure?.status === "shown";
  const passed = trace === null;
  const details = el(
    "details",
    { class: "ui-details pg-details", ...(story.detailsOpen ? { open: true } : {}) },
    [
      el("summary", { class: "ui-details-summary" }, [el("span", {}, [DETAILS_LABEL]), el("span", { class: "ui-details-mark", "aria-hidden": "true" })]),
      el("div", { class: "ui-details-body pg-details-body" }, [
        el("p", { class: "pg-verdict-text" }, copy.text),
        input.counts === null ? null : countsTree(input.counts),
        // With the figure on screen the wide table is a detail; without one it is the drawing, above.
        trace !== null && figureShown ? el("div", { class: "pg-trace pg-trace--details" }, [...traceTableTree(trace)]) : null,
      ]),
    ],
  );
  return [
    el("div", { class: "pg-verdict" }, [
      tag(copy.tag, copy.tone),
      el("p", { class: "pg-story" }, passed ? [story.sentence, " ", FIX_MARKS_NOTE] : [story.sentence, " ", STEP_THROUGH]),
      input.stale ? el("p", { class: "pg-stale" }, [STALE_NOTE]) : null,
    ]),
    trace === null
      ? el("div", { class: "pg-story-actions" }, [storyButton(story)])
      : el("div", { class: "pg-trace", role: "group", "aria-label": "Trace" }, [
          trace.figure === undefined ? null : figureSlot(trace.figure),
          ...stepperTree(trace, storyButton(story)),
          ...(figureShown ? [] : traceTableTree(trace)),
        ]),
    details,
  ];
};

/** The result pane: the tag, the paragraph, the counts and the trace (a Start here example: its story first). */
export const resultTree = (input: ResultInputTree): UiElement => {
  const copy = resultCopy(input.state);
  const story = input.story ?? null;
  const before = input.state.kind === "loading" || input.state.kind === "notChecked";
  return el(
    "section",
    {
      class: "pg-pane pg-result",
      id: PG_IDS.result,
      "aria-labelledby": PG_IDS.resultHeading,
      "data-result": input.state.kind,
      ...(story === null ? {} : { "data-story": "" }),
    },
    [
      // Focus lands here after a check on a phone, and after Try the fix / Back to the bug.
      el("h2", { class: "ui-label pg-pane-h", id: PG_IDS.resultHeading, tabindex: -1 }, ["Result"]),
      ...(story !== null
        ? storyResult(input, story, copy)
        : [
            el("div", { class: "pg-verdict", ...(before ? { "data-requires-js": "" } : {}) }, [
              before ? beforeCheckTag(input.state) : tag(copy.tag, copy.tone),
              before ? beforeCheckText(input.state) : el("p", { class: "pg-verdict-text" }, copy.text),
              input.stale ? el("p", { class: "pg-stale" }, [STALE_NOTE]) : null,
              input.gotoLine === null
                ? null
                : el(
                    "button",
                    { class: "ui-btn ui-btn--line pg-goto", type: "button", on: { click: [PG_ACTIONS.gotoError, ""] } },
                    // (not in COPY.md)
                    [`Go to ${input.gotoLine.file === "cfg" ? "config " : ""}line ${formatCount(input.gotoLine.line)}`],
                  ),
            ]),
            before ? el("p", { class: "pg-nojs" }, [NO_SCRIPT_LINE]) : null,
            input.counts === null ? null : countsTree(input.counts),
            input.trace === null ? null : traceTree(input.trace),
          ]),
    ],
  );
};

// ---------------------------------------------------------------------------------------------
// State graph pane
// ---------------------------------------------------------------------------------------------

export interface GraphInput {
  readonly state: ResultState;
  /** Distinct states in the drawn result, when there is a graph. */
  readonly distinct: number | null;
  /** True when the visualizer has something to draw (a finished check with a graph). */
  readonly drawn: boolean;
  /** The result has a path from the start to the broken rule. */
  readonly hasPath: boolean;
  /** Minimum width of the drawing, so a long path scrolls instead of being cut off. */
  readonly minWidth: number;
}

/** "States", as the result pane counts them and the docs define them: one word for one thing on this page. */
const statesFound = (n: number): string => `${formatCount(n)} ${n === 1 ? "state" : "states"}`;

/** (copy edit) The graph pane before a check. */
export const GRAPH_BEFORE = "Every state the checker finds is drawn here.";

/** The text summary above the drawing (the brief's words for a broken rule; the rest not in COPY.md). */
export const graphSummary = (input: Pick<GraphInput, "state" | "distinct" | "drawn" | "hasPath">): string => {
  if (input.drawn && input.distinct !== null) {
    if (input.hasPath) return `${statesFound(input.distinct)} found. The highlighted path is the shortest one that breaks the rule.`;
    if (input.state.kind === "passed" || input.state.kind === "proved") return `${statesFound(input.distinct)} found. None of them breaks a rule.`;
    return `${statesFound(input.distinct)} found.`;
  }
  switch (input.state.kind) {
    case "notChecked":
    case "loading":
    case "checking":
      return GRAPH_BEFORE;
    default:
      return "Nothing to draw: the spec was not checked.";
  }
};

export const graphTree = (input: GraphInput): UiElement =>
  el("section", { class: "pg-pane pg-graph", "aria-labelledby": PG_IDS.graphHeading, ...(input.hasPath ? { "data-has-path": "" } : {}) }, [
    el("h2", { class: "ui-label pg-pane-h", id: PG_IDS.graphHeading }, ["State graph"]),
    el("p", { class: "pg-graph-summary", id: PG_IDS.graphSummary }, [graphSummary(input)]),
    input.drawn && input.hasPath
      ? el("ul", { class: "pg-legend" }, [
          el("li", {}, [el("span", { class: "pg-swatch pg-swatch--path", "aria-hidden": "true" }), "red: the path that breaks the rule"]),
          el("li", {}, [el("span", { class: "pg-swatch pg-swatch--other", "aria-hidden": "true" }), "grey: states the checker also visited"]),
        ])
      : null,
    // The frame holds the ink border; the region inside scrolls (and fades at an edge with more beyond).
    el("div", { class: "pg-graph-frame", ...(input.drawn ? {} : { hidden: true }) }, [
      el(
        "div",
        {
          class: "pg-graph-scroll",
          role: "region",
          "aria-label": "State graph drawing",
          "aria-describedby": PG_IDS.graphSummary,
          tabindex: 0,
          "data-scroll-region": "",
        },
        [el("div", { class: "pg-graph-host", "data-mount": PG_MOUNTS.graph, key: "pg-graph-host", vars: { "--pg-graph-min": `${Math.round(input.minWidth)}px` } })],
      ),
    ]),
  ]);

// ---------------------------------------------------------------------------------------------
// The page as the Worker serves it: the app's first frame
// ---------------------------------------------------------------------------------------------

export interface StaticExample {
  readonly title: string;
  readonly description: string;
  /** The MODULE name: the files are `<module>.tla` and `<module>.cfg`. */
  readonly module: string;
  readonly tla: string;
  readonly cfg: string;
}

const isStartExample = (example: StartExample | StaticExample): example is StartExample => "buggy" in example;

/** A Start here example as the first frame shows it: the version with the bug. */
export const staticExampleOf = (example: StartExample): StaticExample => ({
  title: example.title,
  description: example.description,
  module: example.buggy.module,
  tla: example.buggy.tla,
  cfg: example.buggy.cfg,
});

/** The pieces every frame of the page has, in order: the toolbar, the options, the notes, the panes. */
export interface PageParts {
  readonly toolbar: UiElement;
  readonly options: UiElement;
  /** Lines under the toolbar (an unknown example, a share that did not load) and their button. */
  readonly notes: ReadonlyArray<Child>;
  readonly editor: UiElement;
  readonly result: UiElement;
  readonly graph: UiElement;
  /** Dialogs, the backdrop and the visualizer's #live: they take no space. */
  readonly overlays: ReadonlyArray<Child>;
}

export const pageTree = (parts: PageParts, resultKind: ResultState["kind"]): UiElement =>
  el("div", { class: "pg", "data-result": resultKind }, [
    parts.toolbar,
    parts.options,
    parts.notes.some((note) => note !== null) ? el("div", { class: "pg-notes" }, parts.notes) : null,
    el("div", { class: "pg-panes" }, [parts.editor, parts.result, parts.graph]),
    ...parts.overlays,
  ]);

/** Notes under the toolbar: one line each. */
export const noteLines = (notes: ReadonlyArray<string>): ReadonlyArray<UiElement> => notes.map((note) => el("p", { class: "ui-small pg-note" }, [note]));

/**
 * The `<main>` content of the playground as the Worker serves it, which is also the app's first frame:
 * the toolbar (inert until the app mounts), the spec in the editor's box, the result pane while the
 * checker loads, and the state graph pane. Without JavaScript both files stand one under the other and
 * the result pane says what the checker needs.
 */
export const playgroundTree = (example: StartExample | StaticExample): UiElement => {
  const shown = isStartExample(example) ? staticExampleOf(example) : example;
  const state: ResultState = { kind: "loading" };
  return pageTree(
    {
      toolbar: toolbarTree({ title: shown.title, caption: shown.description, marks: [], waiting: true, checkOff: false, pickerOpen: false, optionsOpen: false, dialogs: false }),
      options: optionsTree({ open: false, flags: { deadlock: true, symbolic: false, symmetry: false }, staleNote: false }),
      notes: [],
      editor: editorTree({ tab: "tla", diagTla: null, diagCfg: null, widgetError: "", marks: null, staticFiles: { tla: shown.tla, cfg: shown.cfg, names: fileNames(shown) } }),
      result: resultTree({ state, stale: false, counts: null, trace: null, gotoLine: null }),
      graph: graphTree({ state, distinct: null, drawn: false, hasPath: false, minWidth: 0 }),
      overlays: [],
    },
    state.kind,
  );
};
