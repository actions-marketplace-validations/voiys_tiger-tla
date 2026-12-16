/**
 * The Menu drawer (src/components/shell/MenuDrawer.ts), as a Scene: what it tells the App for each input,
 * and what it shows for the current route. The kit's Drawer is a headless child, and a Scene runs no kit
 * child's update, so `childEmit` stands in for what the kit would emit (Escape, Close, a swipe, the end of
 * the transition, the Menu button's press); the kit's own behaviour (focus, inert page, keys) is the
 * kit's, and the App's Story in DrawerSearch.test.ts covers how the App answers these events.
 */
import { describe, test } from "bun:test";
import { Effect, Option } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Drawer as KitDrawer, DrawerEvents as KitDrawerEvents } from "effect/ui/kit";

import { AppRoute } from "../../routes.ts";
import { MenuDrawer, MenuDrawerEvents } from "./MenuDrawer.ts";

/** The key the shell gives the kit Drawer (src/components/ui/Drawer.ts's `key`). */
const DRAWER_KEY = "site-drawer";

const route = (path: string) => Option.getOrThrow(AppRoute.parse(path));
const scene = (path: string, theme: "light" | "dark" = "light", open = true) => HtmlScene.make(MenuDrawer, { route: route(path), theme, open });
const link = (name: string) => HtmlLocator.role("link", { name });

describe("MenuDrawer", () => {
  test("the kit's open and close requests: Menu asks to open, Escape, Close and a swipe say it closed, the end of the transition says it settled", () =>
    Effect.gen(function* () {
      const s = yield* scene("/", "light", false);
      s.childEmit(KitDrawer, DRAWER_KEY, KitDrawerEvents.RequestedOpen({ triggerId: "menu", reason: "trigger-press" }))
        .emitted(MenuDrawerEvents.RequestedOpen())
        .childEmit(KitDrawer, DRAWER_KEY, KitDrawerEvents.RequestedClose({ reason: "escape-key" }))
        .emitted(MenuDrawerEvents.Closed())
        .childEmit(KitDrawer, DRAWER_KEY, KitDrawerEvents.RequestedClose({ reason: "close-press" }))
        .emitted(MenuDrawerEvents.Closed())
        .childEmit(KitDrawer, DRAWER_KEY, KitDrawerEvents.RequestedClose({ reason: "swipe" }))
        .emitted(MenuDrawerEvents.Closed())
        // Settled shut: the App's search (or the page's focus) waits for exactly this.
        .childEmit(KitDrawer, DRAWER_KEY, KitDrawerEvents.Settled({ open: false }))
        .emitted(MenuDrawerEvents.Settled());
    }).pipe(Effect.scoped, Effect.runPromise));

  test("a drawer that finished opening says nothing: only a settled close is the App's business", () =>
    Effect.gen(function* () {
      const s = yield* scene("/");
      // `emitted` takes the oldest event nobody acknowledged: a Settled that leaked would come before Closed.
      s.childEmit(KitDrawer, DRAWER_KEY, KitDrawerEvents.Settled({ open: true }))
        .childEmit(KitDrawer, DRAWER_KEY, KitDrawerEvents.RequestedClose({ reason: "escape-key" }))
        .emitted(MenuDrawerEvents.Closed());
    }).pipe(Effect.scoped, Effect.runPromise));

  test("Search and Dark theme in the drawer: each tells the App, and nothing else", () =>
    Effect.gen(function* () {
      const s = yield* scene("/");
      s.click(HtmlLocator.role("button", { name: "Search" }))
        .emitted(MenuDrawerEvents.PressedSearch())
        .click(HtmlLocator.role("button", { name: "Dark theme" }))
        .emitted(MenuDrawerEvents.PressedTheme());
    }).pipe(Effect.scoped, Effect.runPromise));

  test("Dark theme is pressed only in the dark theme", () =>
    Effect.gen(function* () {
      const light = yield* scene("/", "light");
      light.expect(HtmlLocator.role("button", { name: "Dark theme" })).toHaveAttribute("aria-pressed", "false");
      const dark = yield* scene("/", "dark");
      dark.expect(HtmlLocator.role("button", { name: "Dark theme" })).toHaveAttribute("aria-pressed", "true");
    }).pipe(Effect.scoped, Effect.runPromise));

  test("the current route's link carries aria-current, and no other does", () =>
    Effect.gen(function* () {
      const docs = yield* scene("/docs");
      docs.expect(link("Docs")).toHaveAttribute("aria-current", "page");
      for (const other of ["Learn", "Playground", "Downloads"]) docs.expect(link(other)).toHaveAttributes({ "aria-current": false });
      const playground = yield* scene("/playground");
      playground.expect(link("Playground")).toHaveAttribute("aria-current", "page");
      playground.expect(link("Docs")).toHaveAttributes({ "aria-current": false });
      // A route that is no primary link's (the home page) marks none.
      const home = yield* scene("/");
      for (const name of ["Learn", "Docs", "Playground", "Downloads"]) home.expect(link(name)).toHaveAttributes({ "aria-current": false });
    }).pipe(Effect.scoped, Effect.runPromise));
});
