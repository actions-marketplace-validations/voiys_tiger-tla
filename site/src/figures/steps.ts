/**
 * FigureSteps: the list of a figure's steps beside it (the docs' oracle), as an Effect UI view. The same
 * markup as runtime/chrome.ts `figureStepsHtml`, drawn from the page's Model instead of trusted HTML:
 *
 *   FigureSteps(h, { id: "oracle", step: model.step, variant: model.variant, open: model.stepsOpen,
 *     ready: model.figureReady, onPick: (step) => Message.PickedStep({ step }), onToggle: Message.ToggledSteps() })
 *
 * - The page keeps the figure's step and variant in its Model (from FigureHost's `Stepped` and
 *   `ChangedVariant`) and passes `step` back to FigureHost, so a pick moves the drawing and the list follows it.
 * - Every step is a button, off until the figure is `ready` (focusable, `aria-disabled`: the kit's Button).
 *   The current one has `aria-current="step"`; the other variant's list is drawn but `hidden`.
 * - Below 768 the list folds under a toggle ("All 7 steps", "All 6 lines"); `open` is the page's (a width the
 *   server cannot know, so CSS decides what shows: the served page and the app agree). Without scripting
 *   the toggle is hidden and the list open (figures.css).
 * Not a live region: the figure speaks for itself, and stays quiet while focus is in this list.
 */
import type { Html } from "effect/ui/html";

import { Button } from "../components/ui/Button.ts";
import { kitFor } from "../components/ui/kit.ts";
import { manifestOf, type FigureId } from "./parts.ts";
import type { ManifestStep } from "./runtime/card.ts";
import { stepsSummary } from "./runtime/chrome.ts";
import type { FigureTerms } from "./runtime/terms.ts";
import type { FigureVariant } from "./runtime/types.ts";

export interface FigureStepsOptions<M> {
  readonly id: FigureId;
  /** The figure's step (0-based) in `variant`'s run: the item with `aria-current`. */
  readonly step: number;
  readonly variant: FigureVariant;
  /** Below 768: the list is unfolded. */
  readonly open: boolean;
  /** The figure has mounted (FigureHost's `Ready`): the items and the toggle work. */
  readonly ready: boolean;
  readonly onPick: (step: number) => M;
  readonly onToggle: M;
  /** The word set, as the figure's host says it (FigureHost `terms`). Default "snapshot". */
  readonly terms?: FigureTerms;
}

export const FigureSteps = <M>(h: Html.H<M>, o: FigureStepsOptions<M>) => {
  const k = kitFor(h);
  const entry = manifestOf(o.id, o.terms);
  const unit = entry.card.stepUnit ?? "steps";
  if (o.variant === "fixed" && entry.steps.fixed === undefined) throw new Error(`[figure] FigureSteps(${o.id}): variant "fixed", but the figure has no fixed steps`);
  const summaryId = `fig-steps-${o.id}-summary`;
  const bodyId = `fig-steps-${o.id}-body`;
  const list = (which: FigureVariant, steps: ReadonlyArray<ManifestStep>) => {
    if (steps.length === 0) throw new Error(`[figure] FigureSteps(${o.id}): ${which} has no steps`);
    if (which === o.variant && (!Number.isInteger(o.step) || o.step < 0 || o.step >= steps.length)) throw new Error(`[figure] FigureSteps(${o.id}): step ${o.step} is out of range for ${steps.length} steps`);
    return k.el(
      "ol",
      { class: "fig-steps-list", "data-for": which, "aria-labelledby": summaryId, hidden: which !== o.variant },
      steps.map((one, index) =>
        k.el("li", {}, [
          Button(h, {
            variant: "bare",
            class: "fig-step",
            disabled: !o.ready,
            onPress: o.onPick(index),
            attrs: { "data-step": String(index), "aria-current": which === o.variant && index === o.step ? "step" : undefined },
            label: [
              ...(one.position !== undefined ? [k.el("span", { class: "fig-step-at" }, [one.position]), k.el("span", { class: "fig-step-sep" }, [": "])] : []),
              k.el("span", { class: "fig-step-text" }, [one.spoken]),
            ],
          }),
        ]),
      ),
    );
  };
  const summaries = { default: stepsSummary(entry.steps.default, unit), ...(entry.steps.fixed ? { fixed: stepsSummary(entry.steps.fixed, unit) } : {}) };
  const summary =
    summaries.fixed === undefined || summaries.fixed === summaries.default
      ? [k.el("span", {}, [summaries.default])]
      : (["default", "fixed"] as const).map((which) => k.el("span", { "data-for": which, hidden: which !== o.variant }, [summaries[which]!]));
  return k.el("div", { class: "fig-steps", "data-figure-steps": o.id, "data-variant": o.variant, ...(o.open ? { "data-open": "" } : {}) }, [
    Button(h, {
      variant: "bare",
      class: "fig-steps-toggle fig-js",
      disabled: !o.ready,
      onPress: o.onToggle,
      attrs: { "aria-expanded": o.open ? "true" : "false", "aria-controls": bodyId },
      label: [k.el("span", { id: summaryId }, summary), k.el("span", { class: "fig-steps-mark", "aria-hidden": "true" }, [])],
    }),
    k.el("div", { class: "fig-steps-body", id: bodyId }, [list("default", entry.steps.default), entry.steps.fixed ? list("fixed", entry.steps.fixed) : null]),
  ]);
};
