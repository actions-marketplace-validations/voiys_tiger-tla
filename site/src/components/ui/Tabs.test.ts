import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlPlay, HtmlScene } from "effect/ui/html/testing";
import { Tabs as KitTabs, TabsEvents } from "effect/ui/kit";
import { Locator, TestHost } from "effect/ui/testing";

import { withTlaPlus } from "../../ui/components.ts";
import { el, toHtml } from "../../ui/tree.ts";
import { markupOf, renderView } from "../../../test/support/render.ts";
import { kitFor } from "./kit.ts";
import { Tabs, tabIdOf } from "./Tabs.ts";
import { TrackOverflow } from "./TrackOverflow.ts";

/** What the kit's parts write for themselves (test/support/golden.ts KIT_ATTRIBUTES). */
const KIT = ["data-orientation", "data-activation-direction", "data-active", "data-hidden", "data-index", "data-disabled"];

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

const specTab = (mode: "en" | "tla", label: string, selected: boolean) =>
  el("button", { class: "ui-tab bspec-tab", type: "button", role: "tab", id: `s-tab-${mode}`, "aria-selected": selected ? "true" : "false", "aria-controls": "s-panel", tabindex: selected ? 0 : -1, "data-mode": mode }, withTlaPlus(label, { plain: true }));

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
    const expected = el("div", { class: "bspec-bar" }, [
      el("div", { class: "ui-tablist bspec-tablist", role: "tablist", "aria-label": "Show the spec in" }, [specTab("en", "English", true), specTab("tla", "TLA+", false)]),
      el("span", { class: "bspec-module" }, ["Counter.tla"]),
    ]);
    expect(markupOf(html, KIT)).toEqual(markupOf(toHtml(expected)));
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
    const tab = (file: "tla" | "cfg", label: string, selected: boolean) =>
      el("button", { class: "ui-tab pg-tab", type: "button", role: "tab", id: `pg-tab-${file}`, "aria-selected": selected ? "true" : "false", "aria-controls": "pg-editor-panel", tabindex: selected ? 0 : -1 }, [label]);
    const expected = el("div", { class: "ui-tablist pg-tabs", role: "tablist", "aria-label": "Files", "data-requires-js": "" }, [tab("tla", "Spec", true), tab("cfg", "Config", false)]);
    expect(markupOf(html, KIT)).toEqual(markupOf(toHtml(expected)));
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
