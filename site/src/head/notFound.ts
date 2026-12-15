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
