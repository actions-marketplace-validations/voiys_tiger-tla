/**
 * The ⌘K search: the site's `Palette` (src/components/ui/Palette.ts) over docs' index and result rows
 * (src/pages/docs/SearchResult.ts: `searchItems` ranks, `SearchResultRow` draws a hit). The App draws
 * it while its Model says the search is open, so every open starts fresh (no query, every category);
 * it asks to close (`Closed`) or to go to a result (`Picked`), and the App takes it away.
 *
 * - The site's pages (Learn, Docs, Playground, Downloads) and the docs are in the bundle; the pages
 *   come first, so a page's own name finds it. The eight Learn chapters (a chunk of their own) and the 54 examples
 *   (the root's `PresetSource`, as the playground reads them) load on first open, as two queries kept out of server renders;
 *   later opens reuse them. While one loads the count line says "Loading…" and its pill "…"; a failure
 *   is said in the count line (the details go to the console) and is not kept: the next open retries.
 * - Keys and presses are the Palette's: type, arrows, Enter goes to the result, ⌘/Ctrl+Enter, a
 *   ⌘/Ctrl+click and a middle click open it in a new tab and keep the search open, Escape closes.
 *   A ⌘/Ctrl+click is told from a plain one by the press before it (`PressedResult`), since the kit's
 *   pick carries no modifier keys.
 * - Strings: design/COPY.md "Shell".
 */
import { Effect, Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Query, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { DOCS_CATALOG } from "../../content/docs/index.ts";
import { orderDocs } from "../../pages/docs/catalog.ts";
import { CATEGORY_LABEL, SEARCH_CATEGORIES, type SearchCategory } from "../../pages/docs/searchIndex.ts";
import { buildPageItems } from "../../pages/docs/searchIndex.ts";
import { SearchResultRow, buildDocItems, buildLearnItems, buildPresetItems, searchItems, type SearchItem, type SearchResult } from "../../pages/docs/SearchResult.ts";
import { PresetLoadError, PresetSource } from "../../data/PresetSource.ts";
import { Palette } from "../ui/Palette.ts";

/** design/COPY.md "Shell": the dialog's name and the field's placeholder, and the no-result line. */
const SEARCH_LABEL = "Search docs, chapters and examples";
const noMatch = (query: string): string => `Nothing matches "${query}".`;
const COUNT = new Intl.NumberFormat("en-US");

/** A search item as Schema data (a query's result is Schema-encoded). */
const Item = Schema.Struct({
  key: Schema.String,
  category: Schema.Literals(["pages", "docs", "learn", "presets"]),
  title: Schema.String,
  subtitle: Schema.String,
  subtitleRuns: Schema.optionalKey(Schema.Array(Schema.Struct({ text: Schema.String, code: Schema.Boolean }))),
  tag: Schema.String,
  href: Schema.String,
  fields: Schema.Struct({ title: Schema.String, name: Schema.String, headings: Schema.String, keywords: Schema.String, subtitle: Schema.String, body: Schema.String }),
});

/** The chapters' chunk did not load (the cause goes to the console; the count line says it in words). */
class LearnChaptersLoadError extends Schema.TaggedError<LearnChaptersLoadError>()("LearnChaptersLoadError", {
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

/** The eight chapters, loaded on first open. */
class LearnSearchItems extends Query.Service<LearnSearchItems>()("tiger/shell/LearnSearchItems", {
  success: Schema.Array(Item),
  error: LearnChaptersLoadError,
  // Loaded once per visit; a failure is not kept (see the module comment).
  staleTime: "Infinity",
  server: false,
}) {
  static readonly layer = this.toLayer(() =>
    Effect.tryPromise({
      try: () => import("../../pages/learn/chapters/index.ts").then((mod) => buildLearnItems(mod.LEARN_CHAPTERS)),
      catch: (cause) => {
        console.error("[search] could not load the Learn chapters:", cause);
        return new LearnChaptersLoadError({ cause });
      },
    }),
  );
}

/**
 * The 54 examples, from the root's `PresetSource` (src/data/PresetSource.ts): the same catalog the
 * playground reads, loaded once per visit by whichever asks first. The source logs a failure.
 */
export class PresetSearchItems extends Query.Service<PresetSearchItems>()("tiger/shell/PresetSearchItems", {
  success: Schema.Array(Item),
  error: PresetLoadError,
  staleTime: "Infinity",
  server: false,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const presets = yield* PresetSource;
      return () =>
        presets.list.pipe(Effect.map(buildPresetItems));
    }),
  );
}

/** A result in a new tab; the search stays open. */
export const OpenInNewTab = Command.make("OpenInNewTab", { args: { href: Schema.String } }, ({ href }) =>
  Effect.sync(() => {
    window.open(href, "_blank", "noopener");
    return SearchMessage.CompletedOpenInNewTab();
  }),
);

const Category = Schema.Literals(["all", "docs", "learn", "presets"]);
type Category = typeof Category.Type;

export const SearchMessage = UiSchema.TaggedEnum({
  TypedSearch: { query: Schema.String },
  ChoseCategory: { category: Category },
  PressedResult: { key: Schema.String, newTab: Schema.Boolean },
  PickedResult: { key: Schema.String },
  PickedResultInNewTab: { key: Schema.String },
  CompletedOpenInNewTab: {},
  RequestedClose: {},
});

export const SearchEvents = UiSchema.TaggedEnum({
  /** Go to a result: the App closes the search and follows the link. */
  Picked: { href: Schema.String },
  Closed: {},
});

const bundled: ReadonlyArray<SearchItem> = [...buildPageItems(), ...buildDocItems(orderDocs(DOCS_CATALOG))];

type Loaded = AsyncResult.AsyncResult<ReadonlyArray<SearchItem>, LearnChaptersLoadError | PresetLoadError>;
const loading = (result: Loaded): boolean => !AsyncResult.isSuccess(result) && !AsyncResult.isFailure(result);

/** Every item loaded so far: the pages and the docs, then the chapters and the examples once they arrive. */
const allItems = (queries: { readonly learn: Loaded; readonly presets: Loaded }): ReadonlyArray<SearchItem> => [
  ...bundled,
  ...(AsyncResult.isSuccess(queries.learn) ? queries.learn.value : []),
  ...(AsyncResult.isSuccess(queries.presets) ? queries.presets.value : []),
];

const hrefOf = (queries: { readonly learn: Loaded; readonly presets: Loaded }, key: string): string => {
  const item = allItems(queries).find((candidate) => candidate.key === key);
  if (item === undefined) throw new Error(`[search] "${key}" is not a result`);
  return item.href;
};

export const SearchNoDeps = Html.component({
  name: "Search",
  model: Schema.Struct({
    query: Schema.String,
    category: Category,
    /** The result pressed with ⌘ or Ctrl held: its pick opens a new tab. */
    pressedForNewTab: Schema.NullOr(Schema.String),
  }),
  message: SearchMessage,
  events: SearchEvents,
  queries: {
    learn: { query: LearnSearchItems, args: () => ({}) },
    presets: { query: PresetSearchItems, args: () => ({}) },
  },
}).make({
  init: () => ({ query: "", category: "all" as Category, pressedForNewTab: null }),
  update: {
    TypedSearch: ($, { query }) => $.evolve({ query, pressedForNewTab: null }),
    ChoseCategory: ($, { category }) => $.evolve({ category }),
    PressedResult: ($, { key, newTab }) => $.evolve({ pressedForNewTab: newTab ? key : null }),
    PickedResult: ($, { key }) =>
      $.model.pressedForNewTab === key
        ? $.evolve({ pressedForNewTab: null }).run(OpenInNewTab.make({ href: hrefOf($.queries, key) }))
        : $.emit(SearchEvents.Picked({ href: hrefOf($.queries, key) })),
    PickedResultInNewTab: ($, { key }) => $.run(OpenInNewTab.make({ href: hrefOf($.queries, key) })),
    CompletedOpenInNewTab: ($) => $.model,
    RequestedClose: ($) => $.emit(SearchEvents.Closed()),
  },
  view: (h, model) => {
    const { learn, presets } = h.queries;
    const matched = searchItems(allItems(h.queries), model.query, "all");
    const hits: ReadonlyArray<SearchResult> = model.category === "all" ? matched : matched.filter((hit) => hit.item.category === model.category);
    const grouped = model.query.trim() === "" && model.category === "all";
    const pending = (category: SearchCategory): boolean => (category === "learn" && loading(learn)) || (category === "presets" && loading(presets));
    const notes = [AsyncResult.isFailure(learn) ? "Learn chapters could not be loaded." : "", AsyncResult.isFailure(presets) ? "Examples could not be loaded." : ""].filter((note) => note !== "");
    const count = [
      `${COUNT.format(hits.length)} result${hits.length === 1 ? "" : "s"}`,
      loading(learn) || loading(presets) ? "Loading…" : "",
      ...notes,
      notes.length > 0 ? "Close and reopen search to try again." : "",
    ]
      .filter((part) => part !== "")
      .join(" ");
    const trimmed = model.query.trim();
    return Palette(h, {
      key: "search",
      open: true,
      label: SEARCH_LABEL,
      query: model.query,
      items: hits.map((hit) => ({ value: hit.item.key, label: hit.item.title, ...(grouped ? { group: hit.item.category } : {}), hit })),
      groups: CATEGORY_LABEL,
      renderItem: (row, query) => [SearchResultRow(h, row.hit, query)],
      count,
      empty: {
        text: trimmed === "" ? `Nothing in ${CATEGORY_LABEL[model.category === "all" ? "docs" : model.category]} yet.` : noMatch(trimmed),
        actions:
          model.category === "all"
            ? []
            : [h.button.attrs({ class: "ui-btn ui-btn--line", type: "button" }).on("click", SearchMessage.ChoseCategory({ category: "all" })).children("Search all")],
      },
      onQuery: (query) => SearchMessage.TypedSearch({ query }),
      onPick: (key) => SearchMessage.PickedResult({ key }),
      onPickInNewTab: (key) => SearchMessage.PickedResultInNewTab({ key }),
      onPressItem: (key, newTab) => SearchMessage.PressedResult({ key, newTab }),
      // Drawn only while open and with no trigger of its own: every request is a close.
      onOpenChange: () => SearchMessage.RequestedClose(),
      layout: {
        kind: "search",
        filters: {
          label: "Filter by category",
          value: model.category,
          options: [
            { value: "all", label: "All", count: COUNT.format(matched.length) },
            ...SEARCH_CATEGORIES.map((category) => ({
              value: category,
              label: CATEGORY_LABEL[category],
              count: pending(category) ? "…" : COUNT.format(matched.filter((hit) => hit.item.category === category).length),
            })),
          ],
          onFilter: (category) => {
            const chosen = category === "all" ? category : SEARCH_CATEGORIES.find((candidate) => candidate === category);
            if (chosen === undefined) throw new Error(`[search] unknown category "${category}"`);
            return SearchMessage.ChoseCategory({ category: chosen });
          },
        },
      },
    });
  },
});

export const Search = SearchNoDeps.pipe(Component.provide(Layer.mergeAll(LearnSearchItems.layer, PresetSearchItems.layer)));
