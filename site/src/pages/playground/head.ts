/**
 * The playground's head (src/head/site.ts), from the route and what its queries gave (model.ts
 * `SourceData`), so the served head and the page say the same:
 *
 * - `/playground`: the playground's own sentence and card (not the default example's).
 * - `/playground?preset=<id>` for a Start here example or a synced preset: its title, its blurb, its own
 *   card (`/og/preset/<id>.png`) and canonical (the default example's is `/playground`). Anything else (an
 *   id nobody knows, a spec carried in the link) is `/playground`: an unknown `?preset=` is never reflected.
 * - `/p/<id>`: the share as SoftwareSourceCode, under the one title pattern and one sentence a share has;
 *   a missing share is the 404's head.
 */
import { SITE_TITLES } from "../../contracts.ts";
import { notFoundHead } from "../../head/notFound.ts";
import { breadcrumbList, pageHeadFor, webApplication } from "../../head/site.ts";
import type { PageHeadInput } from "../../head/pageHead.ts";
import { PLAYGROUND_SUMMARY, SHARE_SUMMARY } from "./copy.ts";
import { startExampleById } from "./examples.ts";
import { DEFAULT_START_ID, type PlaygroundRoute, type SourceData } from "./model.ts";

const NAME = "tiger-tla playground";

/** What a `?preset=` shows when the page knows it: a Start here example or a synced preset. */
const knownExample = (route: Extract<PlaygroundRoute, { _tag: "Playground" }>, data: SourceData): { readonly id: string; readonly title: string; readonly description: string } | null => {
  const id = route.search.preset;
  if (id === undefined || route.search.spec !== undefined) return null;
  const start = startExampleById(id);
  if (start !== undefined) return { id, title: start.title, description: start.description };
  return data.preset._tag === "Ready" ? { id, title: data.preset.value.name, description: data.preset.value.note } : null;
};

export const playgroundHead = (route: PlaygroundRoute, origin: string, data: SourceData): PageHeadInput => {
  if (route._tag === "SharedPlayground") {
    const id = route.params.id;
    const path = `/p/${id}`;
    const share = data.share;
    if (share._tag === "Missing") return notFoundHead(origin, path);
    const title = share._tag === "Ready" ? share.value.title : `Shared spec ${id}`;
    return pageHeadFor({ _tag: "SharedPlayground", id }, origin, {
      title: SITE_TITLES.share(title),
      description: SHARE_SUMMARY,
      ogImagePath: `/og/p/${id}.png`,
      jsonLd: webApplication(
        origin,
        NAME,
        path,
        share._tag === "Ready"
          ? { about: { "@type": "SoftwareSourceCode", name: title, programmingLanguage: "TLA+", dateCreated: share.value.createdAt, url: `${origin}${path}` } }
          : {},
      ),
    });
  }
  const known = knownExample(route, data);
  // `/playground` is the playground (its own sentence and card); a preset page is that example (its blurb
  // and its own card). The default example IS `/playground`, so `?preset=<it>` is canonically `/playground`.
  const description = known === null ? PLAYGROUND_SUMMARY : known.description;
  const canonicalPath = known === null || known.id === DEFAULT_START_ID ? "/playground" : `/playground?preset=${encodeURIComponent(known.id)}`;
  return pageHeadFor(known === null ? { _tag: "Playground" } : { _tag: "Playground", presetId: known.id }, origin, {
    title: known === null ? SITE_TITLES.playground : SITE_TITLES.preset(known.title),
    canonicalPath,
    description,
    ogImagePath: known === null ? "/og/page/playground.png" : `/og/preset/${encodeURIComponent(known.id)}.png`,
    jsonLd: webApplication(origin, NAME, canonicalPath, { description }),
    breadcrumbJsonLd: breadcrumbList(origin, [
      ["tiger-tla", "/"],
      ["Playground", "/playground"],
    ]),
  });
};
