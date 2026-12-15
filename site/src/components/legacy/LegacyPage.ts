/**
 * STAGE 1 ONLY (MIGRATION.md section 2): a Foldkit page that is not ported yet, hosted by the Effect UI
 * app. Deleted with Foldkit when the last page is ported.
 *
 *   // src/pages/docs/page.ts, until the docs owner ports the page:
 *   export const Page = legacyPage("docs");
 *
 * The view draws an empty `<tiger-legacy data-page="docs">` host. The Worker fills it with the page's
 * served markup (server/render.ts), hydration keeps it (a defined custom element keeps nodes the view
 * does not declare), and the mount starts the Foldkit `PageView` in it and drops the served markup.
 *
 * The App keys a page by `pageOf(route)`, so a route inside the page (chapter to chapter, `/playground`
 * to `/p/:id`, one preset to another) reaches this instance as a prop: the Model holds the route's path
 * and search (`AppRoute.print`), and the mount hands
 * each new one to the page's `updateRoute`, as the Foldkit router did. A page without `updateRoute`
 * is stopped and started again in the same host.
 *
 * The page's PageContext talks to the app through the SITE_EVENTS it always used, now dispatched on
 * the document, where the App's subscriptions listen. Theme changes come back as `THEME_CHANGED`.
 */
import { Effect, Schema, Stream } from "effect";
import { Component, Mount, UiSchema } from "effect/ui";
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
  // On the document: the App's onCustomEvent subscriptions listen there (contracts.ts SITE_EVENTS).
  document.dispatchEvent(new CustomEvent(type, { detail }));
};

const routeAt = (path: string) => {
  const parsed = AppRoute.parse(path);
  if (parsed._tag === "None") throw new Error(`[legacy] the path ${path} does not parse`);
  return toSiteRoute(parsed.value);
};

const currentRoute = () => routeAt(`${window.location.pathname}${window.location.search}`);

/**
 * A PageContext over the app's SITE_EVENTS (what a legacy page and the search palette get). `release`
 * drops its theme listeners and the WASM lease.
 */
export const legacyContext = (): { readonly context: PageContext; readonly release: () => void } => {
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
  return {
    context,
    release: () => {
      for (const listener of themeListeners) window.removeEventListener(THEME_CHANGED, listener);
      wasm.dispose();
    },
  };
};

let pageSequence = 0;

interface Started {
  readonly updateRoute: ((path: string) => void) | null;
  readonly stop: () => void;
}

const startPage = (node: HTMLElement, page: PageView): Started => {
  const served = [...node.childNodes];
  // Foldkit replaces its container on boot and puts it back later on dispose, so the page lives in a
  // slot of its own that stop() removes whole (as the Foldkit router did): nothing comes back into the host.
  const slot = document.createElement("div");
  slot.className = "page-slot";
  slot.dataset.page = page.id;
  const container = document.createElement("div");
  // Foldkit keys a runtime (and its Model preservation) by its container's id: every mount gets one.
  pageSequence += 1;
  container.id = `tiger-page-${pageSequence}`;
  container.className = "page-root";
  container.dataset.page = page.id;
  slot.append(container);
  node.append(slot);
  const { context, release } = legacyContext();
  const handle = page.mount(container, context);
  // The served markup goes as the page starts: Foldkit renders its first frame in the same task (as
  // the old router did), so no frame shows the page twice.
  for (const child of served) child.parentNode?.removeChild(child);
  const update = handle.updateRoute;
  return {
    updateRoute: update === undefined ? null : (path) => update(routeAt(path)),
    stop: () => {
      handle.dispose();
      slot.remove();
      release();
    },
  };
};

/** One page in its host: started once, then told about each new route of the same page. */
const follow = (node: HTMLElement, view: PageView, first: string, changes: Stream.Stream<{ readonly path: string }>) =>
  Effect.gen(function* () {
    let current = startPage(node, view);
    let path = first;
    yield* Effect.addFinalizer(() => Effect.sync(() => current.stop()));
    yield* Stream.runForEach(changes, (next) =>
      Effect.sync(() => {
        if (next.path === path) return;
        path = next.path;
        if (current.updateRoute !== null) {
          current.updateRoute(path);
          return;
        }
        current.stop();
        current = startPage(node, view);
      }),
    );
  });

const MountLegacyPage = Mount.make(
  "MountLegacyPage",
  { args: { page: Schema.Literals(["landing", "learn", "docs", "playground"]), path: Schema.String } },
  (node: HTMLElement, { page, path }, changes) =>
    Effect.tryPromise(() => LOADERS[page]()).pipe(
      Effect.orDie,
      Effect.flatMap((view) => follow(node, view, path, changes)),
      Effect.as(Component.noop),
    ),
);

const LegacyMessage = UiSchema.TaggedEnum({ ChangedRoute: { path: Schema.String } });

/** The Effect UI page for a Foldkit page that is not ported yet. */
export const legacyPage = (page: LegacyPageId) =>
  Html.component({
    name: `Legacy_${page}`,
    props: Schema.Struct({ route: AppRoute }),
    model: Schema.String,
    message: LegacyMessage,
  }).make({
    init: ($) => AppRoute.print($.props.route),
    update: (_$, message) => message.path,
    onPropsChange: (props) => LegacyMessage.ChangedRoute({ path: AppRoute.print(props.route) }),
    view: (h, path) => LegacyHost(h).attrs({ "data-page": page }).onMount(MountLegacyPage({ page, path })),
  });
