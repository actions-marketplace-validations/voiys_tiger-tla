/**
 * Every page URL of the site as one Effect UI route union (`effect/ui` Route): the parser and printer
 * the Worker, the browser router and every link share. Same grammar as `parseSitePath` in contracts.ts
 * (routes.test.ts holds them equal until the Foldkit router is gone).
 *
 *   AppRoute.parse("/learn/01-states")      // Option.some({ _tag: "LearnChapter", params: { slug: "01-states" }, ... })
 *   AppRoute.Downloads.href()               // "/downloads"
 *   AppRoute.match(route, { Downloads: (route) => ..., ... })
 *
 * A param that fails its Schema makes the URL fall through to `NotFound` (a real 404): an unknown
 * chapter, a quadrant outside the four, a share id of the wrong shape.
 */
import { Schema } from "effect";
import { Route } from "effect/ui";

import { DOC_QUADRANTS, LEARN_CHAPTER_SLUGS, SHARE_LIMITS } from "./contracts.ts";

const [firstChapter, ...otherChapters] = LEARN_CHAPTER_SLUGS;
if (firstChapter === undefined) throw new Error("[routes] LEARN_CHAPTER_SLUGS is empty");
const [firstQuadrant, ...otherQuadrants] = DOC_QUADRANTS;
if (firstQuadrant === undefined) throw new Error("[routes] DOC_QUADRANTS is empty");

const ChapterSlug = Schema.Literals([firstChapter, ...otherChapters]);
const Quadrant = Schema.Literals([firstQuadrant, ...otherQuadrants]);
const DocSlug = Schema.String.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/));
const ShareId = Schema.String.check(Schema.isPattern(SHARE_LIMITS.ID_PATTERN));
const PresetId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,64}$/));

export const AppRoute = Route.union({
  Home: Route.make("/"),
  LearnIndex: Route.make("/learn"),
  LearnChapter: Route.make("/learn/:slug", { params: { slug: ChapterSlug } }),
  DocsIndex: Route.make("/docs"),
  DocsArticle: Route.make("/docs/:quadrant/:slug", { params: { quadrant: Quadrant, slug: DocSlug } }),
  Playground: Route.make("/playground", { search: { preset: Schema.optional(PresetId) } }),
  SharedPlayground: Route.make("/p/:id", { params: { id: ShareId } }),
  Downloads: Route.make("/downloads"),
  NotFound: Route.make("/*"),
});
export type AppRoute = typeof AppRoute.Type;
