/**
 * The home page's four figures, as the shared figure host takes them (src/components/ui/FigureHost.ts):
 *
 *   FigureHost(h, homeFigureArgs("lease"))   // { id: "lease", fig: "Fig 2", load: "near", caption: ... }
 *
 * - Fig 1 (oversell) is in the first paint at every width: `load: "eager"`. The Worker's filler poses it from
 *   src/figures/static.ts; after a client navigation the mount poses it from the drawing provided below,
 *   which is why that drawing ships in this page's chunk.
 * - Figs 2 to 4: `load: "near"`: the first frame has every word and reserves the drawing's box, and the
 *   drawing loads when the figure comes within 600 px. Their captions are home's own, shorter ones.
 */
import type { FigureHostArgs } from "../../figures/hostArgs.ts";
import { provideFigure } from "../../figures/parts.ts";
import { CARD as OVERSELL_CARD, MODELS as OVERSELL_MODELS } from "../../figures/oversell/model.ts";
import { ART as OVERSELL_ART } from "../../figures/oversell/oversell.art.ts";
import { FIGURES, type HomeFigureId } from "./copy.ts";

provideFigure("oversell", { art: OVERSELL_ART, card: OVERSELL_CARD, models: OVERSELL_MODELS });

/** What the figure host is told for a figure cell on this page. */
export const homeFigureArgs = (id: HomeFigureId): FigureHostArgs => {
  const caption = FIGURES[id].pageCaption;
  return { id, fig: FIGURES[id].fig, load: id === "oversell" ? "eager" : "near", ...(caption === undefined ? {} : { caption }) };
};
