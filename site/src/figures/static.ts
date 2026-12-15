/**
 * Figure cards for the first paint and the Worker's no-JS HTML. DOM-free; imports the art and the
 * model of every READY figure statically (through the generated static.gen.ts), so import it only
 * where a card must be in the first HTML: the Worker, and pages that show a figure above the fold.
 *
 *   staticFigureCardHtml("oversell", { fig: "Fig 1" })     // the whole card, posed at the LAST step
 *   isFigureReady("lease")                                  // false while lease's art or model is missing
 *
 * "Ready" = registered in registry.ts and `<id>/<id>.art.ts` + `<id>/model.ts` exist. `bun run figures`
 * writes static.gen.ts from what is on disk (and `figures:check` fails when it drifts), so a figure
 * that is still being drawn is simply absent: the build never breaks on it, and pages ask
 * `isFigureReady(id)` and show the step sentences or `platePlaceholder` until it is.
 */
import { posedCardHtml } from "./runtime/card.ts";
import type { FigureVariant } from "./runtime/types.ts";
import { READY } from "./static.gen.ts";

export type FigureId = "lease" | "checker" | "oracle" | "oversell";
export const FIGURE_IDS: ReadonlyArray<FigureId> = ["lease", "checker", "oracle", "oversell"];

export interface StaticFigureOptions {
  /** Which variant to show (default "default"). Throws for "fixed" on a figure without one. */
  readonly variant?: FigureVariant;
  /** The page's label for this figure (`Fig 1`). Without it the card shows no figure label at all. */
  readonly fig?: string;
}

export const isFigureId = (value: string): value is FigureId => (FIGURE_IDS as ReadonlyArray<string>).includes(value);

for (const id of Object.keys(READY)) if (!isFigureId(id)) throw new Error(`[figure] static.gen.ts lists "${id}", which is not a FigureId: add it to FIGURE_IDS in src/figures/static.ts`);

/** False while a figure's art or model is not in the tree yet. */
export function isFigureReady(id: FigureId): boolean {
  if (!isFigureId(id)) throw new Error(`[figure] unknown figure id ${JSON.stringify(id)}`);
  return READY[id] !== undefined;
}

/** The full card, posed at the last step of the variant: no script needed, and mountable later (host.ts). Throws if not ready. */
export function staticFigureCardHtml(id: FigureId, opts: StaticFigureOptions = {}): string {
  if (!isFigureId(id)) throw new Error(`[figure] unknown figure id ${JSON.stringify(id)}`);
  const figure = READY[id];
  if (!figure) throw new Error(`[figure] "${id}" is not ready: its art or model is not in the tree yet (check isFigureReady("${id}") first)`);
  return posedCardHtml(id, figure, opts);
}
