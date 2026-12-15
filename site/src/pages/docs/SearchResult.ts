/**
 * The docs half of the shell's ⌘K `Palette` (PALETTE-DIALOG-DRAWER.md): the ranking and one result row.
 *
 *   const hits = searchItems(items, model.query, model.category)       // ranked, best first
 *   Palette(h, { ..., items: hits, renderItem: (hit) => SearchResultRow(h, hit, model.query) })
 *
 * - `searchItems(items, query, category)` (searchIndex.ts): every token must match a field; an empty
 *   query keeps every item in source order; `category` is "docs" | "learn" | "presets" | "all". The items
 *   are `buildDocItems(DOCS_CATALOG)`, `buildLearnItems(chapters)` and `buildPresetItems(catalog)`.
 * - `SearchResultRow(h, hit, query)`: the title with every match marked, the subtitle with a description's
 *   code in mono and the marks cut at the code's edges, and the hit's tag. The palette draws the option
 *   around it (role, id, keys, the selection).
 */
import type { Html } from "effect/ui/html";

import { kitFor, type Child, type Node } from "../../components/ui/kit.ts";
import { highlightRanges, type SearchItem, type SearchResult } from "./searchIndex.ts";

export { buildDocItems, buildLearnItems, buildPresetItems, parsePresetModule, searchItems, type SearchItem, type SearchResult } from "./searchIndex.ts";

/** Text with every match of the query in a `<mark>`. */
const marked = <M>(h: Html.H<M>, text: string, query: string, from = 0, to = text.length): ReadonlyArray<Child<M>> => {
  const out: Array<Child<M>> = [];
  let at = from;
  for (const [start, end] of highlightRanges(text, query)) {
    const a = Math.max(start, from);
    const b = Math.min(end, to);
    if (a >= b) continue;
    if (a > at) out.push(text.slice(at, a));
    out.push(h.mark.children(text.slice(a, b)));
    at = b;
  }
  if (at < to) out.push(text.slice(at, to));
  return out;
};

/** The subtitle: plain, or a description's runs with its code in mono (`code.ui-inline-code`, as in the docs catalogue). */
const subtitle = <M>(h: Html.H<M>, item: SearchItem, query: string): ReadonlyArray<Child<M>> => {
  if (item.subtitleRuns === undefined) return marked(h, item.subtitle, query);
  const out: Array<Child<M>> = [];
  let offset = 0;
  for (const run of item.subtitleRuns) {
    const from = offset;
    offset += run.text.length;
    const parts = marked(h, item.subtitle, query, from, offset);
    if (run.code) out.push(h.code.attrs({ class: "ui-inline-code" }).children(...parts));
    else out.push(...parts);
  }
  if (offset !== item.subtitle.length) throw new Error(`[docs/search] subtitle runs of "${item.key}" do not add up to its subtitle`);
  return out;
};

/** One ranked hit as the palette's row. */
export const SearchResultRow = <M>(h: Html.H<M>, hit: SearchResult, query: string): Node<M> => {
  const k = kitFor(h);
  const { item } = hit;
  return k.el("div", { class: "sm-link docs-search-link" }, [
    k.el("span", { class: "docs-search-text" }, [
      k.el("span", { class: "sm-title docs-search-title" }, marked(h, item.title, query)),
      k.el("span", { class: "sm-sub ui-small docs-search-sub" }, subtitle(h, item, query)),
    ]),
    k.el("span", { class: "sm-cat ui-label docs-search-kind" }, [item.tag]),
  ]);
};
