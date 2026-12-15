/**
 * The served head of every route in test/golden/manifest.json against its golden capture: the page's
 * own head (its `head`, folded by the App's render, server/render.ts) plus the site's two titled
 * alternates and a share's record (server/seo.ts `injectEdgeMeta`) must be the golden's tags, kind by
 * kind in the same order. Then `pageHead` itself.
 *
 * Compared as tags, not bytes: each tag is its name, its attributes (sorted; the framework's own
 * `data-eui` marker stripped, which every tag a page owns carries; entities decoded, since Effect UI
 * writes `'` and `"` in text raw), and its text. A JSON-LD block is compared as parsed JSON (Effect UI
 * writes canonical JSON: keys sorted, only `<` escaped). The site's origin is the same word on both
 * sides. What the fold does to the order across kinds (title, every meta, every link, every script) is
 * allowed; the order inside a kind is not.
 */
import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { Head } from "effect/ui";
import { Html, HtmlHead, HtmlServer } from "effect/ui/html";

import { goldenHtml, goldenManifest, serve } from "../../test/support/golden.ts";
import { pageHead } from "./pageHead.ts";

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

/** The site's own origin on either side: the golden's local Worker, and the in-process one. */
const SITE_ORIGINS = /https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?|https:\/\/tiger-tla\.test/g;

/** The head's tags that are the page's (and the site's alternates), not the shell's. */
const pageTagsOf = (html: string): ReadonlyArray<Tag> =>
  tagsOf(html.slice(html.indexOf("<head>"), html.indexOf("</head>")).replace(SITE_ORIGINS, "ORIGIN")).filter((tag) => {
    switch (tag.name) {
      case "title":
        return true;
      case "meta":
        return ["description", "robots"].includes(attribute(tag, "name") ?? "") || /^twitter:/.test(attribute(tag, "name") ?? "") || /^og:/.test(attribute(tag, "property") ?? "");
      case "link":
        return ["canonical", "alternate"].includes(attribute(tag, "rel") ?? "");
      case "script":
        return attribute(tag, "type") === "application/ld+json";
    }
  });

const KIND_ORDER = ["title", "meta", "link", "script"] as const;
const kinds = (tags: ReadonlyArray<Tag>): Record<string, ReadonlyArray<string>> =>
  Object.fromEntries(KIND_ORDER.map((kind) => [kind, tags.filter((tag) => tag.name === kind).map(lineOf)]));

// ----------------------------------------------------------------------------
// Tests
// ----------------------------------------------------------------------------

const routes = goldenManifest().routes;

describe("the served head of every golden route is its golden's", () => {
  test("the manifest has the 33 routes", () => {
    expect(routes.length).toBe(33);
  });

  for (const route of routes) {
    test(`${route.name} (${route.path})`, async () => {
      const served = await serve(route.path);
      expect(served.status).toBe(route.status);
      const mine = pageTagsOf(served.html);
      expect(kinds(mine)).toEqual(kinds(pageTagsOf(goldenHtml(route.name))));
      // The page's own tags carry the framework's marker (the browser's head sync owns them); the site's do not.
      for (const tag of mine) {
        const sites = attribute(tag, "title") !== undefined;
        expect({ tag: lineOf(tag), marked: attribute(tag, HtmlHead.marker) !== undefined }).toEqual({ tag: lineOf(tag), marked: !sites });
      }
      // 404: noindex and no canonical or og:url.
      const robots = mine.some((tag) => tag.name === "meta" && attribute(tag, "name") === "robots");
      const canonical = mine.some((tag) => tag.name === "link" && attribute(tag, "rel") === "canonical");
      const ogUrl = mine.some((tag) => tag.name === "meta" && attribute(tag, "property") === "og:url");
      expect([robots, canonical, ogUrl]).toEqual(route.status === 404 ? [true, false, false] : [false, true, true]);
    });
  }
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
