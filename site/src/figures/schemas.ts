/**
 * Pure figure Schemas and ids, with no import of `manifest.gen.ts` or the figure runtime: pages that
 * lazy-load `FigureHost` (like `/playground` and `/docs`) can keep figure state in their Model without
 * pulling the figure runtime into their cold load.
 */
import { Schema } from "effect";

export type FigureId = "lease" | "checker" | "oracle" | "oversell" | "ticket";
export const FIGURE_IDS: ReadonlyArray<FigureId> = ["lease", "checker", "oracle", "oversell", "ticket"];
export const isFigureId = (value: string): value is FigureId => (FIGURE_IDS as ReadonlyArray<string>).includes(value);

export const FigureIdSchema = Schema.Literals(FIGURE_IDS as readonly [FigureId, ...FigureId[]]);

/** runtime/types.ts `Trace` as data: a run the page shows (`traceFromLive`, a lesson's `traceOfRun`). */
export const FigureTraceSchema = Schema.Struct({
  id: Schema.String,
  spec: Schema.String,
  verdict: Schema.Literals(["ok", "invariant", "deadlock", "property", "diverged"]),
  violated: Schema.NullOr(Schema.String),
  violatedAtStep: Schema.NullOr(Schema.Number),
  states: Schema.Array(
    Schema.Struct({
      step: Schema.Number,
      action: Schema.NullOr(Schema.String),
      changed: Schema.Array(Schema.String),
      vars: Schema.Record(Schema.String, Schema.String),
    }),
  ),
  totals: Schema.Struct({ generated: Schema.Number, distinct: Schema.Number, depth: Schema.Number, levelCounts: Schema.Array(Schema.Number) }),
  purpose: Schema.Literals(["counterexample", "witness", "pass"]),
});
