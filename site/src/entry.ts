/**
 * Client entry: hydrates the App (src/App.ts) over the page the Worker rendered (server/render.ts).
 *
 * - The custom elements that host regions the App does not draw (`tiger-*`) are defined first, so
 *   hydration keeps the nodes the server put in them (HtmlHydrate: a defined custom element keeps
 *   nodes the view does not declare).
 * - `BrowserRouter` intercepts links to the app's pages and scrolls; the App moves focus to main and
 *   announces the new title, as the site always did (`focus: false`, `announce: false`).
 * - The App owns no head tags yet (`head: false`): the Worker writes the head (server/seo.ts), and the
 *   App sets the title itself. STAGE 1: behaviors.ts still wires the pages that are Foldkit's.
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
import { Router, type Renderer } from "effect/ui";
import { BrowserRouter, HtmlHydrate } from "effect/ui/html";

import { SiteApp } from "./App.ts";
import { registerLegacyLoaders } from "./components/legacy/LegacyPage.ts";
import { LEGACY_LOADERS } from "./components/legacy/loaders.ts";
import { AppRoute } from "./routes.ts";
import { APP_CONTAINER_ID, APP_STATE_ID } from "./server/render.ts";
import { installBehaviors } from "./ui/behaviors.ts";

/** The hosts of regions the App leaves to their own code (MIGRATION.md section 5). */
const HOST_ELEMENTS = ["tiger-legacy", "tiger-figure"] as const;
for (const tag of HOST_ELEMENTS) if (customElements.get(tag) === undefined) customElements.define(tag, class extends HTMLElement {});

const container = document.getElementById(APP_CONTAINER_ID);
if (container === null) throw new Error(`[tiger-tla] the page has no #${APP_CONTAINER_ID}: it was not rendered by the Worker`);
const stateScript = document.getElementById(APP_STATE_ID);
if (stateScript === null) throw new Error(`[tiger-tla] the page has no #${APP_STATE_ID} script: the Worker did not ship the App's state`);
const state = JSON.parse(stateScript.textContent ?? "") as Renderer.State;

installBehaviors();
registerLegacyLoaders(LEGACY_LOADERS);

Layer.launch(
  HtmlHydrate.hydrate(SiteApp, Router.props(AppRoute), container, state, { head: false }).pipe(Layer.provide(BrowserRouter.layer({ routes: AppRoute, focus: false, announce: false }))),
).pipe(Effect.runFork);
