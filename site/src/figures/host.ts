/**
 * One way to put a figure on a page, in the browser and in the Worker's no-JS HTML alike. DOM-free at
 * module scope (the Worker may import it; only `mountFigureHost` touches the DOM).
 *
 *   const node = figureHostTree("oversell", { fig: "Fig 1" });   // src/ui tree: keyed div[data-mount="figure:oversell"]
 *   toHtml(node)                                                // Worker: the card, posed at the last step, no script
 *   toFoldkit(h, node, { mount: (name) => name.startsWith("figure:") ? h.OnMount(MountFigure()) : fail(name) })
 *   // MountFigure: Effect.acquireRelease(Effect.sync(() => mountFigureHost(host)), (m) => Effect.sync(() => m.destroy()))
 *
 * `mountFigureHost` reads the id from the host, takes the figure's model and art from the modules
 * static.ts already holds (the host's markup came from them, so they are in the same chunk: nothing to
 * fetch, and the registry's lazy chunks would be dead weight) and upgrades the card that is already
 * there: nothing is re-rendered, nothing moves. Safe to call whenever the host is in the DOM;
 * `destroy()` is idempotent.
 */
import { el, trusted, type UiElement } from "../ui/tree.ts";
import { mountFigure, type FigureController } from "./runtime/mount.ts";
import { isFigureId, staticFigureCardHtml, type FigureId, type StaticFigureOptions } from "./static.ts";
import { READY } from "./static.gen.ts";

/** A keyed `div.fig-host[data-mount="figure:<id>"]` holding `staticFigureCardHtml(id, opts)` as trusted markup. Throws if not ready. */
export function figureHostTree(id: FigureId, opts: StaticFigureOptions = {}): UiElement {
  return el("div", { class: "fig-host", "data-mount": `figure:${id}`, key: `figure:${id}`, inner: trusted(staticFigureCardHtml(id, opts)) });
}

export interface FigureHostHandle {
  readonly destroy: () => void;
}

/** Mounts the stepper on the card inside a `figureHostTree` host. Throws on a host that is not one. */
export function mountFigureHost(host: HTMLElement): FigureHostHandle {
  const mount = host.dataset.mount ?? "";
  const id = mount.startsWith("figure:") ? mount.slice("figure:".length) : "";
  if (!isFigureId(id)) throw new Error(`[figure] mountFigureHost: host has data-mount="${mount}", expected figure:<id>`);
  const root = host.querySelector<HTMLElement>(".fig-root");
  if (!root) throw new Error(`[figure] mountFigureHost(${id}): the host holds no .fig-root (render it with figureHostTree)`);
  if (root.dataset.figure !== id) throw new Error(`[figure] mountFigureHost(${id}): the card inside is "${root.dataset.figure}"`);
  const figure = READY[id];
  if (!figure) throw new Error(`[figure] mountFigureHost(${id}): not ready (no art or model in static.gen.ts), so figureHostTree cannot have rendered it`);
  let controller: FigureController | null = mountFigure(root, { art: figure.art, models: figure.models });
  return {
    destroy: () => {
      controller?.destroy();
      controller = null;
    },
  };
}
