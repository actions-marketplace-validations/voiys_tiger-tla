/**
 * Where a figure's drawing and model come from, DOM-free (the Worker, the browser and the tests share it):
 *   - static.ts provides every ready figure (the Worker's fillers, previews, tests: import it once);
 *   - a page provides the one it draws in the first frame from its own static imports
 *     (`provideFigure("oversell", { art, card, models })`: that drawing lands in the page's chunk);
 *   - `loadFigureParts(id)` fetches the figure's lazy chunks (registry.ts) in the browser.
 * A figure's words and ratio are in manifest.gen.ts (small, always bundled); "ready" means it has an entry.
 */
import { MANIFEST, MANIFEST_IN_TERMS } from "./manifest.gen.ts";
import { FIGURES, type FigureModule } from "./registry.ts";
import type { FigureManifestEntry, FigureParts } from "./runtime/card.ts";
import { DEFAULT_TERMS, type FigureTerms } from "./runtime/terms.ts";

export type FigureId = "lease" | "checker" | "oracle" | "oversell" | "ticket";
export const FIGURE_IDS: ReadonlyArray<FigureId> = ["lease", "checker", "oracle", "oversell", "ticket"];
export const isFigureId = (value: string): value is FigureId => (FIGURE_IDS as ReadonlyArray<string>).includes(value);

for (const id of Object.keys(MANIFEST)) if (!isFigureId(id)) throw new Error(`[figure] manifest.gen.ts lists "${id}", which is not a FigureId: add it to FIGURE_IDS in src/figures/parts.ts`);

/** False while a figure's art or model is not in the tree yet (it is then absent from manifest.gen.ts). */
export function isFigureReady(id: FigureId): boolean {
  if (!isFigureId(id)) throw new Error(`[figure] unknown figure id ${JSON.stringify(id)}`);
  return MANIFEST[id] !== undefined;
}

/** A figure's manifest entry (viewBox, card words, every step's words) in a word set. Throws if not ready. */
export function manifestOf(id: FigureId, terms: FigureTerms = DEFAULT_TERMS): FigureManifestEntry {
  const entry = MANIFEST[id];
  if (entry === undefined) throw new Error(`[figure] "${id}" is not ready: no manifest entry (its art or model is not in the tree yet)`);
  // A figure without the word in its strings says the same in every set.
  return terms === DEFAULT_TERMS ? entry : (MANIFEST_IN_TERMS[terms]?.[id] ?? entry);
}

const provided = new Map<FigureId, FigureParts>();

/** Hands a figure's drawing and model over (static.ts for every ready figure; a page for its eager one). */
export function provideFigure(id: FigureId, parts: FigureParts): void {
  if (!isFigureReady(id)) throw new Error(`[figure] provideFigure("${id}"): not ready (no manifest entry)`);
  provided.set(id, parts);
}

/** The parts handed over or loaded so far, or null. */
export const providedParts = (id: FigureId): FigureParts | null => provided.get(id) ?? null;

const modules = new Map<FigureId, FigureModule>();

/** A figure's module if its chunk has loaded (`FIGURE` builds a model from a live run), or null. */
export const loadedFigureModule = (id: FigureId): FigureModule | null => modules.get(id) ?? null;

/** A figure's module from its lazy chunk, then kept. Browser only. */
export async function loadFigureModule(id: FigureId): Promise<FigureModule> {
  const known = modules.get(id);
  if (known !== undefined) return known;
  const entry = FIGURES[id];
  if (entry === undefined) throw new Error(`[figure] ${id} is not in registry.ts`);
  const module = await entry.module();
  modules.set(id, module);
  return module;
}

/** A figure's drawing and models: what was provided, else its lazy chunks (then kept). Browser only. */
export async function loadFigureParts(id: FigureId): Promise<FigureParts> {
  const known = provided.get(id);
  if (known !== undefined) return known;
  const entry = FIGURES[id];
  if (entry === undefined) throw new Error(`[figure] ${id} is not in registry.ts`);
  const [art, module] = await Promise.all([entry.art(), loadFigureModule(id)]);
  const parts: FigureParts = { art, card: module.CARD, models: module.MODELS };
  provided.set(id, parts);
  return parts;
}
