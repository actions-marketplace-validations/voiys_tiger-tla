/**
 * Where figures live, for the build scripts and figures.test.ts (Node/Bun only, never bundled).
 *   src/figures/<id>/build.ts                    real figures (must be in registry.ts)
 *   src/figures/runtime/__fixtures__/<id>/build.ts  fixtures (tests and the copy-paste skeleton; never registered)
 *   src/figures/<id>/spec/                       example specs; traced by `bun run traces` with or without a build.ts
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export const FIGURES_DIR = join(import.meta.dir, "..");
export const FIXTURES_DIR = join(FIGURES_DIR, "runtime", "__fixtures__");
const NOT_FIGURES = new Set(["kit", "runtime", "build"]);

export interface FigureDir {
  readonly id: string;
  readonly dir: string;
  readonly fixture: boolean;
}

const dirsIn = (root: string, fixture: boolean, skip: ReadonlySet<string>, keep: (dir: string) => boolean): FigureDir[] =>
  existsSync(root)
    ? readdirSync(root)
        .filter((name) => !skip.has(name) && statSync(join(root, name)).isDirectory() && keep(join(root, name)))
        .sort()
        .map((id) => ({ id, dir: join(root, id), fixture }))
    : [];
const hasBuild = (dir: string): boolean => existsSync(join(dir, "build.ts"));

/** Figures: folders with a build.ts (real ones, then fixtures). Every real one must be registered. */
export function figureDirs({ fixtures = true }: { fixtures?: boolean } = {}): FigureDir[] {
  return [...dirsIn(FIGURES_DIR, false, NOT_FIGURES, hasBuild), ...(fixtures ? dirsIn(FIXTURES_DIR, true, new Set(), hasBuild) : [])];
}

/**
 * Everything `bun run traces` generates for: folders with a `spec/` directory (example specs with no
 * figure yet included), a build.ts or a data.build.ts. Not all of them are figures.
 */
export function traceDirs({ fixtures = true }: { fixtures?: boolean } = {}): FigureDir[] {
  const keep = (dir: string): boolean => hasBuild(dir) || existsSync(join(dir, "data.build.ts")) || (existsSync(join(dir, "spec")) && statSync(join(dir, "spec")).isDirectory());
  return [...dirsIn(FIGURES_DIR, false, NOT_FIGURES, keep), ...(fixtures ? dirsIn(FIXTURES_DIR, true, new Set(), keep) : [])];
}

export function findFigure(id: string): FigureDir {
  const found = figureDirs().find((figure) => figure.id === id);
  if (!found) throw new Error(`no figure "${id}" (looked in src/figures/<id>/build.ts and runtime/__fixtures__/<id>/build.ts)`);
  return found;
}
