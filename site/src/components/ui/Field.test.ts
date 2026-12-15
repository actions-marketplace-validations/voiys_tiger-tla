import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";

import { markupOf, renderView } from "../../../test/support/render.ts";
import { Input, InputControl, Select } from "./Field.ts";

const MODES = [
  { value: "check", label: "Check" },
  { value: "simulate", label: "Simulate" },
] as const;

const Message = UiSchema.TaggedEnum({ SetSpec: { spec: Schema.String }, SetMode: { mode: Schema.String } });

const Builder = Html.component({ name: "Builder", model: Schema.Struct({ spec: Schema.String, mode: Schema.String }), message: Message }).make({
  init: () => ({ spec: "", mode: "check" }),
  update: { SetSpec: ($, { spec }) => $.evolve({ spec }), SetMode: ($, { mode }) => $.evolve({ mode }) },
  view: (h, model) =>
    h.div.children(
      Input(h, { id: "spec", label: "Spec", value: model.spec, onInput: (spec) => Message.SetSpec({ spec }) }),
      Select(h, { id: "mode", label: "Run mode", value: model.mode, options: MODES, onChange: (mode) => Message.SetMode({ mode }) }),
      h.p.children(`spec=${model.spec} mode=${model.mode}`),
    ),
});

describe("Input and Select", () => {
  test("draw the site's fields: hint, error, mono, disabled", async () => {
    const inputs = [
      [{ id: "a", label: "Spec", value: "Spec.tla", hint: "The .tla file", mono: true, placeholder: "Spec.tla", autocomplete: "off" }, '<div class="ui-field"><label class="ui-field-label" for="a">Spec</label><input class="ui-input ui-input--mono" id="a" type="text" placeholder="Spec.tla" autocomplete="off" aria-describedby="a-hint" value="Spec.tla"><p class="ui-field-hint" id="a-hint">The .tla file</p></div>'],
      [{ id: "b", label: "Trace", value: "", error: "Name a trace file.", type: "search" as const }, '<div class="ui-field ui-field--invalid"><label class="ui-field-label" for="b">Trace</label><input class="ui-input" id="b" type="search" aria-describedby="b-error" aria-invalid="true" value><p class="ui-field-error" id="b-error">Name a trace file.</p></div>'],
      [{ id: "c", label: "Off", value: "x", disabled: true, required: true }, '<div class="ui-field ui-field--disabled"><label class="ui-field-label" for="c">Off</label><input class="ui-input" id="c" type="text" disabled aria-disabled="true" required value="x"></div>'],
    ] as const;
    for (const [opts, expected] of inputs) {
      const html = await renderView((h) => Input(h, { ...opts, onInput: () => undefined as never }));
      expect(markupOf(html)).toEqual(markupOf(expected));
    }
    const select = { id: "m", label: "Run mode", value: "simulate", options: MODES, hint: "What ttla does" };
    const html = await renderView((h) => Select(h, { ...select, onChange: () => undefined as never }));
    expect(markupOf(html)).toEqual(
      markupOf(
        '<div class="ui-field"><label class="ui-field-label" for="m">Run mode</label><select class="ui-select" id="m" aria-describedby="m-hint"><option value="check">Check</option><option value="simulate" selected>Simulate</option></select><p class="ui-field-hint" id="m-hint">What ttla does</p></div>',
      ),
    );
  });

  test("a bare control names itself and carries its own aria", async () => {
    const html = await renderView((h) => InputControl(h, { value: "4", ariaLabel: "-workers value", describedBy: "workers-error", invalid: true, disabled: true, mono: true, spellcheck: false, onInput: () => undefined as never }));
    expect(markupOf(html)).toEqual([
      { kind: "el", value: "input aria-describedby=workers-error aria-disabled=true aria-invalid=true aria-label=-workers value class=ui-input ui-input--mono disabled= spellcheck=false type=text value=4" },
    ]);
  });

  test("an edit is a Message, and the Model's value is drawn", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(Builder, {});
      scene
        .type(Locator.attr("id", "spec"), "Oversell.tla")
        .change(Locator.attr("id", "mode"), "simulate")
        .expect(Locator.text("spec=Oversell.tla mode=simulate"))
        .toExist();
    }).pipe(Effect.scoped, Effect.runPromise));
});
