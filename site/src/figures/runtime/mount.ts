/**
 * What a `Mount` calls (inside Effect.acquireRelease; `destroy` is the release), and what
 * host.ts `mountFigureHost` calls on a server-rendered card. `root` is the card rendered by
 * `figureCardHtml`; the stage may already hold the posed SVG (no re-parse) or be empty (the art is
 * inserted). The card's own `data-variant` (from static.ts) picks the variant unless `variant` is given.
 */
import { mountStepper, type StepperController, type StepperOptions } from "./stepper.ts";
import type { FigureArt, FigureModels, FigureVariant } from "./types.ts";

export interface MountFigureOptions extends StepperOptions {
  readonly art: FigureArt;
  readonly models: FigureModels;
  /** Which variant to show first. Default: the card's `data-variant`, else "default". */
  readonly variant?: FigureVariant;
  /** The variant switched; `step` is where the figure lands (the new run's last). Called before the move's onStep. */
  readonly onVariant?: (variant: FigureVariant, step: number) => void;
}

export interface FigureController extends StepperController {
  readonly variant: () => FigureVariant;
  /** Switches the trace; the reader stays on the LAST step of the new variant (its outcome). */
  readonly setVariant: (variant: FigureVariant) => void;
}

const isVariant = (value: string | undefined): value is FigureVariant => value === "default" || value === "fixed";

export function mountFigure(root: HTMLElement, options: MountFigureOptions): FigureController {
  const { art, models } = options;
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("button[data-variant]")];
  if (buttons.length > 0 && !models.fixed) throw new Error("[figure] card renders a variant switch but the figure has no fixed model");
  // A card without controls (data-controls="none") or a bare stage (data-plate="none") has no switch: its page
  // sets the variant.
  if (models.fixed && buttons.length !== 2 && root.dataset.controls !== "none" && root.dataset.plate !== "none") throw new Error("[figure] figure has a fixed model but the card has no variant switch (give CardMeta.variants a fixed entry)");
  const declared = root.dataset.variant;
  if (declared !== undefined && !isVariant(declared)) throw new Error(`[figure] card has data-variant="${declared}"`);
  let variant: FigureVariant = options.variant ?? declared ?? "default";
  if (variant === "fixed" && !models.fixed) throw new Error("[figure] variant \"fixed\" asked for, but the figure has no fixed model");
  const modelFor = (which: FigureVariant) => (which === "fixed" ? models.fixed! : models.default);
  /** Captions and legends per variant (cards whose variants share one caption have none). */
  const texts = [...root.querySelectorAll<HTMLElement>("[data-for]")];

  const sync = (): void => {
    root.setAttribute("data-variant", variant);
    for (const button of buttons) {
      const pressed = button.dataset.variant === variant;
      button.setAttribute("aria-pressed", String(pressed));
    }
    for (const node of texts) node.hidden = node.dataset.for !== variant;
  };
  sync();
  for (const button of buttons) button.removeAttribute("disabled");
  const initialModel = modelFor(variant);
  const stepper = mountStepper(root, art, initialModel, options);

  const setVariant = (next: FigureVariant): void => {
    if (next === variant) return;
    if (next === "fixed" && !models.fixed) throw new Error("[figure] setVariant(\"fixed\"): the figure has no fixed model");
    variant = next;
    sync();
    const model = modelFor(variant);
    // Told first, so a page that holds the step and the variant never pairs the new step with the old run.
    options.onVariant?.(variant, model.count - 1);
    // Each variant is its own trace: show its outcome, as the card does at first paint.
    stepper.setModel(model, { step: model.count - 1, instant: true });
  };
  const onClick = (event: MouseEvent): void => {
    const button = (event.target as Element | null)?.closest<HTMLElement>("button[data-variant]");
    const which = button?.dataset.variant;
    if (isVariant(which)) setVariant(which);
  };
  root.addEventListener("click", onClick);

  let destroyed = false;
  return {
    ...stepper,
    variant: () => variant,
    setVariant,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      root.removeEventListener("click", onClick);
      for (const button of buttons) button.setAttribute("disabled", "");
      stepper.destroy();
    },
  };
}
