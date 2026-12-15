/**
 * DEAD WITH THE FOLDKIT PAGES: the tree-kit figure host. What is left is what the last two readers use:
 *   figureHostTree   src/pages/playground/tree.ts (reached by the Worker through server/seo.ts) and the
 *                    old trees src/pages/docs/tree.ts and src/pages/landing/legacyFigures.ts (imported by nothing)
 *   figureStepsTree  src/pages/docs/tree.ts (imported by nothing)
 * Delete this file (with chrome.ts figureStepsHtml and their tests in figures.test.ts) when those go. Pages use
 * src/components/ui/FigureHost.ts; the parts registry is parts.ts.
 */
import { el, trusted, type UiElement } from "../ui/tree.ts";
import { MANIFEST } from "./manifest.gen.ts";
import { FIGURE_IDS, isFigureId, isFigureReady, provideFigure, providedParts, type FigureId } from "./parts.ts";
import { posedCardHtml, reservedCardHtml, type FigureParts } from "./runtime/card.ts";
import { figureStepsHtml, stepsSummary } from "./runtime/chrome.ts";
import type { FigureVariant } from "./runtime/types.ts";

// The parts registry lives in parts.ts (the Effect UI host uses it too); re-exported for the old pages.
export { FIGURE_IDS, isFigureId, isFigureReady, provideFigure, type FigureId };
const provided = { get: providedParts };

export interface FigureHostOptions {
  /** The page's label for this figure (`Fig 1`). Without it the card shows no figure label at all. */
  readonly fig?: string;
  readonly variant?: FigureVariant;
  /** Browser only: the drawing is in the first paint (needs provideFigure). Default false: loaded near the viewport. */
  readonly eager?: boolean;
  /** "edge": the Worker's no-JS HTML, always the full static card (needs static.ts). Default "client". */
  readonly target?: "edge" | "client";
  /** false: no control row, no variant switch, no hint (the playground). Default true. */
  readonly controls?: boolean;
  /** false: no step line under the stage (the page says each step itself, e.g. a lesson). Default true. */
  readonly says?: boolean;
  /** The page's caption for this render, in place of the default variant's (the served and mounted card agree). */
  readonly caption?: string;
}

const partsFor = (id: FigureId, why: string): FigureParts => {
  const parts = provided.get(id);
  if (!parts) throw new Error(`[figure] ${id}: ${why}`);
  return parts;
};

/** A keyed `div.fig-host[data-mount="figure:<id>"]` holding the card as trusted markup. Throws if not ready. */
export function figureHostTree(id: FigureId, opts: FigureHostOptions = {}): UiElement {
  if (!isFigureReady(id)) throw new Error(`[figure] "${id}" is not ready: its art or model is not in the tree yet (check isFigureReady("${id}") first)`);
  const target = opts.target ?? "client";
  const card = { ...(opts.variant ? { variant: opts.variant } : {}), ...(opts.fig ? { fig: opts.fig } : {}), ...(opts.controls === false ? { controls: false } : {}), ...(opts.says === false ? { says: false } : {}), ...(opts.caption !== undefined ? { caption: opts.caption } : {}) };
  let html: string;
  if (target === "edge") html = posedCardHtml(id, partsFor(id, "the edge card needs the drawing: import src/figures/static.ts first (the Worker does)"), card);
  else if (opts.eager) html = posedCardHtml(id, partsFor(id, `eager needs the drawing in the page's chunk: provideFigure("${id}", { art, card, models }) from the page's own static imports`), card);
  else html = reservedCardHtml(id, MANIFEST[id]!, card);
  return el("div", { class: "fig-host", "data-mount": `figure:${id}`, key: `figure:${id}`, inner: trusted(html) });
}

export interface FigureStepsOptions {
  readonly variant?: FigureVariant;
  /** "edge": plain items (nothing to press without script). Default "client": each item is a button. */
  readonly target?: "edge" | "client";
  /** The summary shown where the list starts collapsed (phones). Default "All {n} steps", per variant. */
  readonly summary?: string;
}

/**
 * Every step of the figure as its position and sentence, in order: real text, complete without script.
 */
export function figureStepsTree(id: FigureId, opts: FigureStepsOptions = {}): UiElement {
  if (!isFigureReady(id)) throw new Error(`[figure] figureStepsTree("${id}"): not ready`);
  const entry = MANIFEST[id]!;
  const active = opts.variant ?? "default";
  const steps = active === "fixed" ? entry.steps.fixed : entry.steps.default;
  if (!steps) throw new Error(`[figure] figureStepsTree("${id}"): no fixed variant`);
  const unit = entry.card.stepUnit ?? "steps";
  const summary = opts.summary ?? { default: stepsSummary(entry.steps.default, unit), ...(entry.steps.fixed ? { fixed: stepsSummary(entry.steps.fixed, unit) } : {}) };
  const html = figureStepsHtml({ id, steps: entry.steps, active, summary, interactive: (opts.target ?? "client") === "client" });
  return el("div", { class: "fig-steps-host", key: `figure-steps:${id}`, inner: trusted(html) });
}
