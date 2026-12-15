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
  /** Short card readout, real numbers: `NoOversell · stock 1 · sold 2`. */
  readonly readout: string;
  /** One plain-English sentence for screen readers, announced once per step change. */
  readonly spoken: string;
  /** True only on the state where a checked rule is violated. Drives the red. */
  readonly violated: boolean;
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

/** Card words, kept next to the model (DOM-free, kit-free) so the Foldkit view, the Worker and previews share them. */
export interface CardMeta {
  /** `Fig 3`. */
  readonly fig: string;
  readonly title: string;
  /** Interaction hint, e.g. `← → step · space plays`. */
  readonly hint: string;
  /** One or two true sentences under the card. */
  readonly caption: string;
  /** Legend keys: what to watch. */
  readonly keys: ReadonlyArray<string>;
  /** aria-label of the stage (what it is and the keys). */
  readonly label: string;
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

/** What every `<name>/model.ts` exports as `MODELS`. `fixed` turns on the "As written / With the fix" switch. */
export interface FigureModels {
  readonly default: StepperModel;
  readonly fixed?: StepperModel;
}
