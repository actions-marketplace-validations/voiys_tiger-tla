/**
 * The golden pages (test/golden, captured by scripts/golden/capture.ts from the baseline Worker) and the
 * same routes served in-process by this branch, cut into the regions a page owner compares.
 *
 *   const golden = regionsOf(goldenHtml("docs-reference-cli"));
 *   const served = regionsOf((await serve("/docs/reference/cli")).html);
 *   expect(served.page).toBe(golden.page);
 *
 * Regions: `head` (what the Worker writes into the head: title, meta, canonical, alternates, JSON-LD),
 * `header`, `page` (inside main#page-host) and `footer`. Both sides drop what is not the page's own:
 * build asset tags (hashed in the golden, source paths here), HTML comments (Effect UI's hydration
 * markers), the origin, and the `<tiger-legacy>` host a page not yet ported sits in.
 *
 * Markup is compared as HTML, not as bytes: each tag's attributes are sorted (the tree and Effect UI
 * write them in different orders) and `name=""` is the bare `name` (Effect UI writes a boolean attribute
 * bare). `rel="external"` is dropped: Effect UI's BrowserRouter needs it on a link to a site file
 * (`/skill.md`, `/specs/*.tla`) that its catch-all route would otherwise catch (src/ui/kit.ts `link`).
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

export const goldenManifest = (): { readonly commit: string; readonly routes: ReadonlyArray<GoldenRoute> } =>
  JSON.parse(readFileSync(join(GOLDEN_DIR, "manifest.json"), "utf8")) as { readonly commit: string; readonly routes: ReadonlyArray<GoldenRoute> };

export const goldenShare = (): ShareRecord => JSON.parse(readFileSync(join(GOLDEN_DIR, "share.json"), "utf8")) as ShareRecord;

export const goldenHtml = (name: string): string => readFileSync(join(GOLDEN_DIR, `${name}.html`), "utf8");

/** The route served by this branch's Worker code, in-process: the page shell (index.html) with the route's meta and body. */
export const serve = async (path: string): Promise<{ readonly status: number; readonly html: string }> => {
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
  const edge: EdgeContext = { request: new Request(url, { headers: { accept: "text/html" } }), url, env, ctx: {} as EdgeContext["ctx"], origin: ORIGIN };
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

const START_TAG = /<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'>/=]+(?:="[^"]*")?)*)\s*(\/?)>/g;
const ATTRIBUTE = /([^\s"'>/=]+)(?:="([^"]*)")?/g;

/** Every start tag with its attributes sorted, `name=""` bare, and no `rel="external"`. */
export const canonicalMarkup = (html: string): string =>
  withoutComments(html).replace(START_TAG, (_tag, name: string, attributes: string, selfClosing: string) => {
    const pairs = [...attributes.matchAll(ATTRIBUTE)]
      .map((match) => ({ name: match[1] ?? "", value: match[2] ?? "" }))
      .filter((attribute) => !(attribute.name === "rel" && attribute.value === "external"))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const written = pairs.map((attribute) => (attribute.value === "" ? attribute.name : `${attribute.name}="${attribute.value}"`));
    return `<${name}${written.map((attribute) => ` ${attribute}`).join("")}${selfClosing}>`;
  });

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

/** A page not ported yet is served inside its host; the host is the App's, the markup inside is the page's. */
const unhost = (page: string): string => {
  const hosted = /^<tiger-legacy data-page="[a-z]+">([\s\S]*)<\/tiger-legacy>$/.exec(page);
  return hosted === null ? page : (hosted[1] ?? "");
};

export const regionsOf = (html: string): Regions => {
  const body = canonicalMarkup(between(html, /<body>/, "</body>", "body"));
  return {
    head: headOf(html),
    header: outer(body, /<header class="site-header">/, "</header>", "site header"),
    page: unhost(between(body, /<main [^>]*id="page-host"[^>]*>/, "</main>", "main#page-host")),
    footer: outer(body, /<footer class="site-footer">/, "</footer>", "site footer"),
  };
};

/**
 * The kit's own attributes: state and styling hooks its parts write (effect/ui/kit, e.g. Tabs: "every
 * part: `data-orientation` and `data-activation-direction`"). The site's CSS keys on none of them (its
 * `[data-active="true"]` and `[data-hidden="true"]` are its own, on other elements). Add one here when
 * a ported page uses a kit part that writes another, and say which part in the commit.
 */
export const KIT_ATTRIBUTES: ReadonlySet<string> = new Set([
  "data-orientation",
  "data-activation-direction",
  "data-active",
  "data-hidden",
  "data-index",
  "data-disabled",
  "data-starting-style",
  "data-ending-style",
]);

/** behaviors.ts wiring the tree carries; a ported page's controls are its components instead. */
const BEHAVIOR_ATTRIBUTES: ReadonlySet<string> = new Set(["data-action", "data-action-arg"]);

/** Attributes whose value is an id or a list of ids: the kit names its parts by instance path. */
const ID_ATTRIBUTES: ReadonlySet<string> = new Set(["id", "for", "aria-controls", "aria-labelledby", "aria-describedby", "aria-owns", "aria-activedescendant"]);

/**
 * A ported page against its golden: the same elements, classes, text and ARIA, apart from what the
 * port changes by design (kit attributes, behaviors.ts wiring, the kit's ids). Ids are blanked here;
 * `danglingIdrefs` checks the served page's links between them separately.
 */
export const portedMarkup = (canonical: string): string =>
  canonical.replace(START_TAG, (_tag, name: string, attributes: string, selfClosing: string) => {
    const written = [...attributes.matchAll(ATTRIBUTE)]
      .map((match) => ({ name: match[1] ?? "", value: match[2] }))
      .filter((attribute) => !KIT_ATTRIBUTES.has(attribute.name) && !BEHAVIOR_ATTRIBUTES.has(attribute.name))
      .map((attribute) => (ID_ATTRIBUTES.has(attribute.name) ? `${attribute.name}="#"` : attribute.value === undefined ? attribute.name : `${attribute.name}="${attribute.value}"`));
    return `<${name}${written.map((attribute) => ` ${attribute}`).join("")}${selfClosing}>`;
  });

/** Every id an ARIA attribute or a label points to that the document does not have. */
export const danglingIdrefs = (html: string): ReadonlyArray<string> => {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
  const refs = [...html.matchAll(/\s(?:for|aria-controls|aria-labelledby|aria-describedby|aria-owns|aria-activedescendant)="([^"]+)"/g)].flatMap((match) => (match[1] ?? "").split(/\s+/));
  return refs.filter((ref) => ref !== "" && !ids.has(ref));
};

/** Whether the served page is a page not ported yet (its markup is the golden's, exactly). */
export const isHosted = (html: string): boolean => /<main [^>]*id="page-host"[^>]*>(?:<!--[\s\S]*?-->)*<tiger-legacy data-page=/.test(html);
