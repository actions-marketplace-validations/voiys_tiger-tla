/**
 * The UI kit as pure functions returning trees (tree.ts). DOM-free and
 * Worker-safe. Every class used here is defined once in src/tokens.css;
 * pages compose these and never restyle them. See README.md for the API.
 */
import { highlightLines, tokenNode, type Lang, type Token } from "./highlight.ts";
import { cx, el, textOf, type Action, type Attrs, type Child, type UiElement, type UiNode } from "./tree.ts";

// ---------------------------------------------------------------------------------------------
// Icons (drawn on a 16px grid, 1px strokes, currentColor; always aria-hidden)
// ---------------------------------------------------------------------------------------------

export type IconName = "copy" | "check" | "external" | "sun" | "moon" | "search" | "menu" | "close";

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

export const icon = (name: IconName, className?: string): UiElement =>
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

export const srOnly = (children: ReadonlyArray<Child>, as: "span" | "p" | "h2" | "h3" = "span", attrs: Attrs = {}): UiElement =>
  el(as, { ...attrs, class: cx("sr-only", attrs.class) }, children);

/** The skip link. Must be the first focusable element of the page. */
export const skipLink = (target = "#page-host", label = "Skip to content"): UiElement =>
  el("a", { class: "ui-skip", href: target }, [label]);

/** A live region. The shell owns one polite `#ui-status` (copy results, route titles); add others sparingly. */
export const liveRegion = (opts: { readonly id: string; readonly politeness?: "polite" | "assertive" }): UiElement =>
  el("div", {
    id: opts.id,
    class: "sr-only",
    role: opts.politeness === "assertive" ? "alert" : "status",
    "aria-live": opts.politeness ?? "polite",
    "aria-atomic": "true",
  });

/** id of the shell's shared polite status region (behaviors.ts announces into it). */
export const STATUS_REGION_ID = "ui-status";

// ---------------------------------------------------------------------------------------------
// Frame: cells, rows, columns, stacks
// ---------------------------------------------------------------------------------------------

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

/** A cell: a section of the page closed by a 1px ink rule on top, inset padding, a 12-column grid inside. */
export const cell = (opts: CellOptions, children: ReadonlyArray<Child>): UiElement => {
  const as = opts.as ?? "div";
  if (as === "section" && opts.labelledBy === undefined && opts.label === undefined) {
    throw new Error("[ui] cell({ as: \"section\" }) needs labelledBy (its heading's id) or label");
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

/** The ink block: the one inverted cell per page (closing call to action, 404). */
export const inkCell = (opts: Omit<CellOptions, "tone">, children: ReadonlyArray<Child>): UiElement =>
  cell({ ...opts, tone: "ink" }, children);

/**
 * Cells side by side, meeting at 1px ink rules. Give each cell a `span` (they should sum to 12).
 * `quad`: four equal cells that go 2 by 2 at <= 1023 and stack at <= 639.
 */
export const cellRow = (cells: ReadonlyArray<UiElement>, opts: { readonly quad?: boolean; readonly class?: string } = {}): UiElement => {
  if (opts.quad === true && cells.length !== 4) throw new Error(`[ui] cellRow({ quad: true }) needs exactly 4 cells, got ${cells.length}`);
  if (opts.quad !== true) {
    const total = cells.reduce((sum, c) => sum + Number(/\bspan-(\d+)\b/.exec(c.attrs.class ?? "")?.[1] ?? 0), 0);
    if (total !== 12) throw new Error(`[ui] cellRow spans must sum to 12, got ${total}`);
  }
  return el("div", { class: cx("cell-row", opts.quad === true && "cell-row--quad", opts.class) }, cells);
};

/**
 * Places content on columns `from`..`to` (1-based, inclusive) of a cell's 12-column grid at >= 1024
 * (full width below). A column is a flow: its children get the vertical rhythm of DESIGN.md 3a.
 */
export const col = (from: Span, to: Span, children: ReadonlyArray<Child>, attrs: Attrs = {}): UiElement => {
  if (to < from) throw new Error(`[ui] col(${from}, ${to}): end before start`);
  return el("div", { ...attrs, class: cx(`c-${from}-${to}`, "ui-flow", attrs.class) }, children);
};

/**
 * A flow: children spaced by the rhythm table (label->heading 16, H1->lead 24, H2->body 24,
 * text->buttons or commands 32, command->command 8, paragraph->paragraph 16, code->note 12).
 * Put text in a flow (or a col); direct children of a cell are separated by 32px.
 */
export const flow = (children: ReadonlyArray<Child>, attrs: Attrs = {}): UiElement =>
  el("div", { ...attrs, class: cx("ui-flow", attrs.class) }, children);

/** A row of buttons (wraps; 16px apart). */
export const actions = (children: ReadonlyArray<Child>, attrs: Attrs = {}): UiElement =>
  el("div", { ...attrs, class: cx("ui-actions", attrs.class) }, children);

/** A vertical stack with a gap on the 8px scale (--s1..--s8: 4 8 16 24 32 48 64 96). */
export const stack = (gap: Gap, children: ReadonlyArray<Child>, attrs: Attrs = {}): UiElement =>
  el("div", { ...attrs, class: cx("ui-stack", `gap-${gap}`, attrs.class) }, children);

// ---------------------------------------------------------------------------------------------
// Type
// ---------------------------------------------------------------------------------------------

export type HeadingSize = "display" | "h1" | "h2" | "h3";

/** A heading. `size` sets the type role (defaults to the level's own); `id` is what sections reference. */
export const heading = (
  level: 1 | 2 | 3 | 4,
  children: ReadonlyArray<Child>,
  opts: {
    readonly id?: string;
    readonly size?: HeadingSize;
    readonly class?: string;
    /** A second line at the same size in --muted, part of the heading. */
    readonly second?: string;
  } = {},
): UiElement => {
  const size: HeadingSize = opts.size ?? (level === 1 ? "h1" : level === 2 ? "h2" : "h3");
  return el(`h${level}`, { class: cx(`ui-${size}`, opts.class), ...(opts.id !== undefined ? { id: opts.id } : {}) }, [
    ...children,
    opts.second !== undefined ? [" ", el("span", { class: "ui-heading-second" }, [opts.second])] : null,
  ]);
};

/** Lead paragraph: muted, 20/32. Wrap the product name in `strong` for ink 500. */
export const lead = (children: ReadonlyArray<Child>, attrs: Attrs = {}): UiElement =>
  el("p", { ...attrs, class: cx("ui-lead", attrs.class) }, children);

/** Small print: 14/20, muted. */
export const small = (children: ReadonlyArray<Child>, attrs: Attrs = {}): UiElement =>
  el("p", { ...attrs, class: cx("ui-small", attrs.class) }, children);

/** Label (eyebrow): mono 12/16 uppercase. Not a heading unless `as` says so. */
export const label = (
  children: ReadonlyArray<Child>,
  opts: { readonly as?: "p" | "span" | "h2" | "h3" | "div"; readonly tone?: "muted" | "ink"; readonly id?: string } = {},
): UiElement =>
  el(opts.as ?? "p", { class: cx("ui-label", opts.tone === "ink" && "ui-label--ink"), ...(opts.id !== undefined ? { id: opts.id } : {}) }, children);

/** Long-form text (docs, learn): 17/28, measure <= 68ch; styles its own headings, lists, code and tables. */
export const prose = (children: ReadonlyArray<Child>, attrs: Attrs = {}): UiElement =>
  el("div", { ...attrs, class: cx("ui-prose", attrs.class) }, children);

export type CalloutTone = "note" | "tip" | "important" | "warning";

/**
 * A callout: a note set apart by ink rules above and below, opened by its Label word ("Note",
 * "Warning"). `tone` is recorded as `data-kind` and changes no colour: a callout is not a warning light.
 */
export const callout = (opts: { readonly label: string; readonly tone?: CalloutTone; readonly class?: string }, children: ReadonlyArray<Child>): UiElement =>
  el("div", { class: cx("ui-callout ui-flow", opts.class), role: "note", "data-kind": opts.tone ?? "note" }, [label([opts.label], { as: "p" }), ...children]);

/** Inline code longer than this may wrap (only where `codePieces` allows); shorter code never does. */
export const INLINE_CODE_WRAP_AT = 30;

/**
 * Code text cut where a line may break: after a run of spaces, and after each character in
 * `breakAfter`. Each piece is a `span.ui-code-piece` that never breaks inside (so `--diff-trace`
 * never splits at its hyphen), joined by `<wbr>` (no text: copying gives the value back, character
 * for character). A piece longer than INLINE_CODE_WRAP_AT is `.ui-code-piece--long`, the last resort:
 * a box that moves to its own line first and, only if it is wider than the line, breaks where the
 * line ends (never preferring a hyphen) rather than overflow the page.
 */
export const codePieces = (value: string, breakAfter: string): ReadonlyArray<Child> => {
  const out: Array<string | UiElement> = [];
  const piece = (text: string): void => {
    if (text === "") return;
    out.push(el("span", { class: text.length > INLINE_CODE_WRAP_AT ? "ui-code-piece ui-code-piece--long" : "ui-code-piece" }, [text]));
  };
  const chars = Array.from(value);
  let current = "";
  chars.forEach((char, index) => {
    if (char === " ") {
      piece(current);
      current = "";
      const last = out[out.length - 1];
      if (typeof last === "string" && /^ +$/.test(last)) out[out.length - 1] = `${last} `;
      else out.push(" ");
      return;
    }
    current += char;
    // Break after the last of a run ("https://" breaks after the second slash, never between them).
    const next = chars[index + 1];
    if (breakAfter.includes(char) && (next === undefined || !breakAfter.includes(next))) {
      piece(current);
      current = "";
      out.push(el("wbr"));
    }
  });
  piece(current);
  // A <wbr> at the very end, or right before a space (already a break), adds nothing.
  return out.filter((node, index) => {
    if (typeof node === "string" || node.tag !== "wbr") return true;
    const next = out[index + 1];
    return next !== undefined && !(typeof next === "string" && /^ +$/.test(next));
  });
};

/**
 * Inline code (mono 0.875em, ink, no background). It never breaks at a hyphen: up to
 * INLINE_CODE_WRAP_AT characters it does not break at all; longer code may break only after a
 * space, `/`, `=` or `,` (`ui-inline-code--long`, cut by `codePieces`).
 */
export const code = (value: string): UiElement =>
  value.length > INLINE_CODE_WRAP_AT
    ? el("code", { class: "ui-inline-code ui-inline-code--long" }, codePieces(value, "/=,"))
    : el("code", { class: "ui-inline-code" }, [value]);

export const kbd = (value: string): UiElement => el("kbd", { class: "ui-kbd" }, [value]);

/**
 * "TLA" with a real superscript plus, set to sit like the ⁺ glyph (the Plex subset has no ⁺, which
 * would otherwise fall back to a system font). Reads as "TLA+".
 */
export const tlaPlus = (): UiElement => el("span", { class: "ui-tlaplus" }, ["TLA", el("sup", {}, ["+"])]);

/** Text with every "TLA⁺" turned into tlaPlus(), for strings that name it ("TLA⁺ Arena"). */
export const withTlaPlus = (value: string, opts: { readonly plain?: boolean } = {}): ReadonlyArray<Child> =>
  value
    // `plain: true` also takes "TLA+" written with an ordinary plus (not inside a longer word).
    .split(opts.plain === true ? /TLA⁺|TLA\+(?![\w+])/ : /TLA⁺/)
    .flatMap((part, index) => (index === 0 ? [part] : [tlaPlus(), part]))
    .filter((part) => part !== "");

// ---------------------------------------------------------------------------------------------
// Actions: buttons and links
// ---------------------------------------------------------------------------------------------

export interface ButtonOptions {
  /**
   * Text, or markup. A text label sets "TLA+" / "TLA⁺" with the raised plus (withTlaPlus, plain);
   * the accessible name stays "TLA+".
   */
  readonly label: string | ReadonlyArray<Child>;
  /**
   * solid: ink fill. line: 1px ink border. On an ink cell both invert. text: a quiet action, ink text
   * with the link underline and no box, still a 44px touch target ("View Markdown").
   */
  readonly variant: "solid" | "line" | "text";
  /** A link styled as a button. Omit for a `<button type="button">`. */
  readonly href?: string;
  readonly on?: Action;
  readonly ariaLabel?: string;
  readonly id?: string;
  readonly class?: string;
  /**
   * Off for now: `aria-disabled="true"` (it stays in the tab order, so its reason can be read) and
   * no click action. Drawn as a control that is off: solid soft rule, faint label. Buttons only.
   */
  readonly disabled?: boolean;
  /** ids of the text that says why it is off, or what it does (`aria-describedby`). */
  readonly describedBy?: string | ReadonlyArray<string>;
}

export const button = (opts: ButtonOptions): UiElement => {
  if (opts.href !== undefined && opts.on !== undefined) throw new Error("[ui] button: give href or on, not both");
  if (opts.href !== undefined && opts.disabled === true) throw new Error("[ui] button: a link is never disabled; leave it out, or render a button");
  const described = describedByIds(opts.describedBy);
  const shared: Attrs = {
    class: cx("ui-btn", `ui-btn--${opts.variant}`, opts.class),
    ...(opts.id !== undefined ? { id: opts.id } : {}),
    ...(opts.ariaLabel !== undefined ? { "aria-label": opts.ariaLabel } : {}),
    ...(described !== undefined ? { "aria-describedby": described } : {}),
  };
  const label = buttonLabel(opts.label);
  if (opts.disabled === true) return el("button", { ...shared, type: "button", "aria-disabled": "true" }, label);
  return opts.href !== undefined
    ? el("a", { ...shared, href: opts.href }, label)
    : el("button", { ...shared, type: "button", ...(opts.on !== undefined ? { on: { click: opts.on } } : {}) }, label);
};

/** A plain label stays one text node; markup goes in one span, so the flex button keeps its spaces. */
const buttonLabel = (value: string | ReadonlyArray<Child>): ReadonlyArray<Child> => {
  const parts = typeof value === "string" ? withTlaPlus(value, { plain: true }) : value;
  return parts.length === 1 && typeof parts[0] === "string" ? parts : [el("span", { class: "ui-btn-label" }, parts)];
};

/** True for absolute http(s) URLs (what gets the external treatment). */
export const isExternalHref = (href: string): boolean => /^https?:\/\//i.test(href);

export interface LinkOptions {
  readonly href: string;
  readonly label: ReadonlyArray<Child> | string;
  /** Defaults to isExternalHref(href). External links get a drawn ↗ and a hidden " (external)". */
  readonly external?: boolean;
  /** The label already says it leaves the site (e.g. "GitHub"): skip the hidden " (external)". */
  readonly saysExternal?: boolean;
  readonly class?: string;
  readonly current?: boolean;
  /** Ask the browser to save the target: `true`, or the file name to save it as. */
  readonly download?: string | true;
}

/** An ink link with a faint 1px underline (ink on hover). External: trailing ↗ (aria-hidden) + sr-only " (external)". */
export const link = (opts: LinkOptions): UiElement => {
  const external = opts.external ?? isExternalHref(opts.href);
  const labelNodes: ReadonlyArray<Child> = typeof opts.label === "string" ? [opts.label] : opts.label;
  return el(
    "a",
    {
      class: cx("ui-link", external && "ui-link--external", opts.class),
      href: opts.href,
      ...(external ? { rel: "noopener" } : {}),
      ...(opts.current === true ? { "aria-current": "page" } : {}),
      ...(opts.download !== undefined ? { download: opts.download } : {}),
    },
    [
      ...labelNodes,
      external ? icon("external", "ui-ext") : null,
      external && opts.saysExternal !== true ? srOnly([" (external)"]) : null,
    ],
  );
};

/** A copy button (44px square on touch, 32 inside a code title bar on desktop). Wired by behaviors.ts. */
export const copyButton = (opts: { readonly text: string; readonly label: string; readonly class?: string }): UiElement =>
  el(
    "button",
    { class: cx("ui-copy", opts.class), type: "button", "aria-label": opts.label, on: { click: ["copy", opts.text] } },
    [icon("copy", "ui-copy-idle"), icon("check", "ui-copy-done"), el("span", { class: "ui-copy-tip", "aria-hidden": "true" })],
  );

// ---------------------------------------------------------------------------------------------
// Commands, code, terminals
// ---------------------------------------------------------------------------------------------

/** One shell command on a panel row: `$` prompt (aria-hidden, never copied), wraps, separate copy button. */
/**
 * A command split into arguments: each argument is a `span.ui-cmd-arg` that does not break inside
 * (so `--diff-trace` never splits at a hyphen). Only an argument wider than the row breaks, and an
 * argument with a `/` (a URL, a path) breaks only after a `/` (`codePieces`).
 * The spaces between arguments stay real text, so the text content is the command, character for character.
 */
const commandArgs = (command: string): ReadonlyArray<Child> =>
  command
    .split(/( +)/)
    .filter((part) => part !== "")
    .map((part) => (/^ +$/.test(part) ? part : el("span", { class: "ui-cmd-arg" }, part.includes("/") ? codePieces(part, "/") : [part])));

/** The shell a command row is typed into: `$` (POSIX shells, the default) or `PS>` (PowerShell). */
export type CommandPrompt = "$" | "PS>";

export const commandRow = (opts: { readonly command: string; readonly prompt?: CommandPrompt; readonly class?: string }): UiElement => {
  if (opts.command.includes("\n")) throw new Error("[ui] commandRow takes one line; use codeBlock for scripts");
  const prompt = opts.prompt ?? "$";
  return el("div", { class: cx("ui-cmd", opts.class), ...(prompt !== "$" ? { "data-prompt": prompt } : {}) }, [
    el("span", { class: "ui-cmd-prompt", "aria-hidden": "true" }, [prompt]),
    el("code", { class: "ui-cmd-text" }, commandArgs(opts.command)),
    copyButton({ text: opts.command, label: `Copy command: ${opts.command}` }),
  ]);
};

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

/** The rows a block renders: every line, or the lines of `ranges` with a gap between ranges. */
type CodeRow = { readonly kind: "line"; readonly n: number } | { readonly kind: "gap" };

const codeRows = (count: number, ranges: LineMarks["ranges"]): ReadonlyArray<CodeRow> => {
  if (ranges === undefined) return Array.from({ length: count }, (_, index) => ({ kind: "line", n: index + 1 }) as const);
  if (ranges.length === 0) throw new Error("[ui] code ranges is empty; leave it out to show every line");
  const rows: Array<CodeRow> = [];
  let previous = 0;
  for (const [from, to] of ranges) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > count || from > to) {
      throw new Error(`[ui] code range [${from}, ${to}] is not inside 1..${count}`);
    }
    if (from <= previous + 1 && previous > 0) {
      throw new Error(`[ui] code range [${from}, ${to}] overlaps or touches the one before (ends at ${previous}); merge them`);
    }
    if (previous > 0) rows.push({ kind: "gap" });
    for (let n = from; n <= to; n += 1) rows.push({ kind: "line", n });
    previous = to;
  }
  return rows;
};

/** The rendered row count (`--lines`, for the block's height) and the widest line number shown. */
const rowStats = (rows: ReadonlyArray<CodeRow>): { readonly count: number; readonly widest: number } => ({
  count: rows.length,
  widest: rows.reduce((max, row) => (row.kind === "line" ? Math.max(max, row.n) : max), 0),
});

const codeLines = (lines: ReadonlyArray<ReadonlyArray<Token>>, opts: LineMarks): ReadonlyArray<UiNode> => {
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
    const content: ReadonlyArray<Child> =
      note === undefined
        ? [number, ...tokens.map(tokenNode)]
        : [
            el("span", { class: "ui-code-vrow" }, [
              el("span", { class: "ui-code-src" }, [number, ...tokens.map(tokenNode)]),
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

/** Lines in a code body, without the trailing empty line a final "\n" would make. */
const splitBody = (code: string): string => (code.endsWith("\n") ? code.slice(0, -1) : code);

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

const codeShell = (
  kind: "code" | "term",
  bar: ReadonlyArray<Child>,
  regionLabel: string,
  body: ReadonlyArray<UiNode>,
  lineCount: number,
  opts: { readonly flush?: boolean; readonly class?: string; readonly lang: string; readonly numbered?: boolean; readonly widestLine?: number; readonly barClass?: string },
): UiElement =>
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

/** A titled code block with syntax highlighting, optional line marks and a copy button. */
export const codeBlock = (opts: CodeBlockOptions): UiElement => {
  const source = splitBody(opts.code);
  const lines = highlightLines(source, opts.lang);
  const stats = rowStats(codeRows(lines.length, opts.ranges));
  const showTitle = opts.showTitle ?? true;
  return codeShell(
    "code",
    [
      showTitle ? el("span", { class: "ui-code-title" }, [opts.title]) : null,
      opts.copy === false ? null : copyButton({ text: source, label: `Copy ${opts.title}` }),
    ],
    opts.regionLabel ?? opts.title,
    codeLines(lines, opts),
    stats.count,
    { ...opts, lang: opts.lang, widestLine: stats.widest, barClass: showTitle ? undefined : "ui-code-bar--untitled" },
  );
};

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

/** Terminal output: same frame as a code block, the title bar says the command (copyable). */
export const terminalBlock = (opts: TerminalBlockOptions): UiElement => {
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

export type TableCell = string | ReadonlyArray<Child>;

export interface TableOptions {
  readonly caption: string;
  /** Visually hide the caption (it stays the table's name). */
  readonly captionHidden?: boolean;
  /** Column heads: text, or markup (`[code("--flag"), " value"]`). */
  readonly head: ReadonlyArray<TableCell>;
  readonly rows: ReadonlyArray<ReadonlyArray<TableCell>>;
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

const cellChildren = (value: TableCell): ReadonlyArray<Child> => (typeof value === "string" ? [value] : value);

/** The 0-based columns whose stacked cells print their label (see `TableOptions.stackLabels`). */
const stackLabelColumns = (opts: TableOptions, width: number, rowHeaders: boolean): ReadonlySet<number> => {
  const setting = opts.stackLabels;
  const afterFirst = (): ReadonlyArray<number> => Array.from({ length: Math.max(0, width - 1) }, (_, index) => index + 1);
  if (setting === undefined) return new Set(width <= 2 ? [] : afterFirst());
  if (setting === false) return new Set();
  if (setting === true) return new Set(afterFirst());
  for (const index of setting) {
    if (!Number.isInteger(index) || index < 0 || index >= width) {
      throw new Error(`[ui] table "${opts.caption}" stackLabels names column ${index}, the table has ${width}`);
    }
    if (index === 0 && rowHeaders) {
      throw new Error(`[ui] table "${opts.caption}" stackLabels names column 0, which is the row's title (pass rowHeaders: false to label it)`);
    }
  }
  return new Set(setting);
};

export const table = (opts: TableOptions): UiElement => {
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
            const header = typeof head === "string" ? head : textOf(el("span", {}, head));
            const stackLabel: Attrs = stackMode && labelled.has(index) ? { "data-label": header } : {};
            return index === 0 && rowHeaders
              ? el("th", { scope: "row", class: numClass(index), ...stackLabel, ...role("rowheader") }, cellChildren(value))
              : el("td", { class: numClass(index), ...stackLabel, ...role("cell") }, cellChildren(value));
          }),
        ),
      ),
    ),
  ]);
  return el("div", { class: cx("ui-table", opts.class), "data-mobile": opts.mobile }, [
    !captionInside && opts.captionHidden !== true ? el("p", { class: "ui-table-caption", "aria-hidden": "true" }, [opts.caption]) : null,
    stackMode
      ? tableEl
      : el("div", { class: "ui-table-scroll", tabindex: 0, role: "region", "aria-label": opts.caption, "data-scroll-region": "" }, [tableEl]),
  ]);
};

export interface BarRow {
  readonly name: string;
  /** The quantity the bar is drawn from (any unit; bars are relative to the largest). */
  readonly value: number;
  /** The value as text for screen readers, with its unit (e.g. fmt.seconds(n)). Never drawn. */
  readonly valueText: string;
  /** The one row that is ours: a solid ink bar. */
  readonly ours?: boolean;
}

/**
 * A bar table: a real <table> (caption, a name per row, the value as visually hidden text) where
 * each row draws a 12px bar whose width is its share of the largest value. No numeral is drawn.
 * Ours is solid --ink; the others are --panel with a 1px --rule outline. Names sit above the bars
 * below 640px.
 */
export const barTable = (opts: {
  readonly caption: string;
  readonly nameHeader: string;
  readonly valueHeader: string;
  readonly rows: ReadonlyArray<BarRow>;
  readonly class?: string;
}): UiElement => {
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

/** Definition list: an ink 500 lead-in, then muted elaboration. */
export const points = (
  items: ReadonlyArray<{ readonly lead: string | ReadonlyArray<Child>; readonly body: ReadonlyArray<Child> | string }>,
  attrs: Attrs = {},
): UiElement =>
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

/** A ruled list (install methods, links): rows separated by soft rules. */
export const ruledList = (items: ReadonlyArray<ReadonlyArray<Child>>, attrs: Attrs = {}): UiElement =>
  el("ul", { ...attrs, class: cx("ui-ruled", attrs.class) }, items.map((item) => el("li", {}, item)));

/** Status tag: mono 12 uppercase, 1px border, 24px tall. Violated/pass also carry the word itself. */
export const tag = (text: string, variant: "default" | "violated" | "pass" = "default"): UiElement =>
  el("span", { class: cx("ui-tag", variant !== "default" && `ui-tag--${variant}`) }, [text]);

// ---------------------------------------------------------------------------------------------
// Figure plate placeholder
// ---------------------------------------------------------------------------------------------

export interface PlatePlaceholderOptions {
  /** "Fig 1". */
  readonly fig: string;
  readonly title: string;
  /** The art's viewBox, e.g. "0 0 640 420": the stage reserves exactly this ratio. */
  readonly viewBox: string;
  readonly hint: string;
  readonly readout: string;
  /** Step count text shown under the stage ("Step 1 of 8"). */
  readonly stepText: string;
  readonly caption: string;
  readonly keys?: ReadonlyArray<string>;
}

/**
 * @deprecated No page uses it any more (figures now hold their own box while they load); it stays for one
 * round because tests import it. Do not build on it.
 *
 * The exact box of a figure card (src/figures/runtime/chrome.ts, non-interactive form) with an empty stage
 * of the art's aspect ratio, so swapping in the real card shifts nothing. Same classes, same text slots.
 */
export const platePlaceholder = (opts: PlatePlaceholderOptions): UiElement => {
  const parts = opts.viewBox.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n)) || (parts[2] ?? 0) <= 0 || (parts[3] ?? 0) <= 0) {
    throw new Error(`[ui] platePlaceholder viewBox "${opts.viewBox}" is not "minX minY width height"`);
  }
  return el("figure", { class: "iso fig-root ui-plate-placeholder", "data-placeholder": "", "aria-busy": "true" }, [
    el("div", { class: "iso-plate fig-plate" }, [
      el("div", { class: "fig-head" }, [el("span", { class: "fig-label" }, [opts.fig]), el("span", { class: "fig-title" }, [opts.title])]),
      el("div", { class: "fig-stage" }, [el("svg", { class: "iso-svg", viewBox: opts.viewBox, "aria-hidden": "true", focusable: "false" })]),
      el("div", { class: "fig-foot" }, [el("span", { class: "fig-hint" }, [opts.hint]), el("span", { class: "fig-readout" }, [opts.readout])]),
      el("div", { class: "fig-controls fig-controls-static" }, [el("span", { class: "fig-stepcount" }, [opts.stepText])]),
    ]),
    el("figcaption", { class: "fig-caption" }, [
      opts.keys !== undefined && opts.keys.length > 0 ? el("ul", { class: "fig-keys" }, opts.keys.map((key) => el("li", {}, [key]))) : null,
      el("p", {}, [opts.caption]),
    ]),
  ]);
};

// ---------------------------------------------------------------------------------------------
// Form controls (DESIGN.md 3a): 44px tall, --rule borders, hover --panel, the standard focus ring,
// disabled = --faint text + solid --rule-soft border, invalid = --signal border + a text message.
// ---------------------------------------------------------------------------------------------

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

const fieldShell = (opts: FieldOptions, control: UiElement): UiElement =>
  el("div", { class: cx("ui-field", opts.error !== undefined && "ui-field--invalid", opts.disabled === true && "ui-field--disabled", opts.class) }, [
    el("label", { class: "ui-field-label", for: opts.id }, [opts.label]),
    control,
    opts.hint !== undefined ? el("p", { class: "ui-field-hint", id: `${opts.id}-hint` }, [opts.hint]) : null,
    opts.error !== undefined ? el("p", { class: "ui-field-error", id: `${opts.id}-error` }, [opts.error]) : null,
  ]);

export interface InputOptions extends FieldOptions {
  readonly type?: "text" | "search" | "email" | "url" | "number";
  readonly name?: string;
  readonly value?: string;
  readonly placeholder?: string;
  readonly autocomplete?: string;
  readonly mono?: boolean;
  /** Foldkit action name receiving the value on every input event. */
  readonly onInput?: string;
}

export const input = (opts: InputOptions): UiElement =>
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
      ...(opts.onInput !== undefined ? { on: { input: opts.onInput } } : {}),
      ...controlAria(opts),
    }),
  );

export interface SelectOptions extends FieldOptions {
  readonly name?: string;
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  readonly value: string;
  /** Foldkit action name receiving the chosen value. */
  readonly onChange?: string;
}

export const select = (opts: SelectOptions): UiElement => {
  if (!opts.options.some((option) => option.value === opts.value)) {
    throw new Error(`[ui] select "${opts.id}": value "${opts.value}" is not one of its options`);
  }
  return fieldShell(
    opts,
    el(
      "select",
      {
        class: "ui-select",
        id: opts.id,
        ...(opts.name !== undefined ? { name: opts.name } : {}),
        ...(opts.onChange !== undefined ? { on: { change: opts.onChange } } : {}),
        ...controlAria(opts),
      },
      opts.options.map((option) => el("option", { value: option.value, ...(option.value === opts.value ? { selected: true } : {}) }, [option.label])),
    ),
  );
};

export interface CheckOptions {
  readonly id: string;
  /** Text, or markup when the label is code (`[code("--diff-trace")]`). */
  readonly label: string | ReadonlyArray<Child>;
  readonly name?: string;
  readonly value?: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  /** ids of the text that describes the control (a hint, an error): its `aria-describedby`. Empty ids are dropped. */
  readonly describedBy?: string | ReadonlyArray<string>;
  /** Foldkit action on click (the arg should carry the next state, e.g. ["toggle-fixed", "on"]). */
  readonly on?: Action;
}

const describedByIds = (value: string | ReadonlyArray<string> | undefined): string | undefined => {
  if (value === undefined) return undefined;
  const ids = (typeof value === "string" ? value.split(/\s+/) : value).filter((id) => id !== "");
  for (const id of ids) {
    if (/\s/.test(id)) throw new Error(`[ui] describedBy id "${id}" has whitespace; pass ids as separate entries`);
  }
  return ids.length > 0 ? ids.join(" ") : undefined;
};

const check = (type: "checkbox" | "radio", opts: CheckOptions): UiElement =>
  el("label", { class: cx("ui-check", opts.disabled === true && "ui-check--disabled"), for: opts.id }, [
    el("input", {
      class: `ui-check-input ui-${type}`,
      id: opts.id,
      type,
      ...(opts.name !== undefined ? { name: opts.name } : {}),
      ...(opts.value !== undefined ? { value: opts.value } : {}),
      ...(opts.checked ? { checked: true } : {}),
      ...(describedByIds(opts.describedBy) !== undefined ? { "aria-describedby": describedByIds(opts.describedBy) } : {}),
      ...(opts.disabled === true ? { disabled: true, "aria-disabled": "true" } : {}),
      ...(opts.on !== undefined ? { on: { click: opts.on } } : {}),
    }),
    el("span", { class: "ui-check-label" }, typeof opts.label === "string" ? [opts.label] : opts.label),
  ]);

export const checkbox = (opts: CheckOptions): UiElement => check("checkbox", opts);

/** A radio group in a fieldset with a visible legend. */
export const radio = (opts: {
  readonly name: string;
  readonly legend: string;
  readonly value: string;
  readonly options: ReadonlyArray<{ readonly id: string; readonly value: string; readonly label: string; readonly disabled?: boolean }>;
  readonly on?: (value: string) => Action;
}): UiElement => {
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
        ...(opts.on !== undefined ? { on: opts.on(option.value) } : {}),
      }),
    ),
  ]);
};

export interface RangeOptions extends FieldOptions {
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly value: number;
  readonly name?: string;
  readonly onInput?: string;
}

export const range = (opts: RangeOptions): UiElement =>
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
      ...(opts.onInput !== undefined ? { on: { input: opts.onInput } } : {}),
      ...controlAria(opts),
    }),
  );

/** A disclosure: summary row 44px with a drawn +/-, content below. */
export const details = (opts: { readonly summary: string; readonly open?: boolean; readonly class?: string }, children: ReadonlyArray<Child>): UiElement =>
  el("details", { class: cx("ui-details", opts.class), ...(opts.open === true ? { open: true } : {}) }, [
    el("summary", { class: "ui-details-summary" }, [el("span", {}, [opts.summary]), el("span", { class: "ui-details-mark", "aria-hidden": "true" })]),
    el("div", { class: "ui-details-body ui-flow" }, children),
  ]);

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
 * (static content); with `action` each tab click is a Foldkit action and the page owns `selected`.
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
