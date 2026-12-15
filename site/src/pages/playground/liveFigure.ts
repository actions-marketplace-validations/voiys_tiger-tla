/**
 * A check's figure: the example's drawing fed by the run, when the run has a path the drawing can play.
 * Pure (no DOM), so every status the checker can answer is tested by name (liveFigure.test.ts).
 *
 * - Only a broken rule with a trace feeds the figure: `invariant`, `deadlock` and `property` with a
 *   `trace_text` (the statuses the figures' trace reader takes, src/figures/runtime/trace.ts). Every other
 *   status (a pass, a parse or config error, an assumption, a runtime error, one this page has never
 *   heard of) has no figure: the result pane says what happened.
 * - A trace the figures' reader cannot read is the figure's own line in its place ("unparsed"), never a
 *   throw: the result and the trace table stand without it.
 */
import { isFigureId, isFigureReady } from "../../figures/parts.ts";
import { traceFromLive, type CheckResult } from "../../figures/runtime/trace.ts";
import type { FigureState } from "./model.ts";

/** The statuses whose run is a path to a broken rule the figures can play. */
export const FIGURE_STATUSES: ReadonlySet<string> = new Set(["invariant", "deadlock", "property"]);

/** Which example's drawing a run may feed, and whether it is the version with the bug or the fixed one. */
export interface FigureRun {
  readonly id: string;
  readonly kind: "buggy" | "fixed";
}

export const figureOf = (figure: FigureRun | null, result: CheckResult): FigureState | null => {
  if (figure === null || !isFigureId(figure.id) || !isFigureReady(figure.id)) return null;
  if (!FIGURE_STATUSES.has(result.status) || (result.trace_text ?? "").trim() === "") return null;
  try {
    return { status: "shown", id: figure.id, live: traceFromLive(figure.id, figure.kind, result) };
  } catch (error) {
    console.warn(`[playground] the ${figure.id} figure cannot read this run's trace: ${error instanceof Error ? error.message : String(error)}`);
    return { status: "unparsed", id: figure.id };
  }
};
