import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlPlay, HtmlScene } from "effect/ui/html/testing";
import { Tabs as KitTabs, TabsEvents } from "effect/ui/kit";
import { Locator, TestHost } from "effect/ui/testing";

import { markupOf, renderView } from "../../../test/support/render.ts";
import { kitFor } from "./kit.ts";
import { Tabs, tabIdOf } from "./Tabs.ts";
import { TrackOverflow } from "./TrackOverflow.ts";

const Mode = Schema.Literals(["en", "tla"]);
const Message = UiSchema.TaggedEnum({ Switched: { mode: Mode } });

/** The learn spec's tab row over its one panel. */
const Spec = Html.component({ name: "Spec", model: Mode, message: Message }).make({
  init: () => "en" as const,
  update: (_$, message) => message.mode,
  view: (h, mode) =>
    h.div.children(
      Tabs(h, {
        id: "s",
        label: "Show the spec in",
        value: mode,
        panel: { id: "s-panel" },
        listClass: "bspec-tablist",
        bar: { class: "bspec-bar", end: kitFor(h).el("span", { class: "bspec-module" }, ["Counter.tla"]) },
        items: [
          { value: "en", label: "English", class: "bspec-tab", attrs: { "data-mode": "en" } },
          { value: "tla", label: "TLA+", class: "bspec-tab", attrs: { "data-mode": "tla" } },
        ],
        onSelect: (next) => Message.Switched({ mode: next }),
      }),
      h.div.attrs({ id: "s-panel", role: "tabpanel", "aria-labelledby": tabIdOf("s", mode) }).children(`shown: ${mode}`),
    ),
});

describe("Tabs", () => {
  test("over one shared panel with a bar: the learn spec's markup, the site's tab ids", async () => {
    const html = await renderView((h) =>
      Tabs(h, {
        id: "s",
        label: "Show the spec in",
        value: "en",
        panel: { id: "s-panel" },
        listClass: "bspec-tablist",
        bar: { class: "bspec-bar", end: kitFor(h).el("span", { class: "bspec-module" }, ["Counter.tla"]) },
        items: [
          { value: "en", label: "English", class: "bspec-tab", attrs: { "data-mode": "en" } },
          { value: "tla", label: "TLA+", class: "bspec-tab", attrs: { "data-mode": "tla" } },
        ],
        onSelect: () => undefined as never,
      }),
    );
    // The kit's parts write their own data-orientation, data-activation-direction and data-active.
    const expected =
      '<div data-orientation="horizontal" data-activation-direction="none" class="bspec-bar"><div data-orientation="horizontal" data-activation-direction="none" role="tablist" class="ui-tablist bspec-tablist" aria-label="Show the spec in"><button data-orientation="horizontal" data-activation-direction="none" role="tab" aria-selected="true" tabindex="0" data-active type="button" data-mode="en" class="ui-tab bspec-tab" id="s-tab-en" aria-controls="s-panel">English</button><button data-orientation="horizontal" data-activation-direction="none" role="tab" aria-selected="false" tabindex="-1" type="button" data-mode="tla" class="ui-tab bspec-tab" id="s-tab-tla" aria-controls="s-panel"><span class="ui-tlaplus">TLA<sup>+</sup></span></button></div><span class="bspec-module">Counter.tla</span></div>';
    expect(markupOf(html)).toEqual(markupOf(expected));
  });

  test("over one shared panel without a bar: the playground's Spec / Config row is the root", async () => {
    const html = await renderView((h) =>
      Tabs(h, {
        id: "pg",
        label: "Files",
        value: "tla",
        panel: { id: "pg-editor-panel" },
        class: "pg-tabs",
        listAttrs: { "data-requires-js": "" },
        items: [
          { value: "tla", label: "Spec", class: "pg-tab" },
          { value: "cfg", label: "Config", class: "pg-tab" },
        ],
        onSelect: () => undefined as never,
      }),
    );
    const expected =
      '<div data-orientation="horizontal" data-activation-direction="none" role="tablist" data-requires-js class="ui-tablist pg-tabs" aria-label="Files"><button data-orientation="horizontal" data-activation-direction="none" role="tab" aria-selected="true" tabindex="0" data-active type="button" class="ui-tab pg-tab" id="pg-tab-tla" aria-controls="pg-editor-panel">Spec</button><button data-orientation="horizontal" data-activation-direction="none" role="tab" aria-selected="false" tabindex="-1" type="button" class="ui-tab pg-tab" id="pg-tab-cfg" aria-controls="pg-editor-panel">Config</button></div>';
    expect(markupOf(html)).toEqual(markupOf(expected));
  });

  test("with panels: panelClass and panelAttrs on every panel, a bar row inside the root", async () => {
    const html = await renderView((h) =>
      Tabs(h, {
        id: "t",
        label: "L",
        value: "a",
        panelClass: "x-scroll",
        panelAttrs: { "data-scroll": "y" },
        bar: { class: "x-bar", end: kitFor(h).el("span", { class: "x-end" }, ["end"]) },
        items: [
          { value: "a", label: "A", panel: ["one"] },
          { value: "b", label: "B", panel: ["two"] },
        ],
        onSelect: () => undefined as never,
      }),
    );
    const panels = [...html.matchAll(/<div[^>]*role="tabpanel"[^>]*>/g)].map((match) => match[0]);
    expect(panels.length).toBe(2);
    for (const panel of panels) {
      expect(panel).toContain('class="ui-tabpanel x-scroll"');
      expect(panel).toContain('data-scroll="y"');
      expect(panel).toContain('tabindex="0"');
      expect(panel).not.toContain("inert");
    }
    expect(html).toMatch(/^<div[^>]* class="ui-tabs"[^>]* id="t"[^>]*><div class="x-bar"><div[^>]*role="tablist"/);
    expect(html).toContain('<span class="x-end">end</span>');
  });

  test("every tab panel starts with its title; headingLevel makes it a heading", async () => {
    const tabs = (headingLevel?: 2 | 3 | 4) =>
      renderView((h) =>
        Tabs(h, {
          id: "t",
          label: "Files",
          value: "a",
          ...(headingLevel === undefined ? {} : { headingLevel }),
          items: [
            { value: "a", label: "A.tla", panel: ["x"] },
            { value: "b", label: "A.cfg", panel: ["y"] },
          ],
          onSelect: () => undefined as never,
        }),
      );
    const titles = (html: string) => [...html.matchAll(/<(p|h\d) class="ui-tabpanel-title">([^<]*)<\/\1>/g)].map((match) => [match[1], match[2]]);
    expect(titles(await tabs())).toEqual([["p", "A.tla"], ["p", "A.cfg"]]);
    expect(titles(await tabs(4))).toEqual([["h4", "A.tla"], ["h4", "A.cfg"]]);
  });

  test("equalHeight is a class on the tabs; the default markup is unchanged", async () => {
    const tabs = (equalHeight: boolean) =>
      renderView((h) =>
        Tabs(h, {
          id: "e",
          label: "L",
          value: "a",
          equalHeight,
          items: [
            { value: "a", label: "A", panel: ["x"] },
            { value: "b", label: "B", panel: ["y"] },
          ],
          onSelect: () => undefined as never,
        }),
      );
    expect(await tabs(true)).toContain('class="ui-tabs ui-tabs--equal"');
    expect(await tabs(false)).toContain('class="ui-tabs"');
    expect(await tabs(false)).not.toContain("ui-tabs--equal");
  });

  test("mono sets the labels (and their panel titles) in mono, per strip or per item", async () => {
    const strip = await renderView((h) =>
      Tabs(h, {
        id: "sub",
        label: "Subcommand",
        value: "check",
        mono: true,
        items: [
          { value: "check", label: "check", panel: ["a"] },
          { value: "pcal", label: "pcal", panel: ["b"] },
        ],
        onSelect: () => undefined as never,
      }),
    );
    expect([...strip.matchAll(/class="ui-tab ui-tab--mono"/g)].length).toBe(2);
    expect([...strip.matchAll(/class="ui-tabpanel-title ui-tabpanel-title--mono"/g)].length).toBe(2);
    const mixed = await renderView((h) =>
      Tabs(h, {
        id: "f",
        label: "Files",
        value: "a",
        items: [
          { value: "a", label: "Spec.tla", panel: ["a"], mono: true },
          { value: "b", label: "Notes", panel: ["b"] },
        ],
        onSelect: () => undefined as never,
      }),
    );
    expect([...mixed.matchAll(/<button[^>]* class="(ui-tab[^"]*)"/g)].map((match) => match[1])).toEqual(["ui-tab ui-tab--mono", "ui-tab"]);
  });

  test("a tab with no panel and no shared panel is an error, not a missing panel", async () => {
    await expect(
      renderView((h) => Tabs(h, { id: "t", label: "L", value: "a", items: [{ value: "a", label: "A" }], onSelect: () => undefined as never })),
    ).rejects.toThrow(/render failed/);
  });

  test("the kit's Selected from the shared-panel row reaches onSelect, and the panel follows the Model", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(Spec, {});
      scene
        .expectMount(TrackOverflow({ region: false }))
        .expect(Locator.text("shown: en"))
        .toExist()
        // A scene runs no kit child's update: the kit's Selected stands in for the click (its own tests cover the click).
        .childEmit(KitTabs, "s", TabsEvents.Selected({ value: "tla", activationDirection: "none" }))
        .expect(Locator.text("shown: tla"))
        .toExist();
    }).pipe(Effect.scoped, Effect.runPromise));

  test("in a browser host: a click and the arrow keys select, and focus follows the site's tab ids", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Spec, {});
      yield* play.click("TLA+");
      yield* play.expect(Locator.text("shown: tla")).toExist();
      yield* play.press("ArrowLeft");
      yield* play.expect(Locator.text("shown: en")).toExist();
      yield* play.expect(Locator.text("English")).toBeFocused();
      yield* play.expect(Locator.text("English")).toHaveAttribute("id", tabIdOf("s", "en"));
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise));
});
