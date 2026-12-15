/**
 * Every page of the app, each from its own chunk: the `Page` export of `src/pages/<page>/page.ts`
 * (MIGRATION.md section 3). The server waits for the module and renders the page; hydration keeps the
 * server's nodes while the module loads in the browser (`Component.lazy`). Page owners never edit
 * this file: they change their `page.ts`.
 */
import { Component } from "effect/ui";

export const components = {
  Home: Component.lazy("HomePage", () => import("../../pages/landing/page.ts").then((module) => module.Page)),
  Learn: Component.lazy("LearnPage", () => import("../../pages/learn/page.ts").then((module) => module.Page)),
  Docs: Component.lazy("DocsPage", () => import("../../pages/docs/page.ts").then((module) => module.Page)),
  Playground: Component.lazy("PlaygroundPage", () => import("../../pages/playground/page.ts").then((module) => module.Page)),
  Downloads: Component.lazy("DownloadsPage", () => import("../../pages/downloads/page.ts").then((module) => module.Page)),
};
