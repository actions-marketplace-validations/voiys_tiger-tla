/**
 * Every page of the app, the ⌘K search and the Menu drawer, each from its own chunk (`Component.lazy`):
 * the `Page` export of `src/pages/<page>/page.ts`; `Search` (its index carries every docs article) and
 * `MenuDrawer` (the kit's Drawer) load on their first open, never with the shell. The server waits for a module and renders it; hydration keeps the
 * server's nodes while it loads in the browser. Nothing else may import these modules statically, or the
 * bundler pulls them back into the entry (test/worker-graph.test.ts holds the entry to that).
 */
import { Component } from "effect/ui";

export const components = {
  Home: Component.lazy("HomePage", () => import("../../pages/landing/page.ts").then((module) => module.Page)),
  Learn: Component.lazy("LearnPage", () => import("../../pages/learn/page.ts").then((module) => module.Page)),
  Docs: Component.lazy("DocsPage", () => import("../../pages/docs/page.ts").then((module) => module.Page)),
  Playground: Component.lazy("PlaygroundPage", () => import("../../pages/playground/page.ts").then((module) => module.Page)),
  Downloads: Component.lazy("DownloadsPage", () => import("../../pages/downloads/page.ts").then((module) => module.Page)),
  Search: Component.lazy("Search", () => import("./Search.ts").then((module) => module.Search)),
  MenuDrawer: Component.lazy("MenuDrawer", () => import("./MenuDrawer.ts").then((module) => module.MenuDrawer)),
};
