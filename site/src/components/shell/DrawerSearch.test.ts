/**
 * The drawer and the search together (a Story of the App): the search waits for the drawer to finish
 * closing, so focus comes back to the Menu button when it closes; ⌘K while the drawer is open does the
 * same; a drawer closed by the window widening past 1024 sends focus to the page.
 */
import { describe, expect, test } from "bun:test";
import { Effect, Option, type Scope } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Story } from "effect/ui/testing";

import { App, AppMessage, FocusMain, ReadBrowser } from "../../App.ts";
import { AppRoute } from "../../routes.ts";

const run = <A>(effect: Effect.Effect<A, never, Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));

const appWithDrawerOpen = Effect.gen(function* () {
  const story = yield* Story.make(App, { route: Option.getOrThrow(AppRoute.parse("/")), origin: "https://tiger-tla.test", theme: null, notFound: false });
  story.expectExact(ReadBrowser.make()).resolve(ReadBrowser, AppMessage.ReadBrowser({ theme: "light", chosen: false, apple: false }));
  story.send(AppMessage.ClickedMenu());
  expect(story.model.drawerOpen).toBe(true);
  return story;
});

describe("the drawer and the search", () => {
  test("Search in the drawer: the drawer closes first, the search opens once it has", () =>
    run(
      Effect.gen(function* () {
        const story = yield* appWithDrawerOpen;
        story.send(AppMessage.ClickedSearch());
        expect(story.model).toMatchObject({ drawerOpen: false, searchOpen: false, afterDrawer: "search" });
        story.send(AppMessage.SettledDrawer());
        expect(story.model).toMatchObject({ drawerOpen: false, searchOpen: true, afterDrawer: "none" });
      }),
    ));

  test("⌘K with the drawer open: the same, never a palette under the drawer", () =>
    run(
      Effect.gen(function* () {
        const story = yield* appWithDrawerOpen;
        story.send(AppMessage.PressedSearchShortcut());
        expect(story.model).toMatchObject({ drawerOpen: false, searchOpen: false, afterDrawer: "search" });
        story.send(AppMessage.SettledDrawer());
        expect(story.model.searchOpen).toBe(true);
      }),
    ));

  test("⌘K with no drawer opens the search at once; a drawer closed by Escape waits for nothing", () =>
    run(
      Effect.gen(function* () {
        const story = yield* appWithDrawerOpen;
        story.send(AppMessage.ClosedDrawer()).send(AppMessage.SettledDrawer()).expectExact();
        expect(story.model).toMatchObject({ drawerOpen: false, searchOpen: false, afterDrawer: "none" });
        story.send(AppMessage.PressedSearchShortcut());
        expect(story.model).toMatchObject({ searchOpen: true, afterDrawer: "none" });
      }),
    ));

  test("widened past 1024 with the drawer open: it closes and focus goes to the page at once (a hidden drawer never settles)", () =>
    run(
      Effect.gen(function* () {
        const story = yield* appWithDrawerOpen;
        story.send(AppMessage.WidenedPastDrawer()).expectExact(FocusMain.make());
        expect(story.model).toMatchObject({ drawerOpen: false, afterDrawer: "none" });
        story.resolve(FocusMain, AppMessage.CompletedFocusMain());
        // A settle that does come later changes nothing.
        story.send(AppMessage.SettledDrawer()).expectExact();
        // The drawer closed itself first (focus left it as it was hidden): the widen still sends focus home.
        story.send(AppMessage.WidenedPastDrawer()).expectExact(FocusMain.make());
        story.resolve(FocusMain, AppMessage.CompletedFocusMain());
      }),
    ));

  test("⌘K reaches the App over the shell's drawer (a modal), and over no other modal", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(App, { route: Option.getOrThrow(AppRoute.parse("/")), origin: "https://tiger-tla.test", theme: null, notFound: false });
        scene.resolve(ReadBrowser, AppMessage.ReadBrowser({ theme: "light", chosen: false, apple: false }));
        const menu = HtmlLocator.role("button", { name: "Menu" });
        // Another page's modal (the drawer is closed): ⌘K stays off, as the kit's default.
        scene.fireDocument("keydown", { key: "k", ctrl: true, modal: true }).expectIgnored();
        // The shell's own drawer: ⌘K closes it (and the search follows once it has).
        scene.click(menu).expect(menu).toHaveAttribute("aria-expanded", "true");
        scene.fireDocument("keydown", { key: "k", ctrl: true, modal: true }).expect(menu).toHaveAttribute("aria-expanded", "false");
      }),
    ));
});
