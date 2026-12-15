/** /docs' and each article's head (src/head/site.ts): the collection, and each article as a TechArticle in it. */
import { SITE_VERSION, type DocQuadrant, type SiteRoute } from "../../contracts.ts";
import { DOCS_CATALOG } from "../../content/docs/index.ts";
import { notFoundHead } from "../../head/notFound.ts";
import { breadcrumbList, pageHeadFor, plainHeading, publisher, SCHEMA } from "../../head/site.ts";
import type { PageHeadInput } from "../../head/pageHead.ts";
import { plainText } from "../../markdown/plainText.ts";
import { DOCS_COPY } from "./copy.ts";
import { articleAt, docsTitle } from "./outline.ts";

const QUADRANT_LABEL: Readonly<Record<DocQuadrant, string>> = {
  tutorials: "Tutorials",
  guides: "How-to guides",
  reference: "Reference",
  explanation: "Explanation",
};

/** An article's description as one sentence of plain text: the served and client head, the OG card and the twin (twin.ts). */
export const docDescription = (doc: { readonly description: string }): string => plainText(doc.description);

export const docsHead = (route: Extract<SiteRoute, { _tag: "DocsIndex" | "DocsArticle" }>, origin: string): PageHeadInput => {
  if (route._tag === "DocsIndex") {
    return pageHeadFor(route, origin, {
      title: docsTitle(null),
      description: DOCS_COPY.index.metaDescription,
      ogImagePath: "/og/page/docs.png",
      jsonLd: {
        "@context": SCHEMA,
        "@type": "CollectionPage",
        name: plainHeading(DOCS_COPY.index.h1),
        url: `${origin}/docs`,
        publisher: publisher(origin),
        hasPart: DOCS_CATALOG.map((doc) => ({ "@type": "TechArticle", headline: doc.title, url: `${origin}${doc.path}` })),
      },
      breadcrumbJsonLd: breadcrumbList(origin, [
        ["tiger-tla", "/"],
        ["Docs", "/docs"],
      ]),
    });
  }
  const doc = articleAt(route.quadrant, route.slug);
  if (doc === undefined) return notFoundHead(origin, `/docs/${route.quadrant}/${route.slug}`);
  return pageHeadFor(route, origin, {
    title: docsTitle(doc),
    description: docDescription(doc),
    ogType: "article",
    ogImagePath: `/og/page/docs-${doc.quadrant}-${doc.slug}.png`,
    jsonLd: {
      "@context": SCHEMA,
      "@type": "TechArticle",
      headline: doc.title,
      description: docDescription(doc),
      abstract: plainText(doc.directAnswer),
      keywords: doc.keywords.join(", "),
      url: `${origin}${doc.path}`,
      inLanguage: "en",
      articleSection: QUADRANT_LABEL[doc.quadrant],
      proficiencyLevel: doc.quadrant === "tutorials" ? "Beginner" : "Expert",
      about: { "@type": "SoftwareApplication", name: "tiger-tla", softwareVersion: SITE_VERSION },
      publisher: publisher(origin),
      isPartOf: { "@type": "CollectionPage", name: plainHeading(DOCS_COPY.index.h1), url: `${origin}/docs` },
    },
    breadcrumbJsonLd: breadcrumbList(origin, [
      ["tiger-tla", "/"],
      ["Docs", "/docs"],
      [doc.title, doc.path],
    ]),
  });
};
