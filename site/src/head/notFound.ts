/**
 * The 404's head, for the App (a route nobody has) and the pages that find nothing (a missing share):
 * noindex, no canonical, the page's own sentence. Its own module so the shell's chunk carries none of
 * the site's JSON-LD (src/head/site.ts).
 */
import { SITE_TITLES } from "../contracts.ts";
import type { PageHeadInput } from "./pageHead.ts";

export const SCHEMA = "https://schema.org";

/** The 404's head: noindex, no canonical, the page's own sentence. A missing share is a 404 too. */
export const notFoundHead = (origin: string, path: string): PageHeadInput => ({
  origin,
  status: 404,
  canonicalPath: path,
  title: SITE_TITLES.notFound,
  // The 404 page's own sentence (src/components/shell/Shell.ts NotFound).
  description: `There is no page at ${path}.`,
  ogType: "website",
  ogImagePath: "/og/page/home.png",
  jsonLd: { "@context": SCHEMA, "@type": "WebPage", name: SITE_TITLES.notFound, url: `${origin}${path}` },
});

/** The title of a page whose code did not arrive after a client navigation (its own head never came). */
export const FAILED_PAGE_TITLE = "This page did not load · tiger-tla";

/**
 * The head of a page whose code did not arrive after a client navigation: the page's head never came, so the
 * App gives the tab a title that says what the reader sees (WCAG 2.4.2), and nothing to index.
 */
export const failedPageHead = (origin: string, path: string): PageHeadInput => ({
  origin,
  status: 404,
  canonicalPath: path,
  title: FAILED_PAGE_TITLE,
  description: "This page did not load. Check your connection, then reload.",
  ogType: "website",
  ogImagePath: "/og/page/home.png",
  jsonLd: { "@context": SCHEMA, "@type": "WebPage", name: FAILED_PAGE_TITLE, url: `${origin}${path}` },
});
