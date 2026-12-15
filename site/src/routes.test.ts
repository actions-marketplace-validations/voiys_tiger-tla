import { describe, expect, test } from "bun:test";

import { DOC_SLUGS } from "./contracts.ts";
import { DOCS_CATALOG } from "./content/docs/index.ts";
import { AppRoute, pageOf } from "./routes.ts";

const tagOf = (path: string): string | null => {
  const parsed = AppRoute.parse(path);
  return parsed._tag === "None" ? null : parsed.value._tag;
};

describe("the route grammar", () => {
  test("the docs slugs are the catalog's, each once", () => {
    expect([...DOC_SLUGS].sort() as ReadonlyArray<string>).toEqual(DOCS_CATALOG.map((doc) => doc.slug).sort());
    expect(new Set(DOC_SLUGS).size).toBe(DOC_SLUGS.length);
  });

  test("every article is its route; a mistyped slug is a 404 route", () => {
    for (const doc of DOCS_CATALOG) expect({ path: doc.path, tag: tagOf(doc.path) }).toEqual({ path: doc.path, tag: "DocsArticle" });
    expect(tagOf("/docs/reference/missing")).toBe("NotFound");
    expect(tagOf("/docs/reference/CLI")).toBe("NotFound");
    // A known slug under the wrong quadrant parses; the Worker answers it with a 301 to the real path.
    expect(tagOf("/docs/guides/cli")).toBe("DocsArticle");
  });

  test("one page per area: the App keys the page by it", () => {
    const pages = ["/", "/learn", "/learn/01-states", "/docs", "/docs/reference/cli", "/playground", "/playground?preset=lease", "/p/abcDEF1234", "/downloads", "/nope"].map((path) => {
      const parsed = AppRoute.parse(path);
      if (parsed._tag === "None") throw new Error(`${path} does not parse`);
      return pageOf(parsed.value);
    });
    expect(pages).toEqual(["home", "learn", "learn", "docs", "docs", "playground", "playground", "playground", "downloads", "not-found"]);
  });
});
