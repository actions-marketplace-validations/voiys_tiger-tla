/**
 * The kit's rules that need no elements: what a link is, which rows a code block shows, how inline
 * code is cut into pieces, which stacked cells carry a label, how `describedBy` ids are joined.
 */
import { isClientRoutablePath } from "../../../contracts.ts";
import { INLINE_CODE_WRAP_AT, type LineMarks, type TableOptions } from "./options.ts";

/**
 * A same-site URL that is a file or an endpoint, not a page (`/skill.md`, `/llms.txt`, `/install.sh`,
 * `/api/…`): its link carries `rel="external"`, so the app's router lets the browser load it.
 */
export const isSiteFile = (href: string): boolean => {
  if (!href.startsWith("/") || href.startsWith("//")) return false;
  const path = href.split(/[?#]/, 1)[0] ?? "";
  return !isClientRoutablePath(path);
};

/** True for absolute http(s) URLs (what gets the external treatment). */
export const isExternalHref = (href: string): boolean => /^https?:\/\//i.test(href);

/** The rows a block draws: every line, or the lines of `ranges` with a gap between ranges. */
export type CodeRow = { readonly kind: "line"; readonly n: number } | { readonly kind: "gap" };

export const codeRows = (count: number, ranges: LineMarks["ranges"]): ReadonlyArray<CodeRow> => {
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

/** The drawn row count (`--lines`, for the block's height) and the widest line number shown. */
export const rowStats = (rows: ReadonlyArray<CodeRow>): { readonly count: number; readonly widest: number } => ({
  count: rows.length,
  widest: rows.reduce((max, row) => (row.kind === "line" ? Math.max(max, row.n) : max), 0),
});

/** Lines in a code body, without the trailing empty line a final "\n" would make. */
export const splitBody = (code: string): string => (code.endsWith("\n") ? code.slice(0, -1) : code);

/** A run of inline code: a piece that never breaks inside, a run of spaces, or a break opportunity. */
export type CodeRun = { readonly kind: "piece"; readonly text: string; readonly long: boolean } | { readonly kind: "space"; readonly text: string } | { readonly kind: "wbr" };

/**
 * Code text cut where a line may break: after a run of spaces, and after each character in
 * `breakAfter` (a run of such characters breaks after its last one: "https://" breaks after the second
 * slash, never between them). A piece longer than INLINE_CODE_WRAP_AT is `long`. A break at the very
 * end, or right before a space (already a break), adds nothing.
 */
export const codeRuns = (value: string, breakAfter: string): ReadonlyArray<CodeRun> => {
  const out: Array<CodeRun> = [];
  const piece = (text: string): void => {
    if (text !== "") out.push({ kind: "piece", text, long: text.length > INLINE_CODE_WRAP_AT });
  };
  const chars = Array.from(value);
  let current = "";
  chars.forEach((char, index) => {
    if (char === " ") {
      piece(current);
      current = "";
      const last = out[out.length - 1];
      if (last?.kind === "space") out[out.length - 1] = { kind: "space", text: `${last.text} ` };
      else out.push({ kind: "space", text: " " });
      return;
    }
    current += char;
    const next = chars[index + 1];
    if (breakAfter.includes(char) && (next === undefined || !breakAfter.includes(next))) {
      piece(current);
      current = "";
      out.push({ kind: "wbr" });
    }
  });
  piece(current);
  return out.filter((run, index) => {
    if (run.kind !== "wbr") return true;
    const next = out[index + 1];
    return next !== undefined && next.kind !== "space";
  });
};

/** The 0-based columns whose stacked cells print their label (see `TableOptions.stackLabels`). */
export const stackLabelColumns = (opts: Pick<TableOptions, "stackLabels" | "caption">, width: number, rowHeaders: boolean): ReadonlySet<number> => {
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

/** `describedBy` ids joined for `aria-describedby`; empty ids drop out, an id with whitespace is an error. */
export const describedByIds = (value: string | ReadonlyArray<string> | undefined): string | undefined => {
  if (value === undefined) return undefined;
  const ids = (typeof value === "string" ? value.split(/\s+/) : value).filter((id) => id !== "");
  for (const id of ids) {
    if (/\s/.test(id)) throw new Error(`[ui] describedBy id "${id}" has whitespace; pass ids as separate entries`);
  }
  return ids.length > 0 ? ids.join(" ") : undefined;
};
