/**
 * A page's head tags as `HtmlHead` entries: each page returns `pageHead(...)` from its component's
 * `head` (its input from the page's `head.ts`, src/head/site.ts), the Worker writes what the App's
 * render folds (server/render.ts), and the browser keeps `<title>` and the tags in step on every
 * navigation (entry.ts hydrates with `head: true`).
 *
 *   head: ($) => pageHead(homeHead($.props.origin))
 *
 * Pure: values in, entries out. No I/O, no `document`. Nothing is escaped here: Effect UI escapes
 * every value when the server (or the browser host) writes the tag, so an entry holds the raw text.
 * The fold writes `<title>`, then every meta, then every link, then every JSON-LD block.
 *
 * Not here, because they are the site's and not a page's: the `llms.txt` and Agent Skills alternates,
 * which carry a `title` attribute Effect UI's `LinkAttributes` cannot (the Worker writes them,
 * server/seo.ts).
 */
import { Head } from "effect/ui";
import { HtmlHead } from "effect/ui/html";

/** What a page says about itself for the head, plus the origin its absolute URLs start with. */
export interface PageHeadInput {
  /** `https://host`, no trailing slash: the edge's origin. */
  readonly origin: string;
  readonly title: string;
  readonly description: string;
  readonly canonicalPath: string;
  /** 404 writes `robots: noindex` and no canonical or `og:url`. */
  readonly status: 200 | 404;
  readonly ogType: "website" | "article";
  readonly ogImagePath: string;
  readonly jsonLd: Readonly<Record<string, unknown>>;
  readonly breadcrumbJsonLd?: Readonly<Record<string, unknown>>;
  readonly markdownAlternatePath?: string;
}

const SITE_NAME = "tiger-tla";
const OG_LOCALE = "en_US";
const OG_IMAGE_TYPE = "image/png";
const OG_IMAGE_WIDTH = "1200";
const OG_IMAGE_HEIGHT = "630";

/** Every head tag of a page. */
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
