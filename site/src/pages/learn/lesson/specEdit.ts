/**
 * Edits a chapter's spec text by exact anchors. DOM-free (the Worker imports the lesson's data).
 *
 * An anchor is a run of whole lines that must occur exactly once in the spec. A line is inserted right
 * after it. A missing or repeated anchor throws: the lesson must never edit the wrong place quietly.
 */

/** One place a lesson writes a line: after `anchor` (whole lines, each ending in "\n"), indented by `indent`. */
export interface LineSlot {
  /** Whole lines of the spec, each with its trailing newline, that must occur exactly once. */
  readonly anchor: string;
  /** Text put before the reader's or the script's condition (`"  /\\ "`). */
  readonly prefix: string;
}

/** True when `text` holds a line break of any kind (a slot takes one line). */
export const hasLineBreak = (text: string): boolean => /[\r\n\u2028\u2029\u0085]/.test(text);

/** Where `anchor` ends in `spec`, after checking it occurs exactly once. */
export const anchorEnd = (spec: string, anchor: string): number => {
  if (anchor === "" || !anchor.endsWith("\n")) throw new Error(`[lesson] an anchor must be whole lines ending in a newline: ${JSON.stringify(anchor)}`);
  const first = spec.indexOf(anchor);
  if (first === -1) throw new Error(`[lesson] anchor not found in the spec: ${JSON.stringify(anchor)}`);
  if (spec.indexOf(anchor, first + 1) !== -1) throw new Error(`[lesson] anchor occurs more than once in the spec: ${JSON.stringify(anchor)}`);
  return first + anchor.length;
};

/** The spec with `prefix + condition` inserted as a new line after the slot's anchor. One line only. */
export const insertLine = (spec: string, slot: LineSlot, condition: string): string => {
  if (hasLineBreak(condition)) throw new Error(`[lesson] a condition is one line; got ${JSON.stringify(condition)}`);
  const at = anchorEnd(spec, slot.anchor);
  return `${spec.slice(0, at)}${slot.prefix}${condition}\n${spec.slice(at)}`;
};

/** The cfg without its INVARIANT lines (the same search, but it does not stop at the rule). */
export const withoutInvariants = (cfg: string): string => {
  const lines = cfg.split("\n");
  const kept = lines.filter((line) => !/^\s*INVARIANTS?\b/.test(line));
  if (kept.length === lines.length) throw new Error(`[lesson] the cfg has no INVARIANT line to drop:\n${cfg}`);
  return kept.join("\n");
};
