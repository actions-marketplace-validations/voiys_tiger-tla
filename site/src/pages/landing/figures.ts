/**
 * The home page's seam to the figures API (DOM-free, Worker-safe):
 *
 *   src/figures/host.ts   isFigureReady(id), figureHostTree(id, { fig, eager, target }), figureStepsTree(id, { target }),
 *                         mountFigureHost(host) (client Mount), provideFigure(id, parts)
 *
 * Fig 1 (oversell) is in the first paint, so its drawing ships in this chunk (provided below). Figs 2 to 4
 * render every word with their drawing's box reserved, and load the drawing when they come near.
 * `target: "edge"` (the Worker) renders every figure's full static card: the Worker imports
 * src/figures/static.ts, which provides every drawing. A figure that is not ready renders its fallback
 * (tree.ts): its title, caption and step sentences as text. Tests pass FIGURE_FALLBACK or a fake API.
 */
import { figureHostTree, figureStepsTree, isFigureReady, provideFigure } from "../../figures/host.ts";
import { CARD as OVERSELL_CARD, MODELS as OVERSELL_MODELS } from "../../figures/oversell/model.ts";
import { ART as OVERSELL_ART } from "../../figures/oversell/oversell.art.ts";
import { el, type UiElement } from "../../ui/tree.ts";
import type { HomeFigureId } from "./copy.ts";

/** Where the page is rendered: the Worker's no-JS HTML, or the browser. */
export type LandingTarget = "edge" | "client";

/** Figures whose drawing is in the page's own chunk (above the fold on every width). */
export const EAGER: ReadonlySet<HomeFigureId> = new Set<HomeFigureId>(["oversell"]);
provideFigure("oversell", { art: OVERSELL_ART, card: OVERSELL_CARD, models: OVERSELL_MODELS });

/** The part of the figures API the tree uses. */
export interface FigureStaticApi {
  readonly isFigureReady: (id: HomeFigureId) => boolean;
  /** A keyed `div[data-mount="figure:<id>"]` holding the card posed at the last step. */
  readonly figureHostTree: (id: HomeFigureId, options: { readonly fig: string; readonly eager: boolean; readonly target: LandingTarget }) => UiElement;
  /** The figure's step list (position and sentence per step), kept in step by mountFigureHost. */
  readonly figureStepsTree: (id: HomeFigureId, options: { readonly target: LandingTarget }) => UiElement;
}

/** The real figures API. */
export const FIGURES_API: FigureStaticApi = {
  isFigureReady,
  figureHostTree: (id, { fig, eager, target }) => figureHostTree(id, { fig, eager, target }),
  figureStepsTree: (id, { target }) => figureStepsTree(id, { target }),
};

/** No figure is ready: every figure cell renders its fallback. */
export const FIGURE_FALLBACK: FigureStaticApi = {
  isFigureReady: () => false,
  figureHostTree: (id) => {
    throw new Error(`[home] figureHostTree("${id}") called on the fallback API (isFigureReady said false)`);
  },
  figureStepsTree: (id) => {
    throw new Error(`[home] figureStepsTree("${id}") called on the fallback API (isFigureReady said false)`);
  },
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
