/**
 * The run the lesson starts on, and the worked example's run: chapter 2's sale as the real checker printed
 * it at build time (ch02.gen.ts). The start needs no check (the WASM is not loaded before the first tap).
 */
import { WORKED } from "./ch02.gen.ts";
import { counterexampleOf, type Run } from "./runs.ts";

/** The sale: the build-time counterexample (the worked example for readers without scripting, the sizers' numbers). */
export const workedSale = (): Run => counterexampleOf({ status: "invariant", exit_code: 12, trace_text: WORKED.saleTrace, violated_name: WORKED.saleViolated, elapsed_ms: 0 });

/** The start state of the sale, as a run of one state. */
export const startRun = (): Run => {
  const first = workedSale().steps[0];
  if (first === undefined) throw new Error("[lesson] the build-time sale has no start state");
  return { kind: "example", steps: [first], violatedAt: null, violated: null, status: null };
};
