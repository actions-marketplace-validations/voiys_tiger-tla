/**
 * Every page URL of the site as one Effect UI route union (`effect/ui` Route): the parser and printer
 * the Worker, the browser router and every link share. Same grammar as `parseSitePath` in contracts.ts
 * (the Worker still reads `parseSitePath` for a route's status).
 *
 *   AppRoute.parse("/learn/01-states")      // Option.some({ _tag: "LearnChapter", params: { slug: "01-states" }, ... })
 *   AppRoute.Downloads.href()               // "/downloads"
 *   AppRoute.match(route, { Downloads: (route) => ..., ... })
 *
 * A param that fails its Schema makes the URL fall through to `NotFound` (a real 404): an unknown
 * chapter, a quadrant outside the four, a docs slug outside the sixteen, a share id of the wrong shape.
 * A known slug under the wrong quadrant (`/docs/guides/cli`) still parses as a `DocsArticle`; the Worker answers
 * it with a 301 to the article's real path (`/docs/reference/cli`), and an unknown slug stays a 404.
 */
import { Schema } from "effect";
import { Route } from "effect/ui";

import { DOC_QUADRANTS, DOC_SLUGS, LEARN_CHAPTER_SLUGS, SHARE_LIMITS, type SiteRoute } from "./contracts.ts";

const [firstChapter, ...otherChapters] = LEARN_CHAPTER_SLUGS;
if (firstChapter === undefined) throw new Error("[routes] LEARN_CHAPTER_SLUGS is empty");
const [firstQuadrant, ...otherQuadrants] = DOC_QUADRANTS;
if (firstQuadrant === undefined) throw new Error("[routes] DOC_QUADRANTS is empty");

const ChapterSlug = Schema.Literals([firstChapter, ...otherChapters]);
const Quadrant = Schema.Literals([firstQuadrant, ...otherQuadrants]);
const DocSlug = Schema.Literals(DOC_SLUGS);
const ShareId = Schema.String.check(Schema.isPattern(SHARE_LIMITS.ID_PATTERN));
const PresetId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,64}$/));

export const AppRoute = Route.union({
  Home: Route.make("/"),
  LearnIndex: Route.make("/learn"),
  LearnChapter: Route.make("/learn/:slug", { params: { slug: ChapterSlug } }),
  DocsIndex: Route.make("/docs"),
  DocsArticle: Route.make("/docs/:quadrant/:slug", { params: { quadrant: Quadrant, slug: DocSlug } }),
  // `spec`: a spec carried in the link (base64url, source.ts `encodeHashSpec`), as the lessons' "Open in the playground".
  Playground: Route.make("/playground", { search: { preset: Schema.optional(PresetId), spec: Schema.optional(Schema.String) } }),
  SharedPlayground: Route.make("/p/:id", { params: { id: ShareId } }),
  Downloads: Route.make("/downloads"),
  NotFound: Route.make("/*"),
});
export type AppRoute = typeof AppRoute.Type;

/** The same route as contracts.ts `SiteRoute` (what the Worker's meta, the Markdown mirrors and the pages read). */
export const toSiteRoute = (route: AppRoute): SiteRoute => {
  switch (route._tag) {
    case "Home":
      return { _tag: "Home" };
    case "LearnIndex":
      return { _tag: "LearnIndex" };
    case "LearnChapter":
      return { _tag: "LearnChapter", slug: route.params.slug };
    case "DocsIndex":
      return { _tag: "DocsIndex" };
    case "DocsArticle":
      return { _tag: "DocsArticle", quadrant: route.params.quadrant, slug: route.params.slug };
    case "Playground":
      return route.search.preset === undefined ? { _tag: "Playground" } : { _tag: "Playground", presetId: route.search.preset };
    case "SharedPlayground":
      return { _tag: "SharedPlayground", id: route.params.id };
    case "Downloads":
      return { _tag: "Downloads" };
    case "NotFound":
      return { _tag: "NotFound", path: `/${route.params["*"]}` };
  }
};

/**
 * What the App gives every page: the route (the page follows it with `onPropsChange`) and the site's
 * origin for its head's absolute URLs (src/data/SiteOrigin.ts). A page declares `props: PageProps`.
 */
export const PageProps = Schema.Struct({ route: AppRoute, origin: Schema.String });
export type PageProps = typeof PageProps.Type;

/** The page a route belongs to: the App keys the page by it. */
export type PageOf = "home" | "learn" | "docs" | "playground" | "downloads" | "not-found";

/**
 * The page a route is drawn by. A navigation inside one page (chapter to chapter, article to article,
 * `/playground` to `/p/:id`) keeps the page's instance: the route is a prop change the page follows with
 * `onPropsChange`. Only a different page mounts fresh.
 */
export const pageOf = (route: AppRoute): PageOf => {
  switch (route._tag) {
    case "Home":
      return "home";
    case "LearnIndex":
    case "LearnChapter":
      return "learn";
    case "DocsIndex":
    case "DocsArticle":
      return "docs";
    case "Playground":
    case "SharedPlayground":
      return "playground";
    case "Downloads":
      return "downloads";
    case "NotFound":
      return "not-found";
  }
};
