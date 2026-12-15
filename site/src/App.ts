/**
 * The root of the site: the shell around the page for the current route (MIGRATION.md section 1).
 * Rendered per request by the Worker (server/render.ts) and hydrated by entry.ts.
 *
 * - The route is in the Model: the first one comes from the Router (`Router.props(AppRoute)`), every
 *   later one through `Router.subscription`, so a navigation is a Message.
 * - Each page is its module's `Page` export (`src/pages/<page>/page.ts`), loaded with
 *   `Component.lazy` and keyed by its page (`pageOf`): a route inside one page is a prop change the
 *   page follows (`onPropsChange`), another page mounts fresh.
 * - Shell state: the drawer, the theme (the document has it before the app runs; `ReadBrowser` brings
 *   it into the Model in the browser), the search palette (src/pages/docs/search.ts, opened by a
 *   Command), the page title (pages that are not ported yet set it through `setPageTitle`).
 * - Legacy pages (stage 1) talk to the app through window events (SITE_EVENTS); they arrive here as
 *   Messages.
 */
import { Effect, Option, Schema } from "effect";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";

import { components } from "./components/shell/pages.ts";
import { Drawer, Footer, Header, NotFound, SkipLink, StatusRegion } from "./components/shell/Shell.ts";
import { kitFor } from "./components/ui/kit.ts";
import { SHELL_IDS } from "./layout.ts";
import { SITE_EVENTS, fallbackTitleForRoute, isClientRoutablePath, type ThemeMode } from "./contracts.ts";
import { AppRoute, pageOf, toSiteRoute } from "./routes.ts";
import { applyTheme, readTheme } from "./theme/theme.ts";
import { Announce } from "./status/Announce.ts";

const ThemeModeSchema = Schema.Literals(["light", "dark"]);

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  ReadBrowser: { theme: ThemeModeSchema, chosen: Schema.Boolean, apple: Schema.Boolean },
  ClickedThemeToggle: {},
  RequestedTheme: { theme: ThemeModeSchema },
  ChangedSystemTheme: { dark: Schema.Boolean },
  CompletedApplyTheme: {},
  ClickedSearch: {},
  PressedSearchShortcut: {},
  RequestedSearch: {},
  CompletedOpenSearch: {},
  ClickedMenu: {},
  ClickedCloseMenu: {},
  ClosedDrawer: {},
  WidenedPastDrawer: {},
  /** A legacy page asked to navigate: `path` when it is a page of this app, else `href` for a full load. */
  RequestedNavigation: { path: Schema.NullOr(Schema.String), href: Schema.String },
  CompletedNavigation: {},
  RequestedPageTitle: { title: Schema.String, path: Schema.String },
  CompletedApplyTitle: {},
  SettledNavigation: { title: Schema.String },
});
type AppMessage = typeof AppMessage.Type;


const ReadBrowser = Command.make("ReadBrowser", {}, () =>
  Effect.sync(() => {
    const { theme, chosen } = readTheme();
    const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform ?? "";
    return AppMessage.ReadBrowser({ theme, chosen, apple: /mac|iphone|ipad|ipod/i.test(platform) });
  }),
);

const ApplyTheme = Command.make("ApplyTheme", { args: { theme: ThemeModeSchema, persist: Schema.Boolean } }, ({ theme, persist }) =>
  Effect.sync(() => {
    applyTheme(theme, persist);
    return AppMessage.CompletedApplyTheme();
  }),
);

/** Opens the ⌘K palette (search.ts, plain DOM until its kit version lands); loaded on first use. */
const OpenSearch = Command.make("OpenSearch", {}, () =>
  Effect.tryPromise(async () => {
    const [search, legacy] = await Promise.all([import("./pages/docs/search.ts"), import("./components/legacy/LegacyPage.ts")]);
    search.openGlobalSearch(legacy.legacyContext().context);
  }).pipe(
    Effect.catch((error) => Effect.sync(() => console.error("[app] could not open search:", error))),
    Effect.as(AppMessage.CompletedOpenSearch()),
  ),
);

/** A navigation to a URL that is not a page of this app (an API, a file, another site): a full load. */
const LoadUrl = Command.make("LoadUrl", { args: { href: Schema.String } }, ({ href }) =>
  Effect.sync(() => {
    window.location.assign(href);
    return AppMessage.CompletedNavigation();
  }),
);

/**
 * After a navigation, as the site always did: focus on main#page-host (not the body), and the new
 * page's title in the live region once the page has had a moment to set its own (300 ms).
 */
const SettleNavigation = Command.make("SettleNavigation", {}, () =>
  Effect.gen(function* () {
    const main = document.getElementById(SHELL_IDS.main);
    if (main === null) throw new Error(`[app] no #${SHELL_IDS.main} to focus after a navigation`);
    if (document.querySelector("dialog[open]:modal") === null && window.location.hash.length <= 1) main.focus({ preventScroll: true });
    yield* Effect.sleep("300 millis");
    return document.title;
  }),
);

/** The page title (pages that are not ported yet refine it on mount through `setPageTitle`). */
const ApplyTitle = Command.make("ApplyTitle", { args: { title: Schema.String } }, ({ title }) =>
  Effect.sync(() => {
    if (document.title !== title) document.title = title;
    return AppMessage.CompletedApplyTitle();
  }),
);

export const App = Html.component({
  name: "App",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({
    route: AppRoute,
    title: Schema.String,
    theme: ThemeModeSchema,
    themeChosen: Schema.Boolean,
    apple: Schema.Boolean,
    drawerOpen: Schema.Boolean,
    /** False in the Worker's render and the first frame it hydrates; true once the app runs in the browser (ReadBrowser). */
    mounted: Schema.Boolean,
  }),
  message: AppMessage,
}).make({
  init: ($) =>
    $.set({
      route: $.props.route,
      title: fallbackTitleForRoute(toSiteRoute($.props.route)),
      theme: "light",
      themeChosen: false,
      apple: false,
      drawerOpen: false,
      mounted: false,
    }).run(ReadBrowser.make()),
  update: {
    ChangedRoute: ($, { route }) => {
      const title = fallbackTitleForRoute(toSiteRoute(route));
      return $.evolve({ route, title, drawerOpen: false })
        .run(ApplyTitle.make({ title }))
        .run(SettleNavigation.make().pipe(Command.map((current) => AppMessage.SettledNavigation({ title: current }))));
    },
    ReadBrowser: ($, { theme, chosen, apple }) => $.evolve({ theme, themeChosen: chosen, apple, mounted: true }),
    ClickedThemeToggle: ($) => {
      const theme: ThemeMode = $.model.theme === "dark" ? "light" : "dark";
      return $.evolve({ theme, themeChosen: true }).run(ApplyTheme.make({ theme, persist: true }));
    },
    RequestedTheme: ($, { theme }) => $.evolve({ theme, themeChosen: true }).run(ApplyTheme.make({ theme, persist: true })),
    ChangedSystemTheme: ($, { dark }) => {
      if ($.model.themeChosen) return $.model;
      const theme: ThemeMode = dark ? "dark" : "light";
      return $.evolve({ theme }).run(ApplyTheme.make({ theme, persist: false }));
    },
    CompletedApplyTheme: ($) => $.model,
    ClickedSearch: ($) => $.evolve({ drawerOpen: false }).run(OpenSearch.make()),
    PressedSearchShortcut: ($) => $.evolve({ drawerOpen: false }).run(OpenSearch.make()),
    RequestedSearch: ($) => $.evolve({ drawerOpen: false }).run(OpenSearch.make()),
    CompletedOpenSearch: ($) => $.model,
    ClickedMenu: ($) => $.evolve({ drawerOpen: true }),
    ClickedCloseMenu: ($) => $.evolve({ drawerOpen: false }),
    ClosedDrawer: ($) => ($.model.drawerOpen ? $.evolve({ drawerOpen: false }) : $.model),
    WidenedPastDrawer: ($) => ($.model.drawerOpen ? $.evolve({ drawerOpen: false }) : $.model),
    RequestedNavigation: ($, { path, href }) => {
      const route = path === null ? Option.none() : AppRoute.parse(path);
      return Option.isSome(route)
        ? $.evolve({ drawerOpen: false }).run(Router.push(AppRoute, route.value).pipe(Command.asNoop))
        : $.run(LoadUrl.make({ href }));
    },
    CompletedNavigation: ($) => $.model,
    RequestedPageTitle: ($, { title, path }) =>
      path === AppRoute.printPath($.model.route) && title !== $.model.title ? $.evolve({ title }).run(ApplyTitle.make({ title })) : $.model,
    CompletedApplyTitle: ($) => $.model,
    SettledNavigation: ($, { title }) => $.run(Announce.make({ text: title }).pipe(Command.asNoop)),
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
    HtmlSubscription.shortcuts([{ key: "k", mod: true, message: AppMessage.PressedSearchShortcut(), whileTyping: true }]),
    HtmlSubscription.onMediaQuery("(min-width: 1024px)", (wide) => (wide ? AppMessage.WidenedPastDrawer() : undefined)),
    HtmlSubscription.onMediaQuery("(prefers-color-scheme: dark)", (dark) => AppMessage.ChangedSystemTheme({ dark })),
    HtmlSubscription.onCustomEvent(SITE_EVENTS.NAVIGATE, (event) => {
      const href: unknown = (event as { detail?: { href?: unknown } }).detail?.href;
      if (typeof href !== "string") throw new Error(`[app] ${SITE_EVENTS.NAVIGATE} without detail.href`);
      const target = new URL(href, window.location.href);
      const own = target.origin === window.location.origin && isClientRoutablePath(target.pathname);
      return AppMessage.RequestedNavigation({ path: own ? `${target.pathname}${target.search}${target.hash}` : null, href: target.href });
    }),
    HtmlSubscription.onCustomEvent(SITE_EVENTS.SET_THEME, (event) => {
      const theme: unknown = (event as { detail?: { theme?: unknown } }).detail?.theme;
      if (theme !== "light" && theme !== "dark") throw new Error(`[app] ${SITE_EVENTS.SET_THEME} with theme ${String(theme)}`);
      return AppMessage.RequestedTheme({ theme });
    }),
    HtmlSubscription.onCustomEvent(SITE_EVENTS.OPEN_SEARCH, () => AppMessage.RequestedSearch()),
    HtmlSubscription.onCustomEvent(SITE_EVENTS.SET_TITLE, (event) => {
      const detail = (event as { detail?: { title?: unknown; path?: unknown } }).detail;
      if (typeof detail?.title !== "string" || typeof detail.path !== "string") throw new Error(`[app] ${SITE_EVENTS.SET_TITLE} without { title, path }`);
      return AppMessage.RequestedPageTitle({ title: detail.title, path: detail.path });
    }),
  ],
  view: (h, model) => {
    const k = kitFor(h);
    const route = toSiteRoute(model.route);
    const shell = {
      route,
      theme: model.theme,
      apple: model.apple,
      interactive: model.mounted,
      drawerOpen: model.drawerOpen,
      onSearch: AppMessage.ClickedSearch(),
      onTheme: AppMessage.ClickedThemeToggle(),
      onMenu: AppMessage.ClickedMenu(),
      onCloseMenu: AppMessage.ClickedCloseMenu(),
      onDrawerClosed: AppMessage.ClosedDrawer(),
    } as const;
    const key = `page:${pageOf(model.route)}`;
    const page = AppRoute.match(model.route, {
      Home: (r) => components.Home(h, { key, props: { route: r } }),
      LearnIndex: (r) => components.Learn(h, { key, props: { route: r } }),
      LearnChapter: (r) => components.Learn(h, { key, props: { route: r } }),
      DocsIndex: (r) => components.Docs(h, { key, props: { route: r } }),
      DocsArticle: (r) => components.Docs(h, { key, props: { route: r } }),
      Playground: (r) => components.Playground(h, { key, props: { route: r } }),
      SharedPlayground: (r) => components.Playground(h, { key, props: { route: r } }),
      Downloads: (r) => components.Downloads(h, { key, props: { route: r } }),
      NotFound: () => NotFound(k, route._tag === "NotFound" ? route.path : "/"),
    });
    return h.div.attrs({ class: "site-shell" }).children(
      SkipLink(k),
      h.div.attrs({ class: "site-frame" }).children(
        Header(h, k, shell),
        h.main.attrs({ id: SHELL_IDS.main, class: "site-main", tabindex: "-1" }).children(page as never),
        Footer(k),
      ),
      Drawer(h, k, shell),
      StatusRegion(k),
    );
  },
});

/** The App needs the services its Commands use (the live region). */
export const SiteApp = App.pipe(Component.provide(Announce.layer));
