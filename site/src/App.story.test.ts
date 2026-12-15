/** The App's update and Commands (a Story): the route, the theme, the search, and focus after a navigation. */
import { describe, expect, test } from "bun:test";
import { Effect, Option, type Scope } from "effect";
import { Story } from "effect/ui/testing";

import { App, AppMessage, ApplyTheme, FocusPage, FollowLink, LoadPage, ReadBrowser } from "./App.ts";
import { AppRoute } from "./routes.ts";

const run = <A>(effect: Effect.Effect<A, never, Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));

const routeOf = (path: string): AppRoute => Option.getOrThrow(AppRoute.parse(path));

/** The App on `path`, its browser read answered (light, no choice, not Apple). */
const appAt = (path: string, theme: "light" | "dark" | null = null) =>
  Effect.gen(function* () {
    const story = yield* Story.make(App, { route: routeOf(path), origin: "https://tiger-tla.test", theme, notFound: false });
    story.expectExact(ReadBrowser.make()).resolve(ReadBrowser, AppMessage.ReadBrowser({ theme: theme ?? "light", chosen: theme !== null, apple: false }));
    return story;
  });

describe("App", () => {
  test("the server's render is not mounted; the browser's read mounts it with the document's theme", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(App, { route: routeOf("/"), origin: "https://tiger-tla.test", theme: "dark", notFound: false });
        expect(story.model).toMatchObject({ theme: "dark", themeChosen: true, mounted: false });
        story.expectExact(ReadBrowser.make()).resolve(ReadBrowser, AppMessage.ReadBrowser({ theme: "dark", chosen: true, apple: true }));
        expect(story.model).toMatchObject({ theme: "dark", themeChosen: true, apple: true, mounted: true });
      }),
    ));

  test("a route change closes the drawer and the search, and holds the navigation until another page's code is here", () =>
    run(
      Effect.gen(function* () {
        const story = yield* appAt("/");
        story.send(AppMessage.ClickedMenu());
        expect(story.model.drawerOpen).toBe(true);
        story.send(AppMessage.ChangedRoute({ route: routeOf("/docs") })).expectExact(LoadPage.make({ page: "docs" }));
        expect(story.model).toMatchObject({ route: routeOf("/docs"), drawerOpen: false, searchOpen: false, pageLoading: true });
        story.resolve(LoadPage, AppMessage.LoadedPage());
        expect(story.model.pageLoading).toBe(false);
        // Inside the same page there is nothing to load.
        story.send(AppMessage.ChangedRoute({ route: routeOf("/docs/reference/cli") })).expectExact();
        expect(story.model.pageLoading).toBe(false);
      }),
    ));

  test("once a navigation settles, focus goes to the page, to a #hash target, or stays in the page", () =>
    run(
      Effect.gen(function* () {
        const story = yield* appAt("/");
        // The cold load is the browser's.
        story.send(AppMessage.SettledNavigation({ hash: "", from: "", to: "/", initial: true })).expectExact();
        // Another page: main.
        story.send(AppMessage.ChangedRoute({ route: routeOf("/docs/reference/cli") })).resolve(LoadPage, AppMessage.LoadedPage());
        story.send(AppMessage.SettledNavigation({ hash: "", from: "/", to: "/docs/reference/cli", initial: false })).expectExact(FocusPage.make({ hash: "", samePage: false }));
        story.resolve(FocusPage, AppMessage.CompletedFocusPage());
        // Another article of the same page: main, as from the page's own drawer.
        story.send(AppMessage.ChangedRoute({ route: routeOf("/docs/guides/pluscal") }));
        story.send(AppMessage.SettledNavigation({ hash: "", from: "/docs/reference/cli", to: "/docs/guides/pluscal", initial: false })).expectExact(FocusPage.make({ hash: "", samePage: false }));
        story.resolve(FocusPage, AppMessage.CompletedFocusPage());
        // The same path (a query changed: a pick in the playground): focus may stay where the page left it.
        story.send(AppMessage.SettledNavigation({ hash: "", from: "/docs/guides/pluscal", to: "/docs/guides/pluscal", initial: false })).expectExact(FocusPage.make({ hash: "", samePage: true }));
        story.resolve(FocusPage, AppMessage.CompletedFocusPage());
        // A #hash, on this page or another: its target (the skip link's is main#page-host).
        story.send(AppMessage.FollowedHash({ hash: "page-host" })).expectExact(FocusPage.make({ hash: "page-host", samePage: true }));
        story.resolve(FocusPage, AppMessage.CompletedFocusPage());
        story.send(AppMessage.ChangedRoute({ route: routeOf("/downloads") })).resolve(LoadPage, AppMessage.LoadedPage());
        story.send(AppMessage.SettledNavigation({ hash: "channel-mcp", from: "/docs/guides/pluscal", to: "/downloads", initial: false })).expectExact(FocusPage.make({ hash: "channel-mcp", samePage: false }));
        story.resolve(FocusPage, AppMessage.CompletedFocusPage());
      }),
    ));

  test("the theme toggle is the reader's choice; a system change follows only when there is none", () =>
    run(
      Effect.gen(function* () {
        const story = yield* appAt("/");
        story.send(AppMessage.ChangedSystemTheme({ dark: true })).expectExact(ApplyTheme.make({ theme: "dark", persist: false }));
        story.resolve(ApplyTheme, AppMessage.CompletedApplyTheme());
        story.send(AppMessage.ClickedThemeToggle()).expectExact(ApplyTheme.make({ theme: "light", persist: true }));
        story.resolve(ApplyTheme, AppMessage.CompletedApplyTheme());
        expect(story.model).toMatchObject({ theme: "light", themeChosen: true });
        story.send(AppMessage.ChangedSystemTheme({ dark: true })).expectExact();
        expect(story.model.theme).toBe("light");
      }),
    ));

  test("a search result is followed as a link once the search has closed", () =>
    run(
      Effect.gen(function* () {
        const story = yield* appAt("/");
        story.send(AppMessage.PressedSearchShortcut());
        expect(story.model.searchOpen).toBe(true);
        story.send(AppMessage.PickedSearchResult({ href: "/docs/reference/cli" })).expectExact(FollowLink.make({ href: "/docs/reference/cli" }));
        expect(story.model.searchOpen).toBe(false);
        story.resolve(FollowLink, AppMessage.CompletedFollowLink());
      }),
    ));

  test("a 404 the Worker decided (a missing share) holds until the reader navigates", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(App, { route: routeOf("/p/doesnotexist1"), origin: "https://tiger-tla.test", theme: null, notFound: true });
        story.resolve(ReadBrowser, AppMessage.ReadBrowser({ theme: "light", chosen: false, apple: false }));
        expect(story.model.notFound).toBe(true);
        story.send(AppMessage.ChangedRoute({ route: routeOf("/docs") })).resolve(LoadPage, AppMessage.LoadedPage());
        expect(story.model.notFound).toBe(false);
      }),
    ));

  test("a theme chosen in another tab is applied here, not stored again", () =>
    run(
      Effect.gen(function* () {
        const story = yield* appAt("/");
        story.send(AppMessage.ChangedStoredTheme({ theme: "dark" })).expectExact(ApplyTheme.make({ theme: "dark", persist: false }));
        story.resolve(ApplyTheme, AppMessage.CompletedApplyTheme());
        expect(story.model).toMatchObject({ theme: "dark", themeChosen: true });
        story.send(AppMessage.ChangedStoredTheme({ theme: "dark" })).expectExact();
      }),
    ));
});
