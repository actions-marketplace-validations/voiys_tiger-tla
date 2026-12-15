/**
 * Every ready figure's drawing and model, statically: the Worker's entry (no-JS HTML), the previews and
 * the tests. Importing it provides them all (parts.ts), so the Worker's filler (fill.ts) serves posed cards.
 * Never import it from browser code: it ships every drawing (attach.ts loads each near the viewport instead,
 * and a page provides the one it shows in the first frame).
 *
 * "Ready" = registered in registry.ts and `<id>/<id>.art.ts` + `<id>/model.ts` exist. `bun run figures`
 * writes static.gen.ts and manifest.gen.ts from what is on disk (`figures:check` fails when they drift),
 * so a figure that is still being drawn is simply absent and `isFigureReady(id)` is false.
 */
import { FIGURE_IDS, isFigureId, isFigureReady, provideFigure, type FigureId } from "./parts.ts";
import { READY } from "./static.gen.ts";

export { FIGURE_IDS, isFigureId, isFigureReady, type FigureId };

for (const [id, parts] of Object.entries(READY)) {
  if (!isFigureId(id)) throw new Error(`[figure] static.gen.ts lists "${id}", which is not a FigureId: add it to FIGURE_IDS in src/figures/parts.ts`);
  provideFigure(id, parts);
}
