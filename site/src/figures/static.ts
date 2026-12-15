/**
 * Every ready figure's drawing and model, statically: the Worker's entry (no-JS HTML), the previews and
 * the tests. Importing it provides them all to host.ts, so `figureHostTree(id, { target: "edge" })`
 * renders the full card. Never import it from browser code: it ships every drawing (host.ts loads them
 * near the viewport instead, and pages provide the one they show at first paint).
 *
 *   staticFigureCardHtml("oversell", { fig: "Fig 1" })     // the whole card, posed at the LAST step
 *
 * "Ready" = registered in registry.ts and `<id>/<id>.art.ts` + `<id>/model.ts` exist. `bun run figures`
 * writes static.gen.ts and manifest.gen.ts from what is on disk (`figures:check` fails when they drift),
 * so a figure that is still being drawn is simply absent and `isFigureReady(id)` is false.
 */
import { FIGURE_IDS, isFigureId, isFigureReady, provideFigure, type FigureId } from "./host.ts";
import { posedCardHtml } from "./runtime/card.ts";
import type { FigureVariant } from "./runtime/types.ts";
import { READY } from "./static.gen.ts";

export { FIGURE_IDS, isFigureId, isFigureReady, type FigureId };

export interface StaticFigureOptions {
  /** Which variant to show (default "default"). Throws for "fixed" on a figure without one. */
  readonly variant?: FigureVariant;
  /** The page's label for this figure (`Fig 1`). Without it the card shows no figure label at all. */
  readonly fig?: string;
}

for (const [id, parts] of Object.entries(READY)) {
  if (!isFigureId(id)) throw new Error(`[figure] static.gen.ts lists "${id}", which is not a FigureId: add it to FIGURE_IDS in src/figures/host.ts`);
  provideFigure(id, parts);
}

/** The full card, posed at the last step of the variant: no script needed, and mountable later (host.ts). Throws if not ready. */
export function staticFigureCardHtml(id: FigureId, opts: StaticFigureOptions = {}): string {
  if (!isFigureId(id)) throw new Error(`[figure] unknown figure id ${JSON.stringify(id)}`);
  const figure = READY[id];
  if (!figure) throw new Error(`[figure] "${id}" is not ready: its art or model is not in the tree yet (check isFigureReady("${id}") first)`);
  return posedCardHtml(id, figure, opts);
}
