/**
 * Every page is a failure boundary (failure.ts `failureFallback`): a page or part whose code does not load,
 * or that dies in its view or in a Command, is a message with Reload in its place, and the rest of the
 * page goes on working. Never an empty box. Played for real (HtmlPlay on TestHost).
 */
import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { failureFallback } from "./failure.ts";
import { DEFECT_WORDS, LOAD_WORDS, describeFailure } from "../../ui/failure.ts";

const Never = Schema.Never;

/** A page whose module does not arrive (blocked, offline). */
const Offline = Component.lazy("OfflinePage", () => Promise.reject(new TypeError("Failed to fetch dynamically imported module: http://site.test/assets/page-x.js")));

/** A part whose module does not arrive. */
const OfflinePart = Component.lazy("OfflinePart", () => Promise.reject(new TypeError("Failed to fetch dynamically imported module: http://site.test/assets/part-x.js")));

/** A page that dies in its view. */
const BrokenView = Html.component({ name: "BrokenView", model: Schema.Null, message: Never }).make({
  init: () => null,
  update: ($) => $.model,
  view: () => {
    throw new Error("the view read a step that is not there");
  },
});

const Die = Command.make("Die", {}, () => Effect.die(new Error("the check answered nothing")));
const DyingMessage = UiSchema.TaggedEnum({ Pressed: {} });

/** A page that dies in a Command: the press runs one that dies. */
const BrokenCommand = Html.component({ name: "BrokenCommand", model: Schema.Null, message: DyingMessage }).make({
  init: () => null,
  update: ($) => $.run(Die.make().pipe(Command.asNoop)),
  view: (h) => h.button.attrs({ type: "button" }).on("click", DyingMessage.Pressed()).children("Check"),
});

const Message = UiSchema.TaggedEnum({ Reload: {}, Counted: {} });

/** A page with one failing child per case, and a counter beside them that must keep working. */
const Root = (child: "offline" | "offline-part" | "view" | "command") =>
  Html.component({ name: "Root", model: Schema.Number, message: Message }).make({
    init: () => 0,
    update: { Reload: ($) => $.model, Counted: ($) => $.model + 1 },
    view: (h, count) =>
      h.div.children(
        h.button.attrs({ type: "button" }).on("click", Message.Counted()).children(`counted ${count}`),
        child === "offline"
          ? Offline(h, { props: {}, fallback: failureFallback(h, Message.Reload(), true) })
          : child === "offline-part"
            ? OfflinePart(h, { props: {}, fallback: failureFallback(h, Message.Reload(), false) })
            : child === "view"
              ? BrokenView(h, { fallback: failureFallback(h, Message.Reload(), true) })
              : BrokenCommand(h, { fallback: failureFallback(h, Message.Reload(), true) }),
      ),
  });

describe("a failed page or part", () => {
  test("a page whose code did not load says so, with Reload, inside the page", () =>
    Effect.gen(function* () {
        const p = yield* HtmlPlay.make(Root("offline"), {});
        yield* p.expect(Locator.text("This page did not load")).toExist();
        yield* p.expect(Locator.text(LOAD_WORDS)).toExist();
        yield* p.expect(Locator.text("Reload")).toExist();
        yield* p.click("counted 0");
        yield* p.expect(Locator.text("counted 1")).toExist();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise));

  test("a part whose code did not load fails alone, in its own box", () =>
    Effect.gen(function* () {
        const p = yield* HtmlPlay.make(Root("offline-part"), {});
        yield* p.expect(Locator.text("This part did not load")).toExist();
        yield* p.click("counted 0");
        yield* p.expect(Locator.text("counted 1")).toExist();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise));

  test("a page that dies in its view says it stopped working; its error is folded away for a bug report", () =>
    Effect.gen(function* () {
        const p = yield* HtmlPlay.make(Root("view"), {});
        yield* p.expect(Locator.text("This page stopped working")).toExist();
        yield* p.expect(Locator.text(DEFECT_WORDS)).toExist();
        yield* p.expect(Locator.text("the view read a step that is not there")).toExist();
        yield* p.expect(Locator.text("Details for a bug report")).toExist();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise));

  test("a page that dies in a Command says it stopped working; the rest goes on", () =>
    Effect.gen(function* () {
        const p = yield* HtmlPlay.make(Root("command"), {});
        yield* p.click("Check");
        yield* p.expect(Locator.text("This page stopped working")).toExist();
        yield* p.click("counted 0");
        yield* p.expect(Locator.text("counted 1")).toExist();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise));
});

describe("describeFailure", () => {
  test("a load or network failure is plain words; the browser's text stays in the detail", () => {
    for (const message of ["Failed to fetch dynamically imported module: http://x/a.js", "Importing a module script failed.", "error loading dynamically imported module", "Failed to fetch", "NetworkError when attempting to fetch resource."]) {
      const described = describeFailure(new TypeError(message));
      expect(described).toEqual({ kind: "load", words: LOAD_WORDS, detail: message });
      expect(described.words).not.toMatch(/https?:|\.js\b/);
    }
    expect(describeFailure(new Error("x is undefined"))).toEqual({ kind: "defect", words: DEFECT_WORDS, detail: "x is undefined" });
  });
});
