/**
 * Every page against its golden (test/golden, captured from this app by scripts/golden/capture.ts; the
 * routes are test/golden/manifest.json): head, header, footer and page as the Worker serves them. A
 * difference is a change to a page: if it is meant, re-capture that route and say why in the commit.
 * The site's look is checked against screenshots, not here.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { forgetPresetCatalog } from "../src/content/agent/presets.ts";
import { danglingIdrefs, goldenHtml, goldenManifest, regionsOf, serve } from "./support/golden.ts";

const manifest = goldenManifest();

describe("pages against their goldens", () => {
  // The pages read the real /presets.js; other files serve their own (the Worker caches one per isolate).
  beforeAll(forgetPresetCatalog);
  afterAll(forgetPresetCatalog);

  test("the golden set covers every page and state", () => {
    const names = manifest.routes.map((route) => route.name);
    expect(names.filter((name) => name.startsWith("docs")).length).toBe(17);
    expect(names.filter((name) => name.startsWith("learn")).length).toBe(9);
    expect(names.filter((name) => name.startsWith("playground") || name.startsWith("p-")).length).toBe(4);
    expect(names).toContain("home");
    expect(names).toContain("downloads");
    expect(names).toContain("not-found");
  });

  for (const route of manifest.routes) {
    test(route.path, async () => {
      const served = await serve(route.path);
      expect(served.status).toBe(route.status);
      const golden = regionsOf(goldenHtml(route.name));
      const mine = regionsOf(served.html);
      expect(mine.head).toBe(golden.head);
      expect(mine.header).toBe(golden.header);
      expect(mine.footer).toBe(golden.footer);
      expect(mine.page).toBe(golden.page);
      expect(danglingIdrefs(served.html.replace(/<!--[\s\S]*?-->/g, ""))).toEqual([]);
    });
  }
});

describe("a share nobody saved", () => {
  test("is the 404 page the Worker decided: the shell's 404, no playground page, its props in the state", async () => {
    const served = await serve("/p/doesnotexist1");
    expect(served.status).toBe(404);
    const page = regionsOf(served.html).page;
    expect(page).toContain('id="not-found-title"');
    expect(page).not.toContain("PlaygroundPage");
    expect(page).not.toContain('class="pg"');
    expect(served.html).toMatch(/<title data-eui>Page not found · tiger-tla<\/title>/);
    // The browser hydrates with these props (entry.ts `decodeProps`): the URL alone cannot say the share is missing.
    const state = /<script type="application\/json" id="app-state">([\s\S]*?)<\/script>/.exec(served.html)?.[1] ?? "";
    expect(state).toContain('"notFound":true');
  });
});
