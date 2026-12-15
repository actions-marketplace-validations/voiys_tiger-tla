/**
 * Every page against its golden (test/golden, captured by scripts/golden/capture.ts; each route's
 * `source` is in test/golden/manifest.json):
 *
 * - `source: "app"`: a snapshot of this app's own render, taken once the route's owner reported parity
 *   with the old site (the differences the lead accepted by design are in it). It is the regression
 *   check of the new app: head, header, footer and page must equal it as HTML (attribute order, `name=""`
 *   against bare `name` and comments aside, support/golden.ts `canonicalMarkup`).
 * - a commit: the old site's capture (10e8972), for a route whose owner has not reported yet. Head,
 *   header and footer equal; the page equal apart from the differences a port makes by design
 *   (support/golden.ts `portedMarkup`), or the placeholder of a page not ported yet.
 *
 * The old site's captures of re-captured routes stay in git history (2ad536f). The check against the old
 * site's pixels is the lead's baseline screenshots (/tmp/site-visual-review/base-10e8972/).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { PLACEHOLDER_LINE } from "../src/components/shell/Placeholder.ts";
import { forgetPresetCatalog } from "../src/content/agent/presets.ts";
import { canonicalMarkup, danglingIdrefs, goldenHtml, goldenManifest, isPlaceholder, portedMarkup, regionsOf, serve } from "./support/golden.ts";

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
    test(`${route.path} (${route.source === "app" ? "snapshot" : `old site ${route.source}`})`, async () => {
      const served = await serve(route.path);
      expect(served.status).toBe(route.status);
      const golden = regionsOf(goldenHtml(route.name));
      const mine = regionsOf(served.html);
      expect(mine.head).toBe(golden.head);
      expect(mine.header).toBe(golden.header);
      expect(mine.footer).toBe(golden.footer);
      if (route.source === "app") {
        expect(mine.page).toBe(golden.page);
      } else if (isPlaceholder(mine.page)) {
        expect(mine.page).toContain(PLACEHOLDER_LINE);
      } else {
        expect(portedMarkup(mine.page)).toBe(portedMarkup(golden.page));
      }
      expect(danglingIdrefs(canonicalMarkup(served.html))).toEqual([]);
    });
  }
});
