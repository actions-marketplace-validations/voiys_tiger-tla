/**
 * The shell's footer and 404 (design/COPY.md "Shell" and "404"): words and links from facts, TLA⁺ written one
 * way, the 404's path escaped and broken only after a slash. The header and drawer are drawn in the
 * App's tests and the served pages' goldens (test/pages.test.ts).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { renderView, stripComments } from "../../../test/support/render.ts";
import { FACTS } from "../../facts.ts";
import { kitFor } from "../ui/kit.ts";
import { Footer, NotFound } from "./Shell.ts";

const footer = async (): Promise<string> => stripComments(await renderView((h) => Footer(kitFor(h))));
const notFound = async (at: string): Promise<string> => stripComments(await renderView((h) => NotFound(kitFor(h), at)));

describe("footer", () => {
  test("the footer line and project links come from facts", async () => {
    const html = await footer();
    expect(html).toContain(`tiger-tla ${FACTS.version} · ${FACTS.license}`);
    for (const url of [FACTS.repo.url, FACTS.repo.releasesUrl, FACTS.arena.url, FACTS.fuzztla.findingsUrl]) {
      expect(html).toContain(`href="${url}"`);
    }
    // "Benchmarks" is the site's page, never the repository's file.
    expect(html).toMatch(/<a [^>]*href="\/docs\/explanation\/benchmarks"[^>]*>Benchmarks<\/a>/);
    expect(html).not.toContain(FACTS.repo.benchmarksUrl);
  });

  test("Downloads is in the footer", async () => {
    expect(await footer()).toMatch(/href="\/downloads"[^>]*>Downloads<\/a>/);
  });

  test("the link groups carry their name, for the phone layout (two columns read downwards)", async () => {
    const html = await footer();
    for (const name of ["site", "agents", "project"]) expect(html).toContain(`class="site-footer-group site-footer-group--${name}"`);
  });

  test("TLA⁺ is written one way: every one a real superscript", async () => {
    const html = await footer();
    expect(html.match(/<span class="ui-tlaplus">TLA<sup>\+<\/sup><\/span>/g)?.length).toBe(2);
    expect(html).not.toMatch(/TLA[+⁺]/);
  });
});

describe("404", () => {
  test("offers three links and no buttons", async () => {
    const html = await notFound("/x");
    expect(html).not.toContain("ui-btn");
    const links = [...html.matchAll(/<li><a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a><\/li>/g)].map((m) => `${m[2]} ${m[1]}`);
    expect(links).toEqual(["Home /", "Learn /learn", "Docs /docs"]);
  });

  test("escapes the path, and breaks it only after a slash", async () => {
    expect(await notFound("/a<b>")).toContain('<span class="ui-code-piece">/</span><wbr><span class="ui-code-piece">a&lt;b&gt;</span></code>');
    expect(await notFound("/docs/reference/no-such-page")).toContain(
      '<span class="ui-code-piece">docs/</span><wbr><span class="ui-code-piece">reference/</span><wbr><span class="ui-code-piece">no-such-page</span>',
    );
  });
});

test("index.html loads nothing from another origin", () => {
  const html = readFileSync(path.join(import.meta.dir, "../../../index.html"), "utf8");
  const urls = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1] ?? "");
  expect(urls.filter((url) => /^(?:https?:)?\/\//.test(url))).toEqual([]);
  expect(html).not.toContain("fonts.googleapis");
});
