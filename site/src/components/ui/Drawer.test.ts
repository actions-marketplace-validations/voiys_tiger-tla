/**
 * Drawer: a Story of a caller's Model, a Scene of the view (the kit's events stand in with
 * `childEmit`) and a Play on TestHost (Close, a press on the backdrop, for real).
 */
import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing";
import { Drawer as KitDrawer, DrawerEvents } from "effect/ui/kit";
import { Locator, Story, TestHost } from "effect/ui/testing";

import { Drawer } from "./Drawer.ts";

const HostMessage = UiSchema.TaggedEnum({
  PressedMenu: {},
  ChangedDrawerOpen: { open: Schema.Boolean, reason: Schema.String },
});

/** The docs' "All docs" drawer: a label in the head, a list whose current link takes focus. */
const Host = Html.component({
  name: "DrawerHost",
  props: Schema.Struct({ open: Schema.Boolean }),
  model: Schema.Struct({ open: Schema.Boolean, reason: Schema.String }),
  message: HostMessage,
}).make({
  init: ($) => ({ open: $.props.open, reason: "" }),
  update: {
    PressedMenu: ($) => $.evolve({ open: true, reason: "" }),
    ChangedDrawerOpen: ($, { open, reason }) => $.evolve({ open, reason }),
  },
  view: (h, model) =>
    h.div.children(
      h.button.attrs({ type: "button" }).on("click", HostMessage.PressedMenu()).children("All docs"),
      h.p.attrs({ class: "reason" }).children(model.reason === "" ? "no request" : `asked: ${model.reason}`),
      Drawer(
        h,
        {
          key: "docs-drawer",
          id: "docs-drawer",
          open: model.open,
          label: "All docs",
          class: "docs-drawer",
          head: [h.p.attrs({ class: "ui-label" }).children("All docs")],
          onOpenChange: (open, reason) => HostMessage.ChangedDrawerOpen({ open, reason }),
        },
        (drawer) => [
          h.nav.attrs({ class: "docs-drawer-nav", "aria-label": "Docs" }).children(
            h.a.attrs({ class: "docs-nav-link", href: "/docs/tutorials/first-spec" }).children("Your first spec"),
            drawer.initialFocus(h.a.attrs({ class: "docs-nav-link", href: "/docs/reference/cli", "aria-current": "page" })).children("CLI reference"),
          ),
        ],
      ),
    ),
});

const run = <A>(effect: Effect.Effect<A, never, import("effect").Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));
const drawer = HtmlLocator.role("dialog", { name: "All docs" });
const close = HtmlLocator.role("button", { name: "Close menu" });

describe("Drawer", () => {
  test("Story: the caller's Model holds open; a close request is stored with its reason", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(Host, { open: false });
        story.send(HostMessage.PressedMenu());
        expect(story.model.open).toBe(true);
        story.send(HostMessage.ChangedDrawerOpen({ open: false, reason: "swipe" }));
        expect(story.model).toEqual({ open: false, reason: "swipe" });
      }),
    ));

  test("Scene: the sheet, named by its label, the frame, the head row and the link marked for focus", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(Host, { open: true });
        scene
          .expect(drawer)
          .toHaveAttributes({ id: "docs-drawer", "aria-modal": "true", class: "site-drawer docs-drawer", "data-swipe-direction": "left" })
          .expect(Locator.inside(Locator.className("site-drawer"), Locator.className("site-drawer-frame")))
          .toExist()
          .expect(Locator.inside(Locator.className("site-drawer-head"), close))
          .toHaveAttribute("class", "ui-btn ui-btn--line")
          .expect(Locator.inside(Locator.className("site-drawer-head"), Locator.text("All docs")))
          .toExist()
          .expect(HtmlLocator.role("link", { name: "CLI reference" }))
          .toHaveAttribute("autofocus", "");
      }),
    ));

  test("Scene: Escape, a swipe, a press outside and Close each ask to close, and the sheet goes", () =>
    run(
      Effect.gen(function* () {
        for (const reason of ["escape-key", "swipe", "outside-press", "close-press"] as const) {
          const scene = yield* HtmlScene.make(Host, { open: true });
          scene
            .childEmit(KitDrawer, "docs-drawer", DrawerEvents.RequestedClose({ reason }))
            .expect(Locator.text(`asked: ${reason}`))
            .toExist()
            .expect(drawer)
            .toBeAbsent();
        }
      }),
    ));

  test("Scene: keepMounted keeps the closed sheet in the page, hidden and inert, so its id is there", () =>
    run(
      Effect.gen(function* () {
        const Kept = Html.component({ name: "KeptDrawer", model: Schema.Null, message: Schema.Never }).make({
          init: () => null,
          update: ($) => $.model,
          view: (h) => h.div.children(Drawer(h, { key: "site-drawer", id: "site-drawer", open: false, keepMounted: true, label: "Menu", head: [], onOpenChange: () => undefined as never }, [h.p.children("Learn")])),
        });
        const scene = yield* HtmlScene.make(Kept, {});
        scene.expect(Locator.attr("id", "site-drawer")).toHaveAttribute("inert", "").expect(Locator.attr("data-dialog-portal")).toHaveAttribute("popover", "manual");
      }),
    ));

  test("Play: Close closes it for real; it opens again from the caller's button", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Host, { open: true });
      yield* play.expect(drawer).toExist();
      yield* play.click(close);
      yield* play.expect(Locator.text("asked: close-press")).toExist();
      yield* play.expect(drawer).toBeAbsent();
      yield* play.click(HtmlLocator.role("button", { name: "All docs" }));
      yield* play.expect(drawer).toExist();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise));
});
