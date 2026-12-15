/**
 * The App rendered for one request (MIGRATION.md section 1): the body of every page the Worker serves.
 *
 *   const body = await renderAppHtml(meta.canonicalPath)   // `<div id="app">…</div><script id="app-state">…</script>`
 *
 * - `HtmlServer.renderToHtml(SiteApp, Router.props(AppRoute))` under `Router.static` at the route's
 *   canonical URL. A view defect anywhere in the tree fails the request here: Effect UI's server
 *   render would otherwise log it and ship the fallback (an empty page).
 * - Hosts the view leaves empty are filled with their first frame by the host registry
 *   (src/server/hosts.ts): the one place trusted HTML enters a page.
 * - The state rides in `<script type="application/json" id="app-state">` (`HtmlServer.serializeState`),
 *   after the container, for entry.ts to hydrate with.
 */
import { Effect, Layer } from "effect";
import { Router } from "effect/ui";
import { HtmlServer } from "effect/ui/html";

import { SiteApp, appProps } from "../App.ts";
import { ChosenTheme } from "../data/ChosenTheme.ts";
import { SiteOrigin } from "../data/SiteOrigin.ts";
import { PresetSource } from "../data/PresetSource.ts";
import { ShareSource } from "../data/ShareSource.ts";
import { AppRoute } from "../routes.ts";
import { fillHosts } from "./hosts.ts";

export { APP_CONTAINER_ID, APP_STATE_ID } from "../hostTags.ts";
import { APP_CONTAINER_ID, APP_STATE_ID } from "../hostTags.ts";

/** Thrown when a page's view fails on the server: the Worker answers 500, never an empty page. */
export class RenderFailure extends Error {}

/**
 * The page body for `url`: the App's markup in `#app`, then its state. Pass the route's canonical
 * path (RouteMeta.canonicalPath), never the raw request: a query the site does not know (an unknown
 * `?preset=`) is then never reflected into the page or its state.
 * `data` is what the pages read from the request's world: the Worker's `shareSourceFromKv(env)`,
 * `presetSourceForWorker(env, url)` (server/dataSources.ts), `SiteOrigin.at(edge.origin)` and the
 * cookie's `ChosenTheme`; a caller whose pages read neither source passes `NO_SHARES_OR_PRESETS` (empty
 * sources, a test origin, no chosen theme).
 */
export const renderAppHtml = (url: string, data: RenderData): Promise<string> => renderRootHtml(SiteApp, url, data);

/** The sources the App's pages read on the server (the browser's are provided by entry.ts). */
export type RenderData = Layer.Layer<ShareSource | PresetSource | SiteOrigin | ChosenTheme>;

/** For a render whose pages read neither source (tests of other pages): both, empty, so a read is not found. */
export const NO_SHARES_OR_PRESETS: RenderData = Layer.mergeAll(ShareSource.memory([]), PresetSource.memory({ groups: [], presets: [] }), SiteOrigin.at("https://tiger-tla.test"), ChosenTheme.at(null));

/** The same for any routed root (tests pass a root whose view fails). */
export const renderRootHtml = async (root: typeof SiteApp, url: string, data: RenderData): Promise<string> => {
  const rendered = await Effect.runPromise(
    HtmlServer.renderToHtml(root, appProps, { budget: "2 seconds" }).pipe(Effect.provide(Router.static({ routes: AppRoute, url })), Effect.provide(data)),
  );
  if (rendered.failures.length > 0) {
    throw new RenderFailure(`[render] ${url} failed on the server: ${JSON.stringify(rendered.failures)}`);
  }
  let body: string;
  try {
    body = fillHosts(rendered.html);
  } catch (error) {
    throw new RenderFailure(`[render] ${url}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  return `<div id="${APP_CONTAINER_ID}">${body}</div><script type="application/json" id="${APP_STATE_ID}">${HtmlServer.serializeState(rendered.state)}</script>`;
};
