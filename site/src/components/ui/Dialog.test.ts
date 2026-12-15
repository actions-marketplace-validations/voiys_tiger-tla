/**
 * Dialog: a Story of a caller's Model, a Scene of the view (the kit's events stand in with
 * `childEmit`) and a Play on TestHost (the kit's real parts: Close, a press outside).
 */
import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing";
import { Dialog as KitDialog, DialogEvents } from "effect/ui/kit";
import { Locator, Story, TestHost } from "effect/ui/testing";

import { Dialog } from "./Dialog.ts";

const HostMessage = UiSchema.TaggedEnum({
  PressedShare: {},
  ChangedShareOpen: { open: Schema.Boolean, reason: Schema.String },
});

/** The share dialog's shape: a title, a description, a field that takes focus, no Close in the head. */
const Host = Html.component({
  name: "DialogHost",
  props: Schema.Struct({ open: Schema.Boolean, close: Schema.NullOr(Schema.String) }),
  model: Schema.Struct({ open: Schema.Boolean, reason: Schema.String }),
  message: HostMessage,
}).make({
  init: ($) => ({ open: $.props.open, reason: "" }),
  update: {
    PressedShare: ($) => $.evolve({ open: true, reason: "" }),
    ChangedShareOpen: ($, { open, reason }) => $.evolve({ open, reason }),
  },
  view: (h, model) =>
    h.div.children(
      h.button.attrs({ type: "button" }).on("click", HostMessage.PressedShare()).children("Share…"),
      h.p.attrs({ class: "reason" }).children(model.reason === "" ? "no request" : `asked: ${model.reason}`),
      Dialog(
        h,
        {
          key: "share",
          open: model.open,
          title: "Share",
          titleId: "pg-share-h",
          class: "pg-share",
          close: h.props.close,
          onOpenChange: (open, reason) => HostMessage.ChangedShareOpen({ open, reason }),
        },
        (dialog) => [
          h.div.attrs({ class: "ui-dialog-body ui-flow" }).children(
            dialog.description(h.p.attrs({ id: "pg-share-what" })).children("Share stores the spec and gives you a link."),
            h.label.attrs({ for: "pg-share-title" }).children("Title"),
            dialog.initialFocus(h.input.attrs({ class: "ui-input", id: "pg-share-title", type: "text" })),
            h.button.attrs({ type: "button", class: "ui-btn ui-btn--solid" }).children("Create link"),
          ),
        ],
      ),
    ),
});

const run = <A>(effect: Effect.Effect<A, never, import("effect").Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));
const dialog = HtmlLocator.role("dialog", { name: "Share" });
const headClose = Locator.inside(Locator.className("ui-dialog-head"), Locator.tag("button"));

describe("Dialog", () => {
  test("Story: the caller's Model holds open; a close request is stored with its reason", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(Host, { open: false, close: "Close" });
        story.send(HostMessage.PressedShare());
        expect(story.model).toEqual({ open: true, reason: "" });
        story.send(HostMessage.ChangedShareOpen({ open: false, reason: "escape-key" }));
        expect(story.model).toEqual({ open: false, reason: "escape-key" });
      }),
    ));

  test("Scene: the frame, named by its title and described, the field marked for focus, the head's Close", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(Host, { open: true, close: "Close" });
        scene
          .expect(dialog)
          .toHaveAttributes({ "aria-modal": "true", "aria-labelledby": "pg-share-h", "aria-describedby": "pg-share-what", class: "ui-dialog pg-share" })
          .expect(HtmlLocator.role("heading", { name: "Share" }))
          .toHaveAttributes({ id: "pg-share-h", class: "ui-h3" })
          .expect(Locator.attr("id", "pg-share-title"))
          .toHaveAttribute("autofocus", "")
          .expect(headClose)
          .toHaveText("Close")
          .expect(Locator.className("ui-dialog-backdrop"))
          .toExist();
      }),
    ));

  test("Scene: Escape, a press outside and Close each ask to close, and the frame goes", () =>
    run(
      Effect.gen(function* () {
        for (const reason of ["escape-key", "outside-press", "close-press", "close-watcher"] as const) {
          const scene = yield* HtmlScene.make(Host, { open: true, close: "Close" });
          scene
            .expect(dialog)
            .toExist()
            .childEmit(KitDialog, "share", DialogEvents.RequestedClose({ reason }))
            .expect(Locator.text(`asked: ${reason}`))
            .toExist()
            .expect(dialog)
            .toBeAbsent();
        }
      }),
    ));

  test("Scene: closed, nothing is drawn but the empty host; close: null leaves the head without Close", () =>
    run(
      Effect.gen(function* () {
        const closed = yield* HtmlScene.make(Host, { open: false, close: "Close" });
        closed.expect(dialog).toBeAbsent().expect(Locator.className("ui-overlay")).toExist();
        const bare = yield* HtmlScene.make(Host, { open: true, close: null });
        bare.expect(headClose).toBeAbsent();
      }),
    ));

  test("Play: Close and a press on the backdrop close it for real (the kit's parts)", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Host, { open: true, close: "Close" });
      yield* play.expect(dialog).toExist();
      yield* play.click(headClose);
      yield* play.expect(Locator.text("asked: close-press")).toExist();
      yield* play.expect(dialog).toBeAbsent();
      yield* play.click("Share…");
      yield* play.expect(dialog).toExist();
      yield* play.click(Locator.className("ui-dialog-backdrop"));
      yield* play.expect(Locator.text("asked: outside-press")).toExist();
      yield* play.expect(dialog).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise));
});
