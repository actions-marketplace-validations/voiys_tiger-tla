/**
 * A figure's whole card on the LAST step of a variant, two ways, DOM-free:
 *   posedCardHtml     from its parts (art, CardMeta, models): the drawing is in the card
 *   reservedCardHtml  from its manifest entry (manifest.gen.ts): every word, and an empty stage that
 *                     reserves the drawing's exact box; the drawing loads later (attach.ts)
 * The two are the same markup but for the stage's SVG, so swapping one for the other moves nothing.
 * `manifestEntryOf` is what scripts/build-figures.ts writes into manifest.gen.ts for each ready figure.
 */
import { figureCardHtml, figureStageHtml, positionText, reserveSvg, type FigureCardOptions, type StepWords } from "./chrome.ts";
import { posedSvg } from "./stepper.ts";
import { DEFAULT_TERMS, inTerms, type FigureTerms } from "./terms.ts";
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
  /**
   * See FigureCardOptions.controls. Default true. false also drops the switch, the legend and the canned
   * caption (a page that drives the figure tells its own story): only `caption`, if given, is shown.
   */
  readonly controls?: boolean;
  /** false: no step line under the stage (the page says each step itself). Default true. */
  readonly says?: boolean;
  /**
   * The page's caption for this render: it replaces the default variant's caption (CARD.caption), e.g. a
   * shorter one where the page already says the rest. The other variant keeps its own.
   */
  readonly caption?: string;
  /** 0-based step the card shows. Default: the last (the outcome, as the card opens). */
  readonly step?: number;
  /** false: the drawing alone, no plate (chrome.ts figureStageHtml). Needs `stageLabel`. Default true. */
  readonly plate?: boolean;
  /** The stage slider's name, in place of CARD.stageLabel. Required with `plate: false`. */
  readonly stageLabel?: string;
  /** The word set the card says its words in (runtime/terms.ts). Default "snapshot". */
  readonly terms?: FigureTerms;
}

/** The art's viewBox, read from its root `<svg>`. */
export function viewBoxOf(art: FigureArt): string {
  const viewBox = art.svg.match(/^<svg[^>]* viewBox="([^"]+)"/)?.[1];
  if (!viewBox) throw new Error("viewBoxOf: the art's <svg> has no viewBox");
  return viewBox;
}

const stepsOf = (model: StepperModel, terms: FigureTerms): ManifestStep[] =>
  Array.from({ length: model.count }, (_, step) => {
    const info = model.infoAt(step);
    const say = (text: string): string => inTerms(text, terms);
    return { ...(info.position !== undefined ? { position: say(info.position) } : {}), spoken: say(info.spoken), readout: say(info.readout), violated: info.violated };
  });

/** A figure's card words with every term slot filled (runtime/terms.ts). */
export function cardInTerms(card: CardMeta, terms: FigureTerms): CardMeta {
  const say = (text: string): string => inTerms(text, terms);
  const variant = (words: NonNullable<CardMeta["variants"]>["default"]) => ({ ...words, label: say(words.label), caption: say(words.caption), keys: words.keys.map(say) });
  return {
    ...card,
    title: say(card.title),
    hint: say(card.hint),
    ...(card.hintTouch !== undefined ? { hintTouch: say(card.hintTouch) } : {}),
    caption: say(card.caption),
    keys: card.keys.map(say),
    label: say(card.label),
    ...(card.stageLabel !== undefined ? { stageLabel: say(card.stageLabel) } : {}),
    ...(card.variants !== undefined ? { variants: { default: variant(card.variants.default), ...(card.variants.fixed ? { fixed: variant(card.variants.fixed) } : {}) } } : {}),
  };
}

/** The art's root `<svg aria-label>` set to `label` (the drawing's own label in the card's terms). */
export function relabelSvg(svg: string, label: string): string {
  const head = svg.match(/^<svg[^>]*>/)?.[0];
  if (head === undefined || !/ aria-label="[^"]*"/.test(head)) throw new Error("relabelSvg: the art's <svg> has no aria-label");
  const escaped = label.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  return head.replace(/ aria-label="[^"]*"/, ` aria-label="${escaped}"`) + svg.slice(head.length);
}

/** What manifest.gen.ts holds for a figure, in a word set (the default, and `MANIFEST_IN_TERMS` for the others). */
export function manifestEntryOf(parts: FigureParts, terms: FigureTerms = DEFAULT_TERMS): FigureManifestEntry {
  return {
    viewBox: viewBoxOf(parts.art),
    card: cardInTerms(parts.card, terms),
    steps: { default: stepsOf(parts.models.default, terms), ...(parts.models.fixed ? { fixed: stepsOf(parts.models.fixed, terms) } : {}) },
  };
}

/** The card options both renderings share: words, the last step of the variant, the switch. */
function cardOptions(
  id: string,
  card: CardMeta,
  hasFixed: boolean,
  steps: ReadonlyArray<ManifestStep> | undefined,
  every: FigureManifestEntry["steps"],
  svg: string,
  options: PosedCardOptions,
): FigureCardOptions {
  const variant = options.variant ?? "default";
  if (!steps) throw new Error(`[figure] ${id}: variant "fixed" asked for, but the figure has no fixed model`);
  const controls = options.controls ?? true;
  if (!controls && variant === "fixed") throw new Error(`[figure] ${id}: a card without controls shows one model (pass it as the default, e.g. a live run)`);
  const { fig: _own, variants: ownVariants, ...ownWords } = card;
  // Without controls the card shows the page's model: no switch, no legend, no canned caption.
  const words = !controls ? { ...ownWords, caption: options.caption ?? "", keys: [] } : options.caption === undefined ? ownWords : { ...ownWords, caption: options.caption };
  const variants = !controls ? undefined : options.caption === undefined || !ownVariants ? ownVariants : { ...ownVariants, default: { ...ownVariants.default, caption: options.caption } };
  if (controls && hasFixed && variants && !variants.fixed) throw new Error(`[figure] ${id}: MODELS.fixed exists but CARD.variants has no fixed entry (its label, caption and legend)`);
  if (controls && !hasFixed && variants?.fixed) throw new Error(`[figure] ${id}: CARD.variants.fixed exists but MODELS has no fixed model`);
  const step = options.step ?? steps.length - 1;
  if (!Number.isInteger(step) || step < 0 || step >= steps.length) throw new Error(`[figure] ${id}: step ${step} is out of range for ${steps.length} steps`);
  const info = steps[step]!;
  const all = [...every.default, ...(every.fixed ?? [])];
  const positionsOf = (list: ReadonlyArray<ManifestStep>): string[] => list.map((one, index) => positionText(one, index, list.length));
  return {
    ...(options.says === false ? {} : { sentences: all.map((one) => one.spoken) }),
    sizes: { readouts: all.map((one) => one.readout), positions: [...positionsOf(every.default), ...positionsOf(every.fixed ?? [])] },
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
    controls,
    active: variant,
    // Older figures: a fixed model without CARD.variants gets the switch with the fallback labels.
    ...(variants ? { variants } : controls && hasFixed ? { variants: { active: variant } } : {}),
    ...(options.stageLabel !== undefined ? { stageLabel: options.stageLabel } : {}),
  };
}

/** The drawing alone (`plate: false`), posed or reserved: what figureStageHtml draws for these options. */
function stageOnly(id: string, steps: ReadonlyArray<ManifestStep> | undefined, svg: string, options: PosedCardOptions): string {
  if (options.stageLabel === undefined) throw new Error(`[figure] ${id}: plate: false needs the page's stageLabel`);
  if (options.controls !== undefined || options.caption !== undefined || options.fig !== undefined) throw new Error(`[figure] ${id}: plate: false draws no controls, caption or label`);
  if (!steps) throw new Error(`[figure] ${id}: variant "fixed" asked for, but the figure has no fixed model`);
  const step = options.step ?? steps.length - 1;
  const info = steps[step];
  if (!Number.isInteger(step) || info === undefined) throw new Error(`[figure] ${id}: step ${step} is out of range for ${steps.length} steps`);
  return figureStageHtml({ id, svg, stageLabel: options.stageLabel, violated: info.violated });
}

export function posedCardHtml(id: string, figure: FigureParts, options: PosedCardOptions = {}): string {
  const terms = options.terms ?? DEFAULT_TERMS;
  const card = cardInTerms(figure.card, terms);
  const model = options.variant === "fixed" ? figure.models.fixed : figure.models.default;
  const steps = model ? stepsOf(model, terms) : undefined;
  const at = options.step ?? (model ? model.count - 1 : 0);
  if (model && (!Number.isInteger(at) || at < 0 || at >= model.count)) throw new Error(`[figure] ${id}: step ${at} is out of range for ${model.count} steps`);
  // The art was built with the drawing's label in the default terms: say it in the card's.
  const posed = model ? posedSvg(figure.art, model, at) : "";
  const svg = model && terms !== DEFAULT_TERMS ? relabelSvg(posed, card.label) : posed;
  if (options.plate === false) return stageOnly(id, steps, svg, options);
  const every = { default: stepsOf(figure.models.default, terms), ...(figure.models.fixed ? { fixed: stepsOf(figure.models.fixed, terms) } : {}) };
  return figureCardHtml(cardOptions(id, card, Boolean(figure.models.fixed), steps, every, svg, options));
}

/** The reserved card from a manifest entry already in the card's terms (parts.ts `manifestOf(id, terms)`). */
export function reservedCardHtml(id: string, entry: FigureManifestEntry, options: PosedCardOptions = {}): string {
  const steps = options.variant === "fixed" ? entry.steps.fixed : entry.steps.default;
  if (options.plate === false) return stageOnly(id, steps, reserveSvg(entry.viewBox), options);
  return figureCardHtml(cardOptions(id, entry.card, Boolean(entry.steps.fixed), steps, entry.steps, reserveSvg(entry.viewBox), options));
}
