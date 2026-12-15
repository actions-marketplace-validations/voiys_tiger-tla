import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";

import { treeKit } from "../../ui/components.ts";
import { el, toHtml } from "../../ui/tree.ts";
import { markupOf, renderView } from "../../../test/support/render.ts";
import { Checkbox } from "./Checkbox.ts";

const Message = UiSchema.TaggedEnum({ Toggled: { on: Schema.Boolean } });

const Option = Html.component({ name: "Option", model: Schema.Boolean, message: Message }).make({
  init: () => true,
  update: (_$, message) => message.on,
  view: (h, on) => h.div.children(...Checkbox(h, { id: "dl", label: "Check for deadlock", checked: on, onToggle: (next) => Message.Toggled({ on: next }) }), h.p.children(on ? "on" : "off")),
});

describe("Checkbox", () => {
  test("draws the tree kit's checkbox: checked, unchecked, off", async () => {
    for (const opts of [
      { id: "a", label: "Check for deadlock", checked: true },
      { id: "b", label: "Use symmetry", checked: false, name: "flags", value: "symmetry" },
      { id: "c", label: "Prove the rules", checked: false, disabled: true },
    ]) {
      // A view function's list goes in an element (a root returns one node); the test drops that div.
      const html = await renderView((h) => h.div.children(...Checkbox(h, { ...opts, onToggle: () => undefined as never })));
      expect(markupOf(html).slice(1)).toEqual([...markupOf(toHtml(treeKit.checkbox(opts)))]);
    }
  });

  test("a hint is drawn after the label and describes the control", async () => {
    const html = await renderView((h) =>
      h.div.children(...Checkbox(h, { id: "dl", label: "Check for deadlock", checked: true, onToggle: () => undefined as never, hint: { id: "dl-hint", text: "Report a state where no step can run.", class: "pg-option-hint" } })),
    );
    const expected = [
      treeKit.checkbox({ id: "dl", label: "Check for deadlock", checked: true, describedBy: "dl-hint" }),
      el("p", { class: "ui-small pg-option-hint", id: "dl-hint" }, ["Report a state where no step can run."]),
    ];
    expect(markupOf(html).slice(1)).toEqual([...markupOf(expected.map(toHtml).join(""))]);
  });

  test("a change sends onToggle with the new state, and the Model drives checked", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(Option, {});
      scene
        .expect(Locator.text("on"))
        .toExist()
        .change(Locator.attr("id", "dl"), { checked: false })
        .expect(Locator.text("off"))
        .toExist();
    }).pipe(Effect.scoped, Effect.runPromise));
});
