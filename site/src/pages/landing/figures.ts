/**
 * The home page's seam to the figures API (DOM-free, Worker-safe):
 *
 *   src/figures/static.ts   isFigureReady(id)                                  (tree side)
 *   src/figures/host.ts     figureHostTree(id, { fig }), mountFigureHost(host)  (tree side, client Mount)
 *
 * A figure that is ready renders as its host (the static card posed at the last step, upgraded in
 * the browser by mountFigureHost). One that is not renders its fallback: the plate placeholder with
 * the real title and caption, and the step sentences as an ordered list (tree.ts). Tests pass
 * FIGURE_FALLBACK or a fake API to landingTree to cover both.
 */
import { figureHostTree } from "../../figures/host.ts";
import { isFigureReady } from "../../figures/static.ts";
import { el, type UiElement } from "../../ui/tree.ts";
import type { HomeFigureId } from "./copy.ts";

/** The part of the figures API the tree uses. */
export interface FigureStaticApi {
  readonly isFigureReady: (id: HomeFigureId) => boolean;
  /** A keyed `div[data-mount="figure:<id>"]` holding the static card posed at the last step. */
  readonly figureHostTree: (id: HomeFigureId, options: { readonly fig: string }) => UiElement;
}

/** The real figures API. */
export const FIGURES_API: FigureStaticApi = {
  isFigureReady,
  figureHostTree: (id, { fig }) => figureHostTree(id, { fig }),
};

/** No figure is ready: every figure cell renders its fallback. */
export const FIGURE_FALLBACK: FigureStaticApi = {
  isFigureReady: () => false,
  figureHostTree: (id) => {
    throw new Error(`[home] figureHostTree("${id}") called on the fallback API (isFigureReady said false)`);
  },
};

/**
 * The art's viewBox per figure, so a placeholder reserves the drawing's shape
 * (src/figures/<id>/<id>.art.ts; read here rather than importing ~200 KB of art for four numbers).
 */
export const FIGURE_VIEWBOX: Readonly<Record<HomeFigureId, string>> = {
  oversell: "0 0 600 540",
  lease: "0 0 600 520",
  checker: "0 0 600 600",
  oracle: "0 0 600 380",
};

/** `figure:<id>` -> id, for the Foldkit mount handler. */
export const figureIdOfMount = (name: string): HomeFigureId | null => {
  const match = /^figure:(oversell|lease|checker|oracle)$/.exec(name);
  return match === null ? null : (match[1] as HomeFigureId);
};

/** Marks an element as a figure slot for the page's CSS (layout only). */
export const figureSlotClass = "home-figure";

/** Re-exported for tree.ts: a tiny wrapper so a slot always has the same outer element. */
export const slot = (id: HomeFigureId, child: UiElement): UiElement =>
  el("div", { class: figureSlotClass, "data-figure-slot": id }, [child]);
