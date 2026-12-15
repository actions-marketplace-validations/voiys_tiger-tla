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
 *   it into the Model in the browser), whether the ⌘K search is open (src/components/shell/Search.ts,
 *   drawn only while it is), the page title (the route's, until pages own their heads).
 */
import { Effect, Schema } from "effect";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";

import { components } from "./components/shell/pages.ts";
import { Search } from "./components/shell/Search.ts";
import { Drawer, Footer, Header, NotFound, SkipLink, StatusRegion } from "./components/shell/Shell.ts";
import { kitFor } from "./components/ui/kit.ts";
import { SHELL_IDS } from "./layout.ts";
import { fallbackTitleForRoute, type ThemeMode } from "./contracts.ts";
import { AppRoute, pageOf, toSiteRoute, type PageProps } from "./routes.ts";
import { applyTheme, readTheme } from "./theme/theme.ts";
import { Announce } from "./status/Announce.ts";
import { ChosenTheme } from "./data/ChosenTheme.ts";
import { SiteOrigin } from "./data/SiteOrigin.ts";

const ThemeModeSchema = Schema.Literals(["light", "dark"]);

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  ReadBrowser: { theme: ThemeModeSchema, chosen: Schema.Boolean, apple: Schema.Boolean },
  ClickedThemeToggle: {},
  ChangedSystemTheme: { dark: Schema.Boolean },
  CompletedApplyTheme: {},
  ClickedSearch: {},
  PressedSearchShortcut: {},
  /** The search picked a result: close it and follow the link. */
  PickedSearchResult: { href: Schema.String },
  ClosedSearch: {},
  CompletedFollowLink: {},
  ClickedMenu: {},
  ClosedDrawer: {},
  WidenedPastDrawer: {},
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

/**
 * A result the search picked is followed as a link, so BrowserRouter takes it as it takes a reader's click
 * (a page of the app: a client navigation; anything else: a full load).
 */
const FollowLink = Command.make("FollowLink", { args: { href: Schema.String } }, ({ href }) =>
  Effect.sync(() => {
    const link = Object.assign(document.createElement("a"), { href });
    document.body.append(link);
    link.click();
    link.remove();
    return AppMessage.CompletedFollowLink();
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
    // A modal dialog open over the page keeps focus: the kit draws one as a popover with the dialog role
    // and aria-modal (inert while it closes), never a <dialog>, so `:modal` cannot match it.
    const modal = document.querySelector('[role="dialog"][aria-modal="true"]:not([inert])');
    if (modal === null && window.location.hash.length <= 1) main.focus({ preventScroll: true });
    yield* Effect.sleep("300 millis");
    return document.title;
  }),
);

/** The page title: the route's (src/contracts.ts `fallbackTitleForRoute`) until pages own their heads. */
const ApplyTitle = Command.make("ApplyTitle", { args: { title: Schema.String } }, ({ title }) =>
  Effect.sync(() => {
    if (document.title !== title) document.title = title;
    return AppMessage.CompletedApplyTitle();
  }),
);

export const App = Html.component({
  name: "App",
  props: Schema.Struct({ route: AppRoute, origin: Schema.String, theme: Schema.NullOr(ThemeModeSchema) }),
  model: Schema.Struct({
    route: AppRoute,
    /** The site's origin, from the Worker's render (src/data/SiteOrigin.ts); hydration keeps it from the state. */
    origin: Schema.String,
    title: Schema.String,
    theme: ThemeModeSchema,
    themeChosen: Schema.Boolean,
    apple: Schema.Boolean,
    drawerOpen: Schema.Boolean,
    searchOpen: Schema.Boolean,
    /** False in the Worker's render and the first frame it hydrates; true once the app runs in the browser (ReadBrowser). */
    mounted: Schema.Boolean,
  }),
  message: AppMessage,
}).make({
  init: ($) =>
    $.set({
      route: $.props.route,
      origin: $.props.origin,
      title: fallbackTitleForRoute(toSiteRoute($.props.route)),
      // The reader's choice from the Worker's cookie (src/data/ChosenTheme.ts); otherwise the system's, which
      // the browser reads (ReadBrowser) and the first-paint script has already applied.
      theme: $.props.theme ?? "light",
      themeChosen: $.props.theme !== null,
      apple: false,
      drawerOpen: false,
      searchOpen: false,
      mounted: false,
    }).run(ReadBrowser.make()),
  update: {
    ChangedRoute: ($, { route }) => {
      const title = fallbackTitleForRoute(toSiteRoute(route));
      const step = $.evolve({ route, title, drawerOpen: false, searchOpen: false })
        .run(ApplyTitle.make({ title }))
        .run(SettleNavigation.make().pipe(Command.map((current) => AppMessage.SettledNavigation({ title: current }))));
      // Another page swaps inside a View Transition (atomic: tokens.css animates nothing), as the site always
      // did; a route inside the page does not. The browser skips it under reduced motion.
      return pageOf(route) === pageOf($.model.route) ? step : step.viewTransition();
    },
    ReadBrowser: ($, { theme, chosen, apple }) => $.evolve({ theme, themeChosen: chosen, apple, mounted: true }),
    ClickedThemeToggle: ($) => {
      const theme: ThemeMode = $.model.theme === "dark" ? "light" : "dark";
      return $.evolve({ theme, themeChosen: true }).run(ApplyTheme.make({ theme, persist: true }));
    },
    ChangedSystemTheme: ($, { dark }) => {
      if ($.model.themeChosen) return $.model;
      const theme: ThemeMode = dark ? "dark" : "light";
      return $.evolve({ theme }).run(ApplyTheme.make({ theme, persist: false }));
    },
    CompletedApplyTheme: ($) => $.model,
    ClickedSearch: ($) => $.evolve({ drawerOpen: false, searchOpen: true }),
    PressedSearchShortcut: ($) => $.evolve({ drawerOpen: false, searchOpen: true }),
    PickedSearchResult: ($, { href }) => $.evolve({ searchOpen: false }).run(FollowLink.make({ href })),
    ClosedSearch: ($) => $.evolve({ searchOpen: false }),
    CompletedFollowLink: ($) => $.model,
    ClickedMenu: ($) => $.evolve({ drawerOpen: true }),
    ClosedDrawer: ($) => ($.model.drawerOpen ? $.evolve({ drawerOpen: false }) : $.model),
    WidenedPastDrawer: ($) => ($.model.drawerOpen ? $.evolve({ drawerOpen: false }) : $.model),
    CompletedApplyTitle: ($) => $.model,
    SettledNavigation: ($, { title }) => $.run(Announce.make({ text: title }).pipe(Command.asNoop)),
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
    HtmlSubscription.shortcuts([{ key: "k", mod: true, message: AppMessage.PressedSearchShortcut(), whileTyping: true }]),
    HtmlSubscription.onMediaQuery("(min-width: 1024px)", (wide) => (wide ? AppMessage.WidenedPastDrawer() : undefined)),
    HtmlSubscription.onMediaQuery("(prefers-color-scheme: dark)", (dark) => AppMessage.ChangedSystemTheme({ dark })),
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
      onDrawerClosed: AppMessage.ClosedDrawer(),
    } as const;
    const key = `page:${pageOf(model.route)}`;
    // Every page gets the route and the origin (PageProps); one built here, not a literal, so a page that
    // declares only `{ route }` still takes it.
    const pageProps = (route: AppRoute): PageProps => ({ route, origin: model.origin });
    const page = AppRoute.match(model.route, {
      Home: (r) => components.Home(h, { key, props: pageProps(r) }),
      LearnIndex: (r) => components.Learn(h, { key, props: pageProps(r) }),
      LearnChapter: (r) => components.Learn(h, { key, props: pageProps(r) }),
      DocsIndex: (r) => components.Docs(h, { key, props: pageProps(r) }),
      DocsArticle: (r) => components.Docs(h, { key, props: pageProps(r) }),
      Playground: (r) => components.Playground(h, { key, props: pageProps(r) }),
      SharedPlayground: (r) => components.Playground(h, { key, props: pageProps(r) }),
      Downloads: (r) => components.Downloads(h, { key, props: pageProps(r) }),
      NotFound: () => NotFound(k, route._tag === "NotFound" ? route.path : "/"),
    });
    return h.div.attrs({ class: "site-shell" }).children(
      SkipLink(k),
      h.div.attrs({ class: "site-frame" }).children(
        Header(h, k, shell),
        h.main.attrs({ id: SHELL_IDS.main, class: "site-main", tabindex: "-1" }).children(page),
        Footer(k),
      ),
      Drawer(h, k, shell),
      model.searchOpen
        ? Search(h, { key: "search", props: {}, onEmit: { Picked: ({ href }) => AppMessage.PickedSearchResult({ href }), Closed: () => AppMessage.ClosedSearch() } })
        : null,
      StatusRegion(k),
    );
  },
});

/**
 * The root's props, on both sides: the Router's route, the site's origin (src/data/SiteOrigin.ts) and the
 * reader's chosen theme (src/data/ChosenTheme.ts).
 * The Worker renders with `SiteOrigin.at(edge.origin)`; in the browser the App keeps the server's origin
 * from its state, and these props only satisfy the hydrated root.
 */
export const appProps = Effect.gen(function* () {
  const { route } = yield* Router.props(AppRoute);
  const { origin } = yield* SiteOrigin;
  const { theme } = yield* ChosenTheme;
  return { route, origin, theme };
});

/** The App needs the services its Commands use (the live region). */
export const SiteApp = App.pipe(Component.provide(Announce.layer));
