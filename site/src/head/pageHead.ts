/**
 * A page's whole `<head>` in Effect UI: the tags `injectEdgeMeta` (src/server/seo.ts) writes today,
 * as `HtmlHead` entries, so a page owns its head and the Worker stops writing it.
 *
 *   head: ($) => pageHead({ origin, title, description, canonicalPath, status: 200, ogType: "website", ogImagePath, jsonLd })
 *
 * Pure: values in, entries out. No I/O, no `document`. Nothing is escaped here: Effect UI escapes
 * every value when the server (or the browser host) writes the tag, so an entry holds the raw text.
 *
 * Same tags, values and order as `injectEdgeMeta`, with the limits of the vocabulary (test file
 * src/head/pageHead.test.ts holds the comparison and lists them):
 *  - the two `rel="alternate"` links of llms.txt and Agent Skills lose their `title` attribute
 *    (`LinkAttributes` has none, effect/ui/html/HtmlHead.d.ts);
 *  - the folded head writes `<title>`, then every meta, then every link, then every JSON-LD block
 *    (`HtmlHead` interface: `meta`, `links`, `jsonLd` are separate lists), so the links come after
 *    the metas where the Worker interleaves them. The order inside each kind is the Worker's.
 *
 * The share page's embedded record (`<script type="application/json" id="tiger-initial-share">`) is
 * NOT part of this. It is data, not head metadata: the share page gets it from a Query in its own
 * state (the `app-state` script `HtmlServer.serializeState` writes), never from the head.
 */
import { Head } from "effect/ui";
import { HtmlHead } from "effect/ui/html";

import type { RouteMeta } from "../contracts.ts";

/** What a page says about itself for the head, plus the origin its absolute URLs start with. */
export interface PageHeadInput {
  /** `https://host`, no trailing slash: the edge's origin. */
  readonly origin: string;
  readonly title: RouteMeta["title"];
  readonly description: RouteMeta["description"];
  readonly canonicalPath: RouteMeta["canonicalPath"];
  /** 404 writes `robots: noindex` and no canonical or `og:url`. */
  readonly status: RouteMeta["status"];
  readonly ogType: RouteMeta["ogType"];
  readonly ogImagePath: RouteMeta["ogImagePath"];
  readonly jsonLd: RouteMeta["jsonLd"];
  readonly breadcrumbJsonLd?: RouteMeta["breadcrumbJsonLd"];
  readonly markdownAlternatePath?: RouteMeta["markdownAlternatePath"];
}

/** The Worker's meta as a page's head input (`pageHeadOf(meta, edge.origin)`). */
export const pageHeadOf = (meta: RouteMeta, origin: string): PageHeadInput => ({
  origin,
  title: meta.title,
  description: meta.description,
  canonicalPath: meta.canonicalPath,
  status: meta.status,
  ogType: meta.ogType,
  ogImagePath: meta.ogImagePath,
  jsonLd: meta.jsonLd,
  ...(meta.breadcrumbJsonLd === undefined ? {} : { breadcrumbJsonLd: meta.breadcrumbJsonLd }),
  ...(meta.markdownAlternatePath === undefined ? {} : { markdownAlternatePath: meta.markdownAlternatePath }),
});

const SITE_NAME = "tiger-tla";
const OG_LOCALE = "en_US";
const OG_IMAGE_TYPE = "image/png";
const OG_IMAGE_WIDTH = "1200";
const OG_IMAGE_HEIGHT = "630";
const LLMS_TXT_PATH = "/llms.txt";
const AGENT_SKILLS_PATH = "/.well-known/agent-skills/index.json";

/** Every head tag of a page, in the order `injectEdgeMeta` writes them (see the header for what the fold reorders). */
export const pageHead = (input: PageHeadInput): ReadonlyArray<HtmlHead.Entry> => {
  const url = (path: string): string => `${input.origin}${path}`;
  const imageAlt = `${input.title} (preview card)`;
  const og = (property: string, content: string) => HtmlHead.meta({ property, content });
  const twitter = (name: string, content: string) => HtmlHead.meta({ name, content });
  return [
    Head.title(input.title),
    HtmlHead.meta({ name: "description", content: input.description }),
    ...(input.status === 404
      ? [HtmlHead.meta({ name: "robots", content: "noindex" })]
      : [HtmlHead.link({ rel: "canonical", href: url(input.canonicalPath) }), og("og:url", url(input.canonicalPath))]),
    ...(input.markdownAlternatePath === undefined
      ? []
      : [HtmlHead.link({ rel: "alternate", type: "text/markdown", href: url(input.markdownAlternatePath) })]),
    // The Worker also writes title="llms.txt" and title="Agent Skills" on these two; LinkAttributes has no `title`.
    HtmlHead.link({ rel: "alternate", type: "text/plain", href: url(LLMS_TXT_PATH) }),
    HtmlHead.link({ rel: "alternate", type: "application/json", href: url(AGENT_SKILLS_PATH) }),
    og("og:type", input.ogType),
    og("og:site_name", SITE_NAME),
    og("og:locale", OG_LOCALE),
    og("og:title", input.title),
    og("og:description", input.description),
    og("og:image", url(input.ogImagePath)),
    og("og:image:type", OG_IMAGE_TYPE),
    og("og:image:width", OG_IMAGE_WIDTH),
    og("og:image:height", OG_IMAGE_HEIGHT),
    og("og:image:alt", imageAlt),
    twitter("twitter:card", "summary_large_image"),
    twitter("twitter:title", input.title),
    twitter("twitter:description", input.description),
    twitter("twitter:image", url(input.ogImagePath)),
    twitter("twitter:image:alt", imageAlt),
    HtmlHead.jsonLd(input.jsonLd),
    ...(input.breadcrumbJsonLd === undefined ? [] : [HtmlHead.jsonLd(input.breadcrumbJsonLd)]),
  ];
};
