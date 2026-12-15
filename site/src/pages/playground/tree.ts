/**
 * The playground's markup as DOM-free trees (src/ui/tree.ts): the heading
 * block, the result pane (verdict, counts, trace), the state graph pane and
 * the whole static page the Worker serves before (or without) JavaScript.
 * The client renders the same trees through `toFoldkit`; actions are named in
 * `PG_ACTIONS` and mapped to Messages by index.ts.
 *
 * DOM-free and CSS-free: the Worker imports `playgroundTree` from here.
 */
import { cell, codeBlock, srOnly, tag } from "../../ui/components.ts";
import { SITE_TITLES } from "../../contracts.ts";
import { cx, el, trusted, type UiElement } from "../../ui/tree.ts";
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
  title: "pg-title",
  result: "pg-result",
  resultHeading: "pg-result-h",
  traceHeading: "pg-trace-h",
  stepperHint: "pg-stepper-hint",
  graphHeading: "pg-graph-h",
  graphSummary: "pg-graph-summary",
} as const;

/** Mount names for the imperative hosts (CodeMirror workspace, visualizer graph). */
export const PG_MOUNTS = { editor: "pg:editor", graph: "pg:graph" } as const;

// ---------------------------------------------------------------------------------------------
// Heading block
// ---------------------------------------------------------------------------------------------

export interface HeadInput {
  /** The example's title, a share's title, or null while nothing is loaded yet. */
  readonly title: string | null;
  readonly description: string | null;
  /** Start here examples offer the fixed version (and the way back). */
  readonly variant: "buggy" | "fixed" | null;
  readonly edited: boolean;
  readonly notes: ReadonlyArray<string>;
  /**
   * What is still on its way when the page first paints: a synced preset's sentence (from /presets.js)
   * or a share's. Its box is held from the first frame (and kept), so its arrival moves nothing below.
   */
  readonly reserve?: "preset" | "share";
  /** The editor is not ready yet: the variant button is inert and says why (a press is kept, not lost). */
  readonly waiting?: boolean;
}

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

/** id of the visually hidden line that says why the controls are inert while the editor loads. */
export const WAIT_REASON_ID = "pg-wait-reason";
/** (not in COPY.md) */
export const WAIT_REASON = "The editor is still loading. A press now takes effect when it is ready.";

/** (not in COPY.md) Shown under a Start here example once its fixed version is loaded. */
export const FIXED_DESCRIPTION = "This is the fixed version. Press Check to run the same rule again.";
export const VARIANT_LABELS = {
  buggy: "Load the fixed version",
  // (not in COPY.md)
  fixed: "Load the version with the bug",
} as const;

/** `h1` "Playground" (small, always there), then the example's title and one sentence. */
export const headTree = (input: HeadInput): UiElement =>
  el("div", { class: "pg-head" }, [
    el("h1", { class: "ui-label pg-h1" }, ["Playground"]),
    input.title === null
      ? null
      : el("h2", { class: "ui-h3 pg-title", id: PG_IDS.title }, [
          input.title,
          // (not in COPY.md)
          input.edited ? el("span", { class: "pg-edited" }, [" · edited"]) : null,
        ]),
    input.description === null && input.reserve === undefined
      ? null
      : el("p", { class: cx("pg-desc", input.reserve !== undefined && `pg-desc--reserve-${input.reserve}`) }, [input.description ?? ""]),
    input.variant === null
      ? null
      : el(
          "button",
          {
            class: "ui-btn ui-btn--line pg-variant",
            type: "button",
            "data-variant": input.variant,
            ...(input.waiting === true ? { "aria-disabled": "true", "aria-describedby": WAIT_REASON_ID } : {}),
            on: { click: [PG_ACTIONS.variant, input.variant === "buggy" ? "fixed" : "buggy"] },
          },
          [VARIANT_LABELS[input.variant]],
        ),
    ...input.notes.map((note) => el("p", { class: "ui-small pg-note" }, [note])),
    input.waiting === true ? srOnly([WAIT_REASON], "p", { id: WAIT_REASON_ID }) : null,
  ]);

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
  /** The example's figure, driven by this trace (`html` is its first-paint card), or why it is hidden. */
  readonly figure?:
    | { readonly status: "shown"; readonly id: string; readonly html: string; readonly edited: boolean }
    | { readonly status: "unparsed"; readonly id: string };
}

/** (not in COPY.md) Said in place of the figure when an edit changed what the drawing reads. */
export const FIGURE_UNPARSED = "Your edit changed the variables this drawing reads, so the drawing is hidden. The trace below still shows every step.";

const figureSlot = (figure: NonNullable<TraceInput["figure"]>): UiElement =>
  figure.status === "unparsed"
    ? el("p", { class: "pg-figure-note" }, [FIGURE_UNPARSED])
    : el("div", {
        class: cx("fig-host", "pg-figure", figure.edited && "pg-figure--edited"),
        "data-mount": `figure:${figure.id}`,
        key: `pg-figure-${figure.id}`,
        inner: trusted(figure.html),
      });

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
      return "Step through to see how.";
    default:
      return null;
  }
};

const STEP_ICONS = {
  first: "M3 3h2v10H3ZM13 3 6.5 8 13 13Z",
  prev: "M11.5 3 5 8l6.5 5Z",
  next: "M4.5 3 11 8l-6.5 5Z",
  last: "M11 3h2v10h-2ZM3 3l6.5 5L3 13Z",
} as const;

const stepIcon = (name: keyof typeof STEP_ICONS): UiElement =>
  el("svg", { class: "pg-step-icon", viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false" }, [
    el("path", { d: STEP_ICONS[name], fill: "currentColor" }),
  ]);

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

/** The trace: one line, the stepper, and every variable at every step. */
export const traceTree = (input: TraceInput): UiElement => {
  const { trace } = input;
  const count = trace.rows.length;
  if (count === 0) throw new Error("playground: a trace needs at least one row");
  const step = Math.max(0, Math.min(count - 1, input.step));
  const atStart = step === 0;
  const atEnd = step === count - 1;
  const lastIndex = count - 1;
  return el("div", { class: "pg-trace", role: "group", "aria-labelledby": PG_IDS.traceHeading }, [
    el("h3", { class: "ui-label pg-trace-h", id: PG_IDS.traceHeading }, ["Trace"]),
    el("p", { class: "pg-trace-lead" }, [input.lead]),
    input.figure === undefined ? null : figureSlot(input.figure),
    el("div", { class: "pg-stepper", role: "group", "aria-label": "Trace steps", "aria-describedby": PG_IDS.stepperHint, "data-pg-stepper": "" }, [
      stepButton("first", "First step", 0, atStart),
      stepButton("prev", "Previous step", step - 1, atStart),
      el(
        "button",
        { class: "ui-btn ui-btn--line pg-play", type: "button", "data-playing": input.playing ? "true" : "false", on: { click: [PG_ACTIONS.play, ""] } },
        [playLabel(input.playing, atEnd)],
      ),
      stepButton("next", "Next step", step + 1, atEnd),
      stepButton("last", "Last step", lastIndex, atEnd),
      el("p", { class: "pg-position" }, [positionText(step, count)]),
    ]),
    // COPY.md, Fig 1 plate: the stepper's key hint.
    srOnly(["Arrow keys step, Home and End jump to the ends."], "p", { id: PG_IDS.stepperHint }),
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
                  ...trace.vars.map((name) =>
                    valueCell(row.values[name], previous !== null && previous.values[name] !== row.values[name]),
                  ),
                ],
              );
            }),
          ),
        ]),
      ],
    ),
    // (not in COPY.md)
    el("p", { class: "ui-small pg-trace-key" }, [el("span", { class: "pg-key-box", "aria-hidden": "true" }), " A boxed value changed in that step."]),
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

export interface ResultInputTree {
  readonly state: ResultState;
  /** The check's answer is older than the editors. */
  readonly stale: boolean;
  readonly counts: Counts | null;
  readonly trace: TraceInput | null;
  /** A parse or config error with a line to jump to. */
  readonly gotoLine: { readonly file: "tla" | "cfg"; readonly line: number } | null;
}

const countItem = (label: string, value: number | string | null): UiElement | null =>
  value === null ? null : el("div", { class: "pg-count" }, [el("dt", { class: "ui-label" }, [label]), el("dd", { class: "ui-num" }, [typeof value === "number" ? formatCount(value) : value])]);

/** The result pane: the tag, the paragraph, the counts and the trace. */
export const resultTree = (input: ResultInputTree): UiElement => {
  const copy = resultCopy(input.state);
  const counts = input.counts;
  return el("section", { class: "pg-pane pg-result", id: PG_IDS.result, "aria-labelledby": PG_IDS.resultHeading, "data-result": input.state.kind }, [
    el("h2", { class: "ui-label pg-pane-h", id: PG_IDS.resultHeading }, ["Result"]),
    el("div", { class: "pg-verdict" }, [
      tag(copy.tag, copy.tone),
      el("p", { class: "pg-verdict-text" }, copy.text),
      // (not in COPY.md)
      input.stale ? el("p", { class: "pg-stale" }, ["You changed the spec after this check. Press Check to check it again."]) : null,
      input.gotoLine === null
        ? null
        : el(
            "button",
            { class: "ui-btn ui-btn--line pg-goto", type: "button", on: { click: [PG_ACTIONS.gotoError, ""] } },
            // (not in COPY.md)
            [`Go to ${input.gotoLine.file === "cfg" ? "config " : ""}line ${formatCount(input.gotoLine.line)}`],
          ),
    ]),
    counts === null
      ? null
      : el("dl", { class: "pg-counts" }, [
          countItem("States checked", counts.distinct),
          countItem("Generated", counts.generated),
          countItem("Levels deep", counts.depth),
          countItem("Time", counts.time),
        ]),
    input.trace === null ? null : traceTree(input.trace),
  ]);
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
      return "Press Check to draw every state the checker finds.";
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
// The static page (Worker, no JavaScript)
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

/** A Start here example as the static page shows it: the version with the bug. */
export const staticExampleOf = (example: StartExample): StaticExample => ({
  title: example.title,
  description: example.description,
  module: example.buggy.module,
  tla: example.buggy.tla,
  cfg: example.buggy.cfg,
});

/**
 * The `<main>` content of the playground for the Worker's no-JS HTML: the heading, the example's
 * description, both files as code blocks and a line saying the checker needs JavaScript.
 */
export const playgroundTree = (example: StartExample | StaticExample): UiElement => {
  const shown = isStartExample(example) ? staticExampleOf(example) : example;
  const names = fileNames(shown);
  return el("div", { class: "pg pg--static" }, [
    cell({ class: "pg-head-cell", pad: "tight" }, [
      headTree({ title: shown.title, description: shown.description, variant: null, edited: false, notes: [] }),
      // (not in COPY.md)
      el("p", { class: "ui-small pg-nojs" }, ["The checker runs in this page and needs JavaScript. Turn it on to edit and check this spec."]),
    ]),
    cell({ class: "pg-static-files" }, [codeBlock({ title: names.tla, code: shown.tla, lang: "tla", numbered: true }), codeBlock({ title: names.cfg, code: shown.cfg, lang: "cfg", numbered: true })]),
  ]);
};
