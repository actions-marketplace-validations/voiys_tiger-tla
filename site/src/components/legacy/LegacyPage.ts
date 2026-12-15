/**
 * STAGE 1 ONLY (MIGRATION.md section 2): a Foldkit page that is not ported yet, hosted by the Effect UI
 * app. Deleted with Foldkit when the last page is ported.
 *
 *   // src/pages/docs/page.ts, until the docs owner ports the page:
 *   export const Page = legacyPage("docs");
 *
 * The view draws an empty `<tiger-legacy data-page="docs">` host. The Worker fills it with the page's
 * served markup (server/render.ts), hydration keeps it (a defined custom element keeps nodes the view
 * does not declare), and the mount starts the Foldkit `PageView` in it. The served markup stays on
 * screen until Foldkit's first render has replaced the page's container, then goes in the same
 * microtask, so no frame shows the page twice or not at all.
 *
 * The page's PageContext talks to the app through the window events it always used (SITE_EVENTS):
 * the App subscribes to them. Theme changes come back as `THEME_CHANGED`.
 */
import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";
import { Html } from "effect/ui/html";

import { SITE_EVENTS, type PageContext, type PageView, type SiteEventMap, type ThemeMode } from "../../contracts.ts";
import { AppRoute, toSiteRoute } from "../../routes.ts";
import { THEME_CHANGED, readDocumentTheme } from "../../theme/theme.ts";
import { leaseWasmClient } from "../../wasm/client.ts";

export type LegacyPageId = Exclude<PageView["id"], "downloads">;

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

const LOADERS: { readonly [Id in LegacyPageId]: () => Promise<PageView> } = {
  landing: async () => (await import("../../pages/landing/index.ts")).landingPage,
  learn: async () => (await import("../../pages/learn/index.ts")).learnPage,
  docs: async () => (await import("../../pages/docs/index.ts")).docsPage,
  playground: async () => {
    const [page] = await Promise.all([import("../../pages/playground/index.ts"), loadStylesheet(VISUALIZER_CSS)]);
    return page.playgroundPage;
  },
};

/** The custom element the legacy page lives in (defined in entry.ts before hydration). */
export const LegacyHost = Html.customElement({ tag: "tiger-legacy" });

const dispatch = <Type extends keyof SiteEventMap>(type: Type, detail: SiteEventMap[Type]["detail"]): void => {
  window.dispatchEvent(new CustomEvent(type, { detail }));
};

const currentRoute = () => {
  const parsed = AppRoute.parse(`${window.location.pathname}${window.location.search}`);
  if (parsed._tag === "None") throw new Error(`[legacy] the URL ${window.location.href} does not parse`);
  return toSiteRoute(parsed.value);
};

const startPage = (node: HTMLElement, page: PageView): (() => void) => {
  const served = [...node.childNodes];
  const container = document.createElement("div");
  container.className = "page-root";
  container.dataset.page = page.id;
  container.style.display = "none";
  // Foldkit replaces the container with the page's root on its first render: the served markup goes then.
  const swap = new MutationObserver(() => {
    if (node.contains(container)) return;
    for (const child of served) child.parentNode?.removeChild(child);
    swap.disconnect();
  });
  swap.observe(node, { childList: true });
  node.append(container);
  const wasm = leaseWasmClient();
  const themeListeners = new Set<(event: Event) => void>();
  const context: PageContext = {
    get route() {
      return currentRoute();
    },
    get theme(): ThemeMode {
      return readDocumentTheme();
    },
    wasm,
    navigate: (href) => dispatch(SITE_EVENTS.NAVIGATE, { href }),
    setTheme: (theme) => dispatch(SITE_EVENTS.SET_THEME, { theme }),
    openSearch: () => dispatch(SITE_EVENTS.OPEN_SEARCH, null),
    onThemeChange: (listener) => {
      const wrapped = (event: Event): void => listener((event as CustomEvent<{ readonly theme: ThemeMode }>).detail.theme);
      themeListeners.add(wrapped);
      window.addEventListener(THEME_CHANGED, wrapped);
      return () => {
        themeListeners.delete(wrapped);
        window.removeEventListener(THEME_CHANGED, wrapped);
      };
    },
  };
  const handle = page.mount(container, context);
  return () => {
    swap.disconnect();
    handle.dispose();
    for (const listener of themeListeners) window.removeEventListener(THEME_CHANGED, listener);
    wasm.dispose();
  };
};

const MountLegacyPage = Mount.make("MountLegacyPage", { args: { page: Schema.Literals(["landing", "learn", "docs", "playground"]) } }, (node: HTMLElement, { page }) =>
  Effect.acquireRelease(
    Effect.tryPromise(() => LOADERS[page]()).pipe(
      Effect.orDie,
      Effect.map((view) => startPage(node, view)),
    ),
    (stop) => Effect.sync(stop),
  ).pipe(Effect.as(Component.noop)),
);

/** The Effect UI page for a Foldkit page that is not ported yet. */
export const legacyPage = (page: LegacyPageId) =>
  Html.component({
    name: `Legacy_${page}`,
    props: Schema.Struct({ route: AppRoute }),
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => LegacyHost(h).attrs({ "data-page": page }).onMount(MountLegacyPage({ page })),
  });
