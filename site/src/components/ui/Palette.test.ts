/**
 * Palette: Stories of a caller's Model, Scenes of the view (the kit's events stand in with
 * `childEmit`), and Plays on TestHost for the keyboard walk through the kit's real Combobox.
 */
import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing";
import { Combobox, ComboboxEvents, Dialog as KitDialog, DialogEvents } from "effect/ui/kit";
import { Locator, Story, TestHost } from "effect/ui/testing";

import { Palette, type PaletteItem } from "./Palette.ts";

interface Result extends PaletteItem {
  readonly category: "docs" | "learn";
  readonly note: string;
}

const RESULTS: ReadonlyArray<Result> = [
  { value: "/docs/tutorials/first-spec", label: "Your first spec", category: "docs", note: "Write and check a spec" },
  { value: "/docs/reference/cli", label: "CLI reference", category: "docs", note: "Every flag of ttla" },
  { value: "/learn/05-deadlock", label: "Getting stuck", category: "learn", note: "Chapter 5" },
];
const GROUPS = { docs: "Docs", learn: "Learn" } as const;

const HostMessage = UiSchema.TaggedEnum({
  PressedSearch: {},
  TypedQuery: { query: Schema.String },
  ChoseFilter: { filter: Schema.String },
  Picked: { value: Schema.String },
  PickedInNewTab: { value: Schema.String },
  ChangedOpen: { open: Schema.Boolean },
});

const HostModel = Schema.Struct({ open: Schema.Boolean, query: Schema.String, filter: Schema.String, picked: Schema.String, newTab: Schema.String });

/** The ⌘K shape: the caller filters and ranks; groups only for an empty query over every category. */
const SearchHost = Html.component({ name: "SearchHost", props: Schema.Struct({ open: Schema.Boolean }), model: HostModel, message: HostMessage }).make({
  init: ($) => ({ open: $.props.open, query: "", filter: "all", picked: "", newTab: "" }),
  update: {
    PressedSearch: ($) => $.evolve({ open: true, query: "" }),
    TypedQuery: ($, { query }) => $.evolve({ query }),
    ChoseFilter: ($, { filter }) => $.evolve({ filter }),
    Picked: ($, { value }) => $.evolve({ picked: value, open: false }),
    PickedInNewTab: ($, { value }) => $.evolve({ newTab: value }),
    ChangedOpen: ($, { open }) => $.evolve({ open }),
  },
  view: (h, model) => {
    const query = model.query.trim().toLowerCase();
    const matched = RESULTS.filter((item) => (model.filter === "all" || item.category === model.filter) && (query === "" || item.label.toLowerCase().includes(query)));
    const grouped = query === "" && model.filter === "all";
    const items = matched.map((item) => (grouped ? { ...item, group: item.category } : item));
    return h.div.children(
      h.button.attrs({ type: "button" }).on("click", HostMessage.PressedSearch()).children("Search"),
      h.p.attrs({ class: "outcome" }).children(`picked: ${model.picked || "-"}; new tab: ${model.newTab || "-"}`),
      Palette(h, {
        key: "search",
        open: model.open,
        label: "Search docs, chapters and examples",
        query: model.query,
        items,
        groups: GROUPS,
        renderItem: (item) => [h.span.attrs({ class: "result-title" }).children(item.label), h.span.attrs({ class: "result-note" }).children(item.note)],
        count: `${matched.length} result${matched.length === 1 ? "" : "s"}`,
        empty: { text: `Nothing matches "${model.query.trim()}".` },
        onQuery: (next) => HostMessage.TypedQuery({ query: next }),
        onPick: (value) => HostMessage.Picked({ value }),
        onPickInNewTab: (value) => HostMessage.PickedInNewTab({ value }),
        onOpenChange: (open) => HostMessage.ChangedOpen({ open }),
        layout: {
          kind: "search",
          filters: {
            label: "Filter by category",
            value: model.filter,
            options: [
              { value: "all", label: "All", count: "3" },
              { value: "docs", label: "Docs", count: "2" },
              { value: "learn", label: "Learn", count: "1" },
            ],
            onFilter: (filter) => HostMessage.ChoseFilter({ filter }),
          },
        },
      }),
    );
  },
});

/** The example picker's shape: a title and Close, a labelled field, the open example current. */
const PickerHost = Html.component({ name: "PickerHost", props: Schema.Struct({ open: Schema.Boolean }), model: HostModel, message: HostMessage }).make({
  init: ($) => ({ open: $.props.open, query: "", filter: "all", picked: "/learn/05-deadlock", newTab: "" }),
  update: {
    PressedSearch: ($) => $.evolve({ open: true, query: "" }),
    TypedQuery: ($, { query }) => $.evolve({ query }),
    ChoseFilter: ($) => $.model,
    Picked: ($, { value }) => $.evolve({ picked: value, open: false }),
    PickedInNewTab: ($) => $.model,
    ChangedOpen: ($, { open }) => $.evolve({ open }),
  },
  view: (h, model) => {
    const query = model.query.trim().toLowerCase();
    const items = RESULTS.filter((item) => query === "" || item.label.toLowerCase().includes(query)).map((item) => ({ ...item, group: item.category }));
    return h.div.children(
      h.p.attrs({ class: "outcome" }).children(`picked: ${model.picked}`),
      Palette(h, {
        key: "picker",
        open: model.open,
        label: "Pick an example",
        query: model.query,
        items,
        groups: GROUPS,
        current: model.picked,
        renderItem: (item) => [h.span.attrs({ class: "pg-pick-name" }).children(item.label), h.span.attrs({ class: "pg-pick-note" }).children(item.note)],
        count: `${items.length} ${items.length === 1 ? "example" : "examples"}`,
        empty: { text: "No example matches that search." },
        onQuery: (next) => HostMessage.TypedQuery({ query: next }),
        onPick: (value) => HostMessage.Picked({ value }),
        onOpenChange: (open) => HostMessage.ChangedOpen({ open }),
        layout: { kind: "titled", title: "Pick an example", titleId: "pg-picker-h", inputLabel: "Search examples", inputId: "pg-picker-search" },
        class: "pg-picker",
      }),
    );
  },
});

const run = <A>(effect: Effect.Effect<A, never, import("effect").Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));
const searchDialog = HtmlLocator.role("dialog", { name: "Search docs, chapters and examples" });
const searchField = HtmlLocator.role("combobox");
const option = (name: string) => HtmlLocator.role("option", { name: new RegExp(`^${name}`) });

describe("Palette", () => {
  test("Story: the caller holds open, the query and the filter; a pick closes it", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(SearchHost, { open: false });
        story.send(HostMessage.PressedSearch()).send(HostMessage.TypedQuery({ query: "cli" })).send(HostMessage.ChoseFilter({ filter: "docs" }));
        expect(story.model).toMatchObject({ open: true, query: "cli", filter: "docs" });
        story.send(HostMessage.Picked({ value: "/docs/reference/cli" }));
        expect(story.model).toMatchObject({ open: false, picked: "/docs/reference/cli" });
      }),
    ));

  test("Scene (search): named by its label, the field with its placeholder, groups, the count and the key hints", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(SearchHost, { open: true });
        scene
          .expect(searchDialog)
          .toHaveAttributes({ "aria-modal": "true", class: "ui-palette ui-palette--search" })
          .expect(searchField)
          .toHaveAttributes({ placeholder: "Search docs, chapters and examples", type: "search", "aria-expanded": "true", autofocus: "" })
          .expect(HtmlLocator.role("listbox", { name: "Results" }))
          .toExist()
          .expect(HtmlLocator.role("group", { name: "Docs" }))
          .toExist()
          .expect(HtmlLocator.role("group", { name: "Learn" }))
          .toExist()
          .expect(option("Your first spec"))
          .toHaveAttribute("class", "ui-palette-option")
          .expect(Locator.className("ui-palette-status"))
          .toHaveText("3 results")
          .expect(HtmlLocator.role("button", { name: "Close search Esc" }))
          .toExist()
          .expect(HtmlLocator.role("group", { name: "Filter by category" }))
          .toExist()
          .expect(HtmlLocator.role("button", { name: "All 3" }))
          .toHaveAttribute("aria-pressed", "true")
          .expect(Locator.inside(Locator.className("ui-palette-foot"), Locator.text("new tab", { exact: false })))
          .toExist();
      }),
    ));

  test("Scene: typing reaches the caller; with no match the empty state offers Clear search", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(SearchHost, { open: true });
        scene
          .childEmit(Combobox, "search-combobox", ComboboxEvents.RequestedInputValue({ inputValue: "zzz", reason: "input-change" }))
          .expect(Locator.className("ui-palette-status"))
          .toHaveText("0 results")
          .expect(Locator.text('Nothing matches "zzz".'))
          .toExist()
          .expect(HtmlLocator.role("button", { name: "Clear search" }))
          .toExist()
          .expect(HtmlLocator.role("listbox", { name: "Results" }))
          .toHaveAttribute("data-empty", "")
          .childEmit(Combobox, "search-combobox", ComboboxEvents.RequestedInputValue({ inputValue: "", reason: "clear-press" }))
          .expect(HtmlLocator.role("button", { name: "Clear search" }))
          .toBeAbsent()
          .expect(Locator.className("ui-palette-status"))
          .toHaveText("3 results");
      }),
    ));

  test("Scene: Escape and a press outside ask to close; a pick reaches the caller", () =>
    run(
      Effect.gen(function* () {
        for (const reason of ["escape-key", "outside-press", "close-press"] as const) {
          const scene = yield* HtmlScene.make(SearchHost, { open: true });
          scene.childEmit(KitDialog, "search", DialogEvents.RequestedClose({ reason })).expect(searchDialog).toBeAbsent();
        }
        const scene = yield* HtmlScene.make(SearchHost, { open: true });
        scene
          .childEmit(Combobox, "search-combobox", ComboboxEvents.Picked({ value: "/docs/reference/cli", reason: "item-press" }))
          .expect(Locator.text("picked: /docs/reference/cli; new tab: -"))
          .toExist()
          .expect(searchDialog)
          .toBeAbsent();
      }),
    ));

  test("Play (search): type, arrows, Enter; ⌘/Ctrl+Enter opens a new tab and keeps the palette", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SearchHost, { open: true });
      yield* play.type(searchField, "e");
      // Typing highlights the first match.
      yield* play.expect(option("Your first spec")).toHaveAttribute("data-highlighted", "");
      yield* play.keydown(searchField, "ArrowDown");
      yield* play.expect(option("CLI reference")).toHaveAttribute("data-highlighted", "");
      yield* play.expect(searchField).toHaveAttribute("aria-activedescendant", /./);
      // The option aria-activedescendant names is the selected one (a11y P2): one true, the rest false.
      yield* play.expect(option("CLI reference")).toHaveAttribute("aria-selected", "true");
      yield* play.expect(option("Your first spec")).toHaveAttribute("aria-selected", "false");
      yield* play.keydown(searchField, "Enter", { meta: true });
      yield* play.expect(Locator.text("picked: -; new tab: /docs/reference/cli")).toExist();
      yield* play.expect(searchDialog).toExist();
      yield* play.keydown(searchField, "Enter", { ctrl: true });
      yield* play.expect(searchDialog).toExist();
      yield* play.keydown(searchField, "ArrowUp");
      yield* play.expect(option("Your first spec")).toHaveAttribute("data-highlighted", "");
      yield* play.keydown(searchField, "Enter");
      yield* play.expect(Locator.text("picked: /docs/tutorials/first-spec; new tab: /docs/reference/cli")).toExist();
      yield* play.expect(searchDialog).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise));

  test("Play (search): a filter pill filters and the click picks", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SearchHost, { open: true });
      yield* play.click(HtmlLocator.role("button", { name: "Learn 1" }));
      yield* play.expect(HtmlLocator.role("button", { name: "Learn 1" })).toHaveAttribute("aria-pressed", "true");
      yield* play.expect(option("Your first spec")).toBeAbsent();
      yield* play.click(option("Getting stuck"));
      yield* play.expect(Locator.text("picked: /learn/05-deadlock; new tab: -")).toExist();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise));

  test("Scene (titled): title and Close, the field under its label, the current example marked", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(PickerHost, { open: true });
        scene
          .expect(HtmlLocator.role("dialog", { name: "Pick an example" }))
          .toHaveAttributes({ class: "ui-dialog ui-palette ui-palette--titled pg-picker" })
          .expect(HtmlLocator.role("heading", { name: "Pick an example" }))
          .toHaveAttribute("id", "pg-picker-h")
          .expect(HtmlLocator.role("button", { name: "Close" }))
          .toExist()
          .expect(HtmlLocator.role("combobox", { name: "Search examples" }))
          .toHaveAttributes({ id: "pg-picker-search", class: "ui-input" })
          .expect(Locator.className("ui-palette-status"))
          .toHaveText("3 examples")
          .expect(option("Getting stuck"))
          .toHaveAttribute("aria-current", "true")
          .expect(Locator.inside(Locator.className("ui-palette-foot"), Locator.tag("span")))
          .toBeAbsent();
      }),
    ));

  test("Play (titled): type, Enter picks the first match", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(PickerHost, { open: true });
      yield* play.type(HtmlLocator.role("combobox", { name: "Search examples" }), "cli");
      yield* play.expect(Locator.className("ui-palette-status")).toHaveText("1 example");
      yield* play.keydown(HtmlLocator.role("combobox", { name: "Search examples" }), "Enter");
      yield* play.expect(Locator.text("picked: /docs/reference/cli")).toExist();
      yield* play.expect(HtmlLocator.role("dialog", { name: "Pick an example" })).toBeAbsent();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise));
});
