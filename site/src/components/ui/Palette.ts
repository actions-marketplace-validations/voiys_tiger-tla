/**
 * Palette: a search over a list in a dialog, for the ⌘K search and the playground's example picker.
 * The kit's headless `Dialog` around its `Combobox` with `inline: true`: the list is always shown,
 * the arrow keys move through it while focus stays in the field, Enter picks.
 *
 *   Palette(h, {
 *     key: "search", open: model.search.open, label: "Search docs, chapters and examples",
 *     query: model.search.query, items, groups: CATEGORY_LABEL,
 *     renderItem: (item, query) => [SearchResult(h, item, query)],
 *     count: "12 results", empty: { text: `Nothing matches "${query}".` },
 *     onQuery: (query) => Message.TypedSearch({ query }),
 *     onPick: (value) => Message.PickedSearchResult({ value }),
 *     onPickInNewTab: (value) => Message.PickedSearchResultInNewTab({ value }),
 *     onOpenChange: (open) => Message.ChangedSearchOpen({ open }),
 *     layout: { kind: "search", filters: { label: "Filter by category", value, options, onFilter } },
 *   })
 *
 * - The caller owns `open`, `query` and `items`: it filters and ranks (the kit's filter is off), and
 *   passes the items to draw, in order. An item is `{ value, label, group? }` plus whatever
 *   `renderItem` reads; `label` is what the kit's typeahead and a screen reader use. Reset `query`
 *   when it opens: a pick writes the item's label into the field.
 * - Keys: typing filters and highlights the first item (Enter picks it), ArrowDown and ArrowUp move
 *   (wrapping), Enter picks, ⌘/Ctrl+Enter picks into a new tab (`onPickInNewTab`), Escape closes.
 *   A click picks, a middle click picks into a new tab. The kit's pick carries no modifier keys, so a
 *   ⌘/Ctrl+click is the caller's to tell: `onPressItem` reports every press on an item with whether
 *   ⌘ or Ctrl was held (the mousedown, before the kit picks on the click); store it, and treat the
 *   pick of that item that follows as a pick into a new tab.
 * - Items with a `group` are drawn under their group's heading (`groups[group]`), in the order the
 *   items come; items without one, as a flat list.
 * - The count is a polite live region. With no item to draw, the empty state says `empty.text` and
 *   offers "Clear search" (when there is a query, back to the field) beside `empty.actions`.
 * - `layout`:
 *   - `"search"` (⌘K): the field is the head row (a search glyph, the field with `label` as its
 *     placeholder, Close drawn as "Esc"), then the optional filter pills, the count, the list and
 *     a row of key hints. The dialog is named by `label` (a visually hidden heading).
 *   - `"titled"` (the picker): a head row with the title and Close, then the field under its visible
 *     label and the count, then the list.
 * - Modal: `Dialog`'s focus, inert page and scroll lock. Focus starts in the field; on close it goes
 *   back to what had it before.
 */
import type { Html } from "effect/ui/html";
import { Combobox, Dialog as KitDialog, ToggleGroup } from "effect/ui/kit";

import { cx } from "../../ui/cx.ts";
import { dialogEvents } from "./Dialog.ts";
import { kitFor, type Child } from "./kit.ts";

export interface PaletteItem {
  readonly value: string;
  /** What the kit's typeahead and a screen reader read for the item. */
  readonly label: string;
  /** The group it is drawn under (a key of `groups`). */
  readonly group?: string;
}

export interface PaletteFilters<M> {
  /** The pill row's name ("Filter by category"). */
  readonly label: string;
  readonly value: string;
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string; readonly count: string }>;
  readonly onFilter: (value: string) => M;
}

export type PaletteLayout<M> =
  | {
      readonly kind: "search";
      /** Close's hidden name, before the visible "Esc". Default "Close search". */
      readonly closeLabel?: string;
      /** The list's name. Default "Results". */
      readonly listLabel?: string;
      readonly filters?: PaletteFilters<M>;
    }
  | {
      readonly kind: "titled";
      readonly title: string;
      readonly titleId?: string;
      /** The field's visible label ("Search examples"). */
      readonly inputLabel: string;
      readonly inputId?: string;
      /** The Close button's label. Default "Close". */
      readonly close?: string;
    };

export interface PaletteOptions<I extends PaletteItem, M> {
  /** The instance key: two palettes under one parent each need their own. */
  readonly key: string;
  readonly open: boolean;
  /** The dialog's name (the search layout's placeholder too). */
  readonly label: string;
  readonly query: string;
  /** The items to draw, filtered and ranked by the caller. */
  readonly items: ReadonlyArray<I>;
  /** Group headings by an item's `group`. */
  readonly groups?: Readonly<Record<string, string>>;
  /** The item's content inside its option row. */
  readonly renderItem: (item: I, query: string) => ReadonlyArray<Child<M>>;
  /** The status line: a count, a loading or a failure note. */
  readonly count: string;
  /** With nothing to draw: the sentence, and more ways out beside "Clear search". */
  readonly empty: { readonly text: string; readonly actions?: ReadonlyArray<Child<M>> };
  /** The value of the item shown as current (`aria-current`), such as the open example. */
  readonly current?: string | null;
  readonly onQuery: (query: string) => M;
  readonly onPick: (value: string) => M;
  /** ⌘/Ctrl+Enter or a middle click: the item in a new tab. Left out, they do nothing more. */
  readonly onPickInNewTab?: (value: string) => M;
  /** A main-button press on an item: its value and whether ⌘ or Ctrl was held (for ⌘/Ctrl+click, see above). */
  readonly onPressItem?: (value: string, newTab: boolean) => M;
  readonly onOpenChange: (open: boolean) => M;
  readonly layout: PaletteLayout<M>;
  /** More classes on the frame. */
  readonly class?: string;
}

/** A key the field's keydown sends: ⌘/Ctrl+Enter on a highlighted item. */
const newTabKey = (payload: { readonly key: string; readonly ctrl: boolean; readonly meta: boolean; readonly alt: boolean; readonly shift: boolean; readonly composing: boolean }): boolean =>
  payload.key === "Enter" && (payload.ctrl || payload.meta) && !payload.alt && !payload.shift && !payload.composing;

export const Palette = <I extends PaletteItem, M>(h: Html.H<M>, opts: PaletteOptions<I, M>) => {
  const k = kitFor(h);
  const byValue = new Map(opts.items.map((item) => [item.value, item] as const));
  if (byValue.size !== opts.items.length) throw new Error(`[ui] Palette "${opts.key}": two items share a value`);
  const items = opts.items.map((item) => (item.group === undefined ? { value: item.value, label: item.label } : { value: item.value, label: item.label, group: item.group }));
  const layout = opts.layout;
  const titleId = layout.kind === "titled" ? (layout.titleId ?? `${opts.key}-title`) : `${opts.key}-title`;
  const inputId = layout.kind === "titled" ? (layout.inputId ?? `${opts.key}-input`) : `${opts.key}-input`;

  return KitDialog(h, {
    key: opts.key,
    props: { open: opts.open, modal: true },
    onEmit: dialogEvents((open) => opts.onOpenChange(open)),
    view: (dialog) =>
      h.div.attrs({ class: "ui-overlay" }).children(
        dialog.portal(h.div)?.children(
          dialog.backdrop(h.div.attrs({ class: "ui-dialog-backdrop" })),
          dialog.viewport(h.div.attrs({ class: "ui-dialog-viewport" })).children(
            dialog.popup(h.div.attrs({ class: cx(layout.kind === "titled" ? "ui-dialog ui-palette ui-palette--titled" : "ui-palette ui-palette--search", opts.class) })).children(
              // The title is drawn in the dialog's own view (not the combobox's), so the frame is named by it.
              layout.kind === "titled"
                ? h.div.attrs({ class: "ui-dialog-head" }).children(
                    dialog.title(h.h2.attrs({ class: "ui-h3", id: titleId })).children(layout.title),
                    dialog.close(h.button.attrs({ class: "ui-btn ui-btn--line" })).children(layout.close ?? "Close"),
                  )
                : dialog.title(h.h2.attrs({ class: "sr-only", id: titleId })).children(opts.label),
              Combobox(h, {
                key: `${opts.key}-combobox`,
                props: { open: false, inline: true, filter: "none", autoHighlight: true, value: null, inputValue: opts.query, items },
                onEmit: {
                  RequestedOpen: () => undefined,
                  RequestedClose: () => undefined,
                  Picked: ({ value }) => (typeof value === "string" && byValue.has(value) ? opts.onPick(value) : undefined),
                  RequestedInputValue: ({ inputValue }) => opts.onQuery(inputValue),
                  Highlighted: () => undefined,
                  Settled: () => undefined,
                },
                view: (combobox) => {
                  const pickInNewTab = opts.onPickInNewTab;
                  const highlighted = combobox.highlighted;
                  const field = dialog
                    .initialFocus(
                      combobox.input(
                        h.input.attrs({
                          id: inputId,
                          type: "search",
                          class: layout.kind === "titled" ? "ui-input" : "ui-palette-input",
                          enterkeyhint: "go",
                          ...(layout.kind === "search" ? { placeholder: opts.label, "aria-labelledby": titleId } : {}),
                        }),
                      ),
                    )
                    .on(
                      "keydown",
                      (key) => (pickInNewTab !== undefined && highlighted !== null && newTabKey(key) ? pickInNewTab(highlighted) : undefined),
                      { preventDefault: true },
                    );
                  const option = (item: { readonly value: string }) => {
                    const source = byValue.get(item.value);
                    if (source === undefined) throw new Error(`[ui] Palette "${opts.key}": the kit drew an item it was not given (${item.value})`);
                    return combobox
                      .item({ element: h.div.attrs({ class: "ui-palette-option", "aria-current": opts.current === item.value ? "true" : undefined }), value: item.value })
                      // The palette picks rather than holds a value, so the kit marks every option unselected; the one
                      // aria-activedescendant names is the selected one for a screen reader (APG listbox, selection follows focus).
                      .attrs({ "aria-selected": highlighted === item.value ? "true" : "false" })
                      .on("mouseup", ({ button }) => (pickInNewTab !== undefined && button === 1 ? pickInNewTab(item.value) : undefined))
                      .on("mousedown", ({ button, ctrl, meta }) => (opts.onPressItem !== undefined && button === 0 ? opts.onPressItem(item.value, ctrl || meta) : undefined))
                      .children(...opts.renderItem(source, opts.query));
                  };
                  const grouped = combobox.items.some((item) => item.group !== undefined);
                  const list = combobox.list(h.div.attrs({ class: "ui-palette-list", ...(layout.kind === "search" ? { "aria-label": layout.listLabel ?? "Results" } : {}) })).children(
                    ...(grouped
                      ? combobox.groups.map((group) =>
                          group.key === undefined
                            ? h.div.attrs({ class: "ui-palette-group" }).children(...group.items.map(option))
                            : combobox.group({ element: h.div.attrs({ class: "ui-palette-group" }), group: group.key }).children(
                                combobox.groupLabel({ element: h.div.attrs({ class: "ui-label ui-palette-group-label" }), group: group.key }).children(opts.groups?.[group.key] ?? group.key),
                                h.div.attrs({ class: "ui-palette-group-items" }).children(...group.items.map(option)),
                              ),
                        )
                      : combobox.items.map(option)),
                  );
                  const empty = combobox.empty(h.div.attrs({ class: "ui-palette-empty" })).children(
                    h.p.children(opts.empty.text),
                    h.div.attrs({ class: "ui-actions" }).children(
                      opts.query === "" ? null : combobox.clear({ element: h.button.attrs({ class: "ui-btn ui-btn--line" }), keepMounted: true })?.attrs({ tabindex: undefined }).children("Clear search"),
                      ...(opts.empty.actions ?? []),
                    ),
                  );
                  const status = combobox.status(h.div.attrs({ class: cx("ui-small", "ui-palette-status") })).children(opts.count);
                  if (layout.kind === "titled") {
                    return h.div.attrs({ class: "ui-palette-body" }).children(
                      h.div.attrs({ class: "ui-dialog-body ui-palette-search" }).children(
                        h.div.attrs({ class: "ui-field" }).children(combobox.label(h.div.attrs({ class: "ui-field-label" })).children(layout.inputLabel), field),
                        status,
                      ),
                      empty,
                      list,
                    );
                  }
                  return h.div.attrs({ class: "ui-palette-body" }).children(
                    h.div.attrs({ class: "ui-palette-head" }).children(
                      k.icon("search", "ui-palette-glyph"),
                      field,
                      dialog.close(h.button.attrs({ class: "ui-palette-close" })).children(h.span.attrs({ class: "sr-only" }).children(`${layout.closeLabel ?? "Close search"} `), h.kbd.attrs({ class: "ui-kbd" }).children("Esc")),
                    ),
                    layout.filters === undefined ? null : filterRow(h, `${opts.key}-filters`, layout.filters),
                    status,
                    list,
                    empty,
                    keyHints(h, pickInNewTab !== undefined),
                  );
                },
              }),
            ),
          ),
        ),
      ),
  });
};

/** The pill row: one choice, arrows move between the pills; a press keeps focus in the field. */
const filterRow = <M>(h: Html.H<M>, key: string, filters: PaletteFilters<M>) =>
  ToggleGroup(h, {
    key,
    props: { value: [filters.value], items: filters.options.map((option) => ({ value: option.value })), loopFocus: true },
    onEmit: {
      Toggled: ({ value }) => {
        const next = value.find((candidate) => candidate !== filters.value);
        return next === undefined ? undefined : filters.onFilter(next);
      },
    },
    view: (toggleGroup) =>
      toggleGroup.root(h.div.attrs({ class: "ui-palette-filters", role: "group", "aria-label": filters.label })).children(
        ...filters.options.map((option) =>
          toggleGroup
            .item({ element: h.button.attrs({ class: "ui-palette-filter", type: "button", "data-filter": option.value }), value: option.value })
            .on("mousedown", () => undefined, { preventDefault: "always" })
            .children(option.label, " ", h.span.attrs({ class: "ui-palette-filter-count" }).children(option.count)),
        ),
      ),
  });

/** The key hints under the list (decoration: the keys are named where they act). ⌘ or Ctrl by `:root[data-keys]`. */
const keyHints = <M>(h: Html.H<M>, newTab: boolean) => {
  const kbd = (text: string) => h.kbd.attrs({ class: "ui-kbd" }).children(text);
  const mod = h.kbd.attrs({ class: "ui-kbd" }).children(h.span.attrs({ class: "site-key site-key--apple" }).children("⌘"), h.span.attrs({ class: "site-key site-key--other" }).children("Ctrl"));
  return h.div.attrs({ class: "ui-small ui-palette-foot", "aria-hidden": "true" }).children(
    h.span.children(kbd("↑"), " ", kbd("↓"), " move"),
    h.span.children(kbd("Enter"), " open"),
    newTab ? h.span.children(mod, " ", kbd("Enter"), " new tab") : null,
    h.span.children(kbd("Esc"), " close"),
  );
};
