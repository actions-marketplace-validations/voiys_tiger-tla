/**
 * The UI kit as trees (tree.ts), for the Worker's `toHtml` and the tree modules until they are ported:
 * `makeKit` (kit.ts) over the tree renderer, plus the two parts only trees have (the `data-action` copy
 * button behaviors.ts wires, and the behaviors.ts tabs). Effect UI pages use src/components/ui instead
 * (MIGRATION.md section 4). Every class used here is defined once in src/tokens.css.
 */
import { makeKit, type BarRow, type Kit, type ButtonOptions as KitButtonOptions, type CheckOptions as KitCheckOptions, type LinkOptions as KitLinkOptions, type TableCell as KitTableCell, type TableOptions as KitTableOptions } from "./kit.ts";
import { cx, el, textOf, type Action, type Child, type UiElement, type UiNode } from "./tree.ts";

export {
  INLINE_CODE_WRAP_AT,
  STATUS_REGION_ID,
  isExternalHref,
  type BarRow,
  type CalloutTone,
  type CellOptions,
  type CodeBlockOptions,
  type CommandPrompt,
  type FieldOptions,
  type Gap,
  type HeadingSize,
  type IconName,
  type InputOptions,
  type LineMarks,
  type PlatePlaceholderOptions,
  type RangeOptions,
  type SelectOptions,
  type Span,
  type TerminalBlockOptions,
} from "./kit.ts";

export type ButtonOptions = KitButtonOptions<UiNode>;
export type LinkOptions = KitLinkOptions<UiNode>;
export type CheckOptions = KitCheckOptions<UiNode>;
export type TableCell = KitTableCell<UiNode>;
export type TableOptions = KitTableOptions<UiNode>;

/** The kit over trees (page code written for both renderers takes a kit: `richNodesWith(treeKit, …)`). */
export const treeKit: Kit<UiElement, UiNode> = makeKit<UiElement, UiNode>({
  el: (tag, attrs, children) => el(tag, attrs, (children ?? []) as ReadonlyArray<Child>),
  textOf: (children) => textOf(el("span", {}, children as ReadonlyArray<Child>)),
  classOf: (node) => node.attrs.class ?? "",
  /** A copy button (44px square on touch, 32 inside a code title bar on desktop). Wired by behaviors.ts. */
  copyButton: (opts): UiElement =>
    el(
      "button",
      { class: cx("ui-copy", opts.class), type: "button", "aria-label": opts.label, on: { click: ["copy", opts.text] } },
      [treeKit.icon("copy", "ui-copy-idle"), treeKit.icon("check", "ui-copy-done"), el("span", { class: "ui-copy-tip", "aria-hidden": "true" })],
    ),
});

export const {
  icon, srOnly, skipLink, liveRegion, cell, inkCell, cellRow, col, flow, actions, stack, heading, lead, small, label, prose,
  callout, codePieces, code, kbd, tlaPlus, withTlaPlus, button, link, copyButton, commandRow, codeBlock, terminalBlock, table,
  barTable, points, ruledList, tag, platePlaceholder, input, select, checkbox, radio, range, details,
} = treeKit;

export interface TabItem {
  readonly id: string;
  readonly label: string;
  readonly panel: ReadonlyArray<Child>;
  /** Set this tab's label in mono (a command or file name). `tabs({ mono })` does it for every tab. */
  readonly mono?: boolean;
}

/**
 * Tabs: `role="tablist"`, arrow keys / Home / End move and select (behaviors.ts), the selected tab
 * carries a 2px ink bar and `aria-selected`. Without `action` the switching is done by behaviors.ts
 * (static content); with `action` each tab click is a declared action and the page owns `selected`.
 */
export const tabs = (opts: {
  readonly id: string;
  readonly label: string;
  readonly items: ReadonlyArray<TabItem>;
  readonly selected: string;
  readonly action?: (id: string) => Action;
  readonly class?: string;
  /**
   * Each panel starts with its tab's label as a title, shown only when the tab row cannot work
   * (no JavaScript): then every static panel is shown, stacked under its title. Give a level to make
   * the titles real headings (`h2`-`h4`, matching the outline around the tabs); default is a
   * heading-styled paragraph, which never disturbs the page's outline.
   */
  readonly headingLevel?: 2 | 3 | 4;
  /**
   * Every panel reserves the height of the tallest one at the current width (they share one grid
   * cell; unselected ones are invisible), so switching tabs moves nothing below. Default false.
   */
  readonly equalHeight?: boolean;
  /** Every label in mono (command names: `check`, `pcal`). Font only: the selection cue is unchanged. */
  readonly mono?: boolean;
}): UiElement => {
  if (!opts.items.some((item) => item.id === opts.selected)) {
    throw new Error(`[ui] tabs "${opts.id}": selected "${opts.selected}" is not one of its items`);
  }
  const tabId = (item: TabItem): string => `${opts.id}-tab-${item.id}`;
  const panelId = (item: TabItem): string => `${opts.id}-panel-${item.id}`;
  return el("div", { class: cx("ui-tabs", opts.equalHeight === true && "ui-tabs--equal", opts.class), id: opts.id, "data-tabs": opts.action === undefined ? "static" : "managed" }, [
    el(
      "div",
      { class: "ui-tablist", role: "tablist", "aria-label": opts.label },
      opts.items.map((item) => {
        const isSelected = item.id === opts.selected;
        return el(
          "button",
          {
            class: cx("ui-tab", (opts.mono === true || item.mono === true) && "ui-tab--mono"),
            type: "button",
            role: "tab",
            id: tabId(item),
            "aria-selected": isSelected ? "true" : "false",
            "aria-controls": panelId(item),
            tabindex: isSelected ? 0 : -1,
            on: { click: opts.action !== undefined ? opts.action(item.id) : ["tab", panelId(item)] },
          },
          [item.label],
        );
      }),
    ),
    ...opts.items.map((item) =>
      el(
        "div",
        {
          class: "ui-tabpanel",
          role: "tabpanel",
          id: panelId(item),
          "aria-labelledby": tabId(item),
          tabindex: 0,
          ...(item.id === opts.selected ? {} : { hidden: true }),
        },
        [
          el(opts.headingLevel === undefined ? "p" : `h${opts.headingLevel}`, { class: cx("ui-tabpanel-title", (opts.mono === true || item.mono === true) && "ui-tabpanel-title--mono") }, [item.label]),
          ...item.panel,
        ],
      ),
    ),
  ]);
};
