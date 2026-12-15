/**
 * A figure's whole card posed at the LAST step of a variant, from its art, CardMeta and models. Pure
 * and DOM-free: static.ts (the Worker's no-JS HTML, the first paint) and the preview pages use it, so
 * every card on the site opens on the outcome, the same way.
 */
import { figureCardHtml } from "./chrome.ts";
import { posedSvg } from "./stepper.ts";
import type { CardMeta, FigureArt, FigureModels, FigureVariant } from "./types.ts";

export interface FigureParts {
  readonly art: FigureArt;
  readonly card: CardMeta;
  readonly models: FigureModels;
}

export interface PosedCardOptions {
  readonly variant?: FigureVariant;
  /** The page's figure label (`Fig 1`). Without it the card shows no label (the page numbers figures). */
  readonly fig?: string;
  /** See FigureCardOptions.interactive. Default false: inert until mounted. */
  readonly interactive?: boolean;
}

export function posedCardHtml(id: string, figure: FigureParts, options: PosedCardOptions = {}): string {
  const variant = options.variant ?? "default";
  const model = variant === "fixed" ? figure.models.fixed : figure.models.default;
  if (!model) throw new Error(`[figure] ${id}: variant "fixed" asked for, but MODELS has no fixed model`);
  const { fig: _own, variants, ...card } = figure.card;
  if (figure.models.fixed && variants && !variants.fixed) throw new Error(`[figure] ${id}: MODELS.fixed exists but CARD.variants has no fixed entry (its label, caption and legend)`);
  if (!figure.models.fixed && variants?.fixed) throw new Error(`[figure] ${id}: CARD.variants.fixed exists but MODELS has no fixed model`);
  const step = model.count - 1;
  const info = model.infoAt(step);
  return figureCardHtml({
    ...card,
    ...(options.fig ? { fig: options.fig } : {}),
    id,
    svg: posedSvg(figure.art, model, step),
    readout: info.readout,
    step,
    count: model.count,
    spoken: info.spoken,
    ...(info.position !== undefined ? { position: info.position } : {}),
    violated: info.violated,
    interactive: options.interactive ?? false,
    active: variant,
    // Older figures: a fixed model without CARD.variants gets the switch with the fallback labels.
    ...(variants ? { variants } : figure.models.fixed ? { variants: { active: variant } } : {}),
  });
}
