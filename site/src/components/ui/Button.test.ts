import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";

import { markupOf, renderView } from "../../../test/support/render.ts";
import { Button } from "./Button.ts";

const Message = UiSchema.TaggedEnum({ Pressed: {} });

/** Counts presses; `off` turns the button off. */
const Counter = Html.component({
  name: "Counter",
  props: Schema.Struct({ off: Schema.Boolean }),
  model: Schema.Number,
  message: Message,
}).make({
  init: () => 0,
  update: ($) => $.model + 1,
  view: (h, count) => h.div.children(Button(h, { variant: "solid", label: "Check", onPress: Message.Pressed(), disabled: h.props.off }), h.p.children(`pressed ${count}`)),
});

describe("Button", () => {
  test("draws the site's button: solid, line, text, a TLA+ label, an off button", async () => {
    const cases = [
      ['<button class="ui-btn ui-btn--solid" type="button">Check</button>', (h: Html.H<never>) => Button(h, { variant: "solid", label: "Check", onPress: undefined as never })],
      ['<button class="ui-btn ui-btn--line pg-share-btn" aria-describedby="why what" type="button">Share</button>', (h: Html.H<never>) => Button(h, { variant: "line", label: "Share", class: "pg-share-btn", describedBy: ["why", "what"], onPress: undefined as never })],
      ['<button class="ui-btn ui-btn--text" type="button"><span class="ui-btn-label">Learn <span class="ui-tlaplus">TLA<sup>+</sup></span></span></button>', (h: Html.H<never>) => Button(h, { variant: "text", label: "Learn TLA+", onPress: undefined as never })],
      // The kit marks an off button with `data-disabled` too (test/support/golden.ts).
      ['<button class="ui-btn ui-btn--line" type="button" aria-disabled="true" data-disabled>Next</button>', (h: Html.H<never>) => Button(h, { variant: "line", label: "Next", disabled: true, onPress: undefined as never })],
    ] as const;
    for (const [expected, effect] of cases) {
      expect(markupOf(await renderView(effect))).toEqual(markupOf(expected));
    }
  });

  test("bare draws only the caller's class; pressed, busy and the shortcut are ARIA", async () => {
    const html = await renderView((h) =>
      Button(h, { variant: "bare", class: "learn-text-btn", label: "Play", onPress: undefined as never, pressed: true, busy: true, keyshortcuts: "Control+Enter Meta+Enter" }),
    );
    expect(markupOf(html)).toEqual([
      { kind: "el", value: "button aria-busy=true aria-keyshortcuts=Control+Enter Meta+Enter aria-pressed=true class=learn-text-btn type=button" },
      { kind: "text", value: "Play" },
    ]);
  });

  test("a press sends onPress; an off button stays focusable and sends nothing", () =>
    Effect.gen(function* () {
      const on = yield* HtmlScene.make(Counter, { off: false });
      on.click(Locator.text("Check")).expect(Locator.text("pressed 1")).toExist();
      const off = yield* HtmlScene.make(Counter, { off: true });
      off.expect(Locator.text("Check")).toHaveAttribute("aria-disabled", "true").click(Locator.text("Check")).expectIgnored().expect(Locator.text("pressed 0")).toExist();
    }).pipe(Effect.scoped, Effect.runPromise));
});
