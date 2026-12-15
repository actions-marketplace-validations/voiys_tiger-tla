/**
 * Captures golden pages: a route's served document from a running Worker (the Bun edge harness, or
 * alchemy dev), the snapshot test/pages.test.ts compares the site with.
 *
 *   bun scripts/golden/capture.ts http://127.0.0.1:8871 test/golden app home docs docs-reference-cli
 *   bun scripts/golden/capture.ts http://127.0.0.1:8871 test/golden app            // every route
 *
 * The third argument is the source each captured entry records in `manifest.json`: `app` for the new
 * app's own render (point it at this branch, once the route's owner reported parity with the old site);
 * a commit for a capture of another build. Name routes to capture only those; the others keep their
 * files and entries. It writes `<name>.html` per route and `manifest.json` (name, path, status, source);
 * when it captures the share route it creates the share (same content, so the same id) and writes
 * `share.json`, so a test can serve the same record. A route that answers with another status than its
 * entry says stops the capture.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { LEARN_CHAPTER_SLUGS, type ShareRecord } from "../../src/contracts.ts";
import { DOCS_CATALOG } from "../../src/content/docs/index.ts";

const [base, out, source, ...only] = process.argv.slice(2);
if (base === undefined || out === undefined || source === undefined) {
  throw new Error("usage: bun scripts/golden/capture.ts <worker base URL> <output dir> <source: app | a commit> [route names...]");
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
  readonly source: string;
}

const wantsShare = only.length === 0 || only.some((name) => name.startsWith("p-"));
let shareId: string | null = null;
if (wantsShare) {
  const created = await fetch(new URL("/api/share", base), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(SHARE) });
  if (created.status !== 201) throw new Error(`POST /api/share returned ${created.status}: ${await created.text()}`);
  shareId = ((await created.json()) as { readonly id: string }).id;
  const record = (await (await fetch(new URL(`/api/share/${shareId}`, base))).json()) as ShareRecord;
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "share.json"), `${JSON.stringify(record, null, 2)}\n`);
}

const routes: ReadonlyArray<Omit<Entry, "source">> = [
  { name: "home", path: "/", status: 200 },
  { name: "downloads", path: "/downloads", status: 200 },
  { name: "docs", path: "/docs", status: 200 },
  ...DOCS_CATALOG.map((doc) => ({ name: `docs-${doc.quadrant}-${doc.slug}`, path: doc.path, status: 200 as const })),
  { name: "learn", path: "/learn", status: 200 },
  ...LEARN_CHAPTER_SLUGS.map((slug) => ({ name: `learn-${slug}`, path: `/learn/${slug}`, status: 200 as const })),
  { name: "playground", path: "/playground", status: 200 },
  { name: "playground-preset-lease", path: "/playground?preset=lease", status: 200 },
  { name: "playground-preset-last-ticket", path: "/playground?preset=last-ticket", status: 200 },
  ...(shareId === null ? [] : [{ name: `p-${shareId}`, path: `/p/${shareId}`, status: 200 as const }]),
  { name: "not-found", path: "/nonexistent-page", status: 404 },
];

const unknown = only.filter((name) => !name.startsWith("p-") && !routes.some((route) => route.name === name));
if (unknown.length > 0) throw new Error(`unknown route names: ${unknown.join(", ")}`);
const chosen = only.length === 0 ? routes : routes.filter((route) => only.includes(route.name) || (route.name.startsWith("p-") && only.some((name) => name.startsWith("p-"))));

const manifestPath = join(out, "manifest.json");
const previous: ReadonlyArray<Entry> = existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, "utf8")) as { readonly routes: ReadonlyArray<Entry> }).routes : [];

mkdirSync(out, { recursive: true });
for (const route of chosen) {
  const res = await fetch(new URL(route.path, base), { headers: { accept: "text/html" } });
  if (res.status !== route.status) throw new Error(`${route.path} answered ${res.status}, expected ${route.status}`);
  writeFileSync(join(out, `${route.name}.html`), await res.text());
}
const captured = new Map(chosen.map((route) => [route.name, { ...route, source }] as const));
const merged = [...previous.map((entry) => captured.get(entry.name) ?? entry), ...[...captured.values()].filter((entry) => !previous.some((p) => p.name === entry.name))];
writeFileSync(manifestPath, `${JSON.stringify({ routes: merged }, null, 2)}\n`);
console.log(`captured ${chosen.length} routes from ${base} as "${source}" into ${out}`);
