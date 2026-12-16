/**
 * The golden pages (test/golden, captured by scripts/golden/capture.ts from a running Worker) and the
 * same routes served in-process by this branch, cut into the regions a test compares.
 *
 *   const golden = regionsOf(goldenHtml("docs-reference-cli"));
 *   const served = regionsOf((await serve("/docs/reference/cli")).html);
 *   expect(served.page).toBe(golden.page);
 *
 * Regions: `head` (what the Worker writes into the head: title, meta, canonical, alternates, JSON-LD),
 * `header`, `page` (inside main#page-host) and `footer`, compared as bytes. Both sides drop only what
 * is not the page's own: build asset tags (hashed in the golden, source paths here), HTML comments
 * (Effect UI's hydration markers), and the origin.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { parseSitePath, type EdgeContext, type ShareRecord, type WorkerEnv } from "../../src/contracts.ts";
import { injectEdgeMeta, resolveRouteMeta } from "../../src/server/seo.ts";

const SITE = join(import.meta.dir, "..", "..");
export const GOLDEN_DIR = join(SITE, "test", "golden");
/** The origin the in-process pages are served from; the golden's own is read from its manifest. */
const ORIGIN = "https://tiger-tla.test";

export interface GoldenRoute {
  readonly name: string;
  readonly path: string;
  readonly status: 200 | 404;
}

export const goldenManifest = (): { readonly routes: ReadonlyArray<GoldenRoute> } =>
  JSON.parse(readFileSync(join(GOLDEN_DIR, "manifest.json"), "utf8")) as { readonly routes: ReadonlyArray<GoldenRoute> };

export const goldenShare = (): ShareRecord => JSON.parse(readFileSync(join(GOLDEN_DIR, "share.json"), "utf8")) as ShareRecord;

export const goldenHtml = (name: string): string => readFileSync(join(GOLDEN_DIR, `${name}.html`), "utf8");

/** The route served by this branch's Worker code, in-process: the page shell (index.html) with the route's meta and body. */
export const serve = async (path: string, headers: Readonly<Record<string, string>> = {}): Promise<{ readonly status: number; readonly html: string }> => {
  const url = new URL(path, ORIGIN);
  const share = goldenShare();
  const env = {
    ASSETS: {
      fetch: async (input: Request | string | URL) => {
        const pathname = new URL(input instanceof Request ? input.url : String(input)).pathname;
        if (pathname === "/presets.js") return new Response(readFileSync(join(SITE, "public", "presets.js"), "utf8"));
        return new Response(`[golden] the page asked ASSETS for ${pathname}`, { status: 500 });
      },
    },
    SHARES_KV: { get: async (key: string) => (key.endsWith(share.id) ? share : null) },
  } as unknown as WorkerEnv;
  const edge: EdgeContext = { request: new Request(url, { headers: { accept: "text/html", ...headers } }), url, env, ctx: {} as EdgeContext["ctx"], origin: ORIGIN };
  const meta = await resolveRouteMeta(edge, parseSitePath(url.pathname, url.search));
  return { status: meta.status, html: injectEdgeMeta(readFileSync(join(SITE, "index.html"), "utf8"), meta, ORIGIN) };
};

export interface Regions {
  readonly head: string;
  readonly header: string;
  readonly page: string;
  readonly footer: string;
}

const between = (html: string, open: RegExp, close: string, what: string): string => {
  const start = open.exec(html);
  if (start === null) throw new Error(`[golden] the document has no ${what}`);
  const from = start.index + start[0].length;
  const end = html.lastIndexOf(close);
  if (end < from) throw new Error(`[golden] the document's ${what} is not closed`);
  return html.slice(from, end);
};

const outer = (html: string, open: RegExp, close: string, what: string): string => {
  const start = open.exec(html);
  if (start === null) throw new Error(`[golden] the document has no ${what}`);
  const end = html.indexOf(close, start.index);
  if (end === -1) throw new Error(`[golden] the document's ${what} is not closed`);
  return html.slice(start.index, end + close.length);
};

const withoutComments = (html: string): string => html.replace(/<!--[\s\S]*?-->/g, "");

/** The site's own origin on either side: the golden's local Worker, and the in-process one here. */
const SITE_ORIGINS = /https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?|https:\/\/tiger-tla\.test/g;

/** The head's own tags: build assets (hashed or source paths) and the static theme script are not the page's. */
const headOf = (html: string): string =>
  withoutComments(between(html, /<head>/, "</head>", "head"))
    .replace(/<script>[\s\S]*?<\/script>/, "")
    .replace(/<script type="module"[^>]*><\/script>/g, "")
    .replace(/<link [^>]*href="\/(?:assets|src)\/[^"]*"[^>]*>/g, "")
    .replace(SITE_ORIGINS, "ORIGIN")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join("\n");

export const regionsOf = (html: string): Regions => {
  const body = withoutComments(between(html, /<body>/, "</body>", "body"));
  return {
    head: headOf(html),
    header: outer(body, /<header class="site-header">/, "</header>", "site header"),
    page: between(body, /<main [^>]*id="page-host"[^>]*>/, "</main>", "main#page-host"),
    footer: outer(body, /<footer class="site-footer">/, "</footer>", "site footer"),
  };
};

/** Every id an ARIA attribute or a label points to that the document does not have. */
export const danglingIdrefs = (html: string): ReadonlyArray<string> => {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
  const refs = [...html.matchAll(/\s(?:for|aria-controls|aria-labelledby|aria-describedby|aria-owns|aria-activedescendant)="([^"]+)"/g)].flatMap((match) => (match[1] ?? "").split(/\s+/));
  return refs.filter((ref) => ref !== "" && !ids.has(ref));
};

