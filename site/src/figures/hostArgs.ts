/**
 * What a `tiger-figure` host is told (MIGRATION.md section 5): one Schema for the view, the mount and the
 * Worker's filler, so the served first frame and the client's own first frame are built from the same
 * args. DOM-free and Effect-UI-free: the Worker's filler reads the host's `data-*` back with
 * `figureArgsOfAttrs`; the view writes them with `figureHostAttrs`.
 *
 *   { id: "oversell", fig: "Fig 1", load: "eager" }                          home, Fig 1: posed in the first frame
 *   { id: "lease", fig: "Fig 2", load: "near", caption: "ttla found these 7 steps." }   drawing loads within 600 px
 *   { id: "oracle", load: "near", step, variant }                            docs: the page's step list drives it
 *   { id: "oversell", load: "none", controls: false, live: trace, step }     playground: a live run, after a check
 *   { id: "ticket", load: "eager", plate: false, stageLabel, step: 0, live } lesson: the drawing alone
 *
 * `live` (a run the page shows) never reaches the server: it is not written as an attribute, and the
 * first frame of a host with `live` is the figure's own run at `step` (a lesson's first state is the same).
 */
import { Schema } from "effect";

import { FIGURE_IDS, isFigureId, manifestOf, type FigureId } from "./parts.ts";
import { FIGURE_TERMS, type FigureTerms } from "./runtime/terms.ts";

export const FigureIdSchema = Schema.Literals(FIGURE_IDS as readonly [FigureId, ...FigureId[]]);

/**
 * `eager`: the drawing is in the first frame (the Worker poses it; after a client navigation the page must
 * have provided it with `provideFigure`, else the mount draws the reserved box and loads it).
 * `near`: the first frame reserves the drawing's box with every word; it loads within 600 px of the viewport.
 * `none`: the server leaves the host empty on purpose (`data-first-frame="view"`): the mount draws the card
 * when the view first shows it, e.g. the playground's figure after a check. It loads at once.
 */
export const FigureLoadSchema = Schema.Literals(["eager", "near", "none"]);
export type FigureLoad = typeof FigureLoadSchema.Type;

export const FigureVariantSchema = Schema.Literals(["default", "fixed"]);

/** runtime/types.ts `Trace` as data: a run the page shows (`traceFromLive`, a lesson's `traceOfRun`). */
export const FigureTraceSchema = Schema.Struct({
  id: Schema.String,
  spec: Schema.String,
  verdict: Schema.Literals(["ok", "invariant", "deadlock", "property", "diverged"]),
  violated: Schema.NullOr(Schema.String),
  violatedAtStep: Schema.NullOr(Schema.Number),
  states: Schema.Array(
    Schema.Struct({
      step: Schema.Number,
      action: Schema.NullOr(Schema.String),
      changed: Schema.Array(Schema.String),
      vars: Schema.Record(Schema.String, Schema.String),
    }),
  ),
  totals: Schema.Struct({ generated: Schema.Number, distinct: Schema.Number, depth: Schema.Number, levelCounts: Schema.Array(Schema.Number) }),
  purpose: Schema.Literals(["counterexample", "witness", "pass"]),
});

export const FigureHostArgs = Schema.Struct({
  id: FigureIdSchema,
  load: FigureLoadSchema,
  /** The page's label (`Fig 1`); none: no label. */
  fig: Schema.optional(Schema.String),
  /** The page's caption, in place of the default variant's (with `controls: false`, the only caption). */
  caption: Schema.optional(Schema.String),
  /** false: no hint, control row, switch, legend or canned caption; the page drives `step`. Default true. */
  controls: Schema.optional(Schema.Boolean),
  /** false: the drawing alone (no plate chrome, caption or live region); needs `stageLabel`. Default true. */
  plate: Schema.optional(Schema.Boolean),
  /** The stage slider's name, in place of CARD.stageLabel. */
  stageLabel: Schema.optional(Schema.String),
  /** The step to show (0-based): the first frame is posed there, and a new value moves the figure. Default: the last. */
  step: Schema.optional(Schema.Number),
  /** The variant to show; a new value switches it. Default: "default". */
  variant: Schema.optional(FigureVariantSchema),
  /** A run to show in place of the figure's own (`controls: false` or `plate: false` only). Client only. */
  live: Schema.optional(FigureTraceSchema),
  /** The word set its words are said in: home "snapshot" (the default), docs and learn "state" (runtime/terms.ts). */
  terms: Schema.optional(Schema.Literals(FIGURE_TERMS as readonly [FigureTerms, ...FigureTerms[]])),
});
export type FigureHostArgs = typeof FigureHostArgs.Type;
export type FigureTrace = typeof FigureTraceSchema.Type;

/** The args a host carries as `data-*`: all but `live`. */
export type ServedFigureArgs = Omit<FigureHostArgs, "live">;

const fail = (message: string): never => {
  throw new Error(`[figure] ${message}`);
};

/**
 * Throws on args no host can draw. The step's range is checked against the figure's own run, unless the host
 * shows a live run (`hasLive`: its length is known when the mount builds it).
 */
export function checkFigureArgs(args: ServedFigureArgs, hasLive: boolean): void {
  if (!isFigureId(args.id)) fail(`unknown figure id ${JSON.stringify(args.id)}`);
  const entry = manifestOf(args.id);
  if (args.plate === false) {
    if (args.stageLabel === undefined || args.stageLabel.trim() === "") fail(`${args.id}: plate: false needs the page's stageLabel`);
    if (args.fig !== undefined || args.caption !== undefined || args.controls !== undefined) fail(`${args.id}: plate: false draws no label, caption or controls`);
  }
  if (hasLive && args.controls !== false && args.plate !== false) fail(`${args.id}: a live run needs controls: false or plate: false (the card's own switch would leave it)`);
  if (args.variant === "fixed" && entry.steps.fixed === undefined) fail(`${args.id}: variant "fixed", but the figure has no fixed variant`);
  if (args.variant === "fixed" && (args.controls === false || args.plate === false)) fail(`${args.id}: a card without controls shows one model: pass it as live`);
  if (args.step !== undefined) {
    const steps = args.variant === "fixed" ? entry.steps.fixed! : entry.steps.default;
    // A live run has its own length: its step is checked when the mount builds it.
    if (!Number.isInteger(args.step) || args.step < 0 || (!hasLive && args.step >= steps.length)) fail(`${args.id}: step ${args.step} is out of range for ${steps.length} steps`);
  }
}

/** The host's attributes for these args (the view writes them; the filler reads them back). */
export function figureHostAttrs(args: ServedFigureArgs): Readonly<Record<string, string | undefined>> {
  return {
    "data-figure": args.id,
    "data-load": args.load,
    "data-fig": args.fig,
    "data-caption": args.caption,
    "data-controls": args.controls === false ? "none" : undefined,
    "data-plate": args.plate === false ? "none" : undefined,
    "data-stage-label": args.stageLabel,
    "data-step": args.step === undefined ? undefined : String(args.step),
    "data-variant": args.variant,
    "data-terms": args.terms,
    // fillHosts leaves such a host empty, and throws if anything fills it.
    "data-first-frame": args.load === "none" ? "view" : undefined,
  };
}

const KNOWN = new Set(["data-figure", "data-load", "data-fig", "data-caption", "data-controls", "data-plate", "data-stage-label", "data-step", "data-variant", "data-terms", "data-first-frame", "class"]);

/** The host's `data-*` back as args (the Worker's filler). Throws on anything it does not know. */
export function figureArgsOfAttrs(attrs: Readonly<Record<string, string>>): ServedFigureArgs {
  for (const name of Object.keys(attrs)) if (!KNOWN.has(name)) fail(`tiger-figure has an attribute "${name}" the host does not know`);
  const id = attrs["data-figure"] ?? fail("tiger-figure has no data-figure");
  if (!isFigureId(id)) fail(`tiger-figure has data-figure="${id}", which is not a figure`);
  const load = attrs["data-load"];
  if (load !== "eager" && load !== "near" && load !== "none") fail(`tiger-figure ${id} has data-load="${load}" (eager, near or none)`);
  const flag = (name: string): false | undefined => {
    const value = attrs[name];
    if (value === undefined) return undefined;
    if (value !== "none") fail(`tiger-figure ${id} has ${name}="${value}" (only "none")`);
    return false;
  };
  const stepText = attrs["data-step"];
  const step = stepText === undefined ? undefined : Number(stepText);
  if (stepText !== undefined && !/^\d+$/.test(stepText)) fail(`tiger-figure ${id} has data-step="${stepText}"`);
  const variant = attrs["data-variant"];
  if (variant !== undefined && variant !== "default" && variant !== "fixed") fail(`tiger-figure ${id} has data-variant="${variant}"`);
  const terms = attrs["data-terms"];
  if (terms !== undefined && !(FIGURE_TERMS as ReadonlyArray<string>).includes(terms)) fail(`tiger-figure ${id} has data-terms="${terms}" (${FIGURE_TERMS.join(" or ")})`);
  if ((load === "none") !== (attrs["data-first-frame"] === "view")) fail(`tiger-figure ${id}: data-first-frame="view" goes with data-load="none" and only with it`);
  const args: ServedFigureArgs = {
    id: id as FigureId,
    load: load as FigureLoad,
    ...(attrs["data-fig"] !== undefined ? { fig: attrs["data-fig"] } : {}),
    ...(attrs["data-caption"] !== undefined ? { caption: attrs["data-caption"] } : {}),
    ...(flag("data-controls") === false ? { controls: false } : {}),
    ...(flag("data-plate") === false ? { plate: false } : {}),
    ...(attrs["data-stage-label"] !== undefined ? { stageLabel: attrs["data-stage-label"] } : {}),
    ...(step !== undefined ? { step } : {}),
    ...(variant !== undefined ? { variant: variant as "default" | "fixed" } : {}),
    ...(terms !== undefined ? { terms: terms as FigureTerms } : {}),
  };
  checkFigureArgs(args, false);
  return args;
}
