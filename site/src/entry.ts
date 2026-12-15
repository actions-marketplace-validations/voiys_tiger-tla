/**
 * Client entry. Installs the ui behaviours (copy buttons, tabs, scroll
 * regions; src/ui/behaviors.ts) by delegation on the document, fetches the
 * current page's chunk, then boots the root Foldkit application from
 * src/router.ts. The boot replaces <div id="root"> (the Worker's markup for
 * the same page) with the shell and the page.
 */
// Every page's layout CSS, here in the entry's graph so Vite folds it into the one stylesheet that
// index.html links. The Worker serves each route's own markup (server/seo.ts), so the first response
// must already carry the page's layout: without it the no-JS page and the first paint have no
// layout, and the page jumps when its chunk arrives. Pages still import their own CSS too; Vite keeps
// one copy, in this stylesheet. The third-party editor and state-graph styles stay with the
// playground (its chunk imports visualizer-overrides.css; router.ts loads /visualizer.css with it).
import "./pages/landing/landing.css";
import "./pages/docs/docs.css";
import "./components/BilingualSpec.css";
import "./pages/learn/toys/toys.css";
import "./pages/learn/learn.css";
import "./pages/learn/lesson/lesson.css";
import "./pages/playground/playground.css";
import "./pages/downloads/downloads.css";

import * as Effect from "effect/Effect";
import { Runtime } from "foldkit";

import { stashServedIslands } from "./islands.ts";
import { makeSiteApplication, preloadPageFor, readBootFlags } from "./router.ts";
import { installBehaviors } from "./ui/behaviors.ts";

const container = document.getElementById("root");
if (container === null) {
  throw new Error('[tiger-tla] index.html is missing <div id="root">; the site cannot boot');
}

installBehaviors();

// The Worker served this route's own page (server/seo.ts), so it is on screen already. Boot once the
// page's chunk is in: the app's first render then holds the page, instead of an empty main#page-host
// between the served markup and the page's mount.
void preloadPageFor(window.location.pathname, window.location.search).then(() => {
  // SPIKE: keep the Worker's Effect UI islands (their nodes) for the page's mount to hydrate.
  stashServedIslands(document);
  Runtime.run(makeSiteApplication(container), { flags: Effect.sync(readBootFlags) });
});
