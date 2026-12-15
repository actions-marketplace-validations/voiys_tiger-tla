/**
 * The site's kit: `kitFor(h)` returns every component of the UI kit as Effect UI view functions over
 * `h`. Every class used here is defined once in src/tokens.css; pages compose these and never restyle them.
 *
 *   view: (h) => {
 *     const k = kitFor(h);
 *     return k.cell({ as: "section", labelledBy: "x" }, [k.col(1, 4, [k.heading(2, ["Install"], { id: "x" })])]);
 *   }
 *
 * - Children are Effect UI children: other kit calls, `h` builders, child components, text, nothing,
 *   nested lists.
 * - Elements are checked when built (src/components/ui/attributes.ts): an unknown attribute, a script
 *   URL or children inside a void element throw.
 * - Interactive parts are Effect UI: every copy button is a `CopyButton` (keyed by its label, repeats
 *   numbered: call `kitFor` once per view and pass `k` down); every scroll region (`[data-scroll-region]`)
 *   and tab row gets the `TrackOverflow` mount. Tabs are `Tabs` (src/components/ui/Tabs.ts).
 * - Raw HTML has no place in a view: a region an imperative library draws is a custom-element host.
 */
import { View, type Renderer } from "effect/ui";
import type { Html } from "effect/ui/html";

import { highlightLines, tokenize, type Lang, type Token } from "../../ui/highlight.ts";
import { cx } from "../../ui/cx.ts";
import { VOID_TAGS, attributesOf, type Attrs, type Tag } from "./attributes.ts";
import { CopyButton } from "./CopyButton.ts";
import {
  INLINE_CODE_WRAP_AT,
  type BarRow,
  type ButtonOptions,
  type CalloutTone,
  type CellOptions,
  type CheckOptions,
  type Child,
  type CodeBlockOptions,
  type CommandPrompt,
  type DetailsOptions,
  type Gap,
  type HeadingOptions,
  type IconName,
  type InputOptions,
  type LabelOptions,
  type LineMarks,
  type LinkOptions,
  type Node,
  type RadioOptions,
  type RangeOptions,
  type SelectOptions,
  type Span,
  type TableCell,
  type TableOptions,
  type TerminalBlockOptions,
  type FieldOptions,
} from "./kit/options.ts";
import { type CodeRun, codeRows, codeRuns, describedByIds, isExternalHref, isSiteFile, rowStats, splitBody, stackLabelColumns } from "./kit/rules.ts";
import { TrackOverflow } from "./TrackOverflow.ts";

export { INLINE_CODE_WRAP_AT, STATUS_REGION_ID } from "./kit/options.ts";
export type {
  BarRow,
  ButtonOptions,
  CalloutTone,
  CellOptions,
  CheckOptions,
  Child,
  CodeBlockOptions,
  CommandPrompt,
  DetailsOptions,
  FieldOptions,
  Gap,
  HeadingOptions,
  HeadingSize,
  IconName,
  InputOptions,
  LabelOptions,
  LineMarks,
  LinkOptions,
  Node,
  RadioOptions,
  RangeOptions,
  SelectOptions,
  Span,
  TableCell,
  TableOptions,
  TerminalBlockOptions,
} from "./kit/options.ts";
export { isExternalHref, isSiteFile } from "./kit/rules.ts";
export type { Attrs, Tag } from "./attributes.ts";

/**
 * The kit a view of a component with Messages `M` gets from `kitFor(h)`. Every function that takes
 * children takes any Effect UI children; every element it builds is a `Node<M>` a view can return as it is.
 */
export interface SiteKit<M = any> {
  /** A plain element (validated attributes); `key` keeps its identity, a scroll region or tab list gets `TrackOverflow`. */
  readonly el: (tag: Tag, attrs?: Attrs, children?: ReadonlyArray<Child<M>>) => Node<M>;
  readonly icon: (name: IconName, className?: string) => Node<M>;
  readonly srOnly: (children: ReadonlyArray<Child<M>>, as?: "span" | "p" | "h2" | "h3", attrs?: Attrs) => Node<M>;
  /** The skip link. Must be the first focusable element of the page. */
  readonly skipLink: (target?: string, label?: string) => Node<M>;
  /** A live region. The shell owns one polite `#ui-status` (copy results, route titles); add others sparingly. */
  readonly liveRegion: (opts: { readonly id: string; readonly politeness?: "polite" | "assertive" }) => Node<M>;
  /** A cell: a section of the page closed by a 1px ink rule on top, inset padding, a 12-column grid inside. */
  readonly cell: (opts: CellOptions, children: ReadonlyArray<Child<M>>) => Node<M>;
  /** The ink block: the one inverted cell per page (closing call to action, 404). */
  readonly inkCell: (opts: Omit<CellOptions, "tone">, children: ReadonlyArray<Child<M>>) => Node<M>;
  /**
   * Cells side by side, meeting at 1px ink rules. Give each cell a `span` (they should sum to 12).
   * `quad`: four equal cells that go 2 by 2 at <= 1023 and stack at <= 639.
   */
  readonly cellRow: (cells: ReadonlyArray<Node<M>>, opts?: { readonly quad?: boolean; readonly class?: string }) => Node<M>;
  /**
   * Places content on columns `from`..`to` (1-based, inclusive) of a cell's 12-column grid at >= 1024
   * (full width below). A column is a flow: its children get the vertical rhythm of DESIGN.md 3a.
   */
  readonly col: (from: Span, to: Span, children: ReadonlyArray<Child<M>>, attrs?: Attrs) => Node<M>;
  /**
   * A flow: children spaced by the rhythm table (label->heading 16, H1->lead 24, H2->body 24,
   * text->buttons or commands 32, command->command 8, paragraph->paragraph 16, code->note 12).
   * Put text in a flow (or a col); direct children of a cell are separated by 32px.
   */
  readonly flow: (children: ReadonlyArray<Child<M>>, attrs?: Attrs) => Node<M>;
  /** A row of buttons (wraps; 16px apart). */
  readonly actions: (children: ReadonlyArray<Child<M>>, attrs?: Attrs) => Node<M>;
  /** A vertical stack with a gap on the 8px scale (--s1..--s8: 4 8 16 24 32 48 64 96). */
  readonly stack: (gap: Gap, children: ReadonlyArray<Child<M>>, attrs?: Attrs) => Node<M>;
  /** A heading. `size` sets the type role (defaults to the level's own); `id` is what sections reference. */
  readonly heading: (level: 1 | 2 | 3 | 4, children: ReadonlyArray<Child<M>>, opts?: HeadingOptions) => Node<M>;
  /** Lead paragraph: muted, 20/32. Wrap the product name in `strong` for ink 500. */
  readonly lead: (children: ReadonlyArray<Child<M>>, attrs?: Attrs) => Node<M>;
  /** Small print: 14/20, muted. */
  readonly small: (children: ReadonlyArray<Child<M>>, attrs?: Attrs) => Node<M>;
  /** Label (eyebrow): mono 12/16 uppercase. */
  readonly label: (children: ReadonlyArray<Child<M>>, opts?: LabelOptions) => Node<M>;
  /** Long-form text (docs, learn): 17/28, measure <= 68ch; styles its own headings, lists, code and tables. */
  readonly prose: (children: ReadonlyArray<Child<M>>, attrs?: Attrs) => Node<M>;
  /**
   * A callout: a note set apart by ink rules above and below, opened by its Label word ("Note",
   * "Warning"). `tone` is recorded as `data-kind` and changes no colour: a callout is not a warning light.
   */
  readonly callout: (opts: { readonly label: string; readonly tone?: CalloutTone; readonly class?: string }, children: ReadonlyArray<Child<M>>) => Node<M>;
  /**
   * Code text cut where a line may break: after a run of spaces, and after each character in
   * `breakAfter`. Each piece is a `span.ui-code-piece` that never breaks inside (so `--diff-trace`
   * never splits at its hyphen), joined by `<wbr>` (no text: copying gives the value back, character
   * for character). A piece longer than INLINE_CODE_WRAP_AT is `.ui-code-piece--long`, the last resort:
   * a box that moves to its own line first and, only if it is wider than the line, breaks where the
   * line ends (never preferring a hyphen) rather than overflow the page.
   */
  readonly codePieces: (value: string, breakAfter: string) => ReadonlyArray<Child<M>>;
  /**
   * Inline code (mono 0.875em, ink, no background). It never breaks at a hyphen: up to
   * INLINE_CODE_WRAP_AT characters it does not break at all; longer code may break only after a
   * space, `/`, `=` or `,` (`ui-inline-code--long`, cut by `codePieces`).
   */
  readonly code: (value: string) => Node<M>;
  /** Highlighted code as nodes: plain text and the `span.syn-*` tokens (src/ui/highlight.ts), newlines kept. */
  readonly highlight: (code: string, lang: Lang) => ReadonlyArray<Child<M>>;
  /**
   * One code line as a code block draws it, for a page that lays out its own lines (the lesson):
   * `span.ui-code-line`, `data-mark` when it is marked, its tokens, then `end` (the page's own note).
   */
  readonly codeLine: (text: string, opts: { readonly lang: Lang; readonly mark?: boolean; readonly end?: ReadonlyArray<Child<M>> }) => Node<M>;
  readonly kbd: (value: string) => Node<M>;
  /**
   * "TLA" with a real superscript plus, set to sit like the ⁺ glyph (the Plex subset has no ⁺, which
   * would otherwise fall back to a system font). Reads as "TLA+".
   */
  readonly tlaPlus: () => Node<M>;
  /** Text with every "TLA⁺" turned into tlaPlus(); `plain: true` also takes "TLA+" with an ordinary plus (not inside a longer word). */
  readonly withTlaPlus: (value: string, opts?: { readonly plain?: boolean }) => ReadonlyArray<Child<M>>;
  readonly button: (opts: ButtonOptions<M>) => Node<M>;
  /** An ink link with a faint 1px underline (ink on hover). External: trailing ↗ (aria-hidden) + sr-only " (external)". */
  readonly link: (opts: LinkOptions<M>) => Node<M>;
  /** A copy button (44px square on touch, 32 inside a code title bar on desktop): a `CopyButton`, keyed by its label. */
  readonly copyButton: (opts: { readonly text: string; readonly label: string; readonly class?: string }) => Node<M>;
  /**
   * One shell command on a panel row: the prompt (aria-hidden, never copied), the command cut into
   * units that wrap only between them (an argument; an operator with the word after it), a copy button.
   */
  readonly commandRow: (opts: { readonly command: string; readonly prompt?: CommandPrompt; readonly class?: string }) => Node<M>;
  /** A titled code block with syntax highlighting, optional line marks and a copy button. */
  readonly codeBlock: (opts: CodeBlockOptions) => Node<M>;
  /** Terminal output: same frame as a code block, the title bar says the command (copyable). */
  readonly terminalBlock: (opts: TerminalBlockOptions) => Node<M>;
  readonly table: (opts: TableOptions<M>) => Node<M>;
  /**
   * A bar table: a real <table> (caption, a name per row, the value as visually hidden text) where
   * each row draws a 12px bar whose width is its share of the largest value. No numeral is drawn.
   * Ours is solid --ink; the others are --panel with a 1px --rule outline. Names sit above the bars
   * below 640px.
   */
  readonly barTable: (opts: {
    readonly caption: string;
    readonly nameHeader: string;
    readonly valueHeader: string;
    readonly rows: ReadonlyArray<BarRow>;
    readonly class?: string;
  }) => Node<M>;
  /** Definition list: an ink 500 lead-in, then muted elaboration. */
  readonly points: (
    items: ReadonlyArray<{ readonly lead: string | ReadonlyArray<Child<M>>; readonly body: ReadonlyArray<Child<M>> | string }>,
    attrs?: Attrs,
  ) => Node<M>;
  /** A ruled list (install methods, links): rows separated by soft rules. */
  readonly ruledList: (items: ReadonlyArray<ReadonlyArray<Child<M>>>, attrs?: Attrs) => Node<M>;
  /** Status tag: mono 12 uppercase, 1px border, 24px tall. Violated/pass also carry the word itself. */
  readonly tag: (text: string, variant?: "default" | "violated" | "pass") => Node<M>;
  // Form controls (DESIGN.md 3a): 44px tall, --rule borders, hover --panel, the standard focus ring,
  // disabled = --faint text + solid --rule-soft border, invalid = --signal border + a text message.
  readonly input: (opts: InputOptions) => Node<M>;
  readonly select: (opts: SelectOptions) => Node<M>;
  readonly checkbox: (opts: CheckOptions<M>) => Node<M>;
  /** A radio group in a fieldset with a visible legend. */
  readonly radio: (opts: RadioOptions) => Node<M>;
  readonly range: (opts: RangeOptions) => Node<M>;
  /** A disclosure: summary row 44px with a drawn +/-, content below. */
  readonly details: (opts: DetailsOptions<M>, children: ReadonlyArray<Child<M>>) => Node<M>;
}

/** A built element's builder, for the chains only Effect UI has. */
interface Chain<M> {
  ref(ref: Renderer.Ref<HTMLHeadingElement>): Node<M>;
}

interface Builder {
  attrs(attributes: Readonly<Record<string, string | undefined>>): Builder;
  key(key: string): Builder;
  onMount(mount: unknown): Builder;
  children(...inputs: ReadonlyArray<unknown>): Builder;
}

const flatten = <M>(children: ReadonlyArray<Child<M>>, out: Array<Child<M>>): Array<Child<M>> => {
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === "") continue;
    if (Array.isArray(child)) flatten(child as ReadonlyArray<Child<M>>, out);
    else out.push(child);
  }
  return out;
};

/**
 * The kit's lists (`k.withTlaPlus(…)`, a panel's children: nested, with `null` and `false` for nothing) as
 * a flat array of Effect UI children, e.g. to return from a Markdown view override or pass to `.children(...)`.
 */
export const childrenOf = <M>(kids: ReadonlyArray<Child<M>>): Array<Child<M>> => flatten(kids, []);

const ICON_PATHS: Readonly<Record<IconName, ReadonlyArray<string>>> = {
  copy: ["M5.5 5.5h8v8h-8z", "M10.5 3.5v-1h-8v8h1"],
  check: ["M3 8.5 6.5 12 13 4.5"],
  external: ["M5 11 11 5", "M6 4.5h5.5V10"],
  sun: ["M8 10.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z", "M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.06 1.06M11.54 11.54l1.06 1.06M3.4 12.6l1.06-1.06M11.54 4.46l1.06-1.06"],
  moon: ["M13.5 9.6A5.5 5.5 0 0 1 6.4 2.5a5.5 5.5 0 1 0 7.1 7.1Z"],
  search: ["M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z", "m10.25 10.25 3.25 3.25"],
  menu: ["M2 4.5h12M2 8h12M2 11.5h12"],
  close: ["M3.5 3.5l9 9M12.5 3.5l-9 9"],
};

/** The kit over `h`. Cheap: call it at the top of a view. */
export const kitFor = <M>(h: Html.H<M>): SiteKit<M> => {
  // Fenced cast: the tag is chosen at runtime, so Effect UI's per-tag attribute typing cannot follow it.
  const builders = h as unknown as Record<string, Builder | undefined>;

  const el = (tag: Tag, attrs: Attrs = {}, children: ReadonlyArray<Child<M>> = []): Node<M> => {
    const start = builders[tag];
    if (start === undefined) throw new Error(`[ui/kit] Effect UI's h has no builder for <${tag}>`);
    let builder = start.attrs(attributesOf(tag, attrs));
    if (attrs.key !== undefined) builder = builder.key(attrs.key);
    if (attrs["data-scroll-region"] !== undefined) builder = builder.onMount(TrackOverflow({ region: true }));
    else if (attrs.role === "tablist") builder = builder.onMount(TrackOverflow({ region: false }));
    const kids = flatten(children, []);
    if (VOID_TAGS.has(tag)) {
      if (kids.length > 0) throw new Error(`[ui] <${tag}> is a void element and cannot have children`);
      return builder as unknown as Node<M>;
    }
    return builder.children(...kids) as unknown as Node<M>;
  };

  /** The text of some children (a table head given as markup names its stacked label). */
  const textOf = (children: ReadonlyArray<Child<M>>): string =>
    flatten(children, [])
      .map((child) => (typeof child === "string" ? child : View.textOf(View.toNode(child as View.Content<any, any>))))
      .join("");

  /** The class attribute of a node the kit built (cellRow checks its cells' spans). */
  const classOf = (node: Node<M>): string => {
    const candidate = node as unknown as { readonly attrs?: Readonly<Record<string, string>>; readonly elementAttrs?: Readonly<Record<string, string>> };
    return candidate.elementAttrs?.class ?? candidate.attrs?.class ?? "";
  };

  // A copy button is a child component keyed by its name. It has no default name: the caller says what
  // it copies ("Copy command: …", "Copy Oversell.tla"), and the kit refuses a bare or empty one. One
  // view may show the same command twice (two tabs end with the same next step), so repeats are
  // numbered in render order.
  const copies = new Map<string, number>();
  const copyKey = (label: string): string => {
    if (!/^Copy \S/.test(label)) throw new Error(`[ui] a copy button is named "Copy <what it copies>", not "${label}"`);
    const seen = (copies.get(label) ?? 0) + 1;
    copies.set(label, seen);
    return seen === 1 ? label : `${label}#${seen}`;
  };
  const copyButton = (opts: { readonly text: string; readonly label: string; readonly class?: string }): Node<M> =>
    CopyButton(h, {
      key: copyKey(opts.label),
      props: { text: opts.text, label: opts.label, ...(opts.class === undefined ? {} : { className: opts.class }) },
    }) as unknown as Node<M>;

  const token = (t: Token): Child<M> => (t.kind === "plain" ? t.text : el("span", { class: `syn-${t.kind}` }, [t.text]));

  const icon = (name: IconName, className?: string): Node<M> =>
    el(
      "svg",
      {
        class: cx("ui-icon", `ui-icon--${name}`, className),
        viewBox: "0 0 16 16",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1",
        "stroke-linecap": name === "copy" || name === "menu" ? "square" : "round",
        "stroke-linejoin": "round",
        "aria-hidden": "true",
        focusable: "false",
      },
      ICON_PATHS[name].map((d) => el("path", { d, "vector-effect": "non-scaling-stroke" })),
    );

  // ---------------------------------------------------------------------------------------------
  // Accessibility helpers
  // ---------------------------------------------------------------------------------------------

  const srOnly = (children: ReadonlyArray<Child<M>>, as: "span" | "p" | "h2" | "h3" = "span", attrs: Attrs = {}): Node<M> =>
    el(as, { ...attrs, class: cx("sr-only", attrs.class) }, children);

  const skipLink = (target = "#page-host", label = "Skip to content"): Node<M> => el("a", { class: "ui-skip", href: target }, [label]);

  const liveRegion = (opts: { readonly id: string; readonly politeness?: "polite" | "assertive" }): Node<M> =>
    el("div", {
      id: opts.id,
      class: "sr-only",
      role: opts.politeness === "assertive" ? "alert" : "status",
      "aria-live": opts.politeness ?? "polite",
      "aria-atomic": "true",
    });

  // ---------------------------------------------------------------------------------------------
  // Frame: cells, rows, columns, stacks
  // ---------------------------------------------------------------------------------------------

  const cell = (opts: CellOptions, children: ReadonlyArray<Child<M>>): Node<M> => {
    const as = opts.as ?? "div";
    if (as === "section" && opts.labelledBy === undefined && opts.label === undefined) {
      throw new Error('[ui] cell({ as: "section" }) needs labelledBy (its heading\'s id) or label');
    }
    return el(
      as,
      {
        class: cx(
          "cell",
          opts.tone === "panel" && "cell--panel",
          opts.tone === "ink" && "cell--ink",
          opts.pad === "tight" && "cell--tight",
          opts.pad === "flush" && "cell--flush",
          opts.span !== undefined && `span-${opts.span}`,
          opts.class,
        ),
        ...(opts.id !== undefined ? { id: opts.id } : {}),
        ...(opts.labelledBy !== undefined ? { "aria-labelledby": opts.labelledBy } : {}),
        ...(opts.label !== undefined ? { "aria-label": opts.label } : {}),
      },
      children,
    );
  };

  const inkCell = (opts: Omit<CellOptions, "tone">, children: ReadonlyArray<Child<M>>): Node<M> => cell({ ...opts, tone: "ink" }, children);

  const cellRow = (cells: ReadonlyArray<Node<M>>, opts: { readonly quad?: boolean; readonly class?: string } = {}): Node<M> => {
    if (opts.quad === true && cells.length !== 4) throw new Error(`[ui] cellRow({ quad: true }) needs exactly 4 cells, got ${cells.length}`);
    if (opts.quad !== true) {
      const total = cells.reduce((sum, c) => sum + Number(/\bspan-(\d+)\b/.exec(classOf(c))?.[1] ?? 0), 0);
      if (total !== 12) throw new Error(`[ui] cellRow spans must sum to 12, got ${total}`);
    }
    return el("div", { class: cx("cell-row", opts.quad === true && "cell-row--quad", opts.class) }, cells);
  };

  const col = (from: Span, to: Span, children: ReadonlyArray<Child<M>>, attrs: Attrs = {}): Node<M> => {
    if (to < from) throw new Error(`[ui] col(${from}, ${to}): end before start`);
    return el("div", { ...attrs, class: cx(`c-${from}-${to}`, "ui-flow", attrs.class) }, children);
  };

  const flow = (children: ReadonlyArray<Child<M>>, attrs: Attrs = {}): Node<M> => el("div", { ...attrs, class: cx("ui-flow", attrs.class) }, children);

  const actions = (children: ReadonlyArray<Child<M>>, attrs: Attrs = {}): Node<M> => el("div", { ...attrs, class: cx("ui-actions", attrs.class) }, children);

  const stack = (gap: Gap, children: ReadonlyArray<Child<M>>, attrs: Attrs = {}): Node<M> =>
    el("div", { ...attrs, class: cx("ui-stack", `gap-${gap}`, attrs.class) }, children);

  // ---------------------------------------------------------------------------------------------
  // Type
  // ---------------------------------------------------------------------------------------------

  const heading = (level: 1 | 2 | 3 | 4, children: ReadonlyArray<Child<M>>, opts: HeadingOptions = {}): Node<M> => {
    const size = opts.size ?? (level === 1 ? "h1" : level === 2 ? "h2" : "h3");
    const node = el(`h${level}`, { class: cx(`ui-${size}`, opts.class), ...(opts.id !== undefined ? { id: opts.id } : {}), ...(opts.tabIndex !== undefined ? { tabindex: opts.tabIndex } : {}) }, [
      ...children,
      opts.second !== undefined ? [" ", el("span", { class: "ui-heading-second" }, [opts.second])] : null,
    ]);
    // Fenced cast: the kit's element is an Effect UI builder, which chains `ref` at any stage.
    return opts.ref === undefined ? node : (node as unknown as Chain<M>).ref(opts.ref);
  };

  const lead = (children: ReadonlyArray<Child<M>>, attrs: Attrs = {}): Node<M> => el("p", { ...attrs, class: cx("ui-lead", attrs.class) }, children);

  const small = (children: ReadonlyArray<Child<M>>, attrs: Attrs = {}): Node<M> => el("p", { ...attrs, class: cx("ui-small", attrs.class) }, children);

  const label = (children: ReadonlyArray<Child<M>>, opts: LabelOptions = {}): Node<M> =>
    el(opts.as ?? "p", { class: cx("ui-label", opts.tone === "ink" && "ui-label--ink"), ...(opts.id !== undefined ? { id: opts.id } : {}) }, children);

  const prose = (children: ReadonlyArray<Child<M>>, attrs: Attrs = {}): Node<M> => el("div", { ...attrs, class: cx("ui-prose", attrs.class) }, children);

  const callout = (opts: { readonly label: string; readonly tone?: CalloutTone; readonly class?: string }, children: ReadonlyArray<Child<M>>): Node<M> =>
    el("div", { class: cx("ui-callout ui-flow", opts.class), role: "note", "data-kind": opts.tone ?? "note" }, [label([opts.label], { as: "p" }), ...children]);

  const runNode = (run: CodeRun): Child<M> => {
    if (run.kind === "space") return run.text;
    if (run.kind === "wbr") return el("wbr");
    return el("span", { class: run.long ? "ui-code-piece ui-code-piece--long" : "ui-code-piece" }, [run.text]);
  };
  const codePieces = (value: string, breakAfter: string): ReadonlyArray<Child<M>> => codeRuns(value, breakAfter).map(runNode);

  const code = (value: string): Node<M> =>
    value.length > INLINE_CODE_WRAP_AT
      ? el("code", { class: "ui-inline-code ui-inline-code--long" }, codePieces(value, "/=,"))
      : el("code", { class: "ui-inline-code" }, [value]);

  const kbd = (value: string): Node<M> => el("kbd", { class: "ui-kbd" }, [value]);

  const tlaPlus = (): Node<M> => el("span", { class: "ui-tlaplus" }, ["TLA", el("sup", {}, ["+"])]);

  const withTlaPlus = (value: string, opts: { readonly plain?: boolean } = {}): ReadonlyArray<Child<M>> =>
    value
      // `plain: true` also takes "TLA+" written with an ordinary plus (not inside a longer word).
      .split(opts.plain === true ? /TLA⁺|TLA\+(?![\w+])/ : /TLA⁺/)
      .flatMap((part, index): ReadonlyArray<Child<M>> => (index === 0 ? [part] : [tlaPlus(), part]))
      .filter((part) => part !== "");

  // ---------------------------------------------------------------------------------------------
  // Actions: buttons and links
  // ---------------------------------------------------------------------------------------------

  /** A plain label stays one text node; markup goes in one span, so the flex button keeps its spaces. */
  const buttonLabel = (value: string | ReadonlyArray<Child<M>>): ReadonlyArray<Child<M>> => {
    const parts = typeof value === "string" ? withTlaPlus(value, { plain: true }) : value;
    return parts.length === 1 && typeof parts[0] === "string" ? parts : [el("span", { class: "ui-btn-label" }, parts)];
  };

  const button = (opts: ButtonOptions<M>): Node<M> => {
    if (opts.href !== undefined && opts.disabled === true) throw new Error("[ui] button: a link is never disabled; leave it out, or render a button");
    const described = describedByIds(opts.describedBy);
    const shared: Attrs = {
      class: cx("ui-btn", `ui-btn--${opts.variant}`, opts.class),
      ...(opts.id !== undefined ? { id: opts.id } : {}),
      ...(opts.ariaLabel !== undefined ? { "aria-label": opts.ariaLabel } : {}),
      ...(described !== undefined ? { "aria-describedby": described } : {}),
    };
    const content = buttonLabel(opts.label);
    if (opts.disabled === true) return el("button", { ...shared, type: "button", "aria-disabled": "true" }, content);
    return opts.href !== undefined ? el("a", { ...shared, href: opts.href }, content) : el("button", { ...shared, type: "button" }, content);
  };

  const link = (opts: LinkOptions<M>): Node<M> => {
    const external = opts.external ?? isExternalHref(opts.href);
    const labelNodes: ReadonlyArray<Child<M>> = typeof opts.label === "string" ? [opts.label] : opts.label;
    return el(
      "a",
      {
        class: cx("ui-link", external && "ui-link--external", opts.class),
        href: opts.href,
        ...(external ? { rel: "noopener" } : isSiteFile(opts.href) && opts.download === undefined ? { rel: "external" } : {}),
        ...(opts.current === true ? { "aria-current": "page" } : {}),
        ...(opts.download !== undefined ? { download: opts.download } : {}),
      },
      [...labelNodes, external ? icon("external", "ui-ext") : null, external && opts.saysExternal !== true ? srOnly([" (external)"]) : null],
    );
  };

  // ---------------------------------------------------------------------------------------------
  // Commands, code, terminals
  // ---------------------------------------------------------------------------------------------

  /**
   * One unit of a command: a box (`span.ui-cmd-arg`) that never breaks while it fits the row, so lines
   * break only between units. A URL or a path is one unit; wider than the row on its own (a long URL on
   * a phone), it breaks only after a `/`, and never right after the scheme: `https://` and the host are
   * a box of their own inside it, cut only when that alone is wider than the row.
   */
  const commandUnit = (text: string): Node<M> => {
    if (!text.includes("/")) return el("span", { class: "ui-cmd-arg" }, [text]);
    const runs = codeRuns(text, "/");
    const [first, gap, second] = runs;
    const scheme = first?.kind === "piece" && first.text.endsWith("://") && gap?.kind === "wbr" && second?.kind === "piece";
    return el("span", { class: "ui-cmd-arg" }, scheme ? [el("span", { class: "ui-cmd-host" }, runs.slice(0, 3).map(runNode)), ...runs.slice(3).map(runNode)] : runs.map(runNode));
  };

  /**
   * A command cut into units (DESIGN: commands wrap between arguments). An argument is a unit, and an
   * operator is one with the word after it (`| sh`, `&& ttla`): a pipe never ends a line and never
   * leaves `sh` alone on the next. The spaces between units stay real text, so the text content is the
   * command, character for character.
   */
  const commandUnits = (command: string): ReadonlyArray<Child<M>> => {
    const parts = command.split(/( +)/).filter((part) => part !== "");
    const out: Array<Child<M>> = [];
    for (let index = 0; index < parts.length; index++) {
      const part = parts[index] ?? "";
      if (/^ +$/.test(part)) {
        out.push(part);
      } else if (/^(\|\|?|&&)$/.test(part) && index + 2 < parts.length) {
        out.push(commandUnit(`${part}${parts[index + 1] ?? ""}${parts[index + 2] ?? ""}`));
        index += 2;
      } else {
        out.push(commandUnit(part));
      }
    }
    return out;
  };

  const commandRow = (opts: { readonly command: string; readonly prompt?: CommandPrompt; readonly class?: string }): Node<M> => {
    if (opts.command.includes("\n")) throw new Error("[ui] commandRow takes one line; use codeBlock for scripts");
    const prompt = opts.prompt ?? "$";
    return el("div", { class: cx("ui-cmd", opts.class), ...(prompt !== "$" ? { "data-prompt": prompt } : {}) }, [
      el("span", { class: "ui-cmd-prompt", "aria-hidden": "true" }, [prompt]),
      el("code", { class: "ui-cmd-text" }, commandUnits(opts.command)),
      copyButton({ text: opts.command, label: `Copy command: ${opts.command}` }),
    ]);
  };

  const highlight = (source: string, lang: Lang): ReadonlyArray<Child<M>> => tokenize(source, lang).map(token);

  const codeLine = (text: string, opts: { readonly lang: Lang; readonly mark?: boolean; readonly end?: ReadonlyArray<Child<M>> }): Node<M> =>
    el("span", { class: "ui-code-line", ...(opts.mark === true ? { "data-mark": "" } : {}) }, [...highlight(text, opts.lang), ...(opts.end ?? [])]);

  const codeLines = (lines: ReadonlyArray<ReadonlyArray<Token>>, opts: LineMarks): ReadonlyArray<Child<M>> => {
    const marks = new Set(opts.marks ?? []);
    const violated = new Map((opts.violated ?? []).map((v) => [v.line, v.note ?? "violated"] as const));
    const rows = codeRows(lines.length, opts.ranges);
    const shown = new Set(rows.flatMap((row) => (row.kind === "line" ? [row.n] : [])));
    for (const line of [...marks, ...violated.keys()]) {
      if (!Number.isInteger(line) || line < 1 || line > lines.length) {
        throw new Error(`[ui] code line mark ${line} is outside 1..${lines.length}`);
      }
      if (!shown.has(line)) throw new Error(`[ui] code line mark ${line} is not inside the shown ranges`);
    }
    return rows.map((row, index) => {
      const isLast = index === rows.length - 1;
      if (row.kind === "gap") {
        // Lines left out: a row of its own, read by no one and never selected or copied.
        return el("span", { class: "ui-code-line ui-code-gap", "aria-hidden": "true" }, [
          el("span", { class: opts.numbered === true ? "ui-code-ln" : "ui-code-gap-mark" }, ["⋯"]),
          isLast ? null : "\n",
        ]);
      }
      const n = row.n;
      const tokens = lines[n - 1] ?? [];
      const note = violated.get(n);
      const number = opts.numbered === true ? el("span", { class: "ui-code-ln", "aria-hidden": "true" }, [String(n)]) : null;
      // A violated line is a row the width of the visible region: the code, then its note. When the
      // two do not fit side by side (always below 640px), the note wraps onto its own row under the
      // code. It never sits over code.
      const content: ReadonlyArray<Child<M>> =
        note === undefined
          ? [number, ...tokens.map(token)]
          : [
              el("span", { class: "ui-code-vrow" }, [
                el("span", { class: "ui-code-src" }, [number, ...tokens.map(token)]),
                el("span", { class: "ui-code-flag" }, [note]),
              ]),
            ];
      return el(
        "span",
        {
          class: "ui-code-line",
          ...(marks.has(n) ? { "data-mark": "" } : {}),
          ...(note !== undefined ? { "data-violated": "" } : {}),
        },
        [...content, isLast ? null : "\n"],
      );
    });
  };

  const codeShell = (
    kind: "code" | "term",
    bar: ReadonlyArray<Child<M>>,
    regionLabel: string,
    body: ReadonlyArray<Child<M>>,
    lineCount: number,
    opts: { readonly flush?: boolean; readonly class?: string; readonly lang: string; readonly numbered?: boolean; readonly widestLine?: number; readonly barClass?: string },
  ): Node<M> =>
    el("div", { class: cx("ui-code", kind === "term" && "ui-term", opts.flush === true && "ui-code--flush", opts.class), "data-lang": opts.lang }, [
      bar.some((child) => child !== null) ? el("div", { class: cx("ui-code-bar", opts.barClass) }, bar) : null,
      el(
        "pre",
        {
          class: "ui-code-pre",
          tabindex: 0,
          role: "region",
          "aria-label": regionLabel,
          "data-scroll-region": "",
          vars: { "--lines": String(lineCount), "--ln-digits": opts.numbered === true ? String(String(opts.widestLine ?? lineCount).length) : "0" },
        },
        [el("code", { class: "ui-code-body" }, body)],
      ),
    ]);

  const codeBlock = (opts: CodeBlockOptions): Node<M> => {
    const source = splitBody(opts.code);
    const lines = highlightLines(source, opts.lang);
    const stats = rowStats(codeRows(lines.length, opts.ranges));
    const showTitle = opts.showTitle ?? true;
    return codeShell(
      "code",
      [showTitle ? el("span", { class: "ui-code-title" }, [opts.title]) : null, opts.copy === false ? null : copyButton({ text: source, label: `Copy ${opts.title}` })],
      opts.regionLabel ?? opts.title,
      codeLines(lines, opts),
      stats.count,
      { ...opts, lang: opts.lang, widestLine: stats.widest, barClass: showTitle ? undefined : "ui-code-bar--untitled" },
    );
  };

  const terminalBlock = (opts: TerminalBlockOptions): Node<M> => {
    const source = splitBody(opts.output);
    const lines = highlightLines(source, "text");
    const stats = rowStats(codeRows(lines.length, opts.ranges));
    return codeShell(
      "term",
      [
        el("span", { class: "ui-code-title" }, [el("span", { class: "ui-term-prompt", "aria-hidden": "true" }, ["$ "]), opts.command]),
        copyButton({ text: opts.command, label: `Copy command: ${opts.command}` }),
      ],
      opts.regionLabel ?? `Output of ${opts.command}`,
      codeLines(lines, opts),
      stats.count,
      { ...opts, lang: "text", widestLine: stats.widest },
    );
  };

  // ---------------------------------------------------------------------------------------------
  // Tables, lists, tags
  // ---------------------------------------------------------------------------------------------

  const cellChildren = (value: TableCell<M>): ReadonlyArray<Child<M>> => (typeof value === "string" ? [value] : value);

  const table = (opts: TableOptions<M>): Node<M> => {
    const width = opts.head.length;
    opts.rows.forEach((row, index) => {
      if (row.length !== width) throw new Error(`[ui] table "${opts.caption}" row ${index} has ${row.length} cells, head has ${width}`);
    });
    const stackMode = opts.mobile === "stack";
    const numeric = new Set(opts.numeric ?? []);
    const rowHeaders = opts.rowHeaders ?? true;
    const labelled = stackLabelColumns(opts, width, rowHeaders);
    // Reflowed tables keep their semantics explicitly (display changes can drop them).
    const role = (value: string): Attrs => (stackMode ? { role: value } : {});
    const numClass = (index: number): string | undefined => (numeric.has(index) ? "ui-num" : undefined);
    // A scrolling table shows its caption above the scroll region (so the caption never scrolls away
    // with a wide table); the real <caption> stays for assistive technology.
    const captionInside = stackMode;
    const tableEl = el("table", { ...role("table") }, [
      el("caption", { class: cx("ui-table-caption", (opts.captionHidden === true || !captionInside) && "sr-only") }, [opts.caption]),
      el("thead", { ...role("rowgroup") }, [
        el("tr", { ...role("row") }, opts.head.map((name, index) => el("th", { scope: "col", class: numClass(index), ...role("columnheader") }, cellChildren(name)))),
      ]),
      el(
        "tbody",
        { ...role("rowgroup") },
        opts.rows.map((row) =>
          el(
            "tr",
            { ...role("row") },
            row.map((value, index) => {
              const head = opts.head[index] ?? "";
              const header = typeof head === "string" ? head : textOf(head);
              const stackLabel: Attrs = stackMode && labelled.has(index) ? { "data-label": header } : {};
              return index === 0 && rowHeaders
                ? el("th", { scope: "row", class: numClass(index), ...stackLabel, ...role("rowheader") }, cellChildren(value))
                : el("td", { class: numClass(index), ...stackLabel, ...role("cell") }, cellChildren(value));
            }),
          ),
        ),
      ),
    ]);
    // Every table sits in a scroll region: a stacked table scrolls inside its own box at the widths where
    // it does not stack (WCAG 1.4.10: a wide table never scrolls the page); TrackOverflow keeps the tab
    // stop only while it overflows.
    return el("div", { class: cx("ui-table", opts.class), "data-mobile": opts.mobile }, [
      !captionInside && opts.captionHidden !== true ? el("p", { class: "ui-table-caption", "aria-hidden": "true" }, [opts.caption]) : null,
      el("div", { class: "ui-table-scroll", tabindex: 0, role: "region", "aria-label": opts.caption, "data-scroll-region": "" }, [tableEl]),
    ]);
  };

  const barTable = (opts: {
    readonly caption: string;
    readonly nameHeader: string;
    readonly valueHeader: string;
    readonly rows: ReadonlyArray<BarRow>;
    readonly class?: string;
  }): Node<M> => {
    if (opts.rows.length === 0) throw new Error(`[ui] barTable "${opts.caption}" has no rows`);
    if (opts.rows.filter((row) => row.ours === true).length > 1) throw new Error(`[ui] barTable "${opts.caption}" marks more than one row as ours`);
    for (const row of opts.rows) {
      if (!Number.isFinite(row.value) || row.value < 0) throw new Error(`[ui] barTable row "${row.name}" has value ${row.value}`);
    }
    const max = Math.max(...opts.rows.map((row) => row.value));
    if (max <= 0) throw new Error(`[ui] barTable "${opts.caption}": every value is 0`);
    // Below 640px the rows reflow (names above bars), so the table keeps its semantics explicitly.
    return el("div", { class: cx("ui-bars", opts.class) }, [
      el("table", { role: "table" }, [
        el("caption", { class: "ui-table-caption" }, [opts.caption]),
        el("thead", { class: "ui-bars-head", role: "rowgroup" }, [
          el("tr", { role: "row" }, [
            el("th", { scope: "col", role: "columnheader" }, [opts.nameHeader]),
            el("th", { scope: "col", role: "columnheader" }, [opts.valueHeader]),
          ]),
        ]),
        el(
          "tbody",
          { role: "rowgroup" },
          opts.rows.map((row) =>
            el("tr", { role: "row", ...(row.ours === true ? { "data-ours": "" } : {}) }, [
              el("th", { scope: "row", role: "rowheader" }, [row.name]),
              el("td", { role: "cell" }, [
                el("span", { class: "ui-bar", "aria-hidden": "true", vars: { "--bar": `${((row.value / max) * 100).toFixed(2)}%` } }),
                srOnly([row.valueText]),
              ]),
            ]),
          ),
        ),
      ]),
    ]);
  };

  const points = (
    items: ReadonlyArray<{ readonly lead: string | ReadonlyArray<Child<M>>; readonly body: ReadonlyArray<Child<M>> | string }>,
    attrs: Attrs = {},
  ): Node<M> =>
    el(
      "ul",
      { ...attrs, class: cx("ui-points", attrs.class) },
      items.map((item) =>
        el("li", {}, [
          el("strong", { class: "ui-points-lead" }, typeof item.lead === "string" ? [item.lead] : item.lead),
          " ",
          ...(typeof item.body === "string" ? [item.body] : item.body),
        ]),
      ),
    );

  const ruledList = (items: ReadonlyArray<ReadonlyArray<Child<M>>>, attrs: Attrs = {}): Node<M> =>
    el("ul", { ...attrs, class: cx("ui-ruled", attrs.class) }, items.map((item) => el("li", {}, item)));

  const tag = (text: string, variant: "default" | "violated" | "pass" = "default"): Node<M> =>
    el("span", { class: cx("ui-tag", variant !== "default" && `ui-tag--${variant}`) }, [text]);

  // ---------------------------------------------------------------------------------------------
  // Form controls
  // ---------------------------------------------------------------------------------------------

  const describedBy = (opts: FieldOptions): string | undefined => {
    const ids = [opts.hint !== undefined ? `${opts.id}-hint` : null, opts.error !== undefined ? `${opts.id}-error` : null].filter(
      (value): value is string => value !== null,
    );
    return ids.length > 0 ? ids.join(" ") : undefined;
  };

  const controlAria = (opts: FieldOptions): Attrs => ({
    ...(describedBy(opts) !== undefined ? { "aria-describedby": describedBy(opts) } : {}),
    ...(opts.error !== undefined ? { "aria-invalid": "true" } : {}),
    ...(opts.disabled === true ? { disabled: true, "aria-disabled": "true" } : {}),
    ...(opts.required === true ? { required: true } : {}),
  });

  const fieldShell = (opts: FieldOptions, control: Node<M>): Node<M> =>
    el("div", { class: cx("ui-field", opts.error !== undefined && "ui-field--invalid", opts.disabled === true && "ui-field--disabled", opts.class) }, [
      el("label", { class: "ui-field-label", for: opts.id }, [opts.label]),
      control,
      opts.hint !== undefined ? el("p", { class: "ui-field-hint", id: `${opts.id}-hint` }, [opts.hint]) : null,
      opts.error !== undefined ? el("p", { class: "ui-field-error", id: `${opts.id}-error` }, [opts.error]) : null,
    ]);

  const input = (opts: InputOptions): Node<M> =>
    fieldShell(
      opts,
      el("input", {
        class: cx("ui-input", opts.mono === true && "ui-input--mono"),
        id: opts.id,
        type: opts.type ?? "text",
        ...(opts.name !== undefined ? { name: opts.name } : {}),
        ...(opts.value !== undefined ? { value: opts.value } : {}),
        ...(opts.placeholder !== undefined ? { placeholder: opts.placeholder } : {}),
        ...(opts.autocomplete !== undefined ? { autocomplete: opts.autocomplete } : {}),
        ...controlAria(opts),
      }),
    );

  const select = (opts: SelectOptions): Node<M> => {
    if (!opts.options.some((option) => option.value === opts.value)) {
      throw new Error(`[ui] select "${opts.id}": value "${opts.value}" is not one of its options`);
    }
    return fieldShell(
      opts,
      el(
        "select",
        { class: "ui-select", id: opts.id, ...(opts.name !== undefined ? { name: opts.name } : {}), ...controlAria(opts) },
        opts.options.map((option) => el("option", { value: option.value, ...(option.value === opts.value ? { selected: true } : {}) }, [option.label])),
      ),
    );
  };

  const check = (type: "checkbox" | "radio", opts: CheckOptions<M>): Node<M> => {
    const described = describedByIds(opts.describedBy);
    return el("label", { class: cx("ui-check", opts.disabled === true && "ui-check--disabled"), for: opts.id }, [
      el("input", {
        class: `ui-check-input ui-${type}`,
        id: opts.id,
        type,
        ...(opts.name !== undefined ? { name: opts.name } : {}),
        ...(opts.value !== undefined ? { value: opts.value } : {}),
        ...(opts.checked ? { checked: true } : {}),
        ...(described !== undefined ? { "aria-describedby": described } : {}),
        ...(opts.disabled === true ? { disabled: true, "aria-disabled": "true" } : {}),
      }),
      el("span", { class: "ui-check-label" }, typeof opts.label === "string" ? [opts.label] : opts.label),
    ]);
  };

  const checkbox = (opts: CheckOptions<M>): Node<M> => check("checkbox", opts);

  const radio = (opts: RadioOptions): Node<M> => {
    if (!opts.options.some((option) => option.value === opts.value)) {
      throw new Error(`[ui] radio "${opts.name}": value "${opts.value}" is not one of its options`);
    }
    return el("fieldset", { class: "ui-radios" }, [
      el("legend", { class: "ui-field-label" }, [opts.legend]),
      ...opts.options.map((option) =>
        check("radio", {
          id: option.id,
          label: option.label,
          name: opts.name,
          value: option.value,
          checked: option.value === opts.value,
          ...(option.disabled === true ? { disabled: true } : {}),
        }),
      ),
    ]);
  };

  const range = (opts: RangeOptions): Node<M> =>
    fieldShell(
      opts,
      el("input", {
        class: "ui-range",
        id: opts.id,
        type: "range",
        min: String(opts.min),
        max: String(opts.max),
        step: String(opts.step ?? 1),
        value: String(opts.value),
        ...(opts.name !== undefined ? { name: opts.name } : {}),
        ...controlAria(opts),
      }),
    );

  const details = (opts: DetailsOptions<M>, children: ReadonlyArray<Child<M>>): Node<M> => {
    const summary = el("summary", { class: "ui-details-summary" }, [el("span", {}, [opts.summary]), el("span", { class: "ui-details-mark", "aria-hidden": "true" })]);
    const body = el("div", { class: "ui-details-body ui-flow" }, children);
    const { onToggle } = opts;
    if (onToggle === undefined) return el("details", { class: cx("ui-details", opts.class), ...(opts.open === true ? { open: true } : {}) }, [summary, body]);
    return h.details
      .attrs({ class: cx("ui-details", opts.class) })
      .open(opts.open === true)
      .on("toggle", ({ open }) => onToggle(open))
      .children(summary, body);
  };

  return {
    el, icon, srOnly, skipLink, liveRegion, cell, inkCell, cellRow, col, flow, actions, stack, heading, lead, small, label, prose, callout,
    codePieces, code, highlight, codeLine, kbd, tlaPlus, withTlaPlus, button, link, copyButton, commandRow, codeBlock, terminalBlock, table,
    barTable, points, ruledList, tag, input, select, checkbox, radio, range, details,
  };
};
