/**
 * Edge Worker dispatcher.
 *
 * Only the paths in alchemy.run.ts `runWorkerFirst` plus requests that match
 * no static asset (`notFoundHandling: "none"`) reach this Worker; everything
 * else is served straight from env.ASSETS with public/_headers.
 *
 *   /api/health                 GET   -> JSON health
 *   /api/share                  POST  -> handleSharePost (server/share.ts)
 *   /api/share/:id              GET   -> handleShareGet (server/share.ts)
 *   /api/*  (anything else)           -> JSON 404
 *   /og/*                       GET   -> handleOgRequest (server/og.ts; owns its own 404s)
 *   /skill.md /llms.txt /llms-full.txt /robots.txt /sitemap.xml -> text (content/agent, server/seo.ts)
 *   /install.sh /install.ps1    GET   -> 302 to the raw installer scripts on GitHub (FACTS.installScripts)
 *   *.md mirrors (/index.md, /learn/01-states.md, ...)          -> markdown (server/markdown.ts)
 *   page routes (Accept prefers text/markdown)                  -> markdown (server/markdown.ts) + Vary
 *   page routes (HTML)          -> SPA shell from ASSETS + injectEdgeMeta (server/seo.ts)
 *                                  (status from RouteMeta: real 404s)
 *   a missing page: a Markdown 404 when Markdown was asked for (a `.md` path or Accept), an HTML 404 otherwise
 *   a known docs slug under the wrong quadrant (/docs/guides/cli, with or without `.md`) -> 301 to its real path
 *   missing files (/x.js, /favicon.ico)                         -> text/plain 404
 *
 * Paths are canonicalised first: `/learn/` and `//learn` 301 to `/learn`.
 * Errors are never swallowed: anything thrown is logged with the request and
 * answered with a 500 (JSON under /api/*).
 */
import type { ExecutionContext } from "@cloudflare/workers-types";

import {
  SITE_VERSION,
  markdownPathFor,
  normalizeSitePath,
  parseMarkdownPath,
  parseSitePath,
  type EdgeContext,
  type SiteRoute,
  type WorkerEnv,
} from "./contracts.ts";
import { SKILL_MD, SKILL_REFERENCES, buildAgentSkillsIndex, buildLlmsFullTxt, buildLlmsTxt } from "./content/agent/index.ts";
import { loadPresetCatalog } from "./content/agent/presets.ts";
import { DOCS_CATALOG } from "./content/docs/index.ts";
import { FACTS } from "./facts.ts";
import { CONTENT_SIGNAL, buildAgentLinkHeader, estimateMarkdownTokens, handleMarkdownRoute, wantsMarkdown } from "./server/markdown.ts";
import { handleOgRequest } from "./server/og.ts";
import { injectEdgeMeta, renderRobotsTxt, renderSitemapXml, resolveRouteMeta } from "./server/seo.ts";
import { handleShareGet, handleSharePost } from "./server/share.ts";

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);

/** env.SITE_ORIGIN in production; the request origin on localhost (alchemy dev). */
const resolveOrigin = (env: WorkerEnv, url: URL): string => {
  if (LOCAL_HOSTNAMES.has(url.hostname) || url.hostname.endsWith(".localhost")) return url.origin;
  const configured = env.SITE_ORIGIN?.trim() ?? "";
  return configured === "" ? url.origin : configured.replace(/\/+$/, "");
};

// --- responses ----------------------------------------------------------------

const textResponse = (
  body: string,
  contentType: string,
  init: { readonly status?: number; readonly headers?: Readonly<Record<string, string>> } = {},
): Response =>
  new Response(body, {
    status: init.status ?? 200,
    headers: { "content-type": contentType, "x-content-type-options": "nosniff", ...init.headers },
  });

const jsonResponse = (status: number, body: unknown, headers: Readonly<Record<string, string>> = {}): Response =>
  textResponse(JSON.stringify(body), "application/json; charset=utf-8", {
    status,
    headers: { "cache-control": "no-store", ...headers },
  });

const methodNotAllowed = (allowed: ReadonlyArray<string>, isApi: boolean): Response =>
  isApi
    ? jsonResponse(405, { error: "Method not allowed", code: "METHOD_NOT_ALLOWED" }, { allow: allowed.join(", ") })
    : textResponse("Method not allowed\n", "text/plain; charset=utf-8", {
        status: 405,
        headers: { allow: allowed.join(", ") },
      });

const redirect = (status: 301 | 308, location: string): Response =>
  new Response(null, { status, headers: { location, "cache-control": "public, max-age=3600" } });

/**
 * Short installer redirects (`/install.sh`, `/install.ps1`): answer 302 with no body to the scripts
 * on main (a temporary redirect, cached 5 minutes, so a move of the scripts is picked up quickly).
 * The site's own commands use these short URLs while the README keeps raw GitHub.
 */
const INSTALLER_REDIRECTS: Readonly<Record<string, string>> = {
  "/install.sh": FACTS.installScripts.sh,
  "/install.ps1": FACTS.installScripts.ps1,
};

const installerRedirect = (location: string): Response =>
  new Response(null, { status: 302, headers: { location, "cache-control": "public, max-age=300" } });

/** Re-wraps a response (handler responses may carry immutable headers). */
const withHeaders = (response: Response, mutate: (headers: Headers) => void): Response => {
  const headers = new Headers(response.headers);
  mutate(headers);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};

const withVaryAccept = (response: Response): Response =>
  withHeaders(response, (headers) => {
    const vary = headers.get("vary");
    const values = vary === null ? [] : vary.split(",").map((value) => value.trim().toLowerCase());
    if (!values.includes("accept") && !values.includes("*")) headers.set("vary", vary === null ? "Accept" : `${vary}, Accept`);
  });

// --- routes -------------------------------------------------------------------

const isApiPath = (path: string): boolean => path === "/api" || path.startsWith("/api/");

const handleApi = async (edge: EdgeContext, method: string, path: string): Promise<Response> => {
  if (path === "/api/health") {
    if (method !== "GET" && method !== "HEAD") return methodNotAllowed(["GET", "HEAD"], true);
    return jsonResponse(200, { ok: true, version: SITE_VERSION, kvBound: Boolean(edge.env.SHARES_KV) });
  }
  if (path === "/api/share") {
    if (method !== "POST") return methodNotAllowed(["POST"], true);
    return handleSharePost(edge);
  }
  const shareMatch = /^\/api\/share\/([^/]+)$/.exec(path);
  if (shareMatch !== null) {
    if (method !== "GET" && method !== "HEAD") return methodNotAllowed(["GET", "HEAD"], true);
    let id: string;
    try {
      id = decodeURIComponent(shareMatch[1] ?? "");
    } catch {
      return jsonResponse(400, { error: "Invalid share id", code: "INVALID_ID" });
    }
    return handleShareGet(edge, id);
  }
  return jsonResponse(404, { error: "Not found", code: "NOT_FOUND", path });
};

/** Routes that answer Markdown to `Accept: text/markdown` */
const isNegotiable = (route: SiteRoute): boolean => {
  switch (route._tag) {
    case "Home":
    case "LearnIndex":
    case "LearnChapter":
    case "DocsIndex":
    case "DocsArticle":
    case "Playground":
    case "Downloads":
      return true;
    case "SharedPlayground":
    case "NotFound":
      return false;
  }
};

/** index.html from ASSETS. Fetch "/" (not "/index.html", which 307s to "/"). */
const fetchShellHtml = async (edge: EdgeContext): Promise<string> => {
  const response = await edge.env.ASSETS.fetch(
    new Request(new URL("/", edge.request.url), { method: "GET", headers: { accept: "text/html" } }),
  );
  if (!response.ok) {
    throw new Error(`SPA shell fetch from ASSETS returned HTTP ${response.status} ${response.statusText}`);
  }
  return response.text();
};

/**
 * The 301 target for a known docs slug under the wrong quadrant (`/docs/guides/cli` -> `/docs/reference/cli`),
 * keeping a `.md` suffix; null for a real article, an unknown slug or any other route. Slugs are unique across quadrants.
 */
const relocatedDocPath = (path: string): string | null => {
  const suffix = path.endsWith(".md") ? ".md" : "";
  const route = parseSitePath(suffix === "" ? path : path.slice(0, -suffix.length));
  if (route._tag !== "DocsArticle") return null;
  if (DOCS_CATALOG.some((doc) => doc.quadrant === route.quadrant && doc.slug === route.slug)) return null;
  const home = DOCS_CATALOG.find((doc) => doc.slug === route.slug);
  return home === undefined ? null : `${home.path}${suffix}`;
};

/** `markdownAsked`: the request wants Markdown, so a missing page answers a Markdown 404 instead of the HTML one. */
const renderHtmlRoute = async (edge: EdgeContext, route: SiteRoute, markdownAsked: boolean): Promise<Response> => {
  const [shellHtml, meta] = await Promise.all([fetchShellHtml(edge), resolveRouteMeta(edge, route)]);
  if (meta.status === 404 && markdownAsked) return withVaryAccept(await handleMarkdownRoute(edge, route));
  return textResponse(injectEdgeMeta(shellHtml, meta, edge.origin), "text/html; charset=utf-8", {
    status: meta.status,
    headers: {
      "cache-control": meta.status === 404 ? "no-store" : "public, max-age=0, must-revalidate",
      "referrer-policy": "strict-origin-when-cross-origin",
      "content-signal": CONTENT_SIGNAL,
      // A page's `.md` mirror (a 404 has none).
      link: buildAgentLinkHeader(edge.origin, meta.status === 200 ? (markdownPathFor(route) ?? undefined) : undefined),
      // The page is rendered in the reader's chosen theme (its cookie, src/data/ChosenTheme.ts).
      vary: "Accept, Cookie",
    },
  });
};

const AGENT_CACHE = { "cache-control": "public, max-age=300" } as const;
const REVALIDATE_CACHE = { "cache-control": "public, max-age=0, must-revalidate" } as const;
const SEO_CACHE = { "cache-control": "public, max-age=3600" } as const;

const lookupSkillReference = (path: string): string | undefined => {
  const prefix = path.startsWith("/references/")
    ? "/references/"
    : path.startsWith("/.well-known/agent-skills/tiger-tla/references/")
      ? "/.well-known/agent-skills/tiger-tla/references/"
      : null;
  if (prefix === null) return undefined;
  const name = path.slice(prefix.length);
  if (name === "" || name.includes("/")) return undefined;
  return Object.prototype.hasOwnProperty.call(SKILL_REFERENCES, name) ? SKILL_REFERENCES[name] : undefined;
};

const dispatch = async (edge: EdgeContext): Promise<Response> => {
  const { request, url } = edge;
  const method = request.method.toUpperCase();
  const rawPath = url.pathname;

  if (isApiPath(rawPath)) return handleApi(edge, method, normalizeSitePath(rawPath));

  if (rawPath.startsWith("/og/")) {
    if (method !== "GET" && method !== "HEAD") return methodNotAllowed(["GET", "HEAD"], false);
    return handleOgRequest(edge);
  }

  if (method !== "GET" && method !== "HEAD") return methodNotAllowed(["GET", "HEAD"], false);

  const path = normalizeSitePath(rawPath);
  if (path !== rawPath) return redirect(301, `${path}${url.search}`);

  const installer = INSTALLER_REDIRECTS[path];
  if (installer !== undefined) return installerRedirect(installer);

  switch (path) {
    case "/skill.md":
    case "/.well-known/agent-skills/tiger-tla/SKILL.md":
      return textResponse(SKILL_MD, "text/markdown; charset=utf-8", {
        headers: {
          ...AGENT_CACHE,
          "content-signal": CONTENT_SIGNAL,
          "x-markdown-tokens": estimateMarkdownTokens(SKILL_MD),
          link: buildAgentLinkHeader(edge.origin),
        },
      });
    case "/.well-known/agent-skills/index.json":
      return textResponse(await buildAgentSkillsIndex(edge.origin), "application/json; charset=utf-8", {
        headers: {
          ...REVALIDATE_CACHE,
          "content-signal": CONTENT_SIGNAL,
          link: buildAgentLinkHeader(edge.origin),
        },
      });
    case "/llms.txt":
      return textResponse(buildLlmsTxt(edge.origin), "text/plain; charset=utf-8", {
        headers: {
          ...AGENT_CACHE,
          "content-signal": CONTENT_SIGNAL,
          link: buildAgentLinkHeader(edge.origin),
        },
      });
    case "/llms-full.txt":
      return textResponse(buildLlmsFullTxt(edge.origin, await loadPresetCatalog(edge.env, request.url)), "text/plain; charset=utf-8", {
        headers: {
          ...AGENT_CACHE,
          "content-signal": CONTENT_SIGNAL,
          link: buildAgentLinkHeader(edge.origin),
        },
      });
    case "/robots.txt":
      return textResponse(renderRobotsTxt(edge.origin), "text/plain; charset=utf-8", { headers: SEO_CACHE });
    case "/sitemap.xml":
      return textResponse(renderSitemapXml(edge.origin, (await loadPresetCatalog(edge.env, edge.request.url)).presets.map((preset) => preset.id)), "application/xml; charset=utf-8", {
        headers: SEO_CACHE,
      });
  }

  const skillRef = lookupSkillReference(path);
  if (skillRef !== undefined) {
    return textResponse(skillRef, "text/markdown; charset=utf-8", {
      headers: {
        ...AGENT_CACHE,
        "content-signal": CONTENT_SIGNAL,
        "x-markdown-tokens": estimateMarkdownTokens(skillRef),
        link: buildAgentLinkHeader(edge.origin),
      },
    });
  }
  if (path.startsWith("/references/") || path.startsWith("/.well-known/agent-skills/tiger-tla/references/")) {
    return textResponse(`Not found: ${path}\n`, "text/plain; charset=utf-8", {
      status: 404,
      headers: { "cache-control": "no-store" },
    });
  }

  const relocated = relocatedDocPath(path);
  if (relocated !== null) return redirect(301, `${relocated}${url.search}`);

  if (path.endsWith(".md")) {
    // Explicit Markdown mirrors; unknown ones get handleMarkdownRoute's Markdown 404.
    return handleMarkdownRoute(edge, parseMarkdownPath(path) ?? { _tag: "NotFound", path });
  }

  const lastSegment = path.slice(path.lastIndexOf("/") + 1);
  if (lastSegment.includes(".")) {
    // A file that is not in ASSETS (e.g. /favicon.ico, a stale /assets/*.js chunk).
    return textResponse(`Not found: ${path}\n`, "text/plain; charset=utf-8", {
      status: 404,
      headers: { "cache-control": "no-store" },
    });
  }

  const route = parseSitePath(path, url.search);
  const markdownAsked = wantsMarkdown(request);
  // A route without a mirror (`/nope`) answers a Markdown 404; a shared playground, only when it is missing.
  if (markdownAsked && (isNegotiable(route) || route._tag === "NotFound")) return withVaryAccept(await handleMarkdownRoute(edge, route));
  return renderHtmlRoute(edge, route, markdownAsked);
};

const internalError = (request: Request): Response => {
  const path = new URL(request.url).pathname;
  return isApiPath(path)
    ? jsonResponse(500, { error: "Internal error", code: "INTERNAL_ERROR" })
    : textResponse("Internal error\n", "text/plain; charset=utf-8", {
        status: 500,
        headers: { "cache-control": "no-store" },
      });
};

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const edge: EdgeContext = { request, url, env, ctx, origin: resolveOrigin(env, url) };
    let response: Response;
    try {
      response = await dispatch(edge);
    } catch (error) {
      console.error(`[tiger-tla] ${request.method} ${url.pathname}${url.search} failed:`, error);
      response = internalError(request);
    }
    if (request.method.toUpperCase() === "HEAD") {
      // No body, and the length a GET would send (a runtime may otherwise answer `content-length: 0`).
      const headers = new Headers(response.headers);
      if (response.body !== null) {
        const length = (await response.arrayBuffer()).byteLength;
        if (!headers.has("content-length")) headers.set("content-length", String(length));
      }
      return new Response(null, { status: response.status, statusText: response.statusText, headers });
    }
    return response;
  },
};
