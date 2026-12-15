/**
 * What a Foldkit `Mount` calls (inside Effect.acquireRelease; `destroy` is the release).
 * `root` is the card rendered with the `figureCardHtml` structure; the stage may already hold the
 * posed SVG (no re-parse) or be empty (the art is inserted).
 */
import { mountStepper, type StepperController, type StepperOptions } from "./stepper.ts";
import type { FigureArt, FigureModels } from "./types.ts";

export interface MountFigureOptions extends StepperOptions {
  readonly art: FigureArt;
  readonly models: FigureModels;
  /** Which variant to show first when the figure has a fixed model. */
  readonly variant?: "default" | "fixed";
  readonly onVariant?: (variant: "default" | "fixed") => void;
}

export interface FigureController extends StepperController {
  readonly variant: () => "default" | "fixed";
  readonly setVariant: (variant: "default" | "fixed") => void;
}

export function mountFigure(root: HTMLElement, options: MountFigureOptions): FigureController {
  const { art, models } = options;
  let variant: "default" | "fixed" = options.variant === "fixed" && models.fixed ? "fixed" : "default";
  const modelFor = (which: "default" | "fixed") => (which === "fixed" && models.fixed ? models.fixed : models.default);
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("[data-variant]")];
  if (buttons.length > 0 && !models.fixed) throw new Error("[figure] card renders a variant switch but the figure has no fixed model");
  if (models.fixed && buttons.length !== 2) throw new Error("[figure] figure has a fixed model but the card has no variant switch (pass `variants` to figureCardHtml)");
  const stepper = mountStepper(root, art, modelFor(variant), options);

  const sync = (): void => {
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.variant === variant));
  };
  const setVariant = (next: "default" | "fixed"): void => {
    if (next === variant || (next === "fixed" && !models.fixed)) return;
    variant = next;
    sync();
    // Each variant is its own trace: start it from its first state.
    stepper.setModel(modelFor(variant), { step: 0, instant: true });
    options.onVariant?.(variant);
  };
  const onClick = (event: MouseEvent): void => {
    const button = (event.target as Element | null)?.closest<HTMLElement>("[data-variant]");
    const which = button?.dataset.variant;
    if (which === "default" || which === "fixed") setVariant(which);
  };
  root.addEventListener("click", onClick);
  sync();

  return {
    ...stepper,
    variant: () => variant,
    setVariant,
    destroy: () => {
      root.removeEventListener("click", onClick);
      stepper.destroy();
    },
  };
}
