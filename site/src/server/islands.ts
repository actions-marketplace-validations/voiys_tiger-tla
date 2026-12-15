/**
 * SPIKE (t3/tiger-site-foldkit-spike): server-renders a page's Effect UI component into the edge
 * shell's `main#page-host`, as an island the browser hydrates (src/islands.ts, the page's index.ts).
 *
 *   main: await downloadsIsland(edge)   // [div#island-downloads[data-island] (markup), div[hidden] (state)]
 *
 * The island root is the container `HtmlHydrate.hydrateEffect` adopts; the state rides in a
 * `<script type="application/json">` written with `HtmlServer.serializeState`. A view defect fails the
 * request (Effect UI's server render logs it and renders the fallback, which would ship an empty page).
 */
import { Effect } from "effect";
import { HtmlServer } from "effect/ui/html";

import type { EdgeContext } from "../contracts.ts";
import { figureHostTree } from "../figures/host.ts";
import { DownloadsPage, SERVER_INSTALL_TAB } from "../pages/downloads/island.ts";
import { el, trusted, type UiNode } from "../ui/tree.ts";

export const ISLAND_ATTRIBUTE = "data-island";
export const ISLAND_STATE_ATTRIBUTE = "data-island-state";

const islandNodes = (name: string, rendered: HtmlServer.Rendered<unknown>, html: string): ReadonlyArray<UiNode> => [
  el("div", { id: `island-${name}`, class: "page-island", [ISLAND_ATTRIBUTE]: name, inner: trusted(html) }),
  el("div", {
    hidden: true,
    [ISLAND_STATE_ATTRIBUTE]: name,
    inner: trusted(`<script type="application/json">${HtmlServer.serializeState(rendered.state)}</script>`),
  }),
];

/** SPIKE probe: the figure card the view leaves to its custom-element host, spliced in on the server. */
const spliceFigureCard = (html: string): string => {
  const host = figureHostTree("oversell", { fig: "Fig 1", target: "edge" });
  const card = host.attrs.inner?.html;
  if (card === undefined) throw new Error("[islands] figureHostTree returned no card markup");
  const at = html.indexOf("></tiger-figure>");
  if (at === -1) throw new Error("[islands] the figure probe's <tiger-figure> host is missing from the island");
  return `${html.slice(0, at + 1)}${card}${html.slice(at + 1)}`;
};

export const downloadsIsland = async (edge: EdgeContext): Promise<ReadonlyArray<UiNode>> => {
  const figureProbe = new URL(edge.request.url).searchParams.has("spike-figure");
  const rendered = await Effect.runPromise(
    HtmlServer.renderToHtml(DownloadsPage, { initialTab: SERVER_INSTALL_TAB, figureProbe }, { includeProps: true }),
  );
  if (rendered.failures.length > 0) {
    throw new Error(`[islands] /downloads failed to render on the server: ${JSON.stringify(rendered.failures)}`);
  }
  return islandNodes("downloads", rendered, figureProbe ? spliceFigureCard(rendered.html) : rendered.html);
};
