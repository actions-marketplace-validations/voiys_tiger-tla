/** /downloads' head (src/head/site.ts): a WebPage about the SoftwareApplication. */
import { pageHeadFor, breadcrumbList, publisher, SCHEMA, softwareApplication } from "../../head/site.ts";
import type { PageHeadInput } from "../../head/pageHead.ts";
import { DOWNLOADS, DOWNLOADS_PATH } from "./copy.ts";

export const downloadsHead = (origin: string): PageHeadInput =>
  pageHeadFor({ _tag: "Downloads" }, origin, {
    title: DOWNLOADS.title,
    description: DOWNLOADS.metaDescription,
    ogImagePath: "/og/page/downloads.png",
    jsonLd: {
      "@context": SCHEMA,
      "@type": "WebPage",
      name: DOWNLOADS.title,
      url: `${origin}${DOWNLOADS_PATH}`,
      description: DOWNLOADS.metaDescription,
      publisher: publisher(origin),
      mainEntity: softwareApplication(origin),
    },
    breadcrumbJsonLd: breadcrumbList(origin, [
      ["tiger-tla", "/"],
      ["Downloads", DOWNLOADS_PATH],
    ]),
  });
