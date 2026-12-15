/**
 * The App rendered for one request (MIGRATION.md section 1): the body of every page the Worker serves.
 *
 *   const body = await renderAppHtml(route, { legacyMainHtml })   // `<div id="app">…</div><script id="app-state">…</script>`
 *
 * - `HtmlServer.renderToHtml(SiteApp, Router.props(AppRoute))` under `Router.static` at the route's
 *   canonical URL. A view defect anywhere in the tree fails the request here: Effect UI's server
 *   render would otherwise log it and ship the fallback (an empty page).
 * - Hosts the view leaves empty are filled with their first frame (`fillHosts`): the one place trusted
 *   HTML enters a page. STAGE 1: a `tiger-legacy` host gets the not-yet-ported page's served markup.
 * - The state rides in `<script type="application/json" id="app-state">` (`HtmlServer.serializeState`),
 *   after the container, for entry.ts to hydrate with.
 */
import { Effect } from "effect";
import { Router } from "effect/ui";
import { HtmlServer } from "effect/ui/html";

import { SiteApp } from "../App.ts";
import { AppRoute } from "../routes.ts";

export const APP_CONTAINER_ID = "app";
export const APP_STATE_ID = "app-state";

/** Thrown when a page's view fails on the server: the Worker answers 500, never an empty page. */
export class RenderFailure extends Error {}

export interface RenderInputs {
  /** STAGE 1: the served markup of a page that is still Foldkit's, for its `tiger-legacy` host. */
  readonly legacyMainHtml?: string;
}

const LEGACY_HOST = /<tiger-legacy data-page="([a-z]+)"><\/tiger-legacy>/g;

/** Fills each empty host element with its first frame. Throws on a host nobody fills. */
export const fillHosts = (html: string, inputs: RenderInputs): string => {
  let filled = 0;
  const out = html.replace(LEGACY_HOST, (whole, page: string) => {
    if (inputs.legacyMainHtml === undefined) throw new RenderFailure(`[render] a tiger-legacy host for "${page}" but no legacy markup to fill it`);
    filled += 1;
    return `<tiger-legacy data-page="${page}">${inputs.legacyMainHtml}</tiger-legacy>`;
  });
  if (filled > 1) throw new RenderFailure(`[render] ${filled} tiger-legacy hosts on one page`);
  if (/<tiger-[a-z-]+[^>]*><\/tiger-[a-z-]+>/.test(out)) throw new RenderFailure(`[render] a host element is still empty: ${/<tiger-[a-z-]+[^>]*>/.exec(out)?.[0]}`);
  return out;
};

/**
 * The page body for `url`: the App's markup in `#app`, then its state. Pass the route's canonical
 * path (RouteMeta.canonicalPath), never the raw request: a query the site does not know (an unknown
 * `?preset=`) is then never reflected into the page or its state.
 */
export const renderAppHtml = (url: string, inputs: RenderInputs = {}): Promise<string> => renderRootHtml(SiteApp, url, inputs);

/** The same for any routed root (tests pass a root whose view fails). */
export const renderRootHtml = async (root: typeof SiteApp, url: string, inputs: RenderInputs = {}): Promise<string> => {
  const rendered = await Effect.runPromise(
    HtmlServer.renderToHtml(root, Router.props(AppRoute), { budget: "2 seconds" }).pipe(Effect.provide(Router.static({ routes: AppRoute, url }))),
  );
  if (rendered.failures.length > 0) {
    throw new RenderFailure(`[render] ${url} failed on the server: ${JSON.stringify(rendered.failures)}`);
  }
  return `<div id="${APP_CONTAINER_ID}">${fillHosts(rendered.html, inputs)}</div><script type="application/json" id="${APP_STATE_ID}">${HtmlServer.serializeState(rendered.state)}</script>`;
};
