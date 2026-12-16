/**
 * What each side bundles. The Worker: every module src/worker.ts reaches, static and dynamic imports
 * alike (the bundler follows `import()` too); no browser-only module and no framework but Effect UI.
 * The browser: nothing of the Worker's (src/server, the figure filler with every drawing).
 */
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const SRC = join(import.meta.dir, "..", "src");
const IMPORT = /(?:import|export)\s[^"';]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|import\s*["']([^"']+)["']/g;

const graphFrom = (entry: string, dynamic = true): { readonly files: ReadonlySet<string>; readonly packages: ReadonlySet<string> } => {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    // Comments can quote imports; type-only imports are erased and never bundled.
    const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const match of code.matchAll(IMPORT)) {
      if (/^(?:import|export)\s+type\s/.test(match[0])) continue;
      if (!dynamic && match[2] !== undefined) continue;
      const spec = match[1] ?? match[2] ?? match[3] ?? "";
      if (!spec.startsWith(".")) {
        packages.add(spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : (spec.split("/")[0] ?? spec));
        continue;
      }
      const target = resolve(dirname(file), spec);
      if (/\.(css|bin|wasm|txt)$/.test(target)) continue;
      if (!existsSync(target)) throw new Error(`[worker-graph] ${file} imports ${spec}, which does not exist`);
      queue.push(target);
    }
  }
  return { files, packages };
};

test("the Worker reaches no browser entry and no UI framework but effect", () => {
  const { files, packages } = graphFrom(join(SRC, "worker.ts"));
  expect(files.size).toBeGreaterThan(50);
  expect([...packages].filter((name) => /^(?:@?[a-z-]*fold[a-z-]*|react|preact|vue|solid-js|lit)(?:\/|$)/.test(name))).toEqual([]);
  expect(files.has(join(SRC, "entry.ts"))).toBe(false);
});

test("the browser reaches no Worker-only module: nothing under src/server, no figure filler", () => {
  const { files } = graphFrom(join(SRC, "entry.ts"));
  expect(files.size).toBeGreaterThan(50);
  const workerOnly = [...files].filter((file) => file.startsWith(join(SRC, "server") + "/") || file === join(SRC, "figures", "fill.ts") || file === join(SRC, "worker.ts"));
  expect(workerOnly.map((file) => file.slice(SRC.length + 1))).toEqual([]);
});

test("the entry chunk carries the shell alone: no page, no docs content, no Markdown parser, no spec text, no lazy part", () => {
  // Static imports only: what every page, the 404 included, loads first (scripts/check-sizes.ts holds its size).
  const { files } = graphFrom(join(SRC, "entry.ts"), false);
  const rel = [...files].map((file) => file.slice(SRC.length + 1));
  const heavy = rel.filter(
    (file) =>
      file.startsWith("pages/") ||
      file.startsWith("content/") ||
      file.startsWith("markdown/") ||
      file === "figures/specs.gen.ts" ||
      file === "head/site.ts" ||
      file === "facts.ts" ||
      file === "components/shell/Search.ts" ||
      file === "components/shell/MenuDrawer.ts" ||
      file === "components/ui/Drawer.ts" ||
      file === "components/ui/Palette.ts" ||
      file === "components/ui/kit.ts" ||
      file === "ui/highlight.ts" ||
      file === "data/shareLive.ts" ||
      file === "data/presetLive.ts",
  );
  expect(heavy).toEqual([]);
});
