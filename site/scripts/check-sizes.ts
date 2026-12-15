/**
 * The first-load budget, run after `vite build` (package.json `build`): the entry chunk that every page,
 * the 404 included, loads before anything else. It fails the build when the entry passes its budget, so
 * a static import that drags a page, the docs, the Markdown parser or the ⌘K search back into it is
 * caught where it happens. test/worker-graph.test.ts names what the entry may not reach.
 *
 *   bun scripts/check-sizes.ts            // after vite build: reads dist/
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

/** gzip -9 bytes. The entry measured 143.9 kB when this budget was set; the old site loaded 145.6 kB in all on /downloads. */
const ENTRY_BUDGET = 150_000;

const DIST = join(import.meta.dir, "..", "dist");
const html = readFileSync(join(DIST, "index.html"), "utf8");
const entry = /<script type="module"[^>]*src="\/(assets\/[^"]+\.js)"/.exec(html)?.[1];
if (entry === undefined) throw new Error("[sizes] dist/index.html has no module script: run vite build first");
const bytes = readFileSync(join(DIST, entry));
const gzip = gzipSync(bytes, { level: 9 }).length;
const kb = (n: number): string => `${(n / 1000).toFixed(1)} kB`;
console.log(`[sizes] entry ${entry}: ${kb(bytes.length)} raw, ${kb(gzip)} gzip (budget ${kb(ENTRY_BUDGET)})`);
if (gzip > ENTRY_BUDGET) {
  throw new Error(`[sizes] the entry chunk is ${kb(gzip)} gzip, over its ${kb(ENTRY_BUDGET)} budget: find the static import that pulled a page, the docs, the Markdown parser or a lazy part back in (test/worker-graph.test.ts)`);
}
