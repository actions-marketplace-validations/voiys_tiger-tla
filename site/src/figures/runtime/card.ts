/**
 * A figure's whole card on the LAST step of a variant, two ways, DOM-free:
 *   posedCardHtml     from its parts (art, CardMeta, models): the drawing is in the card
 *   reservedCardHtml  from its manifest entry (manifest.gen.ts): every word, and an empty stage that
 *                     reserves the drawing's exact box; the drawing loads later (host.ts)
 * The two are the same markup but for the stage's SVG, so swapping one for the other moves nothing.
 * `manifestEntryOf` is what scripts/build-figures.ts writes into manifest.gen.ts for each ready figure.
 */
import { figureCardHtml, reserveSvg, type FigureCardOptions, type StepWords } from "./chrome.ts";
import { posedSvg } from "./stepper.ts";
import type { CardMeta, FigureArt, FigureModels, FigureVariant, StepperModel } from "./types.ts";

export interface FigureParts {
  readonly art: FigureArt;
  readonly card: CardMeta;
  readonly models: FigureModels;
}

/** One step's words, as the card and the step list show them. */
export interface ManifestStep extends StepWords {
  readonly readout: string;
  readonly violated: boolean;
}

/** Everything a figure's card and step list need without its drawing or its model (manifest.gen.ts). */
export interface FigureManifestEntry {
  /** The drawing's viewBox: the stage reserves exactly this ratio. */
  readonly viewBox: string;
  readonly card: CardMeta;
  readonly steps: { readonly default: ReadonlyArray<ManifestStep>; readonly fixed?: ReadonlyArray<ManifestStep> };
}

export interface PosedCardOptions {
  readonly variant?: FigureVariant;
  /** The page's figure label (`Fig 1`). Without it the card shows no label (the page numbers figures). */
  readonly fig?: string;
  /** See FigureCardOptions.interactive. Default false: inert until mounted. */
  readonly interactive?: boolean;
}

/** The art's viewBox, read from its root `<svg>`. */
export function viewBoxOf(art: FigureArt): string {
  const viewBox = art.svg.match(/^<svg[^>]* viewBox="([^"]+)"/)?.[1];
  if (!viewBox) throw new Error("viewBoxOf: the art's <svg> has no viewBox");
  return viewBox;
}

const stepsOf = (model: StepperModel): ManifestStep[] =>
  Array.from({ length: model.count }, (_, step) => {
    const info = model.infoAt(step);
    return { ...(info.position !== undefined ? { position: info.position } : {}), spoken: info.spoken, readout: info.readout, violated: info.violated };
  });

export function manifestEntryOf(parts: FigureParts): FigureManifestEntry {
  return {
    viewBox: viewBoxOf(parts.art),
    card: parts.card,
    steps: { default: stepsOf(parts.models.default), ...(parts.models.fixed ? { fixed: stepsOf(parts.models.fixed) } : {}) },
  };
}

/** The card options both renderings share: words, the last step of the variant, the switch. */
function cardOptions(id: string, card: CardMeta, hasFixed: boolean, steps: ReadonlyArray<ManifestStep> | undefined, svg: string, options: PosedCardOptions): FigureCardOptions {
  const variant = options.variant ?? "default";
  if (!steps) throw new Error(`[figure] ${id}: variant "fixed" asked for, but the figure has no fixed model`);
  const { fig: _own, variants, ...words } = card;
  if (hasFixed && variants && !variants.fixed) throw new Error(`[figure] ${id}: MODELS.fixed exists but CARD.variants has no fixed entry (its label, caption and legend)`);
  if (!hasFixed && variants?.fixed) throw new Error(`[figure] ${id}: CARD.variants.fixed exists but MODELS has no fixed model`);
  const step = steps.length - 1;
  const info = steps[step]!;
  return {
    ...words,
    ...(options.fig ? { fig: options.fig } : {}),
    id,
    svg,
    readout: info.readout,
    step,
    count: steps.length,
    spoken: info.spoken,
    ...(info.position !== undefined ? { position: info.position } : {}),
    violated: info.violated,
    interactive: options.interactive ?? false,
    active: variant,
    // Older figures: a fixed model without CARD.variants gets the switch with the fallback labels.
    ...(variants ? { variants } : hasFixed ? { variants: { active: variant } } : {}),
  };
}

export function posedCardHtml(id: string, figure: FigureParts, options: PosedCardOptions = {}): string {
  const model = options.variant === "fixed" ? figure.models.fixed : figure.models.default;
  const steps = model ? stepsOf(model) : undefined;
  const svg = model ? posedSvg(figure.art, model, model.count - 1) : "";
  return figureCardHtml(cardOptions(id, figure.card, Boolean(figure.models.fixed), steps, svg, options));
}

export function reservedCardHtml(id: string, entry: FigureManifestEntry, options: PosedCardOptions = {}): string {
  const steps = options.variant === "fixed" ? entry.steps.fixed : entry.steps.default;
  return figureCardHtml(cardOptions(id, entry.card, Boolean(entry.steps.fixed), steps, reserveSvg(entry.viewBox), options));
}
