/**
 * The App rendered for one request: the head and the body of every page the Worker serves.
 *
 *   const { head, body } = await renderApp(path, data)   // head: the page's tags; body: `<div id="app">…</div><script id="app-state">…</script>`
 *
 * - `HtmlServer.renderToHtml(SiteApp, Router.props(AppRoute))` under `Router.static` at the route's
 *   canonical URL. A view defect anywhere in the tree fails the request here: Effect UI's server
 *   render would otherwise log it and ship the fallback (an empty page).
 * - Hosts the view leaves empty are filled with their first frame by the host registry
 *   (src/server/hosts.ts): the one place trusted HTML enters a page.
 * - The state rides in `<script type="application/json" id="app-state">` (`HtmlServer.serializeState`),
 *   after the container, for entry.ts to hydrate with.
 * - The head is what the pages' `head` folds to (src/head/pageHead.ts), escaped by Effect UI, each tag
 *   marked so the browser's head sync owns it from the first navigation.
 */
import { Effect, Layer } from "effect";
import { Router } from "effect/ui";
import { HtmlServer } from "effect/ui/html";

import { SiteApp, appProps } from "../App.ts";
import { ChosenTheme } from "../data/ChosenTheme.ts";
import { SiteOrigin } from "../data/SiteOrigin.ts";
import { PresetSource } from "../data/PresetSource.ts";
import { ShareSource } from "../data/ShareSource.ts";
import { WasmClient } from "../wasm/WasmClient.ts";
import { AppRoute } from "../routes.ts";
import { fillHosts } from "./hosts.ts";

export { APP_CONTAINER_ID, APP_STATE_ID } from "../hostTags.ts";
import { APP_CONTAINER_ID, APP_STATE_ID } from "../hostTags.ts";

/** Thrown when a page's view fails on the server: the Worker answers 500, never an empty page. */
export class RenderFailure extends Error {}

/**
 * The page for `url`: its head, and the App's markup in `#app` then its state. Pass the route's
 * canonical path (server/seo.ts `renderPathOf`), never the raw request: a query the site does not know
 * (an unknown `?preset=`) is then never reflected into the page or its state.
 * `data` is what the pages read from the request's world: the Worker's `shareSourceFromKv(env)`,
 * `presetSourceForWorker(env, url)` (server/dataSources.ts), `SiteOrigin.at(edge.origin)` and the
 * cookie's `ChosenTheme`; a caller whose pages read neither source passes `NO_SHARES_OR_PRESETS` (empty
 * sources, a test origin, no chosen theme).
 */
export const renderApp = (url: string, data: RenderData, options: RenderOptions = {}): Promise<RenderedPage> => renderRoot(SiteApp, url, data, options);

interface RenderOptions {
  /** The Worker found nothing for the route (a missing share): the App draws the 404 page, not the route's page. */
  readonly notFound?: boolean;
}

/** The body alone (`renderApp(...).body`), for a caller that writes no head. */
export const renderAppHtml = async (url: string, data: RenderData): Promise<string> => (await renderApp(url, data)).body;

interface RenderedPage {
  /** The page's head tags, to go before `</head>`. */
  readonly head: string;
  /** `#app` with the App's markup, then its state. */
  readonly body: string;
}

/** The sources the App's pages read on the server (the browser's are provided by entry.ts). */
type RenderData = Layer.Layer<ShareSource | PresetSource | SiteOrigin | ChosenTheme | WasmClient>;

/** For a render whose pages read neither source (tests of other pages): both, empty, so a read is not found. */
export const NO_SHARES_OR_PRESETS: RenderData = Layer.mergeAll(ShareSource.memory([]), PresetSource.memory({ groups: [], presets: [] }), SiteOrigin.at("https://tiger-tla.test"), ChosenTheme.at(null), WasmClient.layer);

/** The same for any routed root (tests pass a root whose view fails). */
export const renderRootHtml = async (root: typeof SiteApp, url: string, data: RenderData): Promise<string> => (await renderRoot(root, url, data, {})).body;

const renderRoot = async (root: typeof SiteApp, url: string, data: RenderData, options: RenderOptions): Promise<RenderedPage> => {
  const rendered = await Effect.runPromise(
    // The props ride in the state: the browser cannot rebuild `notFound` from the URL (entry.ts decodes them).
    HtmlServer.renderToHtml(root, appProps(options.notFound === true), { budget: "2 seconds", includeProps: true }).pipe(Effect.provide(Router.static({ routes: AppRoute, url })), Effect.provide(data)),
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
  return {
    head: rendered.head,
    body: `<div id="${APP_CONTAINER_ID}">${body}</div><script type="application/json" id="${APP_STATE_ID}">${HtmlServer.serializeState(rendered.state)}</script>`,
  };
};
