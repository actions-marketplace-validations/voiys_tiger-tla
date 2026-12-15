/**
 * What the Worker bundles: every module src/worker.ts reaches, static and dynamic imports alike (the
 * bundler follows `import()` too). A page's client code must not be in it: LegacyPage once imported the
 * Foldkit pages for its mount, and the Worker grew from 553 kB to 1,058 kB gzip. The client-only
 * modules are registered by entry.ts instead (src/components/legacy/loaders.ts).
 */
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const SRC = join(import.meta.dir, "..", "src");
const IMPORT = /(?:import|export)\s[^"';]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|import\s*["']([^"']+)["']/g;

const graphFrom = (entry: string): { readonly files: ReadonlySet<string>; readonly packages: ReadonlySet<string> } => {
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

test("the Worker reaches no Foldkit and no page's client-only code", () => {
  const { files, packages } = graphFrom(join(SRC, "worker.ts"));
  expect(files.size).toBeGreaterThan(50);
  expect([...packages].filter((name) => name === "foldkit" || name.startsWith("@foldkit"))).toEqual([]);
  const clientOnly = [join(SRC, "entry.ts"), join(SRC, "components", "legacy", "loaders.ts")];
  expect(clientOnly.filter((file) => files.has(file))).toEqual([]);
});
