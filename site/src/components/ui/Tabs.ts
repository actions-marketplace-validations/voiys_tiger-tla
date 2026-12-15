/**
 * Tabs: the kit's headless `Tabs` (`effect/ui/kit`) drawn with the site's tab markup (`.ui-tabs`,
 * `.ui-tablist`, `.ui-tab`, `.ui-tabpanel`, the panel titles). The caller owns the selected value.
 *
 *   Tabs(h, {
 *     id: "install-method", label: "Install method", value: model.tab, equalHeight: true,
 *     items: [{ value: "shell", label: "Shell", panel: [k.commandRow({ command })] }, ...],
 *     onSelect: (value) => Message.SelectedTab({ value }),
 *   })
 *
 * - Arrow keys, Home and End move and select (`activateOnFocus`), wrapping at the ends; Enter and
 *   Space select; the kit owns roving focus, selection, the ids and the ARIA links between tab and
 *   panel (it adds its own id to `aria-labelledby` whatever the caller writes, so the ids stay its).
 * - Every panel is drawn, the unselected ones `hidden` (equal height keeps their box: tokens.css).
 *   The kit also makes them `inert` and takes them out of the tab order; both are undone here,
 *   because without scripting every panel shows, stacked under its title (`data-tabs="static"`,
 *   tokens.css section 9): an inert panel would be hidden from assistive technology, and each panel
 *   is a tab stop as it always was. With scripting a hidden panel is not rendered, so not focusable.
 * - The tab row gets `TrackOverflow` (fades, keeps the selected tab in view).
 */
import { Tabs as KitTabs } from "effect/ui/kit";
import type { Html } from "effect/ui/html";

import { cx } from "../../ui/tree.ts";
import type { Kid } from "../../ui/kit.ts";
import type { Node } from "./kit.ts";
import { TrackOverflow } from "./TrackOverflow.ts";

export interface TabsItem<V extends string> {
  readonly value: V;
  readonly label: string;
  readonly panel: ReadonlyArray<Kid<Node>>;
  /** This tab's label in mono (a command or file name). */
  readonly mono?: boolean;
}

export interface TabsOptions<V extends string, M> {
  /** id of the tab set's root (anchors and page CSS use it). */
  readonly id: string;
  /** Accessible name of the tab list. */
  readonly label: string;
  readonly items: ReadonlyArray<TabsItem<V>>;
  readonly value: V;
  readonly onSelect: (value: V) => M;
  /** Every panel as tall as the tallest, so switching moves nothing below. */
  readonly equalHeight?: boolean;
  /** Panel titles as real headings (`h2`-`h4`); default a heading-styled paragraph. */
  readonly headingLevel?: 2 | 3 | 4;
  /** Every label in mono. */
  readonly mono?: boolean;
  readonly class?: string;
}

const flatten = (children: ReadonlyArray<Kid<Node>>): Array<Node> =>
  children.flatMap((child): Array<Node> => (child === null || child === undefined || child === false || child === "" ? [] : Array.isArray(child) ? flatten(child) : [child as Node]));

export const Tabs = <V extends string, M>(h: Html.H<M>, opts: TabsOptions<V, M>) => {
  if (!opts.items.some((item) => item.value === opts.value)) {
    throw new Error(`[ui] Tabs "${opts.id}": value "${opts.value}" is not one of its items`);
  }
  const values = new Set(opts.items.map((item) => item.value));
  const titleTag = opts.headingLevel === undefined ? "p" : (`h${opts.headingLevel}` as const);
  return KitTabs(h, {
    key: opts.id,
    props: { value: opts.value, tabs: opts.items.map((item) => ({ value: item.value, keepMounted: true })), activateOnFocus: true },
    onEmit: {
      Selected: ({ value }) => {
        if (!values.has(value as V)) throw new Error(`[ui] Tabs "${opts.id}" emitted an unknown value "${value}"`);
        return opts.onSelect(value as V);
      },
    },
    view: (parts) =>
      parts
        .root(h.div)
        .attrs({ class: cx("ui-tabs", opts.equalHeight === true && "ui-tabs--equal", opts.class), id: opts.id, "data-tabs": "static" })
        .children(
          parts
            .list(h.div)
            .attrs({ class: "ui-tablist", "aria-label": opts.label })
            .onMount(TrackOverflow({ region: false }))
            .children(
              ...opts.items.map((item) =>
                parts
                  .tab({ element: h.button, value: item.value })
                  .attrs({ class: cx("ui-tab", (opts.mono === true || item.mono === true) && "ui-tab--mono") })
                  .children(item.label),
              ),
            ),
          ...opts.items.map((item) =>
            parts
              .panel({ element: h.div, value: item.value })
              ?.attrs({ class: "ui-tabpanel", inert: undefined, tabindex: "0" })
              .children(
                (h as unknown as Record<string, { attrs: (a: Record<string, string>) => { children: (...c: ReadonlyArray<unknown>) => Node } }>)[titleTag]!
                  .attrs({ class: cx("ui-tabpanel-title", (opts.mono === true || item.mono === true) && "ui-tabpanel-title--mono") })
                  .children(item.label),
                ...flatten(item.panel),
              ),
          ),
        ),
  });
};
