/**
 * The figure contract. Pure types, imported by build scripts, the browser runtime and (later) the Worker.
 * See src/figures/README.md for the rules around them.
 */

export type Point3 = readonly [number, number, number];
export type Flat = readonly [number, number];

/** What one step looks like. Keys are `data-part` (move, on) and `data-text` (text) ids in the art. */
export interface Pose {
  /** World-unit offset of each moving part from where build.ts drew it. Translation only. */
  readonly move: Readonly<Record<string, Point3>>;
  /** Parts that are "on" (lit, raised, red): written as the `data-on` attribute; CSS does the rest. */
  readonly on: Readonly<Record<string, boolean>>;
  /** Text the machine displays (a digit window): written as `textContent` of `<text data-text=id>`. */
  readonly text: Readonly<Record<string, string>>;
}

export interface StepInfo {
  /** Short card readout (a corner label), real numbers, no step counter: `Checkout(bob) · NoOversell broken`. */
  readonly readout: string;
  /** One plain-English sentence for screen readers (no position prefix: the runtime adds it). */
  readonly spoken: string;
  /** True only on the state where a checked rule is violated. Drives the red. */
  readonly violated: boolean;
  /**
   * The plate's ONE counter, in the figure's own words: "Start", "Step 3 of 7", "After 2 steps",
   * "Line 5 of 7", "Shortest way found". The card shows it as the position text and speaks
   * `position + ": " + spoken`. Absent (older figures): the card counts "Step n of N" from 1, and
   * speaks "Step n of N. " + spoken.
   */
  readonly position?: string;
}

/** What the runtime consumes: a numbered sequence of poses. */
export interface StepperModel {
  /** Steps are 0 .. count - 1. */
  readonly count: number;
  readonly stateAt: (step: number) => Pose;
  readonly infoAt: (step: number) => StepInfo;
  /** Optional in-flight positions between two poses (t in 0..1, already eased). Default: straight lerp. */
  readonly between?: (from: Pose, to: Pose, t: number) => Pose["move"];
}

/** What build.ts produces and `<name>.art.ts` exports as `ART`. */
export interface FigureArt {
  readonly svg: string;
  /** Screen vector (viewBox units) of one world unit along x, y and z: `k.axisVector(P, unit)`. */
  readonly axes: { readonly x: Flat; readonly y: Flat; readonly z: Flat };
}

/** Words of one variant of a figure (COPY.md): the switch label, and the legend and caption shown with it. */
export interface CardVariant {
  /** The variant switch's button label ("Read, then write"). */
  readonly label: string;
  readonly caption: string;
  /** Legend items, `term · what it shows`. */
  readonly keys: ReadonlyArray<string>;
}

/** Card words, kept next to the model (DOM-free, kit-free) so the Foldkit view, the Worker and previews share them. */
export interface CardMeta {
  /**
   * `Fig 3`. The page that shows a figure numbers it (figureHostTree / staticFigureCardHtml take `fig`);
   * a figure module may leave it out. Shown only by the low-level figureCardHtml and previews.
   */
  readonly fig?: string;
  /** Corner label, set uppercase by the CSS. */
  readonly title: string;
  /** Keyboard hint (a corner label; aria-hidden, uppercase), e.g. `ARROW KEYS STEP · SPACE PLAYS`. */
  readonly hint: string;
  /** The hint on touch screens (`(pointer: coarse)`), e.g. `USE THE BUTTONS TO STEP`. Without it the keyboard hint stays. */
  readonly hintTouch?: string;
  /** The default variant's caption: the fallback when `variants` is absent. */
  readonly caption: string;
  /** The default variant's legend: the fallback when `variants` is absent. */
  readonly keys: ReadonlyArray<string>;
  /**
   * aria-label of the drawing (the art's `<svg>` carries the same words from build time). Cards without
   * `stageLabel` (older figures) also use it as the stepper's aria-label.
   */
  readonly label: string;
  /** aria-label of the stepper stage (the slider): what it is and the keys. */
  readonly stageLabel?: string;
  /**
   * Per-variant words. `fixed` turns on the variant switch with these labels; each variant's caption and
   * legend show while it is selected. Absent: one caption and legend (`caption`, `keys`) and, if the
   * figure has a fixed model, the fallback labels "As written" / "With the fix".
   */
  readonly variants?: { readonly default: CardVariant; readonly fixed?: CardVariant };
  /**
   * What one stop of the stepper is, for the step list's summary: "steps" ("All 7 steps", the start not
   * counted) or "lines" ("All 6 lines": a log, every line counted). Default "steps".
   */
  readonly stepUnit?: "steps" | "lines";
}

// ---------------------------------------------------------------------------
// Checker traces
// ---------------------------------------------------------------------------

export interface TraceState {
  /** 0-based; the checker prints it as `State step+1`. */
  readonly step: number;
  /** Action that led into this state; null for the initial state. */
  readonly action: string | null;
  /** Variables whose printed value differs from the previous state (empty at step 0). */
  readonly changed: ReadonlyArray<string>;
  /** `var -> value text` exactly as the checker printed it. Parse with `tla.ts`. */
  readonly vars: Readonly<Record<string, string>>;
}

export type Verdict = "ok" | "invariant" | "deadlock" | "property" | "diverged";

export interface Trace {
  /** `<figure>.<kind>`, e.g. `oversell.buggy`. */
  readonly id: string;
  /** Module name of the spec. */
  readonly spec: string;
  readonly verdict: Verdict;
  readonly violated: string | null;
  readonly violatedAtStep: number | null;
  readonly states: ReadonlyArray<TraceState>;
  readonly totals: { readonly generated: number; readonly distinct: number; readonly depth: number; readonly levelCounts: ReadonlyArray<number> };
  /**
   * Why this trace exists. `counterexample`: a real bug, red allowed at `violatedAtStep`.
   * `witness`: a path to a goal (the cfg checks a "not yet done" invariant), never red.
   * `pass`: the spec passed; `states` is empty.
   */
  readonly purpose: "counterexample" | "witness" | "pass";
}

/** Breadth-first search statistics from the checker's state graph (`FLAG_GRAPH`). */
export interface SearchStats {
  /** Per BFS level (1-based, level 1 = initial states, as `depth`): states first reached there, successors generated into it, and generated − distinct. */
  readonly levels: ReadonlyArray<{ readonly level: number; readonly distinct: number; readonly generated: number; readonly duplicates: number }>;
  /** The violating state's parent chain from an initial state (graph indices), or null without a violation. */
  readonly violatingChain: ReadonlyArray<{ readonly index: number; readonly level: number; readonly action: string | null }> | null;
}

export interface FigureContext {
  readonly state: TraceState;
  readonly trace: Trace;
}

/** A figure as a pure function of checker state, so canned and live traces drive it the same way. */
export interface FigureDef<V> {
  readonly id: string;
  /** Parse the printed vars into the figure's view (use `tla.ts`); throw on an unexpected shape. */
  readonly read: (vars: TraceState["vars"]) => V;
  readonly poseOf: (view: V, ctx: FigureContext) => Pose;
  readonly infoOf: (view: V, ctx: FigureContext) => StepInfo;
  readonly between?: StepperModel["between"];
}

/** What every `<name>/model.ts` exports as `MODELS`. `fixed` turns on the variant switch (labels: `CardMeta.variants`). */
export interface FigureModels {
  readonly default: StepperModel;
  readonly fixed?: StepperModel;
}

export type FigureVariant = "default" | "fixed";
