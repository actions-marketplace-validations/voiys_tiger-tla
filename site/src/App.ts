/**
 * The root of the site: the shell around the page for the current route.
 * Rendered per request by the Worker (server/render.ts) and hydrated by entry.ts.
 *
 * - The route is in the Model: the first one comes from the Router (`Router.props(AppRoute)`), every
 *   later one through `Router.subscription`, so a navigation is a Message.
 * - Each page is its module's `Page` export (`src/pages/<page>/page.ts`), loaded with
 *   `Component.lazy` and keyed by its page (`pageOf`): a route inside one page is a prop change the
 *   page follows (`onPropsChange`), another page mounts fresh.
 * - Shell state: the drawer, the theme (the document has it before the app runs; `ReadBrowser` brings
 *   it into the Model in the browser), whether the ⌘K search is open (src/components/shell/Search.ts,
 *   drawn only while it is).
 * - The head is each page's own (`pageHead`); the App's is the 404's. BrowserRouter scrolls and
 *   announces the new page's title once a navigation settles (the page has rendered, a closed modal
 *   has given focus back); then the App moves focus (`FocusPage`, on `Router.settled`).
 */
import { Effect, Option, Schema, Stream } from "effect";
import { Command, Component, Router, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";

import { components } from "./components/shell/pages.ts";
import { ReloadPage, failureFallback } from "./components/shell/failure.ts";
import { Footer, Header, NotFound, SkipLink, StatusRegion } from "./components/shell/Shell.ts";
import { kitFor } from "./components/ui/kit.ts";
import { SHELL_IDS } from "./components/shell/nav.ts";
import { THEME_STORAGE_KEY, sitePathFor, type ThemeMode } from "./contracts.ts";
import { pageHead } from "./head/pageHead.ts";
import { notFoundHead } from "./head/notFound.ts";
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
  /** Another tab of the site chose a theme (the stored choice changed under us). */
  ChangedStoredTheme: { theme: ThemeModeSchema },
  CompletedApplyTheme: {},
  ClickedSearch: {},
  PressedSearchShortcut: {},
  /** The search picked a result: close it and follow the link. */
  PickedSearchResult: { href: Schema.String },
  ClosedSearch: {},
  CompletedFollowLink: {},
  ClickedMenu: {},
  ClosedDrawer: {},
  /** The drawer finished closing: open the search, or send focus to the page, if that waited on it. */
  SettledDrawer: {},
  CompletedFocusMain: {},
  WidenedPastDrawer: {},
  /** A navigation settled (BrowserRouter: rendered, scrolled, announced). */
  SettledNavigation: { hash: Schema.String, from: Schema.String, to: Schema.String, initial: Schema.Boolean },
  /** A link to a `#hash` on the page it is on (the skip link, "On this page"): BrowserRouter scrolls, nothing settles. */
  FollowedHash: { hash: Schema.String },
  CompletedFocusPage: {},
  /** A failed page's Reload. */
  ClickedReload: {},
  /** The new page's code arrived (or did not: its boundary says so). */
  LoadedPage: {},
});
type AppMessage = typeof AppMessage.Type;


export const ReadBrowser = Command.make("ReadBrowser", {}, () =>
  Effect.sync(() => {
    const { theme, chosen } = readTheme();
    const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform ?? "";
    return AppMessage.ReadBrowser({ theme, chosen, apple: /mac|iphone|ipad|ipod/i.test(platform) });
  }),
);

export const ApplyTheme = Command.make("ApplyTheme", { args: { theme: ThemeModeSchema, persist: Schema.Boolean } }, ({ theme, persist }) =>
  Effect.sync(() => {
    applyTheme(theme, persist);
    return AppMessage.CompletedApplyTheme();
  }),
);

/**
 * A result the search picked is followed as a link, so BrowserRouter takes it as it takes a reader's click
 * (a page of the app: a client navigation; anything else: a full load).
 */
export const FollowLink = Command.make("FollowLink", { args: { href: Schema.String } }, ({ href }) =>
  Effect.sync(() => {
    const link = Object.assign(document.createElement("a"), { href });
    document.body.append(link);
    link.click();
    link.remove();
    return AppMessage.CompletedFollowLink();
  }),
);

/** How long a `#hash` target may take to appear (a page whose module or data is still loading). */
const HASH_TARGET_WAIT = "2 seconds";

/** The element a `#hash` names, once it is in the document (a page's late parts render after the settle). */
const hashTarget = (id: string) =>
  Effect.callback<HTMLElement>((resume) => {
    const now = document.getElementById(id);
    if (now !== null) return resume(Effect.succeed(now));
    const observer = new MutationObserver(() => {
      const found = document.getElementById(id);
      if (found !== null) resume(Effect.succeed(found));
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return Effect.sync(() => observer.disconnect());
  }).pipe(Effect.timeoutOption(HASH_TARGET_WAIT));

/**
 * Where focus goes once a navigation settled, so the next Tab starts in the page:
 * - the URL names a `#hash`: its target, scrolled to and focused (made focusable if it is not), on this
 *   page or another, once it is in the document; the skip link's is main#page-host;
 * - otherwise main#page-host, unless a modal dialog is open over the page (the kit draws one as a popover
 *   with the dialog role and aria-modal, inert while it closes, so `:modal` cannot match it), or the route
 *   stayed on the same page and focus is still inside it (a pick in the playground's picker leaves it on
 *   the button).
 */
// "switch": a newer navigation's focus cancels an older one still waiting for its `#hash` target.
export const FocusPage = Command.make("FocusPage", { args: { hash: Schema.String, samePage: Schema.Boolean }, mode: "switch" }, ({ hash, samePage }) =>
  Effect.gen(function* () {
    const main = document.getElementById(SHELL_IDS.main);
    if (main === null) throw new Error(`[app] no #${SHELL_IDS.main} to focus after a navigation`);
    if (hash !== "") {
      const target = yield* hashTarget(hash);
      if (Option.isSome(target)) {
        if (target.value.tabIndex < 0 && !target.value.hasAttribute("tabindex")) target.value.setAttribute("tabindex", "-1");
        target.value.scrollIntoView({ block: "start" });
        target.value.focus({ preventScroll: true });
        return AppMessage.CompletedFocusPage();
      }
      console.warn(`[app] the link names #${hash}, which the page does not have: focus goes to the page`);
    }
    const modal = document.querySelector('[role="dialog"][aria-modal="true"]:not([inert])');
    const active = document.activeElement;
    const inPage = samePage && active !== null && active !== main && main.contains(active);
    if (modal === null && !inPage) main.focus({ preventScroll: true });
    return AppMessage.CompletedFocusPage();
  }),
);

/** The lazy component of each page (`not-found` is the App's own view). */
const PAGE_COMPONENTS = {
  home: components.Home,
  learn: components.Learn,
  docs: components.Docs,
  playground: components.Playground,
  downloads: components.Downloads,
} as const;

/** Waits for a page's code (`Component.lazy` `preload`, the same load the page's child starts). A failed load is the page's boundary's to show. */
export const LoadPage = Command.make("LoadPage", { args: { page: Schema.Literals(["home", "learn", "docs", "playground", "downloads"]) } }, ({ page }) =>
  Effect.tryPromise(() => PAGE_COMPONENTS[page].preload()).pipe(
    Effect.catch((error) => Effect.logWarning(`[app] the ${page} page's code did not load`, error)),
    Effect.as(AppMessage.LoadedPage()),
  ),
);

/** A location's `#hash` as an id, decoded, or "" (none, or a bare `#`). */
const idOfHash = (hash: string): string => decodeURIComponent(hash.replace(/^#/, ""));

const pageAt = (path: string) => Option.map(AppRoute.parse(path), pageOf);

const router = Effect.gen(function* () {
  return yield* Router.Router;
});

/** Every settled navigation, from BrowserRouter (never on the server: a subscription starts in the browser). */
const settledNavigations = Subscription.make(
  "app/settled",
  Stream.unwrap(Effect.map(router, (r) => r.settled)).pipe(
    Stream.map((settled) =>
      AppMessage.SettledNavigation({ hash: idOfHash(settled.location.hash), from: settled.from, to: settled.location.url.replace(/[?#].*$/, ""), initial: settled.location.action === "initial" }),
    ),
  ),
);

/** The theme another tab of the site chose: the browser's `storage` event for the stored choice. */
const storedThemes = Subscription.make(
  "app/stored-theme",
  Stream.suspend(() => Stream.fromEventListener<StorageEvent>(window, "storage")).pipe(
    Stream.filter((event) => event.key === THEME_STORAGE_KEY && (event.newValue === "light" || event.newValue === "dark")),
    Stream.map((event) => AppMessage.ChangedStoredTheme({ theme: event.newValue === "dark" ? "dark" : "light" })),
  ),
);

/** A followed link to a `#hash` (BrowserRouter delivers the location again; one to the page it is on never settles). */
const followedHashes = Subscription.make(
  "app/hash",
  Stream.unwrap(Effect.map(router, (r) => r.changes)).pipe(
    Stream.filter((location) => location.action === "push" && idOfHash(location.hash) !== ""),
    Stream.map((location) => AppMessage.FollowedHash({ hash: idOfHash(location.hash) })),
  ),
);

/** Focus on main#page-host: where it goes when the drawer closed as the window widened and the Menu button is hidden. */
export const FocusMain = Command.make("FocusMain", {}, () =>
  Effect.sync(() => {
    const main = document.getElementById(SHELL_IDS.main);
    if (main === null) throw new Error(`[app] no #${SHELL_IDS.main} to focus`);
    main.focus({ preventScroll: true });
    return AppMessage.CompletedFocusMain();
  }),
);

export const App = Html.component({
  name: "App",
  props: Schema.Struct({
    route: AppRoute,
    origin: Schema.String,
    theme: Schema.NullOr(ThemeModeSchema),
    /** The Worker found nothing for the route (a share nobody saved): the 404 page, without the route's page or its code. */
    notFound: Schema.Boolean,
  }),
  model: Schema.Struct({
    route: AppRoute,
    /** The site's origin, from the Worker's render (src/data/SiteOrigin.ts); hydration keeps it from the state. */
    origin: Schema.String,
    theme: ThemeModeSchema,
    themeChosen: Schema.Boolean,
    apple: Schema.Boolean,
    drawerOpen: Schema.Boolean,
    /**
     * What waits for the drawer to finish closing: the search (asked for from the drawer, or with ⌘K
     * while it was open: a modal opened under another one would be hidden by it), or focus on the page
     * (the window widened past 1024, where the Menu button that takes focus back is hidden).
     */
    afterDrawer: Schema.Literals(["none", "search", "main"]),
    searchOpen: Schema.Boolean,
    /** False in the Worker's render and the first frame it hydrates; true once the app runs in the browser (ReadBrowser). */
    mounted: Schema.Boolean,
    /** The served route is a 404 the Worker decided (props `notFound`), until the reader navigates. */
    notFound: Schema.Boolean,
    /** Menu has been pressed once: the drawer's code is loaded and it is drawn (MenuDrawer.ts). */
    menuLoaded: Schema.Boolean,
    /** Another page's code is on its way: the navigation does not settle (scroll, announce, focus) before it is drawn. */
    pageLoading: Schema.Boolean,
  }),
  message: AppMessage,
}).make({
  init: ($) =>
    $.set({
      route: $.props.route,
      origin: $.props.origin,
      // The reader's choice from the Worker's cookie (src/data/ChosenTheme.ts); otherwise the system's, which
      // the browser reads (ReadBrowser) and the first-paint script has already applied.
      theme: $.props.theme ?? "light",
      themeChosen: $.props.theme !== null,
      apple: false,
      drawerOpen: false,
      afterDrawer: "none",
      searchOpen: false,
      mounted: false,
      notFound: $.props.notFound,
      menuLoaded: false,
      pageLoading: false,
    }).run(ReadBrowser.make()),
  update: {
    ChangedRoute: ($, { route }) => {
      const step = $.evolve({ route, drawerOpen: false, searchOpen: false, notFound: false });
      // A route inside the page: nothing to load.
      if (pageOf(route) === pageOf($.model.route)) return step;
      // Another page swaps inside a View Transition (atomic: tokens.css animates nothing); the browser skips
      // it under reduced motion. Until its code is here the navigation stays unsettled, so BrowserRouter
      // scrolls, announces the title and the App moves focus over the drawn page, not an empty box.
      const page = pageOf(route);
      return page === "not-found" ? step.viewTransition() : step.evolve({ pageLoading: true }).run(LoadPage.make({ page })).viewTransition();
    },
    LoadedPage: ($) => $.evolve({ pageLoading: false }),
    SettledNavigation: ($, { hash, from, to, initial }) => {
      // A cold load is the browser's: it scrolls to a `#hash` and leaves focus at the top.
      if (initial) return $.model;
      // Focus may stay where the page left it only when the page and its path stayed (a `?preset=` pick in
      // the playground); another article, chapter or page takes focus to main, even from a page's drawer.
      const samePage = from === to && Option.getOrNull(pageAt(from)) === pageOf($.model.route);
      return $.run(FocusPage.make({ hash, samePage }));
    },
    FollowedHash: ($, { hash }) => $.run(FocusPage.make({ hash, samePage: true })),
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
    // Already stored by the other tab: applied here, not stored again.
    ChangedStoredTheme: ($, { theme }) => ($.model.theme === theme && $.model.themeChosen ? $.model : $.evolve({ theme, themeChosen: true }).run(ApplyTheme.make({ theme, persist: false }))),
    CompletedApplyTheme: ($) => $.model,
    // From the drawer (its Search button, or ⌘K while it is open): the drawer closes first, and the search
    // opens once it has (SettledDrawer), so focus comes back to the Menu button when the search closes.
    ClickedSearch: ($) => ($.model.drawerOpen ? $.evolve({ drawerOpen: false, afterDrawer: "search" }) : $.evolve({ searchOpen: true })),
    PressedSearchShortcut: ($) => ($.model.drawerOpen ? $.evolve({ drawerOpen: false, afterDrawer: "search" }) : $.evolve({ searchOpen: true })),
    PickedSearchResult: ($, { href }) => $.evolve({ searchOpen: false }).run(FollowLink.make({ href })),
    ClosedSearch: ($) => $.evolve({ searchOpen: false }),
    CompletedFollowLink: ($) => $.model,
    ClickedMenu: ($) => $.evolve({ drawerOpen: true, menuLoaded: true }),
    ClosedDrawer: ($) => ($.model.drawerOpen ? $.evolve({ drawerOpen: false }) : $.model),
    WidenedPastDrawer: ($) => ($.model.drawerOpen ? $.evolve({ drawerOpen: false, afterDrawer: "main" }) : $.model),
    SettledDrawer: ($) =>
      $.model.afterDrawer === "search"
        ? $.evolve({ afterDrawer: "none", searchOpen: true })
        : $.model.afterDrawer === "main"
          ? $.evolve({ afterDrawer: "none" }).run(FocusMain.make())
          : $.model,
    CompletedFocusMain: ($) => $.model,
    CompletedFocusPage: ($) => $.model,
    ClickedReload: ($) => $.run(ReloadPage.make()),
  },
  head: ({ model }) => {
    const route = toSiteRoute(model.route);
    if (model.notFound) return pageHead(notFoundHead(model.origin, sitePathFor(route)));
    return route._tag === "NotFound" ? pageHead(notFoundHead(model.origin, route.path)) : [];
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
    settledNavigations,
    followedHashes,
    storedThemes,
    model.pageLoading && Router.unsettled,
    // ⌘K works over the shell's own drawer (it closes the drawer, then opens the search); over any other
    // modal (a page's dialog or drawer) it stays off, since a palette opened under it would be hidden.
    HtmlSubscription.shortcuts([{ key: "k", mod: true, message: AppMessage.PressedSearchShortcut(), whileTyping: true, whileModal: model.drawerOpen }]),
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
      onDrawerSettled: AppMessage.SettledDrawer(),
    } as const;
    const key = `page:${pageOf(model.route)}`;
    // Every page gets the route and the origin (PageProps); one built here, not a literal, so a page that
    // declares only `{ route }` still takes it.
    const pageProps = (route: AppRoute): PageProps => ({ route, origin: model.origin });
    // Every page is a failure boundary (`failureFallback`): never an empty main.
    const fallback = failureFallback(h, AppMessage.ClickedReload(), true);
    const page = model.notFound ? NotFound(k, sitePathFor(route)) : AppRoute.match(model.route, {
      Home: (r) => components.Home(h, { key, props: pageProps(r), fallback }),
      LearnIndex: (r) => components.Learn(h, { key, props: pageProps(r), fallback }),
      LearnChapter: (r) => components.Learn(h, { key, props: pageProps(r), fallback }),
      DocsIndex: (r) => components.Docs(h, { key, props: pageProps(r), fallback }),
      DocsArticle: (r) => components.Docs(h, { key, props: pageProps(r), fallback }),
      Playground: (r) => components.Playground(h, { key, props: pageProps(r), fallback }),
      SharedPlayground: (r) => components.Playground(h, { key, props: pageProps(r), fallback }),
      Downloads: (r) => components.Downloads(h, { key, props: pageProps(r), fallback }),
      NotFound: () => NotFound(k, route._tag === "NotFound" ? route.path : "/"),
    });
    return h.div.attrs({ class: "site-shell" }).children(
      SkipLink(k),
      h.div.attrs({ class: "site-frame" }).children(
        Header(h, k, shell),
        h.main.attrs({ id: SHELL_IDS.main, class: "site-main", tabindex: "-1" }).children(page),
        Footer(k),
      ),
      // The Menu drawer from its first open on; until then an empty, hidden stand-in with its id.
      model.menuLoaded
        ? components.MenuDrawer(h, {
            key: "menu",
            props: { route: model.route, theme: model.theme, open: model.drawerOpen },
            onEmit: {
              RequestedOpen: () => AppMessage.ClickedMenu(),
              Closed: () => AppMessage.ClosedDrawer(),
              Settled: () => AppMessage.SettledDrawer(),
              PressedSearch: () => AppMessage.ClickedSearch(),
              PressedTheme: () => AppMessage.ClickedThemeToggle(),
            },
            fallback: failureFallback(h, AppMessage.ClickedReload(), false),
          })
        : h.div.attrs({ id: SHELL_IDS.drawer, hidden: "" }),
      model.searchOpen
        ? components.Search(h, {
            key: "search",
            props: {},
            onEmit: { Picked: ({ href }) => AppMessage.PickedSearchResult({ href }), Closed: () => AppMessage.ClosedSearch() },
            fallback: failureFallback(h, AppMessage.ClickedReload(), false),
          })
        : null,
      StatusRegion(k),
    );
  },
});

/**
 * The root's props as the Worker renders them: the Router's route, the site's origin (src/data/SiteOrigin.ts),
 * the reader's chosen theme (src/data/ChosenTheme.ts) and whether the Worker found nothing for the route
 * (`notFound`, server/render.ts). They ride in the state (`includeProps`), and the browser hydrates with
 * them (`HtmlHydrate.decodeProps`, entry.ts): the URL alone cannot say a share is missing.
 */
export const appProps = (notFound: boolean) =>
  Effect.gen(function* () {
    const { route } = yield* Router.props(AppRoute);
    const { origin } = yield* SiteOrigin;
    const { theme } = yield* ChosenTheme;
    return { route, origin, theme, notFound };
  });

/** The pages' parts announce into the shell's live region (copy results): the App provides it. */
export const SiteApp = App.pipe(Component.provide(Announce.layer));
