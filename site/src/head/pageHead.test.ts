/**
 * `pageHead` against `injectEdgeMeta`, for every route in test/golden/manifest.json: the route's
 * RouteMeta is resolved in-process (the fake ASSETS and SHARES_KV of test/support/golden.ts), a
 * throwaway Effect UI component carries `head: () => pageHead(pageHeadOf(meta, origin))`,
 * `HtmlServer.renderToHtml` folds it into `rendered.head` (escaped tags, one string), and its tags are
 * compared with the head tags the Worker writes between the shell's head markers.
 *
 * Compared as tags, not bytes: each tag is its name, its attributes (sorted; the framework's own
 * `data-eui` marker stripped, which every Effect UI head tag carries; entities decoded, since Effect UI
 * writes `'` and `"` in text raw where the Worker writes `&#39;` and `&quot;`) and its text. A JSON-LD
 * block is compared as parsed JSON (Effect UI writes canonical JSON: keys sorted, only `<` escaped).
 *
 * What stays different, by Effect UI's own vocabulary, is pinned below rather than hidden:
 *  1. `title="llms.txt"` and `title="Agent Skills"` on the two alternate links: `HtmlHead.LinkAttributes`
 *     has no `title` (HtmlHead.d.ts: rel, href, hreflang, type, media, as, sizes, crossorigin,
 *     imagesrcset, imagesizes).
 *  2. Order across kinds: the fold is `title`, `meta[]`, `links[]`, `styles[]`, `jsonLd[]` (HtmlServer
 *     `headTags`, `HtmlHead` interface). The order inside each kind equals the Worker's.
 *  3. The share's embedded record (`script#tiger-initial-share`) is data, not head: it is left out.
 *  4. Bytes: `data-eui` on every tag, no ` />`, canonical JSON, text and attribute escaping.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import { Head } from "effect/ui";
import { Html, HtmlHead, HtmlServer } from "effect/ui/html";

import { SHELL_MARKERS, parseSitePath, type EdgeContext, type RouteMeta, type WorkerEnv } from "../contracts.ts";
import { injectEdgeMeta, resolveRouteMeta } from "../server/seo.ts";
import { goldenManifest, goldenShare } from "../../test/support/golden.ts";
import { pageHead, pageHeadOf } from "./pageHead.ts";

const SITE = join(import.meta.dir, "..", "..");
const ORIGIN = "https://tiger-tla.test";
const SHELL = readFileSync(join(SITE, "index.html"), "utf8");

const metaOf = async (path: string): Promise<RouteMeta> => {
  const url = new URL(path, ORIGIN);
  const share = goldenShare();
  const env = {
    ASSETS: {
      fetch: async (input: Request | string | URL) => {
        const pathname = new URL(input instanceof Request ? input.url : String(input)).pathname;
        if (pathname === "/presets.js") return new Response(readFileSync(join(SITE, "public", "presets.js"), "utf8"));
        return new Response(`[pageHead.test] the page asked ASSETS for ${pathname}`, { status: 500 });
      },
    },
    SHARES_KV: { get: async (key: string) => (key.endsWith(share.id) ? share : null) },
  } as unknown as WorkerEnv;
  const edge: EdgeContext = { request: new Request(url, { headers: { accept: "text/html" } }), url, env, ctx: {} as EdgeContext["ctx"], origin: ORIGIN };
  return resolveRouteMeta(edge, parseSitePath(url.pathname, url.search));
};

/** A throwaway root whose head is the entries under test: what a page's component writes. */
const renderHead = async (entries: ReadonlyArray<HtmlHead.Entry>): Promise<string> => {
  const Root = Html.component({ name: "HeadProbe", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    head: () => entries,
    view: (h) => h.p("probe"),
  });
  const rendered = await Effect.runPromise(HtmlServer.renderToHtml(Root, {}));
  if (rendered.failures.length > 0) throw new Error(`render failed: ${JSON.stringify(rendered.failures)}`);
  return rendered.head;
};

// ----------------------------------------------------------------------------
// Tags
// ----------------------------------------------------------------------------

interface Tag {
  readonly name: "title" | "meta" | "link" | "script";
  readonly attributes: ReadonlyArray<readonly [string, string]>;
  readonly text: string;
}

const decode = (value: string): string =>
  value.replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const TAG = /<title\b([^>]*)>([\s\S]*?)<\/title>|<(meta|link)\b([^>]*)>|<script\b([^>]*)>([\s\S]*?)<\/script>/g;
const ATTRIBUTE = /([^\s"'>/=]+)(?:="([^"]*)")?/g;

const attributesOf = (source: string): ReadonlyArray<readonly [string, string]> =>
  [...source.matchAll(ATTRIBUTE)].map((match) => [match[1] ?? "", decode(match[2] ?? "")] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

const tagsOf = (html: string): ReadonlyArray<Tag> =>
  [...html.matchAll(TAG)].map((match): Tag => {
    if (match[0].startsWith("<title")) return { name: "title", attributes: attributesOf(match[1] ?? ""), text: decode(match[2] ?? "") };
    if (match[3] !== undefined) return { name: match[3] as "meta" | "link", attributes: attributesOf(match[4] ?? ""), text: "" };
    return { name: "script", attributes: attributesOf(match[5] ?? ""), text: match[6] ?? "" };
  });

const attribute = (tag: Tag, name: string): string | undefined => tag.attributes.find(([key]) => key === name)?.[1];

const canonicalJson = (value: unknown): string =>
  JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : inner,
  );

/** A tag as one comparable line; a JSON script by its parsed value. */
const lineOf = (tag: Tag): string => {
  const attributes = tag.attributes.filter(([name]) => name !== HtmlHead.marker).map(([name, value]) => `${name}=${JSON.stringify(value)}`).join(" ");
  const text = tag.name === "script" ? canonicalJson(JSON.parse(tag.text)) : tag.text;
  return `${tag.name} ${attributes} ${text}`.trim();
};

const WORKER_ONLY_TITLES = ["llms.txt", "Agent Skills"] as const;
const SHARE_RECORD_ID = "tiger-initial-share";

/** The head tags `injectEdgeMeta` writes (between the shell's head markers), without the share's data record and the shell's own tags. */
const workerHead = (meta: RouteMeta): { readonly tags: ReadonlyArray<Tag>; readonly shareRecord: ReadonlyArray<Tag>; readonly droppedTitles: ReadonlyArray<string> } => {
  const html = injectEdgeMeta(SHELL, meta, ORIGIN);
  const start = html.indexOf(SHELL_MARKERS.HEAD_START) + SHELL_MARKERS.HEAD_START.length;
  const all = tagsOf(html.slice(start, html.indexOf(SHELL_MARKERS.HEAD_END, start)));
  const shareRecord = all.filter((tag) => attribute(tag, "id") === SHARE_RECORD_ID);
  const droppedTitles: Array<string> = [];
  const tags = all
    .filter((tag) => attribute(tag, "id") !== SHARE_RECORD_ID)
    .map((tag) => {
      const title = attribute(tag, "title");
      if (tag.name !== "link" || title === undefined) return tag;
      droppedTitles.push(title);
      return { ...tag, attributes: tag.attributes.filter(([name]) => name !== "title") };
    });
  return { tags, shareRecord, droppedTitles };
};

const KIND_ORDER = ["title", "meta", "link", "script"] as const;
const byKind = (tags: ReadonlyArray<Tag>): ReadonlyArray<Tag> => KIND_ORDER.flatMap((kind) => tags.filter((tag) => tag.name === kind));

// ----------------------------------------------------------------------------
// Tests
// ----------------------------------------------------------------------------

const routes = goldenManifest().routes;

describe("pageHead against injectEdgeMeta, every golden route", () => {
  test("the manifest has the 33 routes", () => {
    expect(routes.length).toBe(33);
  });

  for (const route of routes) {
    test(`${route.name} (${route.path})`, async () => {
      const meta = await metaOf(route.path);
      expect(meta.status).toBe(route.status);
      const input = pageHeadOf(meta, ORIGIN);
      const served = tagsOf(await renderHead(pageHead(input)));
      const worker = workerHead(meta);

      // Every Effect UI head tag carries the framework's marker; the Worker's carry none.
      expect(served.every((tag) => attribute(tag, HtmlHead.marker) !== undefined)).toBe(true);
      expect(worker.tags.some((tag) => attribute(tag, HtmlHead.marker) !== undefined)).toBe(false);

      // Difference 1: only the two alternates' `title`, and the Worker writes exactly those.
      expect(worker.droppedTitles).toEqual([...WORKER_ONLY_TITLES]);
      expect(served.some((tag) => attribute(tag, "title") !== undefined)).toBe(false);

      // Difference 2: the same tags in the same order inside each kind (title, meta, link, JSON-LD).
      const servedLines = served.map(lineOf);
      const workerLines = byKind(worker.tags).map(lineOf);
      expect(servedLines).toEqual(workerLines);
      // ... and Effect UI itself writes the kinds grouped, in this order.
      expect(served.map((tag) => tag.name)).toEqual(byKind(served).map((tag) => tag.name));
      // Same set, whatever the order.
      expect([...servedLines].sort()).toEqual(worker.tags.map(lineOf).sort());

      // JSON-LD: parsed values equal (key order is Effect UI's canonical one), one block per Worker block.
      const servedLd = served.filter((tag) => tag.name === "script").map((tag) => JSON.parse(tag.text) as unknown);
      const workerLd = worker.tags.filter((tag) => tag.name === "script").map((tag) => JSON.parse(tag.text) as unknown);
      expect(servedLd).toEqual(workerLd);
      expect(servedLd.length).toBe(meta.breadcrumbJsonLd === undefined ? 1 : 2);

      // Difference 3: the share's record is the Worker's alone, and only on a share.
      expect(worker.shareRecord.length).toBe(meta.initialShare === undefined ? 0 : 1);
      expect(served.some((tag) => attribute(tag, "id") === SHARE_RECORD_ID)).toBe(false);

      // 404: noindex and no canonical or og:url, as the Worker writes it.
      const robots = served.some((tag) => tag.name === "meta" && attribute(tag, "name") === "robots");
      const canonical = served.some((tag) => tag.name === "link" && attribute(tag, "rel") === "canonical");
      const ogUrl = served.some((tag) => tag.name === "meta" && attribute(tag, "property") === "og:url");
      expect([robots, canonical, ogUrl]).toEqual(meta.status === 404 ? [true, false, false] : [false, true, true]);
    });
  }

  test("the routes cover a 404, a share, a markdown alternate and a breadcrumb", async () => {
    const metas = await Promise.all(routes.map((route) => metaOf(route.path)));
    expect(metas.some((meta) => meta.status === 404)).toBe(true);
    expect(metas.some((meta) => meta.initialShare !== undefined)).toBe(true);
    expect(metas.some((meta) => meta.markdownAlternatePath !== undefined)).toBe(true);
    expect(metas.some((meta) => meta.breadcrumbJsonLd !== undefined)).toBe(true);
    expect(metas.some((meta) => meta.markdownAlternatePath === undefined)).toBe(true);
  });
});

describe("pageHead", () => {
  const input = {
    origin: "https://x.test",
    title: `Q&A <"b"> it's`,
    description: `a & b < c > "d" 'e'`,
    canonicalPath: "/a?x=1&y=2",
    status: 200,
    ogType: "article",
    ogImagePath: "/og/page/a.png",
    jsonLd: { "@context": "https://schema.org", "@type": "WebPage", name: "</script><b>" },
  } as const;

  test("is pure: the same input, the same entries", () => {
    expect(pageHead(input)).toEqual(pageHead(input));
  });

  test("starts with the title and holds raw text: Effect UI escapes, the helper does not", async () => {
    const entries = pageHead(input);
    expect(entries[0]).toEqual(Head.title(input.title));
    const head = await renderHead(entries);
    expect(head).toContain("&amp;");
    expect(head).not.toContain("</script><b>");
    const tags = tagsOf(head);
    expect(tags[0]?.text).toBe(input.title);
    expect(attribute(tags.find((tag) => attribute(tag, "name") === "description") as Tag, "content")).toBe(input.description);
    expect(attribute(tags.find((tag) => attribute(tag, "rel") === "canonical") as Tag, "href")).toBe("https://x.test/a?x=1&y=2");
  });
});
