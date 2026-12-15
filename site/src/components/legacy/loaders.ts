/**
 * STAGE 1 ONLY: the module of each page not ported yet, for the browser. entry.ts registers them with
 * `registerLegacyLoaders`; nothing the Worker imports may import this file (it would bundle Foldkit and
 * every page's client code into the Worker). Each port deletes its line; the file goes with Foldkit.
 */
import type { LegacyLoaders } from "./LegacyPage.ts";

/** The third-party state graph's stylesheet: only the playground draws that graph. */
const VISUALIZER_CSS = "/visualizer.css";

const loadStylesheet = (href: string): Promise<void> => {
  const existing = document.querySelector<HTMLLinkElement>(`link[rel="stylesheet"][href="${href}"]`);
  if (existing !== null && existing.sheet !== null) return Promise.resolve();
  const link = existing ?? document.head.appendChild(Object.assign(document.createElement("link"), { rel: "stylesheet", href }));
  return new Promise((resolve, reject) => {
    link.addEventListener("load", () => resolve(), { once: true });
    link.addEventListener("error", () => reject(new Error(`[legacy] could not load the stylesheet ${href}`)), { once: true });
  });
};

export const LEGACY_LOADERS: LegacyLoaders = {
  landing: async () => (await import("../../pages/landing/index.ts")).landingPage,
  learn: async () => (await import("../../pages/learn/index.ts")).learnPage,
  docs: async () => (await import("../../pages/docs/index.ts")).docsPage,
  playground: async () => {
    const [page] = await Promise.all([import("../../pages/playground/index.ts"), loadStylesheet(VISUALIZER_CSS)]);
    return page.playgroundPage;
  },
};
