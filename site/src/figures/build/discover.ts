/**
 * Where figures live, for the build scripts and figures.test.ts (Node/Bun only, never bundled).
 *   src/figures/<id>/build.ts                    real figures (must be in registry.ts)
 *   src/figures/runtime/__fixtures__/<id>/build.ts  fixtures (tests and the copy-paste skeleton; never registered)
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

const figuresIn = (root: string, fixture: boolean, skip: ReadonlySet<string>): FigureDir[] =>
  existsSync(root)
    ? readdirSync(root)
        .filter((name) => !skip.has(name) && statSync(join(root, name)).isDirectory() && existsSync(join(root, name, "build.ts")))
        .sort()
        .map((id) => ({ id, dir: join(root, id), fixture }))
    : [];

export function figureDirs({ fixtures = true }: { fixtures?: boolean } = {}): FigureDir[] {
  return [...figuresIn(FIGURES_DIR, false, NOT_FIGURES), ...(fixtures ? figuresIn(FIXTURES_DIR, true, new Set()) : [])];
}

export function findFigure(id: string): FigureDir {
  const found = figureDirs().find((figure) => figure.id === id);
  if (!found) throw new Error(`no figure "${id}" (looked in src/figures/<id>/build.ts and runtime/__fixtures__/<id>/build.ts)`);
  return found;
}
