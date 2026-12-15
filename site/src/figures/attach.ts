/**
 * What the `AttachFigure` mount (src/components/ui/FigureHost.ts) runs on a `tiger-figure` host. DOM work
 * inside functions only: the module is Worker-safe, the Worker never calls it.
 *
 *   const figure = attachFigure(host, args, { emit })   // in the mount's acquireRelease
 *   figure.update(nextArgs)                             // each new args from the mount's `changes`
 *   figure.destroy()                                    // the release
 *
 * - The host holds the served first frame (hydration keeps a defined custom element's nodes): the runtime
 *   attaches to those nodes. After a client navigation, or for `load: "none"`, it is empty: the first frame is
 *   written here, from the same args and builder as the Worker's (frame.ts), before the browser paints.
 * - The drawing: at hand (served posed, or provided) mounts at once; `near` loads within `margin` px of the
 *   viewport; `eager` and `none` load at once. The reserved box swaps for the drawing: nothing moves. A failed
 *   load says so in the stage with a Reload button, and `Failed` is sent.
 * - `live` replaces the figure's run with the page's; every step is posed and described before anything
 *   moves, so a run the figure cannot draw is `Failed { reason: "live" }`, and the figure stays as it was.
 * - Args that name another figure or another kind of host throw: the page keys a new host instead.
 */
import { describeFailure } from "../ui/failure.ts";
import { checkFigureArgs, type FigureHostArgs, type FigureTrace, type ServedFigureArgs } from "./hostArgs.ts";
import { figureFrameHtml } from "./frame.ts";
import { loadedFigureModule, loadFigureModule, loadFigureParts, providedParts } from "./parts.ts";
import type { FigureModule } from "./registry.ts";
import { cardInTerms, relabelSvg, type FigureParts } from "./runtime/card.ts";
import { mountFigure, type FigureController } from "./runtime/mount.ts";
import { DEFAULT_TERMS } from "./runtime/terms.ts";
import { modelFromTrace } from "./runtime/trace.ts";
import type { FigureVariant, StepperModel } from "./runtime/types.ts";

/** What the host reports. A page maps the ones it needs to its messages (`Mount.map`). */
export type FigureEvent =
  /** The drawing is in and the figure works: it shows `step` of `count`. */
  | { readonly _tag: "Ready"; readonly step: number; readonly count: number; readonly variant: FigureVariant }
  /** A move was asked for: by the reader (keys, buttons, Play, the switch) or by the page (its args). At once. */
  | { readonly _tag: "Stepped"; readonly step: number; readonly by: "reader" | "page" }
  /** The drawing came to rest on `step` (after the tween; at once when the move is instant). */
  | { readonly _tag: "Landed"; readonly step: number }
  /** The variant switched, to land on `step` (the new run's last). Sent before that move's `Stepped`. */
  | { readonly _tag: "ChangedVariant"; readonly variant: FigureVariant; readonly step: number }
  /** `load`: the drawing did not load (the stage says so). `live`: the figure cannot draw the page's run. */
  | { readonly _tag: "Failed"; readonly reason: "load" | "live"; readonly message: string };

export interface AttachFigureOptions {
  readonly emit: (event: FigureEvent) => void;
  /** How far outside the viewport a `near` figure starts loading, px. Default 600. */
  readonly margin?: number;
}

export interface AttachedFigure {
  readonly update: (args: FigureHostArgs) => void;
  readonly destroy: () => void;
}

/** The args that make a host what it is: a change means another host, so the page must key one. */
const IDENTITY = ["id", "load", "fig", "caption", "controls", "plate", "stageLabel", "terms"] as const;

const servedOf = ({ live: _live, ...served }: FigureHostArgs): ServedFigureArgs => served;
const escapeHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const sameTrace = (a: FigureTrace | undefined, b: FigureTrace | undefined): boolean => a === b || (a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b));

/** The page's run as a model: every step posed and described up front, so a state the figure cannot draw throws now. */
function liveModel(id: string, module: FigureModule, trace: FigureTrace): StepperModel {
  if (module.FIGURE === undefined) throw new Error(`[figure] ${id} has no FIGURE, so it cannot draw a live run`);
  const model = modelFromTrace(module.FIGURE, trace);
  for (let step = 0; step < model.count; step += 1) {
    model.stateAt(step);
    model.infoAt(step);
  }
  return model;
}

export function attachFigure(host: HTMLElement, first: FigureHostArgs, options: AttachFigureOptions): AttachedFigure {
  checkFigureArgs(servedOf(first), first.live !== undefined);
  const { id } = first;
  const emit = options.emit;
  let args = first;
  let controller: FigureController | null = null;
  let observer: IntersectionObserver | null = null;
  let loading = false;
  let destroyed = false;
  /** True while the page's args drive the figure: the moves it asks for are the page's, not the reader's. */
  let driving = false;
  const drive = (run: () => void): void => {
    driving = true;
    try {
      run();
    } finally {
      driving = false;
    }
  };

  /**
   * The page's run as a model, built once per run. A run the figure cannot draw is reported once (`Failed`,
   * and the console in full) and gives null: the figure keeps what it showed.
   */
  let built: { readonly trace: FigureTrace; readonly model: StepperModel | null } | null = null;
  const liveFor = (trace: FigureTrace, module: FigureModule): StepperModel | null => {
    if (built !== null && sameTrace(built.trace, trace)) return built.model;
    let model: StepperModel | null = null;
    try {
      model = liveModel(id, module, trace);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[figure] ${id}: the drawing cannot show this run: ${message}`);
      emit({ _tag: "Failed", reason: "live", message });
    }
    built = { trace, model };
    return model;
  };

  // The first frame: the server's (kept by hydration), else written now from the same args.
  if (host.querySelector(".fig-root") === null) {
    if (host.firstElementChild !== null) throw new Error(`[figure] ${id}: the host holds something other than a figure: ${host.firstElementChild.tagName}`);
    const parts = providedParts(id);
    const module = loadedFigureModule(id);
    // The page's run is posed now if the figure's chunk is in; else the figure's own run holds the box until it is.
    const live = first.live === undefined ? null : parts !== null && module !== null ? (liveFor(first.live, module) ?? "pending") : "pending";
    host.innerHTML = figureFrameHtml(servedOf(first), parts, live);
  }
  const root = host.querySelector<HTMLElement>(".fig-root");
  if (root === null) throw new Error(`[figure] ${id}: the host holds no .fig-root`);
  if (root.dataset.figure !== id) throw new Error(`[figure] ${id}: the host holds the card of "${root.dataset.figure}"`);
  if ((root.dataset.plate === "none") !== (first.plate === false)) throw new Error(`[figure] ${id}: the host holds a ${root.dataset.plate === "none" ? "bare stage" : "card"}, the args ask for ${first.plate === false ? "a bare stage" : "a card"}`);
  const stage = root.querySelector<HTMLElement>("[data-stage]");
  if (stage === null) throw new Error(`[figure] ${id}: the figure has no stage`);

  const fail = (error: unknown): void => {
    if (destroyed) return;
    loading = false;
    host.setAttribute("data-figure-error", "");
    // The reader gets plain words; the raw cause (a file, a URL) goes to the console and the event only.
    const { words, detail } = describeFailure(error);
    stage.insertAdjacentHTML(
      "beforeend",
      `<div class="fig-error" role="alert"><p>The drawing did not load. ${escapeHtml(words)}</p>` +
        `<button type="button" class="ui-btn ui-btn--line fig-reload">Reload</button></div>`,
    );
    stage.querySelector(".fig-reload")?.addEventListener("click", () => window.location.reload());
    console.error(`[figure] ${id}: the drawing did not load`, error);
    emit({ _tag: "Failed", reason: "load", message: detail });
  };

  /** The models to mount with: the page's run (if any) else the figure's own. Null: the run cannot be drawn. */
  const modelsFor = (parts: FigureParts, module: FigureModule | null, trace: FigureTrace | undefined): FigureParts["models"] | null => {
    if (trace === undefined) return parts.models;
    if (module === null) throw new Error(`[figure] ${id}: a live run needs the figure's module`);
    const model = liveFor(trace, module);
    return model === null ? null : { default: model };
  };

  const start = (parts: FigureParts, module: FigureModule | null): void => {
    if (destroyed || controller !== null) return;
    loading = false;
    const models = modelsFor(parts, module, args.live);
    if (models === null) return;
    const count = (args.variant === "fixed" ? models.fixed : models.default)?.count ?? models.default.count;
    // A reserved stage gets the art: its label in the card's terms (it was built in the default).
    const terms = args.terms ?? DEFAULT_TERMS;
    const art = terms === DEFAULT_TERMS ? parts.art : { ...parts.art, svg: relabelSvg(parts.art.svg, cardInTerms(parts.card, terms).label) };
    const mounted = mountFigure(root, {
      art,
      models,
      terms,
      ...(args.variant !== undefined ? { variant: args.variant } : {}),
      ...(args.step !== undefined ? { initialStep: Math.min(args.step, count - 1) } : {}),
      onStep: (step) => emit({ _tag: "Stepped", step, by: driving ? "page" : "reader" }),
      onLanded: (step) => emit({ _tag: "Landed", step }),
      onVariant: (variant, step) => emit({ _tag: "ChangedVariant", variant, step }),
      // The step list the page draws beside the figure (src/figures/steps.ts) says the step it was pressed on.
      speaksForItself: (focused) => focused?.closest(`[data-figure-steps="${id}"]`) != null,
    });
    controller = mounted;
    host.removeAttribute("data-figure-error");
    emit({ _tag: "Ready", step: mounted.step(), count: mounted.count(), variant: mounted.variant() });
  };

  const load = (): void => {
    if (loading || controller !== null || destroyed) return;
    loading = true;
    observer?.disconnect();
    observer = null;
    const wanted = args.live !== undefined;
    Promise.all([loadFigureParts(id), wanted ? loadFigureModule(id) : Promise.resolve(null)]).then(([parts, module]) => {
      if (destroyed) return;
      start(parts, module);
    }, fail);
  };

  // When to mount: the drawing at hand now, else load it (near: when the host comes within `margin` px).
  const reserved = stage.querySelector("[data-reserve]") !== null || stage.querySelector("svg") === null;
  const parts = providedParts(id);
  const module = loadedFigureModule(id);
  if (!reserved && parts !== null && (first.live === undefined || module !== null)) start(parts, module);
  else if (first.load !== "near") load();
  else {
    observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && load(), { rootMargin: `${options.margin ?? 600}px 0px` });
    observer.observe(host);
  }

  return {
    update: (next) => {
      if (destroyed) return;
      checkFigureArgs(servedOf(next), next.live !== undefined);
      for (const key of IDENTITY) if (next[key] !== args[key]) throw new Error(`[figure] ${id}: "${key}" changed from ${JSON.stringify(args[key])} to ${JSON.stringify(next[key])}: key a new host instead`);
      const previous = args;
      args = next;
      const mounted = controller;
      if (mounted === null) {
        // Not mounted yet: the latest args are used when it mounts. A figure that could not draw the last run
        // (its chunk is in, nothing is loading) tries the new one now.
        const parts = providedParts(id);
        const module = loadedFigureModule(id);
        if (!loading && parts !== null && (next.live === undefined || module !== null) && built !== null) start(parts, module);
        return;
      }
      drive(() => {
        if (!sameTrace(previous.live, next.live)) {
          if (next.live === undefined) throw new Error(`[figure] ${id}: a live run cannot be taken away: key a new host`);
          const module = loadedFigureModule(id);
          const parts = providedParts(id);
          if (module === null || parts === null) throw new Error(`[figure] ${id}: mounted without its chunk`);
          const models = modelsFor(parts, module, next.live);
          if (models === null) return;
          mounted.setModel(models.default, { step: Math.min(next.step ?? models.default.count - 1, models.default.count - 1), instant: true });
          return;
        }
        if (next.variant !== undefined && next.variant !== mounted.variant()) mounted.setVariant(next.variant);
        if (next.step !== undefined && next.step !== mounted.step()) {
          mounted.pause();
          mounted.goTo(next.step);
        }
      });
    },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      observer?.disconnect();
      observer = null;
      controller?.destroy();
      controller = null;
    },
  };
}
