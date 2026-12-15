/**
 * Every real figure: id -> lazy loaders (each figure is its own chunk, fetched only where it is shown).
 * Add one line per figure; the id is its directory name. figures.test.ts fails if a `src/figures/<id>/build.ts`
 * exists without an entry here, or an entry has no directory. Fixtures are never registered.
 */
import type { CardMeta, FigureArt, FigureDef, FigureModels } from "./runtime/types.ts";

export interface FigureModule {
  readonly MODELS: FigureModels;
  readonly CARD: CardMeta;
  /** Present for trace-driven figures (most); figures stepped by their own data export only MODELS. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- views differ per figure; checked by figures.test.ts
  readonly FIGURE?: FigureDef<any>;
}

export interface FigureEntry {
  readonly art: () => Promise<FigureArt>;
  readonly module: () => Promise<FigureModule>;
}

export const FIGURES: Readonly<Record<string, FigureEntry>> = {
  // REGISTER:lease (owner of src/figures/lease/ replaces this whole line with its entry, e.g.)
  //   lease: { art: () => import("./lease/lease.art.ts").then((m) => m.ART), module: () => import("./lease/model.ts") },
  // REGISTER:checker (owner of src/figures/checker/ replaces this whole line with its entry, e.g.)
  //   checker: { art: () => import("./checker/checker.art.ts").then((m) => m.ART), module: () => import("./checker/model.ts") },
  // REGISTER:oracle (owner of src/figures/oracle/ replaces this whole line with its entry, e.g.)
  //   oracle: { art: () => import("./oracle/oracle.art.ts").then((m) => m.ART), module: () => import("./oracle/model.ts") },
  // REGISTER:oversell (owner of src/figures/oversell/ replaces this whole line with its entry, e.g.)
  //   oversell: { art: () => import("./oversell/oversell.art.ts").then((m) => m.ART), module: () => import("./oversell/model.ts") },
};
