/**
 * The ONE source of truth for figure card markup, as a pure string function (DOM-free, Worker-safe).
 * Previews, static.ts (the Worker's no-JS HTML and first paint) and host.ts all render it; the
 * stepper finds its elements by `data-*`. Box for box it is `platePlaceholder` in src/ui/components.ts
 * (same classes, same stage ratio), so a placeholder, a no-JS card and a mounted card are the same size.
 *
 *   figure.iso.fig-root[data-figure][data-variant][data-violated]   (+ data-mounted once the stepper runs)
 *     div.iso-plate.fig-plate                    panel fill, 1px ink frame
 *       div.fig-head    span.fig-label (Fig n, only if given) · span.fig-title        top corners
 *       div.fig-stage   the posed SVG; becomes role=slider tabindex=0 when mounted (data-label)
 *       div.fig-foot    span.fig-hint (aria-hidden; keys / touch; shown once mounted) · span.fig-readout
 *       div.fig-controls
 *         span.fig-buttons.fig-js   First, Previous, Play|Pause|Replay, Next, Last (ui-btn--line)
 *         span.fig-stepcount        the ONE counter: StepInfo.position ("Start", "Step 3 of 7")
 *         span.fig-variants.fig-js  the variant pair (aria-pressed; the pressed one ui-btn--solid)
 *       p.fig-sr        role=status aria-live=polite, empty at load
 *     figcaption.fig-caption   ul.fig-keys + p per variant (data-for; the other variant hidden)
 *
 * `.fig-js` controls and the hint keep their box but stay invisible (and unfocusable) until the stepper
 * mounts, so the no-JS card shows nothing that does nothing and mounting moves nothing.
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
const iconButton = (name: keyof typeof ICONS, disabled: boolean): string =>
  `<button type="button" class="ui-btn ui-btn--line fig-btn fig-btn--icon" data-control="${name}" aria-label="${CONTROLS[name]}" aria-disabled="${disabled}">${icon(name)}</button>`;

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
  const buttons =
    `<span class="fig-buttons fig-js">${iconButton("first", first)}${iconButton("prev", first)}` +
    `<button type="button" class="ui-btn ui-btn--line fig-btn fig-play" data-control="play" data-playing="false">${playText(false, o.step, o.count)}</button>` +
    `${iconButton("next", last)}${iconButton("last", last)}</span>`;
  const switcher = variants.switchable
    ? `<span class="fig-variants fig-js">` +
      (["default", "fixed"] as const)
        .map(
          (which) =>
            `<button type="button" class="ui-btn ${which === active ? "ui-btn--solid" : "ui-btn--line"} fig-btn fig-variant" data-variant="${which}" aria-pressed="${which === active}">${escape(variants.words[which].label)}</button>`,
        )
        .join("") +
      `</span>`
    : "";
  const caption = variants.separate
    ? (["default", "fixed"] as const)
        .map((which) => {
          const extra = ` data-for="${which}"${which === active ? "" : " hidden"}`;
          return legend(variants.words[which].keys, extra) + `<p${extra}>${escape(variants.words[which].caption)}</p>`;
        })
        .join("")
    : legend(variants.words.default.keys, "") + `<p>${escape(variants.words.default.caption)}</p>`;

  return (
    `<figure class="iso fig-root" data-figure="${escape(o.id)}" data-variant="${active}"${o.violated ? " data-violated" : ""}>` +
    `<div class="iso-plate fig-plate">` +
    `<div class="fig-head">${o.fig ? `<span class="fig-label">${escape(o.fig)}</span>` : ""}<span class="fig-title">${escape(o.title)}</span></div>` +
    `<div class="fig-stage" data-stage data-label="${escape(stageLabel)}"${stageAttrs}>${o.svg}</div>` +
    `<div class="fig-foot">${hint}<span class="fig-readout" data-readout>${escape(readoutText(o.readout))}</span></div>` +
    `<div class="fig-controls">${buttons}<span class="fig-stepcount" data-stepcount>${escape(positionText(info, o.step, o.count))}</span>${switcher}</div>` +
    `<p class="fig-sr" role="status" aria-live="polite" data-status></p>` +
    `</div>` +
    `<figcaption class="fig-caption">${caption}</figcaption>` +
    `</figure>`
  );
}
