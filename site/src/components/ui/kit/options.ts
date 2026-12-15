/**
 * What the kit's functions take: node and child types, and every component's options.
 *
 * Every class the kit writes is defined once in src/tokens.css; pages compose these and never restyle them.
 */
import type { Command, Renderer, View } from "effect/ui";

import type { Lang } from "../../../ui/highlight.ts";

/**
 * What a kit child may require: only what the runtime gives every instance (its Scope, refs, the query
 * cache), which components drop from their requirements, so it never needs providing. A kit headless
 * part (`Tabs`) needs Scope. A child that needs one of the app's services is still a compile error.
 */
type Provided = Command.FrameworkService;

/**
 * What the kit builds for a component whose Messages are `M`: an element a view can return as it is,
 * and a Markdown view override too (those want `Content<M, never>`). Its children's framework
 * requirements are not carried up: the runtime provides them wherever the element renders.
 */
export type Node<M = any> = View.Content<M, never>;

/** What its elements take as children: any Effect UI view input (text, nothing, nested lists). */
export type Child<M = any> = View.Input<M, Provided>;

export type IconName = "copy" | "check" | "external" | "sun" | "moon" | "search" | "menu" | "close";

/** id of the shell's shared polite status region (`Announce` speaks into it). */
export const STATUS_REGION_ID = "ui-status";

/** Inline code longer than this may wrap (only where `codePieces` allows); shorter code never does. */
export const INLINE_CODE_WRAP_AT = 30;

export type Span = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

export type Gap = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface CellOptions {
  /** Element; use "section" with `labelledBy` for a page section. Default "div". */
  readonly as?: "section" | "div" | "aside" | "article" | "header" | "footer" | "nav";
  /** id of the heading that names this section (required for `as: "section"`). */
  readonly labelledBy?: string;
  /** Accessible name when there is no visible heading (nav, aside). */
  readonly label?: string;
  /** paper (default), panel (material: figures, code grounds) or ink (the one inverted cell per page). */
  readonly tone?: "paper" | "panel" | "ink";
  /** Block padding: default (64/48/32 by width), tight (32/24/24) or flush (0: content touches the rules). */
  readonly pad?: "default" | "tight" | "flush";
  /** Width inside a `cellRow` (12 columns at >= 1024; rows stack below). */
  readonly span?: Span;
  readonly id?: string;
  readonly class?: string;
}

export type HeadingSize = "display" | "h1" | "h2" | "h3";

export interface HeadingOptions {
  readonly id?: string;
  /** The type role. Defaults to the level's own. */
  readonly size?: HeadingSize;
  readonly class?: string;
  /** A second line at the same size in --muted, part of the heading. */
  readonly second?: string;
  /** -1: a heading a Command moves focus to (a result's verdict), out of the tab order. */
  readonly tabIndex?: -1;
  /** A Command reaches the heading (`HtmlCommand.focus(ref, …)`; give it `tabIndex: -1`). */
  readonly ref?: Renderer.Ref<HTMLHeadingElement>;
}

export interface LabelOptions {
  /** Not a heading unless this says so. Default "p". */
  readonly as?: "p" | "span" | "h2" | "h3" | "div";
  readonly tone?: "muted" | "ink";
  readonly id?: string;
}

export type CalloutTone = "note" | "tip" | "important" | "warning";

export interface ButtonOptions<M = any> {
  /**
   * Text, or markup. A text label sets "TLA+" / "TLA⁺" with the raised plus (withTlaPlus, plain);
   * the accessible name stays "TLA+".
   */
  readonly label: string | ReadonlyArray<Child<M>>;
  /**
   * solid: ink fill. line: 1px ink border. On an ink cell both invert. text: a quiet action, ink text
   * with the link underline and no box, still a 44px touch target ("View Markdown").
   */
  readonly variant: "solid" | "line" | "text";
  /** A link styled as a button. Omit for a `<button type="button">`. */
  readonly href?: string;
  readonly ariaLabel?: string;
  readonly id?: string;
  readonly class?: string;
  /**
   * Off for now: `aria-disabled="true"` (it stays in the tab order, so its reason can be read).
   * Drawn as a control that is off: solid soft rule, faint label. Buttons only.
   */
  readonly disabled?: boolean;
  /** ids of the text that says why it is off, or what it does (`aria-describedby`). */
  readonly describedBy?: string | ReadonlyArray<string>;
}

export interface LinkOptions<M = any> {
  readonly href: string;
  readonly label: ReadonlyArray<Child<M>> | string;
  /** Defaults to isExternalHref(href). External links get a drawn ↗ and a hidden " (external)". */
  readonly external?: boolean;
  /** The label already says it leaves the site (e.g. "GitHub"): skip the hidden " (external)". */
  readonly saysExternal?: boolean;
  readonly class?: string;
  readonly current?: boolean;
  /** Ask the browser to save the target: `true`, or the file name to save it as. */
  readonly download?: string | true;
}

/** The shell a command row is typed into: `$` (POSIX shells, the default) or `PS>` (PowerShell). */
export type CommandPrompt = "$" | "PS>";

export interface LineMarks {
  /** 1-based lines that get the 2px ink bar. */
  readonly marks?: ReadonlyArray<number>;
  /** 1-based lines where a rule is violated: signal bar plus a text marker (default "violated"). */
  readonly violated?: ReadonlyArray<{ readonly line: number; readonly note?: string }>;
  /** Line numbers in --faint: aria-hidden, not selectable, never copied. */
  readonly numbered?: boolean;
  /**
   * An excerpt: only these 1-based, inclusive line ranges, in order, each line with its real number.
   * Between two ranges, a gap row ("⋯", aria-hidden, never selected). `marks` and `violated` use real
   * line numbers and must fall inside a range. The copy button still copies the whole text.
   */
  readonly ranges?: ReadonlyArray<readonly [from: number, to: number]>;
}

export interface CodeBlockOptions extends LineMarks {
  /** Filename shown in the 32px title bar (mono 12, not uppercase); also the region's name. */
  readonly title: string;
  readonly code: string;
  readonly lang: Lang;
  /** Copy button in the title bar. Default true. */
  readonly copy?: boolean;
  /**
   * Show the title in the bar. Default true. `false` when something above already names the file
   * (a tab): the bar keeps only the copy button, and the title still names the region and the
   * button ("Copy Oversell.tla"). With `copy: false` too, there is no bar.
   */
  readonly showTitle?: boolean;
  /** No outer border: the cell's rules frame it (use when it fills a flush cell). */
  readonly flush?: boolean;
  /** Name of the scroll region (default: the title, or "Output of {command}"). Give one when two blocks on a page would share a name. */
  readonly regionLabel?: string;
  readonly class?: string;
}

export interface TerminalBlockOptions extends LineMarks {
  /** The command that produced the output; shown in the title bar and copied by the button. */
  readonly command: string;
  /** Real output, verbatim. */
  readonly output: string;
  readonly flush?: boolean;
  /** Name of the scroll region (default: the title, or "Output of {command}"). Give one when two blocks on a page would share a name. */
  readonly regionLabel?: string;
  readonly class?: string;
}

export type TableCell<M = any> = string | ReadonlyArray<Child<M>>;

export interface TableOptions<M = any> {
  readonly caption: string;
  /** Visually hide the caption (it stays the table's name). */
  readonly captionHidden?: boolean;
  /** Column heads: text, or markup (`[code("--flag"), " value"]`). */
  readonly head: ReadonlyArray<TableCell<M>>;
  readonly rows: ReadonlyArray<ReadonlyArray<TableCell<M>>>;
  /** The first column names its row (`th scope="row"`). Default true. */
  readonly rowHeaders?: boolean;
  /** 0-based columns of numbers: right-aligned, tabular figures. */
  readonly numeric?: ReadonlyArray<number>;
  /** Below 640px: scroll inside a focusable region, or reflow each row into a stacked block. */
  readonly mobile: "scroll" | "stack";
  /**
   * Stacked rows only: which cells print their column's label above them. The first cell is the
   * row's title and prints none. Default: no labels in a two-column table (title, then its text);
   * from three columns up, every column after the first keeps its label. `false`: no labels.
   * `true`: every column after the first. A list: only those 0-based columns (0 only when
   * `rowHeaders: false`). The head stays in the table for screen readers either way.
   */
  readonly stackLabels?: boolean | ReadonlyArray<number>;
  readonly class?: string;
}

export interface BarRow {
  readonly name: string;
  /** The quantity the bar is drawn from (any unit; bars are relative to the largest). */
  readonly value: number;
  /** The value as text for screen readers, with its unit (e.g. fmt.seconds(n)). Never drawn. */
  readonly valueText: string;
  /** The one row that is ours: a solid ink bar. */
  readonly ours?: boolean;
}

export interface FieldOptions {
  /** id of the control; the label's `for`, and the prefix of the hint and error ids. */
  readonly id: string;
  readonly label: string;
  /** Muted help text under the control (linked with aria-describedby). */
  readonly hint?: string;
  /** Marks the control invalid and shows this sentence under it (ink text, signal border on the control). */
  readonly error?: string;
  readonly disabled?: boolean;
  readonly required?: boolean;
  readonly class?: string;
}

export interface InputOptions extends FieldOptions {
  readonly type?: "text" | "search" | "email" | "url" | "number";
  readonly name?: string;
  readonly value?: string;
  readonly placeholder?: string;
  readonly autocomplete?: string;
  readonly mono?: boolean;
}

export interface SelectOptions extends FieldOptions {
  readonly name?: string;
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  readonly value: string;
}

export interface CheckOptions<M = any> {
  readonly id: string;
  /** Text, or markup when the label is code (`[code("--diff-trace")]`). */
  readonly label: string | ReadonlyArray<Child<M>>;
  readonly name?: string;
  readonly value?: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  /** ids of the text that describes the control (a hint, an error): its `aria-describedby`. Empty ids are dropped. */
  readonly describedBy?: string | ReadonlyArray<string>;
}

export interface RadioOptions {
  readonly name: string;
  readonly legend: string;
  readonly value: string;
  readonly options: ReadonlyArray<{ readonly id: string; readonly value: string; readonly label: string; readonly disabled?: boolean }>;
}

export interface RangeOptions extends FieldOptions {
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly value: number;
  readonly name?: string;
}

export interface DetailsOptions<M = any> {
  readonly summary: string;
  readonly open?: boolean;
  readonly class?: string;
  /**
   * The Model owns `open`; the browser's toggle comes back as this Message. Without it the details is
   * the native, uncontrolled disclosure.
   */
  readonly onToggle?: (open: boolean) => M;
}
