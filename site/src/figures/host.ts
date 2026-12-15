/**
 * One way to put a figure on a page, in the browser and in the Worker's no-JS HTML alike. DOM-free at
 * module scope (only `mountFigureHost` touches the DOM). It holds no drawing itself: a figure's words and
 * ratio come from manifest.gen.ts (small); its drawing and model come from
 *   - static.ts, which provides every ready figure (the Worker, previews, tests: import it once), or
 *   - the page, for a figure it shows at first paint: `provideFigure(id, { art, card, models })` from
 *     its own static imports (that drawing lands in the page's chunk), or
 *   - registry.ts's lazy chunks, which `mountFigureHost` loads when the figure comes within 600 px.
 *
 *   figureHostTree("oversell", { fig: "Fig 1", eager: true })   // drawing in the card (provided)
 *   figureHostTree("lease", { fig: "Fig 2" })                    // every word, the drawing's box reserved
 *   figureHostTree("lease", { fig: "Fig 2", target: "edge" })    // the Worker: the full static card
 *   figureStepsTree("lease")                                     // the step list that follows the figure
 *   toFoldkit(h, node, { mount: (name) => ... h.OnMount(MountFigure()) })
 *   // MountFigure = acquireRelease(sync(() => mountFigureHost(host)), (m) => sync(() => m.destroy()))
 */
import { el, trusted, type UiElement } from "../ui/tree.ts";
import { MANIFEST } from "./manifest.gen.ts";
import { FIGURES } from "./registry.ts";
import { posedCardHtml, reservedCardHtml, type FigureParts } from "./runtime/card.ts";
import { figureStepsHtml, stepsSummary } from "./runtime/chrome.ts";
import { mountFigure, type FigureController } from "./runtime/mount.ts";
import type { FigureVariant, StepperModel } from "./runtime/types.ts";

export type FigureId = "lease" | "checker" | "oracle" | "oversell" | "ticket";
export const FIGURE_IDS: ReadonlyArray<FigureId> = ["lease", "checker", "oracle", "oversell", "ticket"];
export const isFigureId = (value: string): value is FigureId => (FIGURE_IDS as ReadonlyArray<string>).includes(value);

for (const id of Object.keys(MANIFEST)) if (!isFigureId(id)) throw new Error(`[figure] manifest.gen.ts lists "${id}", which is not a FigureId: add it to FIGURE_IDS in src/figures/host.ts`);

/** False while a figure's art or model is not in the tree yet (it is then absent from manifest.gen.ts). */
export function isFigureReady(id: FigureId): boolean {
  if (!isFigureId(id)) throw new Error(`[figure] unknown figure id ${JSON.stringify(id)}`);
  return MANIFEST[id] !== undefined;
}

const provided = new Map<FigureId, FigureParts>();

/** Hands a figure's drawing and model to the host (static.ts does it for every ready figure; a page for its eager ones). */
export function provideFigure(id: FigureId, parts: FigureParts): void {
  if (!isFigureReady(id)) throw new Error(`[figure] provideFigure("${id}"): not ready (no manifest entry)`);
  provided.set(id, parts);
}

export interface FigureHostOptions {
  /** The page's label for this figure (`Fig 1`). Without it the card shows no figure label at all. */
  readonly fig?: string;
  readonly variant?: FigureVariant;
  /** Browser only: the drawing is in the first paint (needs provideFigure). Default false: loaded near the viewport. */
  readonly eager?: boolean;
  /** "edge": the Worker's no-JS HTML, always the full static card (needs static.ts). Default "client". */
  readonly target?: "edge" | "client";
  /**
   * false: no control row, no variant switch, no hint; the page drives the figure through the handle
   * `mountFigureHost` returns (the playground, a lesson). Default true.
   */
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
 * `mountFigureHost` finds it by `[data-figure-steps="<id>"]` on the same page and keeps it in step.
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

/**
 * The figure's controller, available at once. Until a lazy card has mounted (its drawing loads near the
 * viewport), calls are held and applied when it does (the last model, then the last step, then play), and
 * `step()` / `count()` answer from what the card shows (or from the model handed over).
 */
export interface FigureHostHandle {
  readonly step: () => number;
  readonly count: () => number;
  readonly goTo: (step: number, options?: { readonly instant?: boolean }) => void;
  /** Swap the model (a live result). Keeps the step when it still exists unless `step` is given. */
  readonly setModel: (model: StepperModel, options?: { readonly step?: number; readonly instant?: boolean }) => void;
  readonly variant: () => FigureVariant;
  readonly setVariant: (variant: FigureVariant) => void;
  readonly play: () => void;
  readonly pause: () => void;
  /** The mounted controller, or null until the drawing is in. */
  readonly controller: () => FigureController | null;
  /** Resolves true once mounted, false when destroyed first or when the drawing did not load (said in the stage). */
  readonly mounted: Promise<boolean>;
  /** Idempotent: unmounts, stops loading, leaves the card inert. */
  readonly destroy: () => void;
}

export interface MountFigureHostOptions {
  /** How far outside the viewport a lazy figure starts loading, px. Default 600. */
  readonly margin?: number;
  /** Where the drawing and model come from. Default: what was provided, else registry.ts's chunks. */
  readonly load?: (id: FigureId) => Promise<FigureParts>;
  /** Every step change, whoever made it (the stage's keys, a button, the step list, `goTo`). */
  readonly onStep?: (step: number) => void;
  readonly onVariant?: (variant: FigureVariant) => void;
  /** true: the figure never writes its live region (the page announces steps itself). Default false. */
  readonly quiet?: boolean;
}

const loadFromRegistry = async (id: FigureId): Promise<FigureParts> => {
  const entry = FIGURES[id];
  if (!entry) throw new Error(`[figure] ${id} is not in registry.ts`);
  const [art, module] = await Promise.all([entry.art(), entry.module()]);
  return { art, card: module.CARD, models: module.MODELS };
};

const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Mounts the stepper on the card inside a `figureHostTree` host. A card with its drawing (eager, edge)
 * mounts at once; a card whose stage only reserves the drawing's box mounts when the host comes within
 * `margin` px of the viewport (the reserved stage swaps for the drawing, nothing moves). A failed load
 * says so in the stage, with a Reload button. Wires the page's step list (figureStepsTree).
 */
export function mountFigureHost(host: HTMLElement, options: MountFigureHostOptions = {}): FigureHostHandle {
  const mount = host.dataset.mount ?? "";
  const id = mount.startsWith("figure:") ? mount.slice("figure:".length) : "";
  if (!isFigureId(id)) throw new Error(`[figure] mountFigureHost: host has data-mount="${mount}", expected figure:<id>`);
  const root = host.querySelector<HTMLElement>(".fig-root");
  if (!root) throw new Error(`[figure] mountFigureHost(${id}): the host holds no .fig-root (render it with figureHostTree)`);
  if (root.dataset.figure !== id) throw new Error(`[figure] mountFigureHost(${id}): the card inside is "${root.dataset.figure}"`);
  const stage = root.querySelector<HTMLElement>("[data-stage]");
  if (!stage) throw new Error(`[figure] mountFigureHost(${id}): the card has no stage`);
  const doc = host.ownerDocument ?? document;

  let controller: FigureController | null = null;
  let observer: IntersectionObserver | null = null;
  let loading = false;
  let destroyed = false;
  /** Held until the stepper mounts (a lazy card): the last of each kind wins. */
  let pendingStep: { readonly step: number; readonly instant: boolean } | null = null;
  let pendingModel: { readonly model: StepperModel; readonly step?: number; readonly instant: boolean } | null = null;
  let pendingVariant: FigureVariant | null = null;
  let pendingPlay = false;
  let settle: (mounted: boolean) => void = () => undefined;
  const mounted = new Promise<boolean>((resolve) => {
    settle = resolve;
  });

  // The step list (figureStepsTree), if the page shows one. It may be rendered after the host: look again later.
  let list: HTMLElement | null = null;
  const variantNow = (): FigureVariant => controller?.variant() ?? (root.dataset.variant === "fixed" ? "fixed" : "default");
  const mark = (step: number): void => {
    if (!list) return;
    const variant = variantNow();
    list.dataset.variant = variant;
    for (const node of list.querySelectorAll<HTMLElement>("[data-for]")) node.hidden = node.dataset.for !== variant;
    for (const ol of list.querySelectorAll<HTMLElement>("ol[data-for]")) {
      const shown = ol.dataset.for === variant;
      for (const item of ol.querySelectorAll<HTMLElement>("[data-step]")) {
        if (shown && Number(item.dataset.step) === step) item.setAttribute("aria-current", "step");
        else item.removeAttribute("aria-current");
      }
    }
  };
  const onListClick = (event: MouseEvent): void => {
    const toggle = (event.target as Element | null)?.closest<HTMLElement>(".fig-steps-toggle");
    if (toggle && list) {
      const open = !list.hasAttribute("data-open");
      list.toggleAttribute("data-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      return;
    }
    const item = (event.target as Element | null)?.closest<HTMLElement>("button[data-step]");
    if (!item) return;
    const step = Number(item.dataset.step);
    if (!Number.isInteger(step)) throw new Error(`[figure] ${id}: step list item has data-step="${item.dataset.step}"`);
    if (controller) {
      controller.pause();
      controller.goTo(step);
    } else {
      pendingStep = { step, instant: false };
      load();
    }
  };
  const attachList = (): void => {
    if (list || destroyed) return;
    list = doc.querySelector<HTMLElement>(`[data-figure-steps="${id}"]`);
    if (!list) return;
    list.addEventListener("click", onListClick);
    // The items and the phone toggle work from now on. Collapsed or open is CSS's call (phones collapsed, the
    // served page and the mounted one alike); the toggle only flips it.
    for (const button of list.querySelectorAll<HTMLButtonElement>("button[data-step], .fig-steps-toggle")) button.removeAttribute("disabled");
    if (controller) mark(controller.step());
  };

  const start = (parts: FigureParts): void => {
    if (destroyed || controller) return;
    const mountedController = mountFigure(root, {
      art: parts.art,
      models: parts.models,
      onStep: (step) => {
        mark(step);
        options.onStep?.(step);
      },
      onVariant: (variant) => {
        if (controller) mark(controller.step());
        options.onVariant?.(variant);
      },
      speaksForItself: (focused) => options.quiet === true || Boolean(list && focused && list.contains(focused)),
    });
    controller = mountedController;
    host.removeAttribute("data-figure-error");
    attachList();
    if (pendingVariant !== null) mountedController.setVariant(pendingVariant);
    if (pendingModel !== null) mountedController.setModel(pendingModel.model, { ...(pendingModel.step !== undefined ? { step: pendingModel.step } : {}), instant: true });
    if (pendingStep !== null) mountedController.goTo(pendingStep.step, { instant: pendingStep.instant });
    if (pendingPlay) mountedController.play();
    pendingVariant = null;
    pendingModel = null;
    pendingStep = null;
    pendingPlay = false;
    mark(mountedController.step());
    settle(true);
  };
  const fail = (error: unknown): void => {
    if (destroyed) return;
    loading = false;
    settle(false);
    host.setAttribute("data-figure-error", "");
    const message = error instanceof Error ? error.message : String(error);
    stage.insertAdjacentHTML(
      "beforeend",
      `<div class="fig-error" role="alert"><p>The drawing did not load: ${escapeHtml(message)}. Reload the page to try again.</p>` +
        `<button type="button" class="ui-btn ui-btn--line fig-reload">Reload</button></div>`,
    );
    stage.querySelector(".fig-reload")?.addEventListener("click", () => window.location.reload());
    console.error(`[figure] ${id}: the drawing did not load`, error);
  };
  const load = (): void => {
    if (loading || controller || destroyed) return;
    loading = true;
    observer?.disconnect();
    observer = null;
    const known = provided.get(id);
    const fetch = options.load ?? (known ? () => Promise.resolve(known) : loadFromRegistry);
    fetch(id).then((parts) => {
      if (destroyed) return;
      provideFigure(id, parts);
      start(parts);
    }, fail);
  };

  const reserved = stage.querySelector("[data-reserve]") !== null;
  const parts = provided.get(id);
  if (!reserved && parts && !options.load) start(parts);
  else if (!reserved) load();
  else {
    observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && load(), { rootMargin: `${options.margin ?? 600}px 0px` });
    observer.observe(host);
  }
  attachList();
  if (!list) requestAnimationFrame(attachList);

  // What the card shows before the stepper is there: its variant, and the model handed over or the manifest's steps.
  const shownVariant = (): FigureVariant => pendingVariant ?? (root.dataset.variant === "fixed" ? "fixed" : "default");
  const shownCount = (): number => {
    if (pendingModel) return pendingModel.model.count;
    const entry = MANIFEST[id];
    const steps = shownVariant() === "fixed" ? entry?.steps.fixed : entry?.steps.default;
    if (!steps) throw new Error(`[figure] ${id}: no steps for the ${shownVariant()} variant in manifest.gen.ts`);
    return steps.length;
  };
  return {
    step: () => controller?.step() ?? pendingStep?.step ?? pendingModel?.step ?? shownCount() - 1,
    count: () => controller?.count() ?? shownCount(),
    goTo: (step, goOptions) => {
      if (controller) controller.goTo(step, goOptions);
      else pendingStep = { step, instant: goOptions?.instant ?? true };
    },
    setModel: (model, modelOptions) => {
      if (controller) controller.setModel(model, modelOptions);
      else {
        pendingModel = { model, ...(modelOptions?.step !== undefined ? { step: modelOptions.step } : {}), instant: true };
        pendingStep = null;
      }
    },
    variant: () => controller?.variant() ?? shownVariant(),
    setVariant: (variant) => {
      if (controller) controller.setVariant(variant);
      else {
        if (variant === "fixed" && !MANIFEST[id]?.steps.fixed) throw new Error(`[figure] ${id}: setVariant("fixed"), but the figure has no fixed variant`);
        pendingVariant = variant;
      }
    },
    play: () => {
      if (controller) controller.play();
      else pendingPlay = true;
    },
    pause: () => {
      if (controller) controller.pause();
      else pendingPlay = false;
    },
    controller: () => controller,
    mounted,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      observer?.disconnect();
      observer = null;
      list?.removeEventListener("click", onListClick);
      for (const button of list?.querySelectorAll<HTMLButtonElement>("button[data-step], .fig-steps-toggle") ?? []) button.setAttribute("disabled", "");
      list = null;
      controller?.destroy();
      controller = null;
      settle(false);
    },
  };
}
