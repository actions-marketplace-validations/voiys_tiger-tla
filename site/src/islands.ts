/**
 * SPIKE (t3/tiger-site-foldkit-spike): keeps the Worker's server-rendered Effect UI islands
 * (server/islands.ts) across the Foldkit boot, which replaces `#root` wholesale.
 *
 *   stashServedIslands(document)        // entry.ts, before Runtime.run
 *   const served = takeServedIsland("downloads")   // the page's mount(): its element and state, once
 *
 * The element is taken out of the document only when the shell replaces `#root`; the page's mount
 * puts the same element (same nodes, nothing rebuilt) into its container and hydrates it there.
 */
import type { Renderer } from "effect/ui";

const ISLAND_ATTRIBUTE = "data-island";
const ISLAND_STATE_ATTRIBUTE = "data-island-state";

export interface ServedIsland {
  readonly element: HTMLElement;
  readonly state: Renderer.State;
}

const served = new Map<string, ServedIsland>();

/** Records every island the Worker served, with its state. Throws on an island without its state. */
export const stashServedIslands = (doc: Document): void => {
  for (const element of doc.querySelectorAll<HTMLElement>(`[${ISLAND_ATTRIBUTE}]`)) {
    const name = element.getAttribute(ISLAND_ATTRIBUTE) ?? "";
    const script = doc.querySelector<HTMLScriptElement>(`[${ISLAND_STATE_ATTRIBUTE}="${name}"] > script[type="application/json"]`);
    if (script === null) throw new Error(`[islands] island "${name}" was served without its state`);
    served.set(name, { element, state: JSON.parse(script.textContent ?? "") as Renderer.State });
  }
};

/** The served island for `name`, once (a later mount of the same page builds fresh). */
export const takeServedIsland = (name: string): ServedIsland | null => {
  const island = served.get(name) ?? null;
  served.delete(name);
  return island;
};
