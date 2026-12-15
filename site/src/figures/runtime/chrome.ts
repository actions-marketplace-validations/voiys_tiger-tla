/**
 * The ONE source of truth for figure card markup (and the step list beside it), as pure string
 * functions (DOM-free, Worker-safe). card.ts, static.ts and host.ts render it; the stepper finds its
 * elements by `data-*`. A card with its drawing, a card whose stage only reserves the drawing's box
 * (`reserveSvg`: the drawing loads later), and a mounted card are the same size, box for box.
 *
 *   figure.iso.fig-root[data-figure][data-variant][data-violated]   (+ data-mounted once the stepper runs)
 *     div.iso-plate.fig-plate                    panel fill, 1px ink frame
 *       div.fig-head    span.fig-label (Fig n, only if given) · span.fig-title        top corners
 *       div.fig-stage   the posed SVG, or svg[data-reserve] (same viewBox, empty) until the drawing loads;
 *                       becomes role=slider tabindex=0 when mounted (data-label)
 *       div.fig-foot    span.fig-hint (aria-hidden; keys / touch; shown once mounted) · span.fig-readout
 *       div.fig-says    what happened at this step, in words (p[data-say]), over every sentence of the figure
 *                       laid out invisibly in the same grid cell: the box is as tall as the longest one
 *       div.fig-controls
 *         span.fig-buttons.fig-js   First, Previous, Play|Pause|Replay, Next, Last (ui-btn--line)
 *         span.fig-stepcount        the ONE counter: StepInfo.position ("Start", "Step 3 of 7")
 *         span.fig-variants.fig-js  the variant pair: one segmented control, aria-pressed on each half
 *       p.fig-sr        role=status aria-live=polite, empty at load
 *     figcaption.fig-caption   ul.fig-keys + p, per variant in div[data-for] sharing one cell (the other invisible)
 *
 * Until the stepper mounts, the controls are `disabled` (visible, unfocusable) and the hint is hidden
 * (box kept), so mounting moves nothing; where scripting is off (`@media (scripting: none)`) they collapse.
 */
import type { CardMeta, CardVariant, FigureVariant, StepInfo } from "./types.ts";

/** Control names and words shared by every figure (COPY.md, "Fig 1 plate", Buttons). */
export const CONTROLS = {
  first: "First step",
  prev: "Previous step",
  play: "Play",
  pause: "Pause",
  replay: "Replay",
  next: "Next step",
  last: "Last step",
} as const;

/** Variant labels for figures whose CardMeta has no `variants` (older figures). */
export const FALLBACK_VARIANT_LABELS: Readonly<Record<FigureVariant, string>> = { default: "As written", fixed: "With the fix" };

/** The counter text at a step: the figure's own `position`, else (older figures) "Step n of N" from 1. */
export const positionText = (info: Pick<StepInfo, "position">, step: number, count: number): string => info.position ?? `Step ${step + 1} of ${count}`;

/** What the stage's aria-valuetext and the live region say at a step. */
export const spokenText = (info: Pick<StepInfo, "position" | "spoken">, step: number, count: number): string =>
  info.position !== undefined ? `${info.position}: ${info.spoken}` : `Step ${step + 1} of ${count}. ${info.spoken}`;

/**
 * The step line: the current sentence, over every sentence of the figure laid out in the same grid cell
 * but invisible (and hidden from assistive tech), so the box holds the longest at any width.
 */
const saysHtml = (current: string, sentences: ReadonlyArray<string>): string =>
  `<div class="fig-says"><p class="fig-say" data-say>${escape(current)}</p>` +
  [...new Set(sentences)].map((sentence) => `<p class="fig-say-size" aria-hidden="true">${escape(sentence)}</p>`).join("") +
  `</div>`;

/**
 * A value that changes per step, sized to every value it can take: the current one (`data-<name>`, what the
 * stepper writes) over the others laid out in the same grid cell, invisible and hidden from assistive tech.
 */
const stackHtml = (className: string, name: string, current: string, all: ReadonlyArray<string> = []): string =>
  `<span class="${className} fig-stack"><span class="fig-now" data-${name}>${escape(current)}</span>` +
  // Every value is a sizer, the current one too: the stepper rewrites the current one, the sizers stay.
  [...new Set([current, ...all])].map((text) => `<span class="fig-size" aria-hidden="true">${escape(text)}</span>`).join("") +
  `</span>`;

/** The readout as shown: a no-break space before each ` · ` so a wrapped line never starts with the separator. */
export const readoutText = (readout: string): string => readout.replace(/ · /g, "\u00a0· ");

/** Play's label: "Pause" while playing, "Replay" while the last step shows, else "Play". */
export const playText = (playing: boolean, step: number, count: number): string => (playing ? CONTROLS.pause : step >= count - 1 ? CONTROLS.replay : CONTROLS.play);

export interface FigureCardOptions extends Omit<CardMeta, "variants"> {
  readonly id: string;
  /** The art, usually `posedSvg(ART, model, step)`. Trusted markup from build time. */
  readonly svg: string;
  readonly readout: string;
  /** 0-based step the svg is posed at, and the number of steps. */
  readonly step: number;
  readonly count: number;
  /** Spoken sentence for the posed step (no position prefix); the live region stays empty at load. */
  readonly spoken: string;
  /** StepInfo.position of the posed step. */
  readonly position?: string;
  readonly violated: boolean;
  /**
   * true: the stage is a slider from the first byte (a page that mounts at once, such as the previews).
   * false or absent: the card is inert (no focusable stage, controls invisible) until `mountFigure`
   * upgrades it: the no-JS HTML, and the first paint before the figure's chunk has loaded.
   */
  readonly interactive?: boolean;
  /**
   * The figure's per-variant words (`CardMeta.variants`; a `fixed` entry renders the switch), or, for
   * older callers, `{ active }` alone: the switch with the fallback labels and one shared caption.
   */
  readonly variants?: CardMeta["variants"] | { readonly active: FigureVariant };
  /** Which variant the card shows (default "default"). */
  readonly active?: FigureVariant;
  /**
   * false: no control row, no variant switch and no hint: the page drives the figure (the playground).
   * Default true. Such a card has no canned caption or legend either (card.ts passes none): a figcaption is
   * drawn only when `caption` or `keys` say something.
   */
  readonly controls?: boolean;
  /**
   * Every sentence the card can show (both variants): the step line under the stage is sized to the
   * longest, so stepping and switching move nothing. Absent: no step line (older callers).
   */
  readonly sentences?: ReadonlyArray<string>;
  /**
   * Every readout and position text the card can show: the readout corner and the position are sized to
   * the widest (and tallest), so a value that wraps on one step does not move the row on the next.
   */
  readonly sizes?: { readonly readouts?: ReadonlyArray<string>; readonly positions?: ReadonlyArray<string> };
}

const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** 16px stroked icons on the site's icon grid (1px, currentColor), like src/ui/components.ts `icon`. */
const ICONS: Readonly<Record<"first" | "prev" | "next" | "last", ReadonlyArray<string>>> = {
  first: ["M4.5 3.5v9", "M11.5 3.5 7 8l4.5 4.5"],
  prev: ["M10 3.5 5.5 8l4.5 4.5"],
  next: ["M6 3.5l4.5 4.5L6 12.5"],
  last: ["M11.5 3.5v9", "M4.5 3.5 9 8l-4.5 4.5"],
};
const icon = (name: keyof typeof ICONS): string =>
  `<svg class="ui-icon fig-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true" focusable="false">` +
  ICONS[name].map((d) => `<path d="${d}" vector-effect="non-scaling-stroke"/>`).join("") +
  `</svg>`;
/** ` disabled` while the card is not mounted: the controls show but do nothing yet. */
const inertAttr = (inert: boolean): string => (inert ? " disabled" : "");
const iconButton = (name: keyof typeof ICONS, atEnd: boolean, inert: boolean): string =>
  `<button type="button" class="ui-btn ui-btn--line fig-btn fig-btn--icon" data-control="${name}" aria-label="${CONTROLS[name]}" aria-disabled="${atEnd}"${inertAttr(inert)}>${icon(name)}</button>`;

/** The stage of a card whose drawing is not loaded yet: an empty SVG with the drawing's viewBox reserves its exact box. */
export const reserveSvg = (viewBox: string): string => {
  if (!/^-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+$/.test(viewBox)) throw new Error(`reserveSvg: viewBox "${viewBox}" is not "minX minY width height"`);
  return `<svg class="iso-svg" viewBox="${viewBox}" aria-hidden="true" focusable="false" data-reserve=""></svg>`;
};

interface ResolvedVariants {
  /** Words per variant; both point at the same words when the figure has one caption. */
  readonly words: Readonly<Record<FigureVariant, CardVariant>>;
  /** True when the card renders the switch. */
  readonly switchable: boolean;
  /** True when the two variants have their own caption and legend. */
  readonly separate: boolean;
}

function resolveVariants(o: FigureCardOptions): ResolvedVariants {
  const single: CardVariant = { label: FALLBACK_VARIANT_LABELS.default, caption: o.caption, keys: o.keys };
  const v = o.variants;
  if (v && "default" in v) {
    return {
      words: { default: v.default, fixed: v.fixed ?? v.default },
      switchable: v.fixed !== undefined,
      separate: v.fixed !== undefined,
    };
  }
  return { words: { default: single, fixed: { ...single, label: FALLBACK_VARIANT_LABELS.fixed } }, switchable: v !== undefined, separate: false };
}

const legend = (keys: ReadonlyArray<string>, extra: string): string =>
  keys.length
    ? `<ul class="fig-keys"${extra}>${keys
        .map((key) => {
          const cut = key.indexOf(" · ");
          return cut < 0 ? `<li>${escape(key)}</li>` : `<li><span class="fig-key-term">${escape(key.slice(0, cut))}</span> · ${escape(key.slice(cut + 3))}</li>`;
        })
        .join("")}</ul>`
    : "";

export function figureCardHtml(o: FigureCardOptions): string {
  if (o.count < 1 || o.step < 0 || o.step >= o.count || !Number.isInteger(o.step)) throw new Error(`figureCardHtml(${o.id}): step ${o.step} out of range for ${o.count} steps`);
  const legacyActive = o.variants && "active" in o.variants ? o.variants.active : undefined;
  const active: FigureVariant = o.active ?? legacyActive ?? "default";
  const variants = resolveVariants(o);
  if (active === "fixed" && !variants.switchable) throw new Error(`figureCardHtml(${o.id}): active "fixed" but the card has no fixed variant`);
  const info = { position: o.position, spoken: o.spoken };
  const stageLabel = o.stageLabel ?? o.label;
  const first = o.step === 0;
  const last = o.step === o.count - 1;

  const stageAttrs = o.interactive
    ? ` tabindex="0" role="slider" aria-label="${escape(stageLabel)}" aria-valuemin="1" aria-valuemax="${o.count}" aria-valuenow="${o.step + 1}" aria-valuetext="${escape(spokenText(info, o.step, o.count))}"`
    : "";
  const hint = o.hintTouch
    ? `<span class="fig-hint" aria-hidden="true"><span class="fig-hint-keys">${escape(o.hint)}</span><span class="fig-hint-touch">${escape(o.hintTouch)}</span></span>`
    : `<span class="fig-hint" aria-hidden="true">${escape(o.hint)}</span>`;
  const inert = !o.interactive;
  const controls = o.controls ?? true;
  const buttons =
    `<span class="fig-buttons fig-js">${iconButton("first", first, inert)}${iconButton("prev", first, inert)}` +
    `<button type="button" class="ui-btn ui-btn--line fig-btn fig-play" data-control="play" data-playing="false"${inertAttr(inert)}>${playText(false, o.step, o.count)}</button>` +
    `${iconButton("next", last, inert)}${iconButton("last", last, inert)}</span>`;
  const switcher = variants.switchable && controls
    ? `<span class="fig-variants fig-js">` +
      (["default", "fixed"] as const)
        .map(
          (which) =>
            `<button type="button" class="fig-seg fig-variant" data-variant="${which}" aria-pressed="${which === active}"${inertAttr(inert)}>${escape(variants.words[which].label)}</button>`,
        )
        .join("") +
      `</span>`
    : "";
  // Per variant: legend and caption in one block; both blocks share one grid cell (figures.css), the other
  // variant's invisible, so switching moves nothing below the plate.
  const caption = variants.separate
    ? (["default", "fixed"] as const)
        .map(
          (which) =>
            `<div class="fig-caption-variant" data-for="${which}"${which === active ? "" : " hidden"}>` +
            legend(variants.words[which].keys, "") +
            `<p>${escape(variants.words[which].caption)}</p></div>`,
        )
        .join("")
    : variants.words.default.caption === "" && variants.words.default.keys.length === 0
      ? ""
      : legend(variants.words.default.keys, "") + (variants.words.default.caption === "" ? "" : `<p>${escape(variants.words.default.caption)}</p>`);

  return (
    `<figure class="iso fig-root" data-figure="${escape(o.id)}" data-variant="${active}"${controls ? "" : ' data-controls="none"'}${o.violated ? " data-violated" : ""}>` +
    `<div class="iso-plate fig-plate">` +
    `<div class="fig-head">${o.fig ? `<span class="fig-label">${escape(o.fig)}</span>` : ""}<span class="fig-title">${escape(o.title)}</span></div>` +
    `<div class="fig-stage" data-stage data-label="${escape(stageLabel)}"${stageAttrs}>${o.svg}</div>` +
    `<div class="fig-foot">${controls ? hint : ""}${stackHtml("fig-readout", "readout", readoutText(o.readout), (o.sizes?.readouts ?? []).map(readoutText))}</div>` +
    (o.sentences ? saysHtml(o.spoken, o.sentences) : "") +
    (controls ? `<div class="fig-controls">${buttons}${stackHtml("fig-stepcount", "stepcount", positionText(info, o.step, o.count), o.sizes?.positions)}${switcher}</div>` : "") +
    `<p class="fig-sr" role="status" aria-live="polite" data-status></p>` +
    `</div>` +
    (caption === "" ? "" : `<figcaption class="fig-caption">${caption}</figcaption>`) +
    `</figure>`
  );
}

export interface FigureStageOptions {
  readonly id: string;
  /** The art posed at a step, or the reserved box (`reserveSvg`). Trusted markup from build time. */
  readonly svg: string;
  /** The stage slider's name, the page's words (a lesson's drawing is not the card's run). */
  readonly stageLabel: string;
  readonly violated: boolean;
}

/**
 * The drawing alone (`plate: false`): no head, readout, step line, controls, caption, legend or live region.
 * The page says every step itself; the stage is still the stepper's slider once mounted (`data-plate="none"`).
 */
export function figureStageHtml(o: FigureStageOptions): string {
  if (o.stageLabel.trim() === "") throw new Error(`figureStageHtml(${o.id}): a bare stage needs the page's stageLabel`);
  return (
    `<div class="iso fig-root fig-root--stage" data-figure="${escape(o.id)}" data-plate="none"${o.violated ? " data-violated" : ""}>` +
    `<div class="fig-stage" data-stage data-label="${escape(o.stageLabel)}">${o.svg}</div>` +
    `</div>`
  );
}

// ---------------------------------------------------------------------------------------------------------
// The step list: every step as position and sentence, beside the figure (host.ts figureStepsTree)
// ---------------------------------------------------------------------------------------------------------

export interface StepWords {
  readonly position?: string;
  readonly spoken: string;
}

export interface FigureStepsOptions {
  /** The figure's id; the list is found by `[data-figure-steps="<id>"]`. */
  readonly id: string;
  readonly steps: { readonly default: ReadonlyArray<StepWords>; readonly fixed?: ReadonlyArray<StepWords> };
  readonly active?: FigureVariant;
  /** The `details` summary, shown at phone widths where the list starts collapsed ("All 7 steps"); per variant when they differ. */
  readonly summary: string | { readonly default: string; readonly fixed?: string };
  /** Kept for older callers: every render has the same markup (buttons, disabled until mounted). */
  readonly interactive?: boolean;
}

/**
 * `div.fig-steps[data-figure-steps]` > a toggle (phones) and one `ol` per variant (the other hidden). The
 * current step (the last, as the card opens) carries `aria-current="step"`. Not a live region: the figure
 * speaks for itself, the list only follows it.
 */
export function figureStepsHtml(o: FigureStepsOptions): string {
  const active = o.active ?? "default";
  if (active === "fixed" && !o.steps.fixed) throw new Error(`figureStepsHtml(${o.id}): active "fixed" but there are no fixed steps`);
  const summaryId = `fig-steps-${o.id}-summary`;
  const bodyId = `fig-steps-${o.id}-body`;
  // Items are buttons in every render, disabled until mountFigureHost wires the list: the served page is the
  // app's first frame, so both must have the same boxes (`interactive` only says whether they will work).
  const list = (which: FigureVariant, steps: ReadonlyArray<StepWords>): string => {
    if (steps.length === 0) throw new Error(`figureStepsHtml(${o.id}): ${which} has no steps`);
    const items = steps
      .map((step, index) => {
        const current = index === steps.length - 1 ? ' aria-current="step"' : "";
        const body = `${step.position !== undefined ? `<span class="fig-step-at">${escape(step.position)}</span><span class="fig-step-sep">: </span>` : ""}<span class="fig-step-text">${escape(step.spoken)}</span>`;
        return `<li><button type="button" class="fig-step" data-step="${index}"${current} disabled>${body}</button></li>`;
      })
      .join("");
    const hidden = which === active ? "" : " hidden";
    return `<ol class="fig-steps-list" data-for="${which}" aria-labelledby="${summaryId}"${hidden}>${items}</ol>`;
  };
  const summaries = typeof o.summary === "string" ? { default: o.summary } : o.summary;
  const summaryText =
    summaries.fixed === undefined || summaries.fixed === summaries.default
      ? `<span>${escape(summaries.default)}</span>`
      : (["default", "fixed"] as const).map((which) => `<span data-for="${which}"${which === active ? "" : " hidden"}>${escape(summaries[which]!)}</span>`).join("");
  // Phones: the list sits collapsed under its toggle (CSS decides, so the served page and the mounted one agree);
  // wider: the toggle is not shown and the list is open; without script: always open, no toggle.
  return (
    `<div class="fig-steps" data-figure-steps="${escape(o.id)}" data-variant="${active}">` +
    `<button type="button" class="fig-steps-toggle fig-js" aria-expanded="false" aria-controls="${bodyId}" disabled>` +
    `<span id="${summaryId}">${summaryText}</span><span class="fig-steps-mark" aria-hidden="true"></span></button>` +
    `<div class="fig-steps-body" id="${bodyId}">${list("default", o.steps.default)}${o.steps.fixed ? list("fixed", o.steps.fixed) : ""}</div>` +
    `</div>`
  );
}

/**
 * The step list's summary in the figure's own unit: "All 7 steps" counts the steps after "Start" (never the
 * start), as the captions do; "All 6 lines" counts every line of a log.
 */
export const stepsSummary = (steps: ReadonlyArray<StepWords>, unit: "steps" | "lines" = "steps"): string =>
  unit === "lines" ? `All ${steps.length} lines` : `All ${steps[0]?.position === "Start" ? steps.length - 1 : steps.length} steps`;
