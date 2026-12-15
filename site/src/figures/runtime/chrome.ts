/**
 * The ONE source of truth for figure card markup, as a pure string function (DOM-free, Worker-safe).
 * Used by preview pages and the Worker's no-JS HTML; the Foldkit view must render the same structure,
 * classes and data attributes (the stepper finds its elements by `data-*`).
 *
 * Structure:
 *   figure.iso.fig-root[data-figure][data-violated]
 *     div.iso-plate.fig-plate
 *       div.fig-head        Fig n · TITLE · (variant toggle)
 *       div.fig-stage       the SVG; interactive: tabindex=0 role=slider + aria-value*
 *       div.fig-foot        hint · readout[data-readout]
 *       div.fig-controls    first / previous / play / next / last + "Step n of N" (interactive only)
 *       p.fig-sr            role=status aria-live=polite [data-status], empty at load
 *     figcaption.fig-caption  legend keys + caption
 */
import type { CardMeta } from "./types.ts";

export interface FigureCardOptions extends CardMeta {
  readonly id: string;
  /** The art, usually `posedSvg(ART, model, step)`. Trusted markup from build time. */
  readonly svg: string;
  readonly readout: string;
  /** 0-based step the svg is posed at, and the number of steps (for "Step n of N"). */
  readonly step: number;
  readonly count: number;
  /** Spoken sentence for the posed step (aria-valuetext); the live region stays empty at load. */
  readonly spoken: string;
  readonly violated: boolean;
  /** false for the Worker's no-JS HTML: no controls, no slider role, nothing focusable (pass a static `hint`). */
  readonly interactive: boolean;
  /** Renders the "As written / With the fix" toggle; `active` is the pressed one. */
  readonly variants?: { readonly active: "default" | "fixed" };
}

const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const ICONS: Readonly<Record<string, string>> = {
  first: "M3 3h2v10H3ZM13 3 6.5 8 13 13Z",
  prev: "M11.5 3 5 8l6.5 5Z",
  next: "M4.5 3 11 8l-6.5 5Z",
  last: "M11 3h2v10h-2ZM3 3l6.5 5L3 13Z",
};
const icon = (name: string): string => `<svg class="fig-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="${ICONS[name]}"/></svg>`;
const button = (name: string, label: string, disabled: boolean): string =>
  `<button type="button" class="fig-btn" data-control="${name}" aria-label="${label}" aria-disabled="${disabled}">${icon(name)}</button>`;

export function figureCardHtml(o: FigureCardOptions): string {
  if (o.count < 1 || o.step < 0 || o.step >= o.count) throw new Error(`figureCardHtml(${o.id}): step ${o.step} out of range for ${o.count} steps`);
  const stepText = `Step ${o.step + 1} of ${o.count}`;
  const variants = o.variants
    ? `<div class="fig-variants" role="group" aria-label="Which spec to show">` +
      `<button type="button" class="fig-btn fig-variant" data-variant="default" aria-pressed="${o.variants.active === "default"}">As written</button>` +
      `<button type="button" class="fig-btn fig-variant" data-variant="fixed" aria-pressed="${o.variants.active === "fixed"}">With the fix</button></div>`
    : "";
  const stageAttrs = o.interactive
    ? ` tabindex="0" role="slider" aria-label="${escape(o.label)}" aria-valuemin="1" aria-valuemax="${o.count}" aria-valuenow="${o.step + 1}" aria-valuetext="${escape(`${stepText}. ${o.spoken}`)}"`
    : "";
  const last = o.step === o.count - 1;
  const controls = o.interactive
    ? `<div class="fig-controls">${button("first", "First step", o.step === 0)}${button("prev", "Previous step", o.step === 0)}` +
      `<button type="button" class="fig-btn fig-play" data-control="play" aria-label="Play the trace" data-playing="false">Play</button>` +
      `${button("next", "Next step", last)}${button("last", "Last step", last)}<span class="fig-stepcount" data-stepcount>${stepText}</span></div>`
    : `<div class="fig-controls fig-controls-static"><span class="fig-stepcount" data-stepcount>${stepText}</span></div>`;
  const keys = o.keys.length ? `<ul class="fig-keys">${o.keys.map((key) => `<li>${escape(key)}</li>`).join("")}</ul>` : "";
  return (
    `<figure class="iso fig-root" data-figure="${escape(o.id)}"${o.violated ? " data-violated" : ""}>` +
    `<div class="iso-plate fig-plate">` +
    `<div class="fig-head"><span class="fig-label">${escape(o.fig)}</span><span class="fig-title">${escape(o.title)}</span>${variants}</div>` +
    `<div class="fig-stage" data-stage${stageAttrs}>${o.svg}</div>` +
    `<div class="fig-foot"><span class="fig-hint">${escape(o.hint)}</span><span class="fig-readout" data-readout>${escape(o.readout)}</span></div>` +
    controls +
    `<p class="fig-sr" role="status" aria-live="polite" data-status></p>` +
    `</div>` +
    `<figcaption class="fig-caption">${keys}<p>${escape(o.caption)}</p></figcaption>` +
    `</figure>`
  );
}
