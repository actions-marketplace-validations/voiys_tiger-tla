/**
 * A `tiger-figure` host's first frame, DOM-free: what the Worker's filler (fill.ts) serves and what the
 * mount (attach.ts) writes itself after a client navigation, from the same args, so the two agree.
 *   posed     the drawing is at hand (`parts`): posed at `step` (default the last)
 *   reserved  it is not: the drawing's exact box, empty, with every word (manifest.gen.ts)
 * Both have the same boxes (figures.test.ts), so the drawing arriving later moves nothing.
 */
import { checkFigureArgs, type ServedFigureArgs } from "./hostArgs.ts";
import { manifestOf } from "./parts.ts";
import { posedCardHtml, reservedCardHtml, type FigureParts, type PosedCardOptions } from "./runtime/card.ts";
import type { StepperModel } from "./runtime/types.ts";

const cardOptionsOf = (args: ServedFigureArgs, step: number | undefined): PosedCardOptions => ({
  ...(args.variant !== undefined ? { variant: args.variant } : {}),
  ...(args.fig !== undefined ? { fig: args.fig } : {}),
  ...(args.caption !== undefined ? { caption: args.caption } : {}),
  ...(args.controls === false ? { controls: false } : {}),
  ...(args.plate === false ? { plate: false } : {}),
  ...(args.stageLabel !== undefined ? { stageLabel: args.stageLabel } : {}),
  ...(step !== undefined ? { step } : {}),
  ...(args.terms !== undefined ? { terms: args.terms } : {}),
});

/**
 * The first frame for `args`. `live` is the page's run built into a model (it replaces the figure's own, and
 * needs `parts`), or "pending" while the figure's chunk that builds it has not loaded: the figure's own run is
 * shown until then, and a `step` past its end shows its last step.
 */
export function figureFrameHtml(args: ServedFigureArgs, parts: FigureParts | null, live: StepperModel | "pending" | null = null): string {
  checkFigureArgs(args, live !== null);
  if (live !== null && live !== "pending") {
    if (parts === null) throw new Error(`[figure] ${args.id}: a live run is posed with the figure's drawing: load it first`);
    const step = args.step === undefined ? undefined : Math.min(args.step, live.count - 1);
    return posedCardHtml(args.id, { ...parts, models: { default: live } }, cardOptionsOf(args, step));
  }
  const entry = manifestOf(args.id, args.terms);
  const own = (args.variant === "fixed" ? entry.steps.fixed : entry.steps.default) ?? entry.steps.default;
  const step = args.step === undefined ? undefined : Math.min(args.step, own.length - 1);
  return parts !== null ? posedCardHtml(args.id, parts, cardOptionsOf(args, step)) : reservedCardHtml(args.id, entry, cardOptionsOf(args, step));
}
