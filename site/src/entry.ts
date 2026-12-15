/**
 * Client entry. Installs the ui behaviours (copy buttons, tabs, scroll
 * regions; src/ui/behaviors.ts) by delegation on the document, starts fetching
 * the current page's chunk, and boots the root Foldkit application from
 * src/router.ts. The boot replaces <div id="root"> (and the Edge's no-JS
 * markup inside it) with the shell.
 */
import * as Effect from "effect/Effect";
import { Runtime } from "foldkit";

import { makeSiteApplication, preloadPageFor, readBootFlags } from "./router.ts";
import { installBehaviors } from "./ui/behaviors.ts";

const container = document.getElementById("root");
if (container === null) {
  throw new Error('[tiger-tla] index.html is missing <div id="root">; the site cannot boot');
}

installBehaviors();
preloadPageFor(window.location.pathname, window.location.search);

Runtime.run(makeSiteApplication(container), { flags: Effect.sync(readBootFlags) });
