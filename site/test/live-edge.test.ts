/**
 * V-02..V-08, V-10..V-14 (DS G-02..G-07): black-box HTTP checks against a LIVE
 * `bunx alchemy dev` (zero JS, plain fetch like curl).
 *
 *   V01_BASE_URL=http://localhost:1337 bun test test/live-edge.test.ts
 *
 * Skipped when V01_BASE_URL is unset so `bun test` stays hermetic.
 * Writes OG PNGs to $V01_ARTIFACTS (default /tmp/screenshots/v01) and the
 * created share ids to $V01_ARTIFACTS/share-ids.json for the browser audit.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { CLAIMS, FACTS, fmt } from "../src/facts.ts";
// The pages' own trees, rendered here the way the Worker renders them (server/seo.ts), for the parity checks.
import "../src/figures/static.ts";
import { DOC_QUADRANTS, LEARN_CHAPTER_SLUGS, type SiteRoute } from "../src/contracts.ts";
import { parsePresetCatalog } from "../src/content/agent/presets.ts";
import { DOCS_CATALOG } from "../src/content/docs/index.ts";
import { notFoundTree } from "../src/layout.ts";
import { docsArticleTree, docsIndexTree } from "../src/pages/docs/tree.ts";
import { downloadsContent } from "../src/pages/downloads/content.ts";
import { NEUTRAL_INSTALL_TAB, installTabsTree } from "../src/pages/downloads/installTabs.ts";
import { renderAppHtml } from "../src/server/render.ts";
import { treeKit } from "../src/ui/components.ts";
import { landingTree } from "../src/pages/landing/tree.ts";
import { LEARN_CHAPTERS } from "../src/pages/learn/chapters/index.ts";
import { learnChapterTree, learnIndexTree } from "../src/pages/learn/tree.ts";
import { START_EXAMPLES } from "../src/pages/playground/examples.ts";
import { INITIAL_SHARE_ELEMENT_ID } from "../src/pages/playground/source.ts";
import { nameFromTitle, playgroundTree } from "../src/pages/playground/tree.ts";
import { toHtml, walk, type UiElement, type UiNode } from "../src/ui/tree.ts";

const BASE = process.env.V01_BASE_URL ?? "";
const ARTIFACTS = process.env.V01_ARTIFACTS ?? "/tmp/screenshots/v01";
const live = BASE !== "";

const HTML_ROUTES = ["/", "/learn", "/learn/01-states", "/docs", "/docs/reference/cli", "/playground", "/downloads"] as const;
const NOT_FOUND = [
  "/nonexistent",
  "/nonexistent-page",
  "/learn/99-nope",
  "/learn/99-invalid",
  "/docs/reference/nope",
  "/docs/reference/missing",
  "/p/doesnotexist",
  "/p/nonexistent1",
] as const;
const NOT_FOUND_NON_HTML = ["/api/share/nonexistent1", "/og/p/nonexistent1.png"] as const;
const BROWSER_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
const TWITTERBOT = "Twitterbot/1.0";
const SUBCOMMANDS = ["ttla", "mcp", "skill", "explain", "fix", "pcal", "conform", "mutate", "suite", "typecheck", "lsp", "debug", "java"] as const;
/** Every exit status the binary returns, including 14, 75, 76 and 77, which the usage text omits. */
const EXIT_CODES = ["0", "1", "10", "11", "12", "13", "14", "20", "21", "22", "23", "24", "75", "76", "77", "150", "151", "255"] as const;
/** Old or false claims (fact ledger Part 6) that no served page may carry; the full list is in test/facts.test.ts. */
const NEVER_SERVED = ["tlaplus-leaderboard", "7 open", "#1 in CPU", "Ranks #1", "ranked #1", "zero network", "nm -u", "otool", "telemetry", "outbound connection", "phone home"] as const;
/** Arena numbers that belong on the benchmarks article only, never in a summary (DESIGN.md §6 v3). */
const ARENA_NUMERALS: ReadonlyArray<string> = [
  FACTS.arena.runDate,
  fmt.arenaDate(),
  `${FACTS.arena.sharedModels} shared`,
  ...FACTS.arena.checkers.flatMap((checker) => [fmt.seconds(checker.cpuSeconds), fmt.arenaSolved(checker.id)]),
];
/** The old self-run numbers: allowed only in the benchmarks article's provenance sections. */
const OLD_SELF_RUN = ["27.5×", "51.2 ms", "3.46 s", "3,463.7", "v0.10.1"] as const;

const url = (path: string): string => new URL(path, BASE).href;
/** Same path on the live server, whatever origin the page printed. */
const local = (absolute: string): string => {
  const u = new URL(absolute);
  return url(u.pathname + u.search);
};

const get = (path: string, init: RequestInit = {}): Promise<Response> => fetch(url(path), { redirect: "manual", ...init });

const decodeEntities = (s: string): string =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const metaContent = (html: string, attr: "name" | "property", key: string): string | null => {
  const re = new RegExp(`<meta\\s+${attr}="${key.replace(/[.:]/g, (c) => `\\${c}`)}"\\s+content="([^"]*)"\\s*/?>`, "i");
  const m = re.exec(html);
  return m?.[1] === undefined ? null : decodeEntities(m[1]);
};

const titleOf = (html: string): string | null => {
  const m = /<title>([^<]*)<\/title>/i.exec(html);
  return m?.[1] === undefined ? null : decodeEntities(m[1]);
};

const canonicalOf = (html: string): string | null => /<link\s+rel="canonical"\s+href="([^"]+)"/i.exec(html)?.[1] ?? null;

const jsonLdBlocks = (html: string): Array<unknown> =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1] ?? "") as unknown);

/** Text inside `<div id="root">` up to the first script tag after it. */
/** The served page body: the App's markup in `<div id="app">`, up to its state script. */
const rootFallback = (html: string): string => {
  const start = html.indexOf('<div id="app">');
  if (start === -1) return "";
  const rest = html.slice(start);
  const end = rest.indexOf('<script type="application/json" id="app-state">');
  return end === -1 ? rest : rest.slice(0, end);
};

const visibleText = (fragment: string): string => fragment.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const pngInfo = (bytes: Uint8Array): { magic: string; ihdr: string; width: number; height: number } => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    magic: [...bytes.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join(""),
    ihdr: new TextDecoder().decode(bytes.slice(12, 16)),
    width: view.getUint32(16),
    height: view.getUint32(20),
  };
};

const VALID_SPEC = `---- MODULE V01Share ----
VARIABLE x
Init == x = 0
Next == x < 3 /\\ x' = x + 1
Safe == x <= 3
====
`;
const VALID_CFG = "INIT Init\nNEXT Next\nINVARIANT Safe\n";

interface Created {
  readonly id: string;
  readonly url: string;
  readonly ogUrl: string;
  readonly createdAt: string;
}

const postShare = (body: unknown, raw?: string): Promise<Response> =>
  fetch(url("/api/share"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: raw ?? JSON.stringify(body),
  });

let share: Created;
let xssShare: Created;

describe.skipIf(!live)("live edge (alchemy dev)", () => {
  beforeAll(async () => {
    mkdirSync(ARTIFACTS, { recursive: true });
    const res = await postShare({ title: "V-01 live share", spec: VALID_SPEC, cfg: VALID_CFG, flags: { deadlock: false, symbolic: false, symmetry: false } });
    if (res.status !== 201) throw new Error(`POST /api/share returned ${res.status}: ${await res.text()}`);
    share = (await res.json()) as Created;
    const xss = await postShare({
      title: "<script>alert(1)</script>",
      spec: "---- MODULE X ----\n</script><img src=x onerror=alert(1)>\n\u2028\u2029<!--\n====\n",
      cfg: "INIT Init\n</script><svg onload=alert(2)>",
    });
    if (xss.status !== 201) throw new Error(`XSS POST /api/share returned ${xss.status}: ${await xss.text()}`);
    xssShare = (await xss.json()) as Created;
    writeFileSync(join(ARTIFACTS, "share-ids.json"), JSON.stringify({ share, xssShare }, null, 2));
  });

  describe("V-02 G-02 edge HTML + crawler meta (no JS)", () => {
    const seenTitles = new Set<string>();
    for (const route of HTML_ROUTES) {
      test(route, async () => {
        const res = await get(route);
        expect(res.status).toBe(200);
        expect(res.headers.get("content-type") ?? "").toContain("text/html");
        const html = await res.text();
        const title = titleOf(html);
        expect(title).not.toBeNull();
        expect(seenTitles.has(title ?? "")).toBe(false);
        seenTitles.add(title ?? "");
        expect((metaContent(html, "name", "description") ?? "").length).toBeGreaterThan(20);
        const canonical = canonicalOf(html);
        expect(canonical).not.toBeNull();
        expect(new URL(canonical ?? "").pathname).toBe(route);
        expect(metaContent(html, "property", "og:title")).toBe(title);
        expect((metaContent(html, "property", "og:description") ?? "").length).toBeGreaterThan(20);
        expect(metaContent(html, "property", "og:image") ?? "").toMatch(/^https?:\/\/.+\.png$/);
        expect(metaContent(html, "name", "twitter:card")).toBe("summary_large_image");
        const ld = jsonLdBlocks(html);
        expect(ld.length).toBeGreaterThan(0);
        for (const block of ld) expect((block as Record<string, unknown>)["@context"]).toBe("https://schema.org");
        const fallback = rootFallback(html);
        expect(fallback).toMatch(/<main\b/);
        const mainText = visibleText(/<main\b[\s\S]*?<\/main>/.exec(fallback)?.[0] ?? "");
        expect(mainText.length).toBeGreaterThan(80);
      });
    }
  });

  describe("V-03 G-02 Twitterbot sees complete cards, og:image is a live PNG", () => {
    const routes = (): Array<string> => [...HTML_ROUTES, "/learn/04-sets-functions", new URL(share.url).pathname];
    test("all routes + fresh /p/:id", async () => {
      for (const route of routes()) {
        const res = await get(route, { headers: { "user-agent": TWITTERBOT } });
        expect({ route, status: res.status }).toEqual({ route, status: 200 });
        const html = await res.text();
        for (const [attr, key] of [
          ["property", "og:title"],
          ["property", "og:description"],
          ["property", "og:image"],
          ["name", "twitter:title"],
          ["name", "twitter:description"],
          ["name", "twitter:image"],
        ] as const) {
          expect({ route, key, present: (metaContent(html, attr, key) ?? "").length > 0 }).toEqual({ route, key, present: true });
        }
        expect({ route, card: metaContent(html, "name", "twitter:card") }).toEqual({ route, card: "summary_large_image" });
        const image = metaContent(html, "property", "og:image") ?? "";
        expect(new URL(image).protocol).toMatch(/^https?:$/);
        const png = await fetch(local(image));
        expect({ route, image, status: png.status, type: png.headers.get("content-type") }).toEqual({ route, image, status: 200, type: "image/png" });
        const info = pngInfo(new Uint8Array(await png.arrayBuffer()));
        expect({ route, w: info.width, h: info.height }).toEqual({ route, w: 1200, h: 630 });
      }
    });
  });

  describe("V-04 G-03 real 404s", () => {
    for (const route of NOT_FOUND) {
      test(`${route} -> 404 + noindex`, async () => {
        const res = await get(route);
        expect(res.status).toBe(404);
        const html = await res.text();
        expect(html).toMatch(/<meta\s+name="robots"\s+content="noindex[^"]*"\s*\/?>/);
      });
    }
    for (const route of NOT_FOUND_NON_HTML) {
      test(`${route} -> 404`, async () => {
        expect((await get(route)).status).toBe(404);
      });
    }
  });

  describe("V-05/V-06 G-04 markdown negotiation + .md mirrors", () => {
    const negotiated = ["/", "/learn", "/learn/01-states", "/docs/reference/cli", "/downloads"];
    for (const accept of ["text/markdown", "text/markdown, */*", "text/markdown, text/html;q=0.8"]) {
      test(`Accept: ${accept}`, async () => {
        for (const route of negotiated) {
          const res = await get(route, { headers: { accept } });
          expect({ route, accept, status: res.status }).toEqual({ route, accept, status: 200 });
          expect({ route, type: res.headers.get("content-type") }).toEqual({ route, type: "text/markdown; charset=utf-8" });
          expect({ route, vary: (res.headers.get("vary") ?? "").toLowerCase() }).toEqual({ route, vary: "accept" });
          const md = await res.text();
          expect({ route, frontmatter: md.startsWith("---\n") }).toEqual({ route, frontmatter: true });
        }
      });
    }
    for (const accept of [BROWSER_ACCEPT, "text/html,application/xhtml+xml,*/*", "text/markdown;q=0.1, text/html"]) {
      test(`browser Accept: ${accept}`, async () => {
        for (const route of negotiated) {
          const res = await get(route, { headers: { accept } });
          expect({ route, status: res.status }).toEqual({ route, status: 200 });
          expect({ route, html: (res.headers.get("content-type") ?? "").startsWith("text/html") }).toEqual({ route, html: true });
          expect({ route, vary: (res.headers.get("vary") ?? "").toLowerCase().includes("accept") }).toEqual({ route, vary: true });
        }
      });
    }
    for (const mirror of ["/index.md", "/learn.md", "/learn/01-states.md", "/docs/reference/cli.md", "/playground.md", "/docs.md", "/downloads.md"]) {
      test(`${mirror} 200 text/markdown, single frontmatter`, async () => {
        const res = await get(mirror);
        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
        const md = await res.text();
        expect(md.startsWith("---\n")).toBe(true);
        const fences = md.split("\n").filter((line) => line === "---").length;
        // one frontmatter = exactly two `---` lines, and both before the first heading
        const firstHeading = md.split("\n").findIndex((line) => line.startsWith("# "));
        const fenceIdx = md.split("\n").flatMap((line, i) => (line === "---" ? [i] : []));
        expect({ mirror, fences }).toEqual({ mirror, fences: 2 });
        expect((fenceIdx[1] ?? Infinity) < firstHeading).toBe(true);
        expect((md.match(/^title: /gm) ?? []).length).toBe(1);
      });
    }
  });

  describe("V-07/V-08 G-05 agent + crawl discovery", () => {
    const TYPES: Record<string, string> = {
      "/llms.txt": "text/plain; charset=utf-8",
      "/llms-full.txt": "text/plain; charset=utf-8",
      "/robots.txt": "text/plain; charset=utf-8",
      "/sitemap.xml": "application/xml; charset=utf-8",
      "/skill.md": "text/markdown; charset=utf-8",
    };
    for (const [path, type] of Object.entries(TYPES)) {
      test(`${path} 200 ${type}`, async () => {
        const res = await get(path);
        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe(type);
        expect((await res.text()).length).toBeGreaterThan(40);
      });
    }

    test("/skill.md <= 3500 tokens (3 estimators), all subcommands and 18 exit codes", async () => {
      const text = await (await get("/skill.md")).text();
      const byChars = Math.ceil(text.length / 4);
      const words = text.split(/\s+/).filter(Boolean).length;
      const byWords = Math.ceil(words * 1.35);
      // GPT-style pre-tokenizer split (words, numbers, punctuation runs, spaces)
      const byPretok = (text.match(/'(?:[sdmt]|ll|ve|re)| ?\p{L}+| ?\p{N}{1,3}| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+/gu) ?? []).length;
      writeFileSync(join(ARTIFACTS, "skill-tokens.json"), JSON.stringify({ chars: text.length, byChars, words, byWords, byPretok }, null, 2));
      expect(byChars).toBeLessThanOrEqual(3500);
      expect(byWords).toBeLessThanOrEqual(3500);
      expect(byPretok).toBeLessThanOrEqual(3500);
      for (const sub of SUBCOMMANDS) expect({ sub, present: new RegExp(`\\b${sub}\\b`).test(text) }).toEqual({ sub, present: true });
      for (const code of EXIT_CODES) expect({ code, present: new RegExp(`(^|[^0-9])${code}([^0-9]|$)`, "m").test(text) }).toEqual({ code, present: true });
    });

    test("summaries carry the headline and a benchmarks link; the receipts live on the benchmarks article", async () => {
      const md = { headers: { Accept: "text/markdown" } };
      // [path, init, summary]: a summary has the headline and no Arena numeral; the others carry the numbers.
      const pages: ReadonlyArray<readonly [string, RequestInit, boolean]> = [
        ["/", { headers: { Accept: BROWSER_ACCEPT } }, true],
        ["/", md, true],
        ["/index.md", {}, true],
        ["/llms.txt", {}, true],
        ["/skill.md", {}, true],
        ["/llms-full.txt", {}, false],
        ["/docs/explanation/benchmarks.md", {}, false],
      ];
      for (const [path, init, summary] of pages) {
        const res = await get(path, init);
        expect({ path, status: res.status }).toEqual({ path, status: 200 });
        const raw = decodeEntities(await res.text());
        // An HTML page is its own tree now: what a reader sees counts, not drawings (SVG coordinates) or the
        // bar table's visually hidden values (COPY.md "The benchmark": no numeral drawn).
        const text = (res.headers.get("content-type") ?? "").startsWith("text/html")
          ? raw.replace(/<svg\b[\s\S]*?<\/svg>/g, "").replace(/<span class="sr-only">[^<]*<\/span>/g, "")
          : raw;
        expect({ path, version: text.includes(FACTS.version) }).toEqual({ path, version: true });
        const never = NEVER_SERVED.filter((needle) => text.toLowerCase().includes(needle.toLowerCase()));
        expect({ path, never }).toEqual({ path, never: [] });
        if (summary) {
          expect({ path, headline: text.includes(CLAIMS.headline), link: text.includes("/docs/explanation/benchmarks") }).toEqual({ path, headline: true, link: true });
          const numerals = ARENA_NUMERALS.filter((needle) => text.includes(needle));
          expect({ path, numerals }).toEqual({ path, numerals: [] });
          const old = OLD_SELF_RUN.filter((needle) => text.includes(needle));
          expect({ path, old }).toEqual({ path, old: [] });
        } else {
          // llms-full.txt concatenates the docs, so it carries the benchmarks article too.
          expect({ path, arenaDate: text.includes(fmt.arenaDate()), measured: text.includes(`ttla ${FACTS.arena.measuredVersion}`) }).toEqual({ path, arenaDate: true, measured: true });
        }
      }
      const limits = await get("/docs/explanation/limits.md");
      expect(limits.status).toBe(200);
      expect(await limits.text()).toContain("# What ttla does not do");
    });

    test("robots.txt allows crawl and points at the sitemap", async () => {
      const text = await (await get("/robots.txt")).text();
      expect(text).toMatch(/User-agent: \*/);
      expect(text).toMatch(/Sitemap: https?:\/\/\S+\/sitemap\.xml/);
    });

    test("every URL in /sitemap.xml and /llms.txt returns 200", async () => {
      const sitemap = await (await get("/sitemap.xml")).text();
      const llms = await (await get("/llms.txt")).text();
      const fromSitemap = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? "");
      const fromLlms = [...llms.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map((m) => m[1] ?? "");
      expect(fromSitemap.length).toBeGreaterThanOrEqual(20);
      expect(fromLlms.length).toBeGreaterThanOrEqual(20);
      const all = [...new Set([...fromSitemap, ...fromLlms])];
      // Site URLs carry the request origin; anything else is an outbound link
      // (e.g. the GitHub repo) and is fetched as-is, following redirects.
      const siteOrigin = new URL(fromSitemap[0] ?? BASE).origin;
      const internal = all.filter((href) => new URL(href).origin === siteOrigin);
      const external = all.filter((href) => new URL(href).origin !== siteOrigin);
      expect(internal.length).toBeGreaterThanOrEqual(20);
      const bad: Array<string> = [];
      for (const href of internal) {
        const res = await fetch(local(href), { redirect: "manual" });
        if (res.status !== 200) bad.push(`${res.status} ${href}`);
        await res.arrayBuffer();
      }
      for (const href of external) {
        const res = await fetch(href, { redirect: "follow" });
        if (res.status !== 200) bad.push(`${res.status} ${href} (external)`);
        await res.arrayBuffer();
      }
      writeFileSync(join(ARTIFACTS, "crawl-urls.json"), JSON.stringify({ count: all.length, internal: internal.length, external, bad, all }, null, 2));
      expect(bad).toEqual([]);
    });
  });

  describe("installer redirects and the downloads page", () => {
    const installers: ReadonlyArray<readonly [string, string]> = [
      ["/install.sh", FACTS.installScripts.sh],
      ["/install.ps1", FACTS.installScripts.ps1],
    ];
    for (const [path, target] of installers) {
      test(`${path} -> 302 ${target}, short cache, no body; HEAD too`, async () => {
        for (const method of ["GET", "HEAD"] as const) {
          const res = await get(path, { method });
          const body = await res.text();
          expect({ path, method, status: res.status, location: res.headers.get("location"), body }).toEqual({ path, method, status: 302, location: target, body: "" });
          expect(res.headers.get("cache-control")).toBe("public, max-age=300");
        }
        expect((await get(path, { method: "POST" })).status).toBe(405);
      });
    }

    test("/downloads lists every live channel's command in the no-JS HTML and never a pending one", async () => {
      const html = decodeEntities(await (await get("/downloads")).text());
      const main = /<main\b[\s\S]*?<\/main>/.exec(rootFallback(html))?.[0] ?? "";
      for (const channel of fmt.liveChannels()) for (const command of channel.commands) expect({ id: channel.id, found: main.includes(command) }).toEqual({ id: channel.id, found: true });
      for (const channel of FACTS.channels.filter((c) => c.status === "pending")) {
        for (const needle of [...channel.commands, ...channel.links.map((link) => link.url)]) expect({ id: channel.id, needle, found: html.includes(needle) }).toEqual({ id: channel.id, needle, found: false });
      }
      // The page's layout CSS reaches the no-JS page through index.html's stylesheet.
      const sheets = [...html.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => m[1] ?? "");
      const css = (await Promise.all(sheets.map(async (href) => (await get(href)).text()))).join("\n");
      expect(css).toContain(".dl-install");
    });
  });

  describe("every route serves its page's own tree (one renderer)", () => {
    /** The `<div id="root">` content of a served page. */
    /** The App's markup the Worker served (inside `<div id="app">`, before its state script). */
    const rootOf = (html: string): string => {
      const start = html.indexOf('<div id="app">');
      const end = html.indexOf('</div><script type="application/json" id="app-state">');
      if (start === -1 || end === -1) throw new Error("served HTML has no <div id=\"app\"> followed by its state");
      return html.slice(start + '<div id="app">'.length, end);
    };
    /** What a legacy page's host holds: the page's tree as the Worker renders it (STAGE 1). */
    const legacyOf = (root: string): string | null => {
      const match = /<tiger-legacy data-page="[a-z]+">([\s\S]*)<\/tiger-legacy>/.exec(root);
      return match === null ? null : (match[1] ?? "");
    };
    /** The page's h1 as markup: a heading can hold marks (the TLA+ mark on /learn), so its text alone is not in the HTML. */
    const h1Of = (tree: UiNode): string => {
      let found: UiElement | null = null;
      walk(tree, (node) => {
        if (found === null && node.kind === "el" && node.tag === "h1") found = node;
      });
      if (found === null) throw new Error("the page's tree has no h1");
      return toHtml(found);
    };
    const encode = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    interface Case {
      readonly path: string;
      readonly route: SiteRoute;
      readonly status: 200 | 404;
      readonly tree: () => UiElement;
    }
    const pages = (): ReadonlyArray<Case> => [
      { path: "/", route: { _tag: "Home" }, status: 200, tree: () => landingTree({ target: "client" }) },
      { path: "/docs", route: { _tag: "DocsIndex" }, status: 200, tree: () => docsIndexTree() },
      ...DOCS_CATALOG.map((doc): Case => ({ path: doc.path, route: { _tag: "DocsArticle", quadrant: doc.quadrant, slug: doc.slug }, status: 200, tree: () => docsArticleTree(doc) })),
      { path: "/learn", route: { _tag: "LearnIndex" }, status: 200, tree: () => learnIndexTree(LEARN_CHAPTERS) },
      ...LEARN_CHAPTERS.map((chapter): Case => ({
        path: `/learn/${chapter.slug}`,
        route: { _tag: "LearnChapter", slug: chapter.slug },
        status: 200,
        tree: () => learnChapterTree(chapter, { chapters: LEARN_CHAPTERS, interactive: false }),
      })),
      { path: "/playground", route: { _tag: "Playground" }, status: 200, tree: () => playgroundTree(START_EXAMPLES[0]!) },
      ...START_EXAMPLES.map((example): Case => ({
        path: `/playground?preset=${example.id}`,
        route: { _tag: "Playground", presetId: example.id },
        status: 200,
        tree: () => playgroundTree(example),
      })),
      // An unknown preset is the default example, with a 200 (as the client does).
      { path: "/playground?preset=no-such-example", route: { _tag: "Playground", presetId: "no-such-example" }, status: 200, tree: () => playgroundTree(START_EXAMPLES[0]!) },
      { path: "/downloads", route: { _tag: "Downloads" }, status: 200, tree: () => downloadsContent(treeKit, { installTabs: installTabsTree({ selected: NEUTRAL_INSTALL_TAB }) }) },
      // Real 404s: an unknown path, docs slug, chapter and share all serve the shell's own 404 page.
      ...["/nonexistent-page", "/docs/reference/missing", "/learn/99-nope", "/p/nonexistent1"].map(
        (path): Case => ({ path, route: { _tag: "NotFound", path }, status: 404, tree: () => notFoundTree(path) }),
      ),
    ];

    test("served HTML is the App's render: a hosted page holds its tree, a ported page is the App's own; h1 and status right", async () => {
      const cases = pages();
      expect(cases.length).toBeGreaterThan(30);
      for (const page of cases) {
        const res = await get(page.path);
        const html = await res.text();
        const tree = page.tree();
        expect({ path: page.path, status: res.status }).toEqual({ path: page.path, status: page.status });
        expect({ path: page.path, h1: html.includes(h1Of(tree)) }).toEqual({ path: page.path, h1: true });
        // Bun 1.4.4 returns `String.raw` text with non-ASCII written as `\u00D7` (Node and workerd keep "×"), and
        // the docs' `md` tag (src/content/docs/support.ts) reads raw strings: so a tree rendered here under Bun
        // spells those characters as escapes. Read both sides with the escapes decoded.
        const decodeRaw = (text: string): string => text.replace(/\\u([0-9A-F]{4})/g, (_match, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
        const root = rootOf(html);
        const hosted = legacyOf(root);
        if (hosted !== null) {
          // A page that is still Foldkit's: its host holds the page's tree, exactly.
          expect({ path: page.path, parity: decodeRaw(hosted) === decodeRaw(toHtml(tree)) }).toEqual({ path: page.path, parity: true });
        } else {
          // A ported page (and the 404): the served markup is the App rendered for the route's canonical path.
          const own = await renderAppHtml(page.status === 404 ? page.path : new URL(page.path, BASE).pathname + new URL(page.path, BASE).search);
          expect({ path: page.path, parity: decodeRaw(root) === decodeRaw(rootOf(own)) }).toEqual({ path: page.path, parity: true });
        }
      }
    });

    test("a synced preset is served as its own example (title, note, files)", async () => {
      const catalog = parsePresetCatalog(await (await get("/presets.js")).text());
      const preset = catalog.presets[0];
      if (preset === undefined) throw new Error("/presets.js has no preset");
      const html = await (await get(`/playground?preset=${preset.id}`)).text();
      expect(titleOf(html)).toBe(`${preset.name} · Playground · tiger-tla`);
      expect(canonicalOf(html)).toEndWith(`/playground?preset=${preset.id}`);
      expect(rootOf(html)).toContain(encode(preset.name));
      // The playground names a synced preset from this <title> before /presets.js is in: its own parser must read it back.
      expect(nameFromTitle(titleOf(html) ?? "", preset.id)).toBe(preset.name);
    });

    test("a share is served as the playground page; its spec and config are the editor's static file views", async () => {
      const html = await (await get(new URL(share.url).pathname)).text();
      const root = rootOf(html);
      expect(root).toContain('<div class="pg" data-result="loading">');
      expect(root).toContain('<div class="pg-static-file" data-file="tla">');
      expect(root).toContain('<div class="pg-static-file" data-file="cfg">');
      expect(root).toContain(encode("V-01 live share"));
      expect(root).toContain("V01Share.tla");
      expect(root).toContain("V01Share.cfg");
      // The playground reads the record the Worker embeds (src/pages/playground/source.ts readEmbeddedShare):
      // same element id, and the JSON is the stored record exactly.
      const embedded = new RegExp(`<script type="application/json" id="${INITIAL_SHARE_ELEMENT_ID}">([\\s\\S]*?)</script>`).exec(html)?.[1];
      expect(embedded).toBeDefined();
      const stored = (await (await get(`/api/share/${share.id}`)).json()) as unknown;
      expect(JSON.parse(embedded ?? "") as unknown).toEqual(stored);
    });

    test("the stylesheet the no-JS page links carries every page's layout CSS; none is requested later", async () => {
      const html = await (await get("/")).text();
      const sheets = [...html.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => m[1] ?? "");
      expect(sheets.length).toBe(1);
      const css = (await Promise.all(sheets.map(async (href) => (await get(href)).text()))).join("\n");
      // One known class from each page's own stylesheet.
      for (const [file, rule] of [
        ["landing.css", ".home-figure"],
        ["docs.css", ".docs-index"],
        ["learn.css", ".learn-chapters"],
        ["lesson.css", ".ls-root"],
        ["toys.css", ".toy-stage"],
        ["BilingualSpec.css", ".bspec"],
        ["playground.css", ".pg-toolbar"],
        ["downloads.css", ".dl-install"],
      ] as const) {
        expect({ file, rule, present: css.includes(rule) }).toEqual({ file, rule, present: true });
      }
      // The third-party state graph's styles load with the playground, not on every page.
      expect(sheets.some((href) => href.includes("visualizer"))).toBe(false);
    });

    test("every page's head: title, description, canonical, Open Graph and Twitter, no benchmark numeral or rank", async () => {
      for (const page of pages().filter((entry) => entry.status === 200)) {
        const html = await (await get(page.path)).text();
        const fields = [
          titleOf(html),
          metaContent(html, "name", "description"),
          metaContent(html, "property", "og:title"),
          metaContent(html, "property", "og:description"),
          metaContent(html, "name", "twitter:title"),
          metaContent(html, "name", "twitter:description"),
        ];
        for (const field of fields) expect({ path: page.path, present: (field ?? "").length > 0 }).toEqual({ path: page.path, present: true });
        const text = fields.join(" \n ");
        const numerals = ARENA_NUMERALS.filter((needle) => text.includes(needle));
        const never = NEVER_SERVED.filter((needle) => text.toLowerCase().includes(needle.toLowerCase()));
        expect({ path: page.path, numerals, never, rank: /#1\b|\branked\b/i.test(text) }).toEqual({ path: page.path, numerals: [], never: [], rank: false });
        if (!page.path.includes("?preset=no-such")) expect(canonicalOf(html)).not.toBeNull();
      }
    });

    test("every .md mirror answers, and Accept: text/markdown works on every page that has one", async () => {
      const mirrors = [
        "/index.md",
        "/learn.md",
        ...LEARN_CHAPTER_SLUGS.map((slug) => `/learn/${slug}.md`),
        "/docs.md",
        ...DOCS_CATALOG.map((doc) => `${doc.path}.md`),
        "/playground.md",
        "/downloads.md",
      ];
      for (const mirror of mirrors) {
        const res = await get(mirror);
        expect({ mirror, status: res.status, type: res.headers.get("content-type") }).toEqual({ mirror, status: 200, type: "text/markdown; charset=utf-8" });
        const body = await res.text();
        expect({ mirror, frontmatter: body.startsWith("---\n") }).toEqual({ mirror, frontmatter: true });
        const page = mirror === "/index.md" ? "/" : mirror.slice(0, -".md".length);
        const negotiated = await get(page, { headers: { accept: "text/markdown" } });
        expect({ page, status: negotiated.status, type: negotiated.headers.get("content-type") }).toEqual({ page, status: 200, type: "text/markdown; charset=utf-8" });
        expect(await negotiated.text()).toBe(body);
      }
    });

    test("a docs article with a figure says so in its Markdown: label, caption and step sentences", async () => {
      const { MANIFEST } = await import("../src/figures/manifest.gen.ts");
      const { figuresOf } = await import("../src/pages/docs/articleFigures.ts");
      for (const doc of DOCS_CATALOG) {
        const figures = figuresOf(doc);
        if (figures.length === 0) continue;
        const md = await (await get(`${doc.path}.md`)).text();
        for (const figure of figures) {
          const entry = MANIFEST[figure.figure];
          if (entry === undefined) throw new Error(`no manifest entry for ${figure.figure}`);
          expect({ doc: doc.path, label: md.includes(`${figure.fig}: `) }).toEqual({ doc: doc.path, label: true });
          for (const step of entry.steps.default) expect({ doc: doc.path, step: md.includes(step.spoken) }).toEqual({ doc: doc.path, step: true });
        }
      }
    });

    test("sitemap.xml and llms.txt list every page exactly once", async () => {
      const sitemap = await (await get("/sitemap.xml")).text();
      const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1] ?? "").pathname + new URL(m[1] ?? "").search);
      expect(new Set(locs).size).toBe(locs.length);
      const expected = [
        "/",
        "/learn",
        ...LEARN_CHAPTER_SLUGS.map((slug) => `/learn/${slug}`),
        "/docs",
        ...DOC_QUADRANTS.flatMap((quadrant) => DOCS_CATALOG.filter((doc) => doc.quadrant === quadrant).map((doc) => doc.path)),
        "/playground",
        ...START_EXAMPLES.map((example) => `/playground?preset=${example.id}`),
        "/downloads",
        "/skill.md",
        "/llms.txt",
        "/llms-full.txt",
      ];
      expect([...locs].sort()).toEqual([...expected].sort());
      const llms = await (await get("/llms.txt")).text();
      // The index's list items (the opening sentence also points at the benchmarks article: prose, not the list).
      const links = llms
        .split("\n")
        .filter((line) => line.startsWith("- ["))
        .flatMap((line) => [...line.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map((m) => new URL(m[1] ?? "").pathname))
        .filter((path) => path.endsWith(".md"));
      expect(new Set(links).size).toBe(links.length);
      for (const path of ["/index.md", "/learn.md", ...LEARN_CHAPTER_SLUGS.map((slug) => `/learn/${slug}.md`), "/docs.md", ...DOCS_CATALOG.map((doc) => `${doc.path}.md`), "/playground.md", "/downloads.md"]) {
        expect({ path, listed: links.includes(path) }).toEqual({ path, listed: true });
      }
    });
  });

  describe("V-10..V-13 G-06 share KV CRUD, caps, XSS", () => {
    test("V-10 POST 201 -> GET /api/share/:id 200 -> GET /p/:id 200", async () => {
      expect(share.id).toMatch(/^[A-Za-z0-9_-]{8,16}$/);
      expect(new URL(share.url).pathname).toBe(`/p/${share.id}`);
      expect(new URL(share.ogUrl).pathname).toBe(`/og/p/${share.id}.png`);
      expect(Number.isNaN(Date.parse(share.createdAt))).toBe(false);

      const api = await get(`/api/share/${share.id}`);
      expect(api.status).toBe(200);
      const record = (await api.json()) as { spec: string; cfg: string; title: string; id: string };
      expect({ id: record.id, spec: record.spec, cfg: record.cfg, title: record.title }).toEqual({ id: share.id, spec: VALID_SPEC, cfg: VALID_CFG, title: "V-01 live share" });

      const page = await get(`/p/${share.id}`);
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(titleOf(html) ?? "").toContain("V-01 live share");
      expect(metaContent(html, "property", "og:title") ?? "").toContain("V-01 live share");
      expect(new URL(metaContent(html, "property", "og:image") ?? "").pathname).toBe(`/og/p/${share.id}.png`);
      const initial = /<script type="application\/json" id="tiger-initial-share">([\s\S]*?)<\/script>/.exec(html)?.[1];
      expect(initial).toBeDefined();
      const parsed = JSON.parse(initial ?? "") as { spec: string; cfg: string };
      expect({ spec: parsed.spec, cfg: parsed.cfg }).toEqual({ spec: VALID_SPEC, cfg: VALID_CFG });
    });

    test("V-11 size caps -> 413 PAYLOAD_TOO_LARGE", async () => {
      const cases: Array<[string, unknown, string | undefined]> = [
        ["spec 64KiB+1", { spec: "a".repeat(64 * 1024 + 1), cfg: "" }, undefined],
        ["cfg 16KiB+1", { spec: VALID_SPEC, cfg: "a".repeat(16 * 1024 + 1) }, undefined],
        ["title 121 chars", { spec: VALID_SPEC, cfg: VALID_CFG, title: "t".repeat(121) }, undefined],
        ["body > 96KiB", null, JSON.stringify({ spec: VALID_SPEC, cfg: VALID_CFG, pad: "x".repeat(97 * 1024) })],
      ];
      for (const [label, body, raw] of cases) {
        const res = await postShare(body, raw);
        const json = (await res.json()) as { code?: string };
        expect({ label, status: res.status, code: json.code }).toEqual({ label, status: 413, code: "PAYLOAD_TOO_LARGE" });
      }
      const atCap = await postShare({ spec: VALID_SPEC, cfg: VALID_CFG, title: "t".repeat(120) });
      expect(atCap.status).toBe(201);
    });

    test("V-12 malformed JSON / missing spec -> 400", async () => {
      for (const [label, raw] of [
        ["invalid json", "{not json"],
        ["missing spec", JSON.stringify({ cfg: VALID_CFG })],
        ["empty spec", JSON.stringify({ spec: "   ", cfg: "" })],
        ["spec not string", JSON.stringify({ spec: 42, cfg: "" })],
      ] as const) {
        const res = await postShare(null, raw);
        expect({ label, status: res.status }).toEqual({ label, status: 400 });
      }
    });

    test("V-13 hostile share is escaped on /p/:id (no breakout)", async () => {
      const page = await get(`/p/${xssShare.id}`);
      expect(page.status).toBe(200);
      const html = await page.text();
      writeFileSync(join(ARTIFACTS, "xss-share.html"), html);
      expect(html).not.toContain("<script>alert(1)</script>");
      expect(html).not.toContain("<img src=x onerror");
      expect(html).not.toContain("<svg onload");
      expect(html).not.toMatch(/<script>alert/i);
      // every literal </script> must close a script the page itself opened
      const opens = (html.match(/<script\b/gi) ?? []).length;
      const closes = (html.match(/<\/script>/gi) ?? []).length;
      expect(closes).toBe(opens);
      const initial = /<script type="application\/json" id="tiger-initial-share">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";
      expect(initial).not.toMatch(/<\/script/i);
      expect(initial).not.toContain("<!--");
      const parsed = JSON.parse(initial) as { title: string; spec: string; cfg: string };
      expect(parsed.title).toBe("<script>alert(1)</script>");
      expect(parsed.spec).toContain("</script><img src=x onerror=alert(1)>");
      expect(titleOf(html)).toContain("<script>alert(1)</script>");
      expect(/<title>[^<]*<\/title>/.test(html)).toBe(true);
    });
  });

  describe("V-14 G-07 1200x630 edge PNG OG cards", () => {
    const save: Record<string, string> = {
      "/og/page/home.png": "og-home-final.png",
      "/og/page/learn-01-states.png": "og-learn-01-states.png",
      "/og/page/learn-04-sets-functions.png": "og-learn-04-sets-functions.png",
      "/og/page/docs-reference-cli.png": "og-docs-reference-cli.png",
      "/og/page/downloads.png": "og-downloads.png",
    };
    test("page cards + share card", async () => {
      const targets = [...Object.keys(save), `/og/p/${share.id}.png`];
      for (const path of targets) {
        const res = await get(path);
        expect({ path, status: res.status, type: res.headers.get("content-type") }).toEqual({ path, status: 200, type: "image/png" });
        expect({ path, cache: (res.headers.get("cache-control") ?? "").length > 0 }).toEqual({ path, cache: true });
        const bytes = new Uint8Array(await res.arrayBuffer());
        const info = pngInfo(bytes);
        expect({ path, ...info }).toEqual({ path, magic: "89504e470d0a1a0a", ihdr: "IHDR", width: 1200, height: 630 });
        writeFileSync(join(ARTIFACTS, save[path] ?? "og-share-final.png"), bytes);
      }
    });
  });
});
