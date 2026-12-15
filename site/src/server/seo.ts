/**
 * The Worker's HTML for every route, robots.txt and sitemap.xml. Exports (contracts.ts §10):
 * resolveRouteMeta, injectEdgeMeta, renderRobotsTxt, renderSitemapXml, plus escapeHtml and
 * safeJsonForScript.
 *
 * What is not a page's: the status (a missing share is a 404), the path the App renders (an unknown
 * `?preset=` is never reflected), the reader's chosen theme, and the site's two titled alternates. The
 * page and its head are the App's, rendered for the request (server/render.ts): each page owns its head
 * (src/head).
 */
import {
  DOC_QUADRANTS,
  LEARN_CHAPTER_SLUGS,
  SHELL_MARKERS,
  sitePathFor,
  type DocQuadrant,
  type InjectEdgeMeta,
  type RenderRobotsTxt,
  type RenderSitemapXml,
  type ResolveRouteMeta,
  type RouteMeta,
} from "../contracts.ts";
import { loadPresetCatalog } from "../content/agent/presets.ts";
import { DOCS_CATALOG } from "../content/docs/index.ts";
import { DOWNLOADS_PATH } from "../pages/downloads/copy.ts";
import { START_EXAMPLES, startExampleById } from "../pages/playground/examples.ts";
import { DEFAULT_START_ID, playgroundRenderPath } from "../pages/playground/model.ts";
import { Layer } from "effect";
import { presetSourceForWorker, shareSourceFromKv } from "./dataSources.ts";
import { ChosenTheme, themeFromCookie } from "../data/ChosenTheme.ts";
import { SiteOrigin } from "../data/SiteOrigin.ts";
import { renderApp } from "./render.ts";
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
// resolveRouteMeta
// ----------------------------------------------------------------------------

/** The route's status, the path the App renders it at, and what the page carries for it. */
const resolveRoute = async (edge: Parameters<ResolveRouteMeta>[0], route: Parameters<ResolveRouteMeta>[1]): Promise<Pick<RouteMeta, "status" | "canonicalPath"> & { readonly notFound?: boolean }> => {
  switch (route._tag) {
    case "Playground": {
      // An unknown ?preset= is the default example with a 200, never reflected into the page, its head or its state.
      const id = route.presetId;
      if (id === undefined || startExampleById(id) !== undefined) return { status: 200, canonicalPath: sitePathFor(route) };
      const catalog = await loadPresetCatalog(edge.env, edge.request.url);
      return { status: 200, canonicalPath: catalog.presets.some((preset) => preset.id === id) ? sitePathFor(route) : "/playground" };
    }
    case "SharedPlayground": {
      // The record itself rides in the App's state (the playground's `GetShare` result); here it only decides 200 or 404.
      const record = await getShareRecord(edge.env, route.id);
      return record === null ? { status: 404, canonicalPath: sitePathFor(route), notFound: true } : { status: 200, canonicalPath: sitePathFor(route) };
    }
    case "DocsArticle":
      // The grammar takes any slug; an article the catalog does not have is the 404 (the App draws it).
      return { status: DOCS_CATALOG.some((doc) => doc.quadrant === route.quadrant && doc.slug === route.slug) ? 200 : 404, canonicalPath: sitePathFor(route) };
    case "NotFound":
      return { status: 404, canonicalPath: route.path };
    default:
      return { status: 200, canonicalPath: sitePathFor(route) };
  }
};

/** The route's status, and its page: the App rendered for this request, with its head (server/render.ts). */
export const resolveRouteMeta: ResolveRouteMeta = async (edge, route) => {
  const resolved = await resolveRoute(edge, route);
  // The reader's chosen theme (the toggle's cookie): the page is rendered in it, `<html data-theme>` too.
  const theme = themeFromCookie(edge.request.headers.get("cookie"));
  const data = Layer.mergeAll(shareSourceFromKv(edge.env), presetSourceForWorker(edge.env, edge.request.url), SiteOrigin.at(edge.origin), ChosenTheme.at(theme));
  // A missing share is the 404 page itself: the App draws it without the playground's code (`notFound`).
  const page = await renderApp(playgroundRenderPath(resolved.canonicalPath, edge.url.search), data, { notFound: resolved.notFound === true });
  const { notFound: _decided, ...meta } = resolved;
  return { ...meta, ...(theme === null ? {} : { theme }), head: page.head, body: page.body };
};

// ----------------------------------------------------------------------------
// injectEdgeMeta
// ----------------------------------------------------------------------------

const requireMarker = (html: string, marker: string, from = 0): number => {
  const index = html.indexOf(marker, from);
  if (index === -1) throw new Error(`index.html is missing the ${marker} marker`);
  return index;
};

/**
 * The shell (index.html) with the page: its head (the App's, then the site's two alternates, whose
 * `title` Effect UI's links cannot carry) and its body.
 */
export const injectEdgeMeta: InjectEdgeMeta = (shellHtml, meta, origin) => {
  const url = (path: string): string => escapeHtml(`${origin}${path}`);
  const head = [
    meta.head,
    `<link rel="alternate" type="text/plain" title="llms.txt" href="${url("/llms.txt")}" />`,
    `<link rel="alternate" type="application/json" title="Agent Skills" href="${url("/.well-known/agent-skills/index.json")}" />`,
  ].join("\n    ");

  // The reader's chosen theme on the root element, so the first paint is in it (index.html's script keeps it).
  const themed = meta.theme === undefined ? shellHtml : shellHtml.replace(/<html lang="en">/, `<html lang="en" data-theme="${meta.theme}">`);
  if (meta.theme !== undefined && themed === shellHtml) throw new Error('[seo] the shell has no <html lang="en"> to carry the chosen theme');
  shellHtml = themed;
  const headStart = requireMarker(shellHtml, SHELL_MARKERS.HEAD_START) + SHELL_MARKERS.HEAD_START.length;
  const headEnd = requireMarker(shellHtml, SHELL_MARKERS.HEAD_END, headStart);
  const withHead = `${shellHtml.slice(0, headStart)}\n    ${head}\n    ${shellHtml.slice(headEnd)}`;
  // Slice instead of String.replace so `$&`-style sequences in the page stay literal.
  const rootAt = requireMarker(withHead, SHELL_MARKERS.ROOT_FALLBACK);
  return `${withHead.slice(0, rootAt)}${meta.body}${withHead.slice(rootAt + SHELL_MARKERS.ROOT_FALLBACK.length)}`;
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

const docsInOrder = (quadrant: DocQuadrant) =>
  DOCS_CATALOG.filter((doc) => doc.quadrant === quadrant).slice().sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));

/** Every indexable page (the Start here examples have their own titles and canonicals) plus the agent text files, in site order. */
/**
 * Every page with its own canonical: every example (the Start here ones and the synced presets), except
 * the first, whose canonical is `/playground` (QA: 5 of 54 were listed, and one duplicated `/playground`).
 */
export const sitemapPaths = (presetIds: ReadonlyArray<string>): ReadonlyArray<string> => [
  "/",
  "/learn",
  ...LEARN_CHAPTER_SLUGS.map((slug) => `/learn/${slug}`),
  "/docs",
  ...DOC_QUADRANTS.flatMap((quadrant) => docsInOrder(quadrant).map((doc) => doc.path)),
  "/playground",
  ...[...START_EXAMPLES.map((example) => example.id), ...presetIds]
    .filter((id) => id !== DEFAULT_START_ID)
    .map((presetId) => sitePathFor({ _tag: "Playground", presetId })),
  DOWNLOADS_PATH,
  "/skill.md",
  "/llms.txt",
  "/llms-full.txt",
];

export const renderSitemapXml: RenderSitemapXml = (origin, presetIds) => {
  const urls = sitemapPaths(presetIds)
    .map((path) => `  <url><loc>${escapeXml(`${origin}${path}`)}</loc></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
};
