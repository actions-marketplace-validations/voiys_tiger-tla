/**
 * Every page of the app, the ⌘K search and the Menu drawer, each from its own chunk (`Component.lazy`):
 * the `Page` export of `src/pages/<page>/page.ts`; `Search` (its index carries every docs article) and
 * `MenuDrawer` (the kit's Drawer) load on their first open, never with the shell. The server waits for a module and renders it; hydration keeps the
 * server's nodes while it loads in the browser. Nothing else may import these modules statically, or the
 * bundler pulls them back into the entry (test/worker-graph.test.ts holds the entry to that).
 */
import { Component } from "effect/ui";

import type { AppRoute } from "../../routes.ts";
import { lazyParts } from "./lazyParts.ts";

/** Each page's module, by the App's name for the page. */
const pageModules = {
  home: () => import("../../pages/landing/page.ts"),
  learn: () => import("../../pages/learn/page.ts"),
  docs: () => import("../../pages/docs/page.ts"),
  playground: () => import("../../pages/playground/page.ts"),
  downloads: () => import("../../pages/downloads/page.ts"),
};

/**
 * A page's code, rejected when it did not arrive. A lazy component's `preload` never rejects (a failed load
 * is its child's `Failure`), so the App asks the module itself to know (App.ts `LoadPage`).
 */
export const loadPageModule = (page: keyof typeof pageModules): Promise<unknown> => pageModules[page]();

export const components = {
  Home: Component.lazy("HomePage", () => pageModules.home().then((module) => module.Page)),
  Learn: Component.lazy("LearnPage", () => pageModules.learn().then((module) => module.Page)),
  Docs: Component.lazy("DocsPage", () => pageModules.docs().then((module) => module.Page)),
  Playground: Component.lazy("PlaygroundPage", () => pageModules.playground().then((module) => module.Page)),
  Downloads: Component.lazy("DownloadsPage", () => pageModules.downloads().then((module) => module.Page)),
  Search: Component.lazy("Search", () => import("./Search.ts").then((module) => module.Search)),
  MenuDrawer: Component.lazy("MenuDrawer", () => import("./MenuDrawer.ts").then((module) => module.MenuDrawer)),
  ...lazyParts,
};

/**
 * The lazy parts a route draws above content a `#hash` can target (the command builder sits after the CLI
 * reference's first section, docs figures sit in two articles, learn chapters load their lesson or exercise).
 * The App loads them with the page's code, before the page renders (App.ts `LoadPage`): a part that arrived
 * after the scroll would push the target down the page.
 */
export const lateParts = (route: AppRoute): ReadonlyArray<{ readonly preload: () => Promise<void> }> => {
  if (route._tag === "DocsArticle") {
    if (route.params.quadrant === "reference" && route.params.slug === "cli") return [components.CommandBuilder];
    if (
      (route.params.quadrant === "guides" && route.params.slug === "trace-conformance") ||
      (route.params.quadrant === "explanation" && route.params.slug === "architecture")
    ) {
      return [components.DocsFigure, components.DocsFigureSteps];
    }
  }
  if (route._tag === "LearnChapter") {
    return [route.params.slug === "02-nondeterminism" ? components.LearnLesson : components.LearnExercise];
  }
  return [];
};
