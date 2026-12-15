/**
 * Client entry: hydrates the App (src/App.ts) over the page the Worker rendered (server/render.ts).
 *
 * - The custom elements that host regions the App does not draw (`tiger-*`) are defined first, so
 *   hydration keeps the nodes the server put in them (HtmlHydrate: a defined custom element keeps
 *   nodes the view does not declare).
 * - `BrowserRouter` intercepts links to the app's pages, scrolls, and announces the new page's title once
 *   the navigation settles; the App moves focus to main (`focus: false`, App.ts `FocusPage`).
 * - The head is the pages' (`head: true`): the Worker served the tags the first render folds (each
 *   marked), and every navigation brings `<title>` and the tags in step.
 */
// Every page's layout CSS, in the entry's graph so Vite folds it into the one stylesheet index.html
// links: the served page has its layout before any script runs.
import "./pages/landing/landing.css";
import "./pages/docs/docs.css";
import "./components/BilingualSpec.css";
import "./pages/learn/toys/toys.css";
import "./pages/learn/learn.css";
import "./pages/learn/lesson/lesson.css";
import "./pages/playground/playground.css";
import "./pages/downloads/downloads.css";

import { Effect, Layer } from "effect";
import type { Renderer } from "effect/ui";
import { BrowserRouter, HtmlHydrate } from "effect/ui/html";

import { SiteApp } from "./App.ts";
import { ChosenTheme } from "./data/ChosenTheme.ts";
import { SiteOrigin } from "./data/SiteOrigin.ts";
import { PresetSource } from "./data/PresetSource.ts";
import { ShareSource } from "./data/ShareSource.ts";
import { AppRoute } from "./routes.ts";
import { APP_CONTAINER_ID, APP_STATE_ID, HOST_TAGS } from "./hostTags.ts";

/** The hosts of regions the App leaves to their own code (src/hostTags.ts), defined before hydration. */
for (const tag of HOST_TAGS) if (customElements.get(tag) === undefined) customElements.define(tag, class extends HTMLElement {});

const container = document.getElementById(APP_CONTAINER_ID);
if (container === null) throw new Error(`[tiger-tla] the page has no #${APP_CONTAINER_ID}: it was not rendered by the Worker`);
const stateScript = document.getElementById(APP_STATE_ID);
if (stateScript === null) throw new Error(`[tiger-tla] the page has no #${APP_STATE_ID} script: the Worker did not ship the App's state`);
const state = JSON.parse(stateScript.textContent ?? "") as Renderer.State;


Layer.launch(
  // The root's props are the server's (`includeProps`): a missing share is a 404 the URL cannot tell.
  HtmlHydrate.hydrate(SiteApp, HtmlHydrate.decodeProps(SiteApp, state), container, state, { head: true }).pipe(
    Layer.provide(BrowserRouter.layer({ routes: AppRoute, focus: false })),
    Layer.provide(Layer.mergeAll(ShareSource.layer, PresetSource.layer, SiteOrigin.layer, ChosenTheme.layer)),
  ),
).pipe(Effect.runFork);
