/**
 * Captures the golden pages: every route's served document from a running Worker, as the page
 * owners' parity baseline (test/pages.test.ts compares the site with them).
 *
 *   bun scripts/golden/capture.ts http://127.0.0.1:8872 test/golden
 *
 * Point it at the Worker (alchemy dev, or the Bun edge harness) built from the baseline commit, never
 * at the branch under test. It writes `<name>.html` per route, `share.json` (the share it created, so a
 * test can serve the same record) and `manifest.json` (name, path, status, and the commit it read).
 * A route that answers with another status than the manifest expects stops the capture.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { LEARN_CHAPTER_SLUGS, type ShareRecord } from "../../src/contracts.ts";
import { DOCS_CATALOG } from "../../src/content/docs/index.ts";

const [base, out, commit] = process.argv.slice(2);
if (base === undefined || out === undefined || commit === undefined) {
  throw new Error("usage: bun scripts/golden/capture.ts <worker base URL> <output dir> <baseline commit>");
}

/** The share every golden run creates: same content, so the same id (ids are content hashes). */
const SHARE = {
  title: "Golden share",
  spec: "---- MODULE GoldenShare ----\nVARIABLE x\nInit == x = 0\nNext == x < 3 /\\ x' = x + 1\nSafe == x <= 3\n====\n",
  cfg: "INIT Init\nNEXT Next\nINVARIANT Safe\n",
  flags: { deadlock: false, symbolic: false, symmetry: false },
} as const;

interface Entry {
  readonly name: string;
  readonly path: string;
  readonly status: 200 | 404;
}

const created = await fetch(new URL("/api/share", base), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(SHARE) });
if (created.status !== 201) throw new Error(`POST /api/share returned ${created.status}: ${await created.text()}`);
const { id } = (await created.json()) as { readonly id: string };
const record = (await (await fetch(new URL(`/api/share/${id}`, base))).json()) as ShareRecord;

const routes: ReadonlyArray<Entry> = [
  { name: "home", path: "/", status: 200 },
  { name: "downloads", path: "/downloads", status: 200 },
  { name: "docs", path: "/docs", status: 200 },
  ...DOCS_CATALOG.map((doc): Entry => ({ name: `docs-${doc.quadrant}-${doc.slug}`, path: doc.path, status: 200 })),
  { name: "learn", path: "/learn", status: 200 },
  ...LEARN_CHAPTER_SLUGS.map((slug): Entry => ({ name: `learn-${slug}`, path: `/learn/${slug}`, status: 200 })),
  { name: "playground", path: "/playground", status: 200 },
  { name: "playground-preset-lease", path: "/playground?preset=lease", status: 200 },
  { name: "playground-preset-last-ticket", path: "/playground?preset=last-ticket", status: 200 },
  { name: `p-${id}`, path: `/p/${id}`, status: 200 },
  { name: "not-found", path: "/nonexistent-page", status: 404 },
];

mkdirSync(out, { recursive: true });
for (const route of routes) {
  const res = await fetch(new URL(route.path, base), { headers: { accept: "text/html" } });
  if (res.status !== route.status) throw new Error(`${route.path} answered ${res.status}, expected ${route.status}`);
  writeFileSync(join(out, `${route.name}.html`), await res.text());
}
writeFileSync(join(out, "share.json"), `${JSON.stringify(record, null, 2)}\n`);
writeFileSync(join(out, "manifest.json"), `${JSON.stringify({ commit, routes }, null, 2)}\n`);
console.log(`captured ${routes.length} routes from ${base} (${commit}) into ${out}`);
