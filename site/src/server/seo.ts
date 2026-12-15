/**
 * The Worker's HTML for every route, plus its head (title, description, canonical, Open Graph,
 * Twitter, JSON-LD), robots.txt and sitemap.xml. Exports (contracts.ts §10): resolveRouteMeta,
 * injectEdgeMeta, renderRobotsTxt, renderSitemapXml, plus escapeHtml, safeJsonForScript.
 *
 * The body of every page is the App rendered for the route's canonical path (server/render.ts); this
 * module decides the status (a missing share or docs slug is a 404) and writes the head, until the
 * pages own their heads. Titles come only from SITE_TITLES and the pages' own copy modules; meta
 * descriptions carry no benchmark numerals.
 */
import {
  DOC_QUADRANTS,
  GITHUB_REPO_URL,
  LEARN_CHAPTER_SLUGS,
  SHELL_MARKERS,
  SITE_TITLES,
  SITE_VERSION,
  markdownPathFor,
  sitePathFor,
  type DocQuadrant,
  type InjectEdgeMeta,
  type LearnChapterDef,
  type RenderRobotsTxt,
  type RenderSitemapXml,
  type ResolveRouteMeta,
  type RouteMeta,
  type ShareRecord,
  type SiteRoute,
} from "../contracts.ts";
import { SITE_DESCRIPTION } from "../content/agent/facts.ts";
import { loadPresetCatalog, type PresetSummary } from "../content/agent/presets.ts";
import { DOCS_CATALOG } from "../content/docs/index.ts";
import { FACTS } from "../facts.ts";
import { DOCS_COPY } from "../pages/docs/copy.ts";
import { docsTitle } from "../pages/docs/outline.ts";
import { DOWNLOADS, DOWNLOADS_PATH } from "../pages/downloads/copy.ts";
import { LEARN_CHAPTERS } from "../pages/learn/chapters/index.ts";
import { LEARN_INDEX_COPY } from "../pages/learn/copy.ts";
import { START_EXAMPLES, startExampleById, type StartExample } from "../pages/playground/examples.ts";
import { SHARE_DESCRIPTION } from "../pages/playground/copy.ts";
import { staticExampleOf, type StaticExample } from "../pages/playground/examples.ts";
import { playgroundRenderPath } from "../pages/playground/model.ts";
import { plainText } from "../markdown/plainText.ts";
import { Layer } from "effect";
import { presetSourceForWorker, shareSourceFromKv } from "./dataSources.ts";
import { ChosenTheme, themeFromCookie } from "../data/ChosenTheme.ts";
import { SiteOrigin } from "../data/SiteOrigin.ts";
import { renderAppHtml } from "./render.ts";
import { getShareRecord } from "./share.ts";

// ----------------------------------------------------------------------------
// Escaping (DESIGN_SPEC §1.4 security rules 1 + 2)
// ----------------------------------------------------------------------------

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);

/** JSON safe to inline in <script> (DESIGN_SPEC §1.4 security rule 2). */
export const safeJsonForScript = (value: unknown): string =>
  JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

// ----------------------------------------------------------------------------
// Words for the head, from the pages' own copy
// ----------------------------------------------------------------------------

/** Meta descriptions: one line, cut at a word boundary near 160 chars. */
const metaDescription = (text: string, max = 160): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
};

/** The learn index in one breath (COPY.md "Learn index"): short enough that no link preview cuts it. The page's lead is longer. */
export const LEARN_META_DESCRIPTION =
  "Eight chapters, each a small system with a bug in it. You fix the faulty step and check the same rule again. The checker runs in the page: nothing to install.";

/** Plain text of inline Markdown (`code`, **strong**, [links](…)): what a description or a card can carry (src/markdown/plainText.ts). */
export { plainText };

/** "Learn TLA+ in eight chapters." -> "Learn TLA+ in eight chapters" (a name, not a sentence). */
const plainHeading = (text: string): string => text.replace(/\.$/, "");

const QUADRANT_LABEL: Readonly<Record<DocQuadrant, string>> = {
  tutorials: "Tutorials",
  guides: "How-to guides",
  reference: "Reference",
  explanation: "Explanation",
};

const findChapter = (slug: string): LearnChapterDef | undefined => LEARN_CHAPTERS.find((chapter) => chapter.slug === slug);

const chapterLabel = (chapter: LearnChapterDef): string => `Chapter ${chapter.index}: ${chapter.title}`;

const findDoc = (quadrant: DocQuadrant, slug: string) => DOCS_CATALOG.find((doc) => doc.quadrant === quadrant && doc.slug === slug);

const docsInOrder = (quadrant: DocQuadrant) =>
  DOCS_CATALOG.filter((doc) => doc.quadrant === quadrant).slice().sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));


/** What the playground shows for a `?preset=` id: a Start here example, a synced preset, or the default example. */
export const playgroundExampleFor = (presetId: string | undefined, presets: ReadonlyArray<PresetSummary>): { readonly shown: StartExample | StaticExample; readonly known: boolean } => {
  const fallback = START_EXAMPLES[0];
  if (fallback === undefined) throw new Error("[seo] the playground has no Start here example");
  if (presetId === undefined) return { shown: fallback, known: false };
  const start = startExampleById(presetId);
  if (start !== undefined) return { shown: start, known: true };
  const preset = presets.find((entry) => entry.id === presetId);
  if (preset === undefined) return { shown: fallback, known: false };
  const module = /-{4,}\s*MODULE\s+([A-Za-z0-9_]+)/.exec(preset.tla)?.[1];
  if (module === undefined) throw new Error(`[seo] preset ${preset.id} has no MODULE line`);
  return { shown: { title: preset.name, description: preset.note, module, tla: preset.tla, cfg: preset.cfg }, known: true };
};

/** A share as the playground's static page shows it: its title, its two files. */
export const shareExampleOf = (record: ShareRecord): StaticExample => ({
  title: record.title,
  description: SHARE_DESCRIPTION,
  module: /-{4,}\s*MODULE\s+([A-Za-z0-9_]+)/.exec(record.spec)?.[1] ?? "Spec",
  tla: record.spec,
  cfg: record.cfg,
});

// ----------------------------------------------------------------------------
// JSON-LD
// ----------------------------------------------------------------------------

const SCHEMA = "https://schema.org";

const publisher = (origin: string) => ({ "@type": "Organization", name: "tiger-tla", url: `${origin}/` });

const softwareApplication = (origin: string) => ({
  "@context": SCHEMA,
  "@type": "SoftwareApplication",
  name: "tiger-tla",
  url: `${origin}/`,
  description: SITE_DESCRIPTION,
  applicationCategory: "DeveloperApplication",
  operatingSystem: "macOS, Linux, Windows",
  softwareVersion: FACTS.version,
  license: `https://opensource.org/licenses/${FACTS.license}`,
  downloadUrl: FACTS.repo.releasesUrl,
  installUrl: `${origin}${DOWNLOADS_PATH}`,
  sameAs: [GITHUB_REPO_URL],
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  featureList: ["TLA+ model checking", "PlusCal translation", `LSP ${FACTS.lspVersion} language server`, "Trace validation", "Symbolic k-induction", "WebAssembly playground"],
});

const course = (origin: string) => ({
  "@context": SCHEMA,
  "@type": "Course",
  name: plainHeading(LEARN_INDEX_COPY.h1),
  description: LEARN_META_DESCRIPTION,
  url: `${origin}/learn`,
  provider: publisher(origin),
  isAccessibleForFree: true,
  inLanguage: "en",
  educationalLevel: "Beginner",
  teaches: "TLA+ specification and model checking",
  hasPart: LEARN_CHAPTERS.map((chapter) => ({
    "@type": "LearningResource",
    position: chapter.index,
    name: chapterLabel(chapter),
    url: `${origin}/learn/${chapter.slug}`,
  })),
});

const webApplication = (origin: string, name: string, path: string, extra: Readonly<Record<string, unknown>> = {}) => ({
  "@context": SCHEMA,
  "@type": "WebApplication",
  name,
  url: `${origin}${path}`,
  applicationCategory: "DeveloperApplication",
  operatingSystem: "Any (web browser)",
  browserRequirements: "Requires JavaScript and WebAssembly",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  publisher: publisher(origin),
  ...extra,
});

// ----------------------------------------------------------------------------
// resolveRouteMeta
// ----------------------------------------------------------------------------

/** A real 404: the shell's own 404 page, noindex. */
const notFoundMeta = (origin: string, path: string): MetaFields => ({
  status: 404,
  canonicalPath: path,
  title: SITE_TITLES.notFound,
  // The 404 page's own sentence (src/layout.ts notFoundWith).
  description: `There is no page at ${path}.`,
  ogType: "website",
  ogImagePath: "/og/page/home.png",
  jsonLd: { "@context": SCHEMA, "@type": "WebPage", name: SITE_TITLES.notFound, url: `${origin}${path}` },
});

const breadcrumbList = (origin: string, items: ReadonlyArray<readonly [name: string, path: string]>) => ({
  "@context": SCHEMA,
  "@type": "BreadcrumbList",
  itemListElement: items.map(([name, path], index) => ({
    "@type": "ListItem",
    position: index + 1,
    name,
    item: `${origin}${path}`,
  })),
});

type PageFields = Pick<RouteMeta, "title" | "description" | "ogImagePath" | "jsonLd"> &
  Partial<Pick<RouteMeta, "ogType" | "initialShare" | "canonicalPath" | "breadcrumbJsonLd">>;

/** A route's meta: everything but its body, which the App renders (resolveRouteMeta). */
type MetaFields = Omit<RouteMeta, "semanticFallbackHtml">;

const pageMeta = (route: SiteRoute, fields: PageFields): MetaFields => {
  const markdownPath = markdownPathFor(route);
  const meta = fields;
  return {
    status: 200,
    canonicalPath: sitePathFor(route),
    ogType: "website",
    ...meta,
    description: metaDescription(fields.description),
    ...(markdownPath === null ? {} : { markdownAlternatePath: markdownPath }),
  };
};

/** The meta of a route (status, head fields) and its page body: the App rendered for this request (server/render.ts). */
export const resolveRouteMeta: ResolveRouteMeta = async (edge, route) => {
  const meta = await resolveMetaFields(edge, route);
  // The reader's chosen theme (the toggle's cookie): the page is rendered in it, `<html data-theme>` too.
  const theme = themeFromCookie(edge.request.headers.get("cookie"));
  return { ...meta, ...(theme === null ? {} : { theme }), semanticFallbackHtml: await renderAppHtml(playgroundRenderPath(meta.canonicalPath, edge.url.search), Layer.mergeAll(shareSourceFromKv(edge.env), presetSourceForWorker(edge.env, edge.request.url), SiteOrigin.at(edge.origin), ChosenTheme.at(theme))) };
};

const resolveMetaFields = async (edge: Parameters<ResolveRouteMeta>[0], route: Parameters<ResolveRouteMeta>[1]): Promise<MetaFields> => {
  const { origin } = edge;
  switch (route._tag) {
    case "Home":
      return pageMeta(route, {
        title: SITE_TITLES.home,
        description: SITE_DESCRIPTION,
        ogImagePath: "/og/page/home.png",
        jsonLd: softwareApplication(origin),
      });
    case "LearnIndex":
      return pageMeta(route, {
        title: SITE_TITLES.learnIndex,
        description: LEARN_META_DESCRIPTION,
        ogImagePath: "/og/page/learn.png",
        jsonLd: course(origin),
        breadcrumbJsonLd: breadcrumbList(origin, [
          ["tiger-tla", "/"],
          ["Learn TLA+", "/learn"],
        ]),
      });
    case "LearnChapter": {
      const chapter = findChapter(route.slug);
      // The route grammar only accepts the eight slugs; a slug without chapter data is a build bug.
      if (chapter === undefined) throw new Error(`[seo] no chapter data for ${route.slug}`);
      const path = sitePathFor(route);
      return pageMeta(route, {
        title: SITE_TITLES.chapter(chapter.title),
        description: `${plainText(chapter.subtitle)} ${plainText(chapter.directAnswerLead)}`,
        ogType: "article",
        ogImagePath: `/og/page/learn-${route.slug}.png`,
        jsonLd: {
          "@context": SCHEMA,
          "@type": "LearningResource",
          name: chapterLabel(chapter),
          url: `${origin}${path}`,
          learningResourceType: "Interactive tutorial",
          inLanguage: "en",
          isAccessibleForFree: true,
          description: plainText(chapter.subtitle),
          timeRequired: `PT${chapter.estimatedMinutes}M`,
          teaches: chapter.conceptsIntroduced,
          position: chapter.index,
          isPartOf: { "@type": "Course", name: plainHeading(LEARN_INDEX_COPY.h1), url: `${origin}/learn`, provider: publisher(origin) },
        },
        breadcrumbJsonLd: breadcrumbList(origin, [
          ["tiger-tla", "/"],
          ["Learn TLA+", "/learn"],
          [chapterLabel(chapter), path],
        ]),
      });
    }
    case "DocsIndex":
      return pageMeta(route, {
        title: docsTitle(null),
        description: DOCS_COPY.index.lead,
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
    case "DocsArticle": {
      const doc = findDoc(route.quadrant, route.slug);
      if (doc === undefined) return notFoundMeta(origin, sitePathFor(route));
      return pageMeta(route, {
        title: docsTitle(doc),
        description: plainText(doc.description),
        ogType: "article",
        ogImagePath: `/og/page/docs-${doc.quadrant}-${doc.slug}.png`,
        jsonLd: {
          "@context": SCHEMA,
          "@type": "TechArticle",
          headline: doc.title,
          description: plainText(doc.description),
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
    }
    case "Playground": {
      const catalog = await loadPresetCatalog(edge.env, edge.request.url);
      const { shown, known } = playgroundExampleFor(route.presetId, catalog.presets);
      // An unknown ?preset= is the default example with a 200, never reflected into the title or canonical.
      const canonicalPath = known ? sitePathFor(route) : "/playground";
      return pageMeta(route, {
        title: known ? SITE_TITLES.preset(shown.title) : SITE_TITLES.playground,
        canonicalPath,
        description: shown.description,
        ogImagePath: "/og/page/playground.png",
        jsonLd: webApplication(origin, "tiger-tla playground", canonicalPath, { description: shown.description }),
        breadcrumbJsonLd: breadcrumbList(origin, [
          ["tiger-tla", "/"],
          ["Playground", "/playground"],
        ]),
      });
    }
    case "SharedPlayground": {
      const record = await getShareRecord(edge.env, route.id);
      if (record === null) return notFoundMeta(origin, sitePathFor(route));
      const shown = shareExampleOf(record);
      return pageMeta(route, {
        title: SITE_TITLES.share(record.title),
        description: SHARE_DESCRIPTION,
        ogImagePath: `/og/p/${route.id}.png`,
        jsonLd: webApplication(origin, "tiger-tla playground", sitePathFor(route), {
          about: {
            "@type": "SoftwareSourceCode",
            name: record.title,
            programmingLanguage: "TLA+",
            dateCreated: record.createdAt,
            url: `${origin}${sitePathFor(route)}`,
          },
        }),
        initialShare: record,
      });
    }
    case "Downloads":
      return pageMeta(route, {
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
        // The page is Effect UI (src/pages/downloads/page.ts): nothing legacy to host.
      });
    case "NotFound":
      return notFoundMeta(origin, route.path);
  }
};

// ----------------------------------------------------------------------------
// injectEdgeMeta
// ----------------------------------------------------------------------------

const requireMarker = (html: string, marker: string, from = 0): number => {
  const index = html.indexOf(marker, from);
  if (index === -1) throw new Error(`index.html is missing the ${marker} marker`);
  return index;
};

export const injectEdgeMeta: InjectEdgeMeta = (shellHtml, meta, origin) => {
  const url = (path: string): string => escapeHtml(`${origin}${path}`);
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  const imageAlt = escapeHtml(`${meta.title} (preview card)`);
  const head = [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    ...(meta.status === 404
      ? [`<meta name="robots" content="noindex" />`]
      : [`<link rel="canonical" href="${url(meta.canonicalPath)}" />`, `<meta property="og:url" content="${url(meta.canonicalPath)}" />`]),
    ...(meta.markdownAlternatePath === undefined
      ? []
      : [`<link rel="alternate" type="text/markdown" href="${url(meta.markdownAlternatePath)}" />`]),
    `<link rel="alternate" type="text/plain" title="llms.txt" href="${url("/llms.txt")}" />`,
    `<link rel="alternate" type="application/json" title="Agent Skills" href="${url("/.well-known/agent-skills/index.json")}" />`,
    `<meta property="og:type" content="${meta.ogType}" />`,
    `<meta property="og:site_name" content="tiger-tla" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:image" content="${url(meta.ogImagePath)}" />`,
    `<meta property="og:image:type" content="image/png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${imageAlt}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${url(meta.ogImagePath)}" />`,
    `<meta name="twitter:image:alt" content="${imageAlt}" />`,
    `<script type="application/ld+json">${safeJsonForScript(meta.jsonLd)}</script>`,
    ...(meta.breadcrumbJsonLd === undefined
      ? []
      : [`<script type="application/ld+json">${safeJsonForScript(meta.breadcrumbJsonLd)}</script>`]),
    ...(meta.initialShare === undefined
      ? []
      : [`<script type="application/json" id="tiger-initial-share">${safeJsonForScript(meta.initialShare)}</script>`]),
  ].join("\n    ");

  // The reader's chosen theme on the root element, so the first paint is in it (index.html's script keeps it).
  const themed = meta.theme === undefined ? shellHtml : shellHtml.replace(/<html lang="en">/, `<html lang="en" data-theme="${meta.theme}">`);
  if (meta.theme !== undefined && themed === shellHtml) throw new Error('[seo] the shell has no <html lang="en"> to carry the chosen theme');
  shellHtml = themed;
  const headStart = requireMarker(shellHtml, SHELL_MARKERS.HEAD_START) + SHELL_MARKERS.HEAD_START.length;
  const headEnd = requireMarker(shellHtml, SHELL_MARKERS.HEAD_END, headStart);
  const withHead = `${shellHtml.slice(0, headStart)}\n    ${head}\n    ${shellHtml.slice(headEnd)}`;
  // Slice instead of String.replace so `$&`-style sequences in the fallback stay literal.
  const rootAt = requireMarker(withHead, SHELL_MARKERS.ROOT_FALLBACK);
  return `${withHead.slice(0, rootAt)}${meta.semanticFallbackHtml}${withHead.slice(rootAt + SHELL_MARKERS.ROOT_FALLBACK.length)}`;
};

// ----------------------------------------------------------------------------
// robots.txt + sitemap.xml
// ----------------------------------------------------------------------------

/** Permissive by design (AgentReady AR-FIND-01): agents and search APIs are welcome. */
export const renderRobotsTxt: RenderRobotsTxt = (origin) =>
  [
    "# tiger-tla: crawlers and AI agents welcome.",
    "# Agent entry points: /skill.md, /.well-known/agent-skills/index.json, /llms.txt, /llms-full.txt (every page also has a .md mirror).",
    "User-agent: *",
    "Allow: /",
    "Content-Signal: ai-train=yes, search=yes, ai-input=yes",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    "",
  ].join("\n");

const escapeXml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** Every indexable page (the Start here examples have their own titles and canonicals) plus the agent text files, in site order. */
export const sitemapPaths = (): ReadonlyArray<string> => [
  "/",
  "/learn",
  ...LEARN_CHAPTER_SLUGS.map((slug) => `/learn/${slug}`),
  "/docs",
  ...DOC_QUADRANTS.flatMap((quadrant) => docsInOrder(quadrant).map((doc) => doc.path)),
  "/playground",
  ...START_EXAMPLES.map((example) => sitePathFor({ _tag: "Playground", presetId: example.id })),
  DOWNLOADS_PATH,
  "/skill.md",
  "/llms.txt",
  "/llms-full.txt",
];

export const renderSitemapXml: RenderSitemapXml = (origin) => {
  const urls = sitemapPaths()
    .map((path) => `  <url><loc>${escapeXml(`${origin}${path}`)}</loc></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
};
