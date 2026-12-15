/**
 * Every page against its golden (test/golden: the baseline Worker's pages, captured by
 * scripts/golden/capture.ts; the commit is in test/golden/manifest.json). The page owners' parity check:
 * a port is done when its routes pass here with nothing added to the exceptions below.
 *
 * - status, the head's own tags, the header and the footer: equal.
 * - a page not ported yet (inside `<tiger-legacy>`): its markup equals the golden's.
 * - a ported page: equal apart from the kit's own attributes, behaviors.ts wiring and the kit's ids
 *   (support/golden.ts `portedMarkup`), and every id its ARIA points to exists.
 *
 * Markup is compared as HTML (attribute order, `name=""` against bare `name`, comments, `rel="external"`
 * on site files): support/golden.ts says why each is not a difference.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { forgetPresetCatalog } from "../src/content/agent/presets.ts";
import { canonicalMarkup, danglingIdrefs, goldenHtml, goldenManifest, isHosted, portedMarkup, regionsOf, serve } from "./support/golden.ts";

const manifest = goldenManifest();

describe(`pages against the golden pages from ${manifest.commit}`, () => {
  // The pages read the real /presets.js; other files serve their own (the Worker caches one per isolate).
  beforeAll(forgetPresetCatalog);
  afterAll(forgetPresetCatalog);

  test("the golden set covers every page and state the owners asked for", () => {
    const names = manifest.routes.map((route) => route.name);
    expect(names.filter((name) => name.startsWith("docs")).length).toBe(17);
    expect(names.filter((name) => name.startsWith("learn")).length).toBe(9);
    expect(names.filter((name) => name.startsWith("playground") || name.startsWith("p-")).length).toBe(4);
    expect(names).toContain("home");
    expect(names).toContain("downloads");
    expect(names).toContain("not-found");
  });

  for (const route of manifest.routes) {
    test(`${route.path}`, async () => {
      const served = await serve(route.path);
      expect(served.status).toBe(route.status);
      const golden = regionsOf(goldenHtml(route.name));
      const mine = regionsOf(served.html);
      expect(mine.head).toBe(golden.head);
      expect(mine.header).toBe(golden.header);
      expect(mine.footer).toBe(golden.footer);
      if (isHosted(served.html)) {
        expect(mine.page).toBe(golden.page);
      } else {
        expect(portedMarkup(mine.page)).toBe(portedMarkup(golden.page));
        expect(danglingIdrefs(canonicalMarkup(served.html))).toEqual([]);
      }
    });
  }
});
