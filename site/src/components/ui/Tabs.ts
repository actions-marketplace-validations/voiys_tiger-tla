/**
 * Tabs: the kit's headless `Tabs` (`effect/ui/kit`) drawn with the site's tab markup (`.ui-tabs`,
 * `.ui-tablist`, `.ui-tab`, `.ui-tabpanel`, the panel titles). The caller owns the selected value.
 *
 *   // a tab set with its panels (/downloads, home's install cell)
 *   Tabs(h, {
 *     id: "install-method", label: "Install method", value: model.tab, equalHeight: true,
 *     items: [{ value: "shell", label: "Shell", panel: [k.commandRow({ command })] }, ...],
 *     onSelect: (value) => Message.SelectedTab({ value }),
 *   })
 *
 *   // a tab row over ONE panel the caller draws (the learn spec, the playground's Spec / Config)
 *   Tabs(h, {
 *     id: "ch2-spec", label: "Show the spec in", value: model.mode, panel: { id: "ch2-spec-panel" },
 *     listClass: "bspec-tablist", bar: { class: "bspec-bar", end: k.el("span", { class: "bspec-module" }, [name]) },
 *     items: [{ value: "en", label: "English", class: "bspec-tab", attrs: { "data-mode": "en" } }, ...],
 *     onSelect: (mode) => Message.SwitchedMode({ mode }),
 *   })
 *   // ... and the panel: role="tabpanel", aria-labelledby={tabIdOf("ch2-spec", model.mode)}
 *
 * - Arrow keys, Home and End move and select (`activateOnFocus`), wrapping at the ends; Enter and
 *   Space select; the kit owns roving focus and selection.
 * - With panels, the kit owns the ids and the ARIA links between tab and panel (it adds its own id to
 *   `aria-labelledby` whatever the caller writes, so the ids stay its). Every panel is drawn, the
 *   unselected ones `hidden` (equal height keeps their box: tokens.css). The kit also makes them `inert`
 *   and takes them out of the tab order; both are undone here, because without scripting every panel
 *   shows, stacked under its title (`data-tabs="static"`, tokens.css section 9): an inert panel would be
 *   hidden from assistive technology, and each panel is a tab stop as it always was. With scripting a
 *   hidden panel is not rendered, so not focusable. `panelClass` and `panelAttrs` are written after the
 *   kit's part, so they win (not over `class`, which always keeps `ui-tabpanel`).
 * - With `panel: { id }`, no panel is drawn here: every tab gets the site's id, `tabIdOf(id, value)`,
 *   and `aria-controls` that panel. No kit panel then merges an id of its own into anything.
 * - `bar` puts the tab list and your `end` node in one row (the end node outside `role=tablist`). Over
 *   a shared panel the bar is the tab set's root; without panels and without a bar the list is.
 * - The tab row gets `TrackOverflow` (fades, keeps the selected tab in view). Labels set "TLA+" with
 *   the raised plus.
 */
import type { Html } from "effect/ui/html";
import { Tabs as KitTabs } from "effect/ui/kit";

import type { Kid } from "../../ui/kit.ts";
import { cx } from "../../ui/tree.ts";
import { childrenOf, kitFor, type Child } from "./kit.ts";
import { TrackOverflow } from "./TrackOverflow.ts";

export interface TabsItem<V extends string, M = any> {
  readonly value: V;
  readonly label: string;
  /** The panel's content (the kit's nodes). Required unless the tab set has one shared `panel`. */
  readonly panel?: ReadonlyArray<Kid<Child<M>>>;
  /** This tab's label in mono (a command or file name). */
  readonly mono?: boolean;
  /** More classes on this tab. */
  readonly class?: string;
  /** More attributes on this tab (`data-*`); the kit's ARIA wins. */
  readonly attrs?: Readonly<Record<string, string | undefined>>;
}

export interface TabsOptions<V extends string, M> {
  /** The tab set's id: the root's with panels, the base of the tab ids with one shared panel. */
  readonly id: string;
  /** Accessible name of the tab list. */
  readonly label: string;
  readonly items: ReadonlyArray<TabsItem<V, M>>;
  readonly value: V;
  readonly onSelect: (value: V) => M;
  /** Every panel as tall as the tallest, so switching moves nothing below. */
  readonly equalHeight?: boolean;
  /** Panel titles as real headings (`h2`-`h4`); default a heading-styled paragraph. */
  readonly headingLevel?: 2 | 3 | 4;
  /** Every label in mono. */
  readonly mono?: boolean;
  /** More classes on the root (`.ui-tabs`, or the bar). */
  readonly class?: string;
  /** More classes and attributes on the tab list (`data-requires-js`). */
  readonly listClass?: string;
  readonly listAttrs?: Readonly<Record<string, string | undefined>>;
  /** The tab list and `end` in one row: the bar is the root. */
  readonly bar?: { readonly class: string; readonly end: Child<M> };
  readonly panelClass?: string;
  readonly panelAttrs?: Readonly<Record<string, string | undefined>>;
  /** One panel the caller draws, with this id; no panels are drawn here. */
  readonly panel?: { readonly id: string };
}

/** The id of a tab in a tab set with one shared panel: the panel's `aria-labelledby`. */
export const tabIdOf = (tabsId: string, value: string): string => `${tabsId}-tab-${value}`;

export const Tabs = <V extends string, M>(h: Html.H<M>, opts: TabsOptions<V, M>) => {
  if (!opts.items.some((item) => item.value === opts.value)) {
    throw new Error(`[ui] Tabs "${opts.id}": value "${opts.value}" is not one of its items`);
  }
  const shared = opts.panel;
  if (shared === undefined) {
    const missing = opts.items.find((item) => item.panel === undefined);
    if (missing !== undefined) throw new Error(`[ui] Tabs "${opts.id}": tab "${missing.value}" has no panel; give every tab one, or the set a shared \`panel\``);
  }
  const k = kitFor(h);
  const values = new Set(opts.items.map((item) => item.value));
  const titleTag = opts.headingLevel === undefined ? "p" : (`h${opts.headingLevel}` as const);
  const monoOf = (item: TabsItem<V, M>): boolean => opts.mono === true || item.mono === true;
  return KitTabs(h, {
    key: opts.id,
    props: { value: opts.value, tabs: opts.items.map((item) => ({ value: item.value, keepMounted: true })), activateOnFocus: true },
    onEmit: {
      Selected: ({ value }) => {
        if (!values.has(value as V)) throw new Error(`[ui] Tabs "${opts.id}" emitted an unknown value "${value}"`);
        return opts.onSelect(value as V);
      },
    },
    view: (parts) => {
      const tabs = opts.items.map((item) =>
        parts
          .tab({ element: h.button, value: item.value })
          .attrs({
            ...item.attrs,
            class: cx("ui-tab", monoOf(item) && "ui-tab--mono", item.class),
            ...(shared === undefined ? {} : { id: tabIdOf(opts.id, item.value), "aria-controls": shared.id }),
          })
          .children(...childrenOf<M>(k.withTlaPlus(item.label, { plain: true }))),
      );
      const listAttrs = { ...opts.listAttrs, class: cx("ui-tablist", opts.listClass), "aria-label": opts.label };
      if (shared !== undefined) {
        // No panels: one element is the root and the list, or the bar is the root around the list.
        if (opts.bar === undefined) return parts.list(parts.root(h.div)).attrs({ ...listAttrs, class: cx(listAttrs.class, opts.class) }).onMount(TrackOverflow({ region: false })).children(...tabs);
        const list = parts.list(h.div).attrs(listAttrs).onMount(TrackOverflow({ region: false })).children(...tabs);
        return parts.root(h.div).attrs({ class: cx(opts.bar.class, opts.class) }).children(list, opts.bar.end);
      }
      const list = parts.list(h.div).attrs(listAttrs).onMount(TrackOverflow({ region: false })).children(...tabs);
      const head = opts.bar === undefined ? list : h.div.attrs({ class: opts.bar.class }).children(list, opts.bar.end);
      const panels = opts.items.map((item) =>
        parts
          .panel({ element: h.div, value: item.value })
          ?.attrs({ inert: undefined, tabindex: "0", ...opts.panelAttrs, class: cx("ui-tabpanel", opts.panelClass) })
          .children(k.el(titleTag, { class: cx("ui-tabpanel-title", monoOf(item) && "ui-tabpanel-title--mono") }, k.withTlaPlus(item.label, { plain: true })), ...childrenOf<M>(item.panel ?? [])),
      );
      return parts
        .root(h.div)
        .attrs({ class: cx("ui-tabs", opts.equalHeight === true && "ui-tabs--equal", opts.class), id: opts.id, "data-tabs": "static" })
        .children(head, ...panels);
    },
  });
};
