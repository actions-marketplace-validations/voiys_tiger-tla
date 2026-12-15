/**
 * The golden pages (test/golden, captured by scripts/golden/capture.ts from a running Worker) and the
 * same routes served in-process by this branch, cut into the regions a test compares.
 *
 *   const golden = regionsOf(goldenHtml("docs-reference-cli"));
 *   const served = regionsOf((await serve("/docs/reference/cli")).html);
 *   expect(served.page).toBe(golden.page);
 *
 * Regions: `head` (what the Worker writes into the head: title, meta, canonical, alternates, JSON-LD),
 * `header`, `page` (inside main#page-host) and `footer`. Both sides drop what is not the page's own:
 * build asset tags (hashed in the golden, source paths here), HTML comments (Effect UI's hydration
 * markers), and the origin.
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
  /** `app`: a snapshot of this app's own render (the regression check); a commit: a capture of the old site, until the route's owner reports parity. */
  readonly source: string;
}

export const goldenManifest = (): { readonly routes: ReadonlyArray<GoldenRoute> } =>
  JSON.parse(readFileSync(join(GOLDEN_DIR, "manifest.json"), "utf8")) as { readonly routes: ReadonlyArray<GoldenRoute> };

/** Where a route's golden came from: `app` (a snapshot of this app, checked by test/pages.test.ts) or the old site's commit. */
export const goldenSource = (name: string): string => {
  const route = goldenManifest().routes.find((entry) => entry.name === name);
  if (route === undefined) throw new Error(`[golden] no route named ${name} in test/golden/manifest.json`);
  return route.source;
};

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

export const regionsOf = (html: string): Regions => {
  const body = canonicalMarkup(between(html, /<body>/, "</body>", "body"));
  return {
    head: headOf(html),
    header: outer(body, /<header class="site-header">/, "</header>", "site header"),
    page: between(body, /<main [^>]*id="page-host"[^>]*>/, "</main>", "main#page-host"),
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
  // kit Toolbar's button part (the learn spec's step buttons).
  "data-focusable",
]);

/** behaviors.ts wiring the tree carries; a ported page's controls are its components instead. */
const BEHAVIOR_ATTRIBUTES: ReadonlySet<string> = new Set(["data-action", "data-action-arg"]);

/** Attributes whose value is an id or a list of ids: the kit names its parts by instance path. */
const ID_ATTRIBUTES: ReadonlySet<string> = new Set(["id", "for", "aria-controls", "aria-labelledby", "aria-describedby", "aria-owns", "aria-activedescendant"]);

/**
 * Regions drawn by their own code, compared by their own tests and by pixels, not here: an empty
 * `tiger-*` host the view leaves to a Mount (`data-first-frame="view"`: the view draws the first frame
 * beside it), and the old mount element (`div[data-mount]`, empty) such a host replaces. Canonical
 * markup (attributes sorted), so the attribute is found wherever it sits in the tag.
 */
const IMPERATIVE_HOSTS = /<(tiger-[a-z-]+)\b[^>]*\sdata-first-frame="view"[^>]*><\/\1>|<div\b[^>]*\sdata-mount="[^"]*"[^>]*><\/div>/g;

/**
 * A ported page against its golden: the same elements, classes, text and ARIA, apart from what the
 * port changes by design (kit attributes, behaviors.ts wiring, the kit's ids, empty imperative hosts,
 * a host element for the old mount element).
 * Ids are blanked here; `danglingIdrefs` checks the served page's links between them separately.
 */
/**
 * A region the server fills, in either host: the golden's `div` (the old mount element, `data-mount`)
 * and a port's `tiger-*` host (src/hostTags.ts) hold the same first frame. A host reads as a `div`, and
 * the attributes its filler reads (src/server/hosts.ts) and the old `data-mount` are the region's
 * code's, checked by its tests: the classes, ids, ARIA and the frame inside are still compared.
 */
const HOST_TAG = /<(\/?)tiger-[a-z-]+\b/g;
const HOST_INPUT_ATTRIBUTES: ReadonlySet<string> = new Set([
  "data-mount",
  "data-toy",
  "data-id-base",
  "data-figure",
  "data-fig",
  "data-load",
  "data-caption",
  "data-controls",
  "data-plate",
  "data-stage-label",
  "data-step",
  "data-variant",
]);

export const portedMarkup = (canonical: string): string =>
  canonical.replace(IMPERATIVE_HOSTS, "").replace(HOST_TAG, (_whole, close: string) => `<${close}div`).replace(START_TAG, (_tag, name: string, attributes: string, selfClosing: string) => {
    const written = [...attributes.matchAll(ATTRIBUTE)]
      .map((match) => ({ name: match[1] ?? "", value: match[2] }))
      .filter((attribute) => !KIT_ATTRIBUTES.has(attribute.name) && !BEHAVIOR_ATTRIBUTES.has(attribute.name) && !HOST_INPUT_ATTRIBUTES.has(attribute.name))
      .map((attribute) => (ID_ATTRIBUTES.has(attribute.name) ? `${attribute.name}="#"` : attribute.value === undefined ? attribute.name : `${attribute.name}="${attribute.value}"`));
    return `<${name}${written.map((attribute) => ` ${attribute}`).join("")}${selfClosing}>`;
  });

/** Every id an ARIA attribute or a label points to that the document does not have. */
export const danglingIdrefs = (html: string): ReadonlyArray<string> => {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
  const refs = [...html.matchAll(/\s(?:for|aria-controls|aria-labelledby|aria-describedby|aria-owns|aria-activedescendant)="([^"]+)"/g)].flatMap((match) => (match[1] ?? "").split(/\s+/));
  return refs.filter((ref) => ref !== "" && !ids.has(ref));
};

/** Whether the served page is the placeholder of a page not ported yet (src/components/shell/Placeholder.ts). */
export const isPlaceholder = (page: string): boolean => /^<section [^>]*class="cell page-placeholder\b/.test(page);
