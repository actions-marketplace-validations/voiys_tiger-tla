/**
 * Runs: the sequences of states a lesson plays. DOM-free.
 *
 * A run is always read from a real check result: either the counterexample the checker printed
 * (`trace_text`), or a path chosen in the state graph it returned (an example, never a pass drawn as a
 * path). Values keep the checker's spelling (`"buying"`, `-1`).
 */
import type { WasmCheckResult } from "../../../contracts.ts";
import { parseTraceText } from "../../../figures/runtime/trace.ts";
import type { Trace, TraceState } from "../../../figures/runtime/types.ts";
import { outgoingEdges, parseStateText } from "../engine/spec.ts";

export type Vars = Readonly<Record<string, string>>;

export interface RunStep {
  /** The step that led here; null for the start state. */
  readonly action: string | null;
  readonly vars: Vars;
}

export interface Run {
  /** "counterexample": what the checker printed for a broken rule. "example": one path in the graph. */
  readonly kind: "counterexample" | "example";
  readonly steps: ReadonlyArray<RunStep>;
  /** Index of the state that breaks the rule (counterexamples only). */
  readonly violatedAt: number | null;
  /** The rule the checker named (counterexamples only). */
  readonly violated: string | null;
  /** The checker's status for a counterexample ("invariant", "deadlock", ...); null for an example. */
  readonly status: "invariant" | "deadlock" | "property" | null;
}

/** Statuses that come with a counterexample trace. */
export const COUNTEREXAMPLE_STATUSES: ReadonlySet<string> = new Set(["invariant", "deadlock", "property"]);

/** The counterexample the checker printed. Throws if the result has none. */
export const counterexampleOf = (result: WasmCheckResult): Run => {
  if (!COUNTEREXAMPLE_STATUSES.has(result.status)) throw new Error(`[lesson] the checker said "${result.status}", which has no counterexample`);
  const text = result.trace_text ?? "";
  if (text.trim() === "") throw new Error(`[lesson] the checker said "${result.status}" but printed no trace`);
  const states = parseTraceText(text);
  return {
    kind: "counterexample",
    steps: states.map((state) => ({ action: state.action, vars: state.vars })),
    violatedAt: states.length - 1,
    violated: result.violated_name ?? null,
    status: result.status as "invariant" | "deadlock" | "property",
  };
};

/** The states and edges of a result's graph, checked for shape. Throws when the result has no usable graph. */
const graphOf = (result: WasmCheckResult): NonNullable<WasmCheckResult["graph"]> => {
  const graph = result.graph;
  if (graph === undefined) throw new Error("[lesson] the check result has no state graph (run it with graph: true)");
  if ((result.states_text?.length ?? -1) !== graph.state_count) throw new Error(`[lesson] the graph has ${graph.state_count} states but ${result.states_text?.length ?? 0} printed`);
  if (graph.init_indices.length === 0) throw new Error("[lesson] the graph has no start state");
  return graph;
};

const varsAt = (result: WasmCheckResult, index: number): Vars => parseStateText(result.states_text?.[index] ?? "");

/**
 * A path in the result's graph from a start state: follow `prefer` (action names) as far as the graph
 * has those edges, and return it if it ends in a state `goal` accepts. Otherwise the shortest path
 * (breadth first, edges in the checker's order) to any state `goal` accepts. Null when no reachable
 * state is a goal. Every step is a real edge of the graph.
 */
export const exampleIn = (result: WasmCheckResult, prefer: ReadonlyArray<string>, goal: (vars: Vars) => boolean): Run | null => {
  const graph = graphOf(result);
  const start = graph.init_indices[0] ?? -1;
  const toRun = (path: ReadonlyArray<{ readonly index: number; readonly action: string | null }>): Run => ({
    kind: "example",
    steps: path.map((link) => ({ action: link.action, vars: varsAt(result, link.index) })),
    violatedAt: null,
    violated: null,
    status: null,
  });

  const preferred: Array<{ index: number; action: string | null }> = [{ index: start, action: null }];
  for (const name of prefer) {
    const here = preferred[preferred.length - 1]?.index ?? start;
    const edge = outgoingEdges(result, here).find((candidate) => candidate.action === name);
    if (edge === undefined) break;
    preferred.push({ index: edge.to, action: name });
  }
  const last = preferred[preferred.length - 1];
  if (last !== undefined && goal(varsAt(result, last.index))) return toRun(preferred);

  const parent = new Map<number, { readonly from: number; readonly action: string }>();
  const seen = new Set<number>(graph.init_indices);
  const queue = [...graph.init_indices];
  for (let head = 0; head < queue.length; head += 1) {
    const index = queue[head] ?? -1;
    if (goal(varsAt(result, index))) {
      const path: Array<{ index: number; action: string | null }> = [];
      for (let at: number | undefined = index; at !== undefined; ) {
        const link = parent.get(at);
        path.unshift({ index: at, action: link?.action ?? null });
        at = link?.from;
      }
      return toRun(path);
    }
    for (const edge of outgoingEdges(result, index)) {
      if (seen.has(edge.to)) continue;
      seen.add(edge.to);
      parent.set(edge.to, { from: index, action: edge.action });
      queue.push(edge.to);
    }
  }
  return null;
};

/** The actions the graph allows from the state `vars` (found by its printed values). Throws if the state is not in the graph. */
export const movesFrom = (result: WasmCheckResult, vars: Vars): ReadonlyArray<string> => {
  graphOf(result);
  const key = JSON.stringify(Object.entries(vars).sort());
  const index = (result.states_text ?? []).findIndex((text) => JSON.stringify(Object.entries(parseStateText(text)).sort()) === key);
  if (index === -1) throw new Error(`[lesson] state ${key} is not in the checker's graph`);
  return outgoingEdges(result, index).map((edge) => edge.action);
};

/** Number of leading steps two runs share (same action and same values). */
export const sharedPrefix = (a: ReadonlyArray<RunStep>, b: ReadonlyArray<RunStep>): number => {
  let count = 0;
  while (count < a.length && count < b.length) {
    const x = a[count];
    const y = b[count];
    if (x === undefined || y === undefined || x.action !== y.action || JSON.stringify(x.vars) !== JSON.stringify(y.vars)) break;
    count += 1;
  }
  return count;
};

/**
 * The run as a figure Trace (src/figures/runtime/types.ts), so `modelFromTrace(FIGURE, trace)` draws it.
 * A counterexample may be red on its last state; an example is a witness and is never red.
 */
export const traceOfRun = (run: Run, figure: string, spec: string, kind: "buggy" | "fixed"): Trace => {
  let previous: Vars | null = null;
  const states: Array<TraceState> = run.steps.map((step, index) => {
    const before = previous;
    previous = step.vars;
    return {
      step: index,
      action: step.action,
      changed: before === null ? [] : Object.keys(step.vars).filter((name) => step.vars[name] !== before[name]),
      vars: step.vars,
    };
  });
  return {
    id: `${figure}.${kind}-live`,
    spec,
    verdict: run.status ?? "ok",
    violated: run.violated,
    violatedAtStep: run.violatedAt,
    states,
    totals: { generated: 0, distinct: 0, depth: states.length, levelCounts: [] },
    purpose: run.kind === "counterexample" ? "counterexample" : "witness",
  };
};
