/**
 * Checker result -> Trace, SearchStats, and FigureDef + Trace -> StepperModel.
 * DOM-free and kit-free: used by scripts/build-traces.ts on committed specs and, later, by the
 * playground and the Learn studio on a live WASM result.
 */
import type { FigureContext, FigureDef, SearchStats, StepperModel, Trace, TraceState, Verdict } from "./types.ts";

/** The subset of `wasm_check`'s JSON result this module reads (see site/public/worker.js). */
export interface CheckResult {
  readonly status: string;
  readonly violated_name?: string | null;
  readonly trace_text?: string | null;
  readonly generated: number;
  readonly distinct: number;
  readonly depth: number;
  readonly level_counts?: ReadonlyArray<number> | null;
  readonly actions?: ReadonlyArray<string>;
  readonly states_text?: ReadonlyArray<string>;
  readonly graph?: {
    readonly state_count: number;
    readonly init_indices: ReadonlyArray<number>;
    readonly offsets: ReadonlyArray<number>;
    readonly edges: ReadonlyArray<number>;
    readonly edge_acts: ReadonlyArray<number>;
    readonly parent: ReadonlyArray<number>;
    readonly level: ReadonlyArray<number>;
    readonly in_act: ReadonlyArray<number>;
  } | null;
}

const VERDICTS: ReadonlyArray<Verdict> = ["ok", "invariant", "deadlock", "property", "diverged"];

/** TLC-format `trace_text` -> states. Throws on any line it does not recognise. */
export function parseTraceText(traceText: string): ReadonlyArray<TraceState> {
  const blocks = traceText.trim().split(/\n\n(?=State \d+:)/);
  let previous: Readonly<Record<string, string>> | null = null;
  return blocks.map((block, step) => {
    const lines = block.split("\n");
    const head = lines.shift() ?? "";
    const header = head.match(/^State (\d+): <(.*)>$/);
    if (!header) throw new Error(`trace: bad state header ${JSON.stringify(head)}`);
    if (Number(header[1]) !== step + 1) throw new Error(`trace: expected State ${step + 1}, got ${head}`);
    const label = header[2]!;
    const action = label === "Initial predicate" ? null : (label.match(/^(\S+) line \d+, col \d+ to line \d+, col \d+ of module \S+$/)?.[1] ?? label);
    const vars: Record<string, string> = {};
    let current = "";
    for (const line of lines) {
      const assignment = line.match(/^\/\\ (\w+) = (.*)$/);
      if (assignment) {
        current = assignment[1]!;
        vars[current] = assignment[2]!;
      } else if (current) vars[current] += `\n${line}`;
      else throw new Error(`trace: unparsed line ${JSON.stringify(line)} in State ${step + 1}`);
    }
    const before = previous;
    const changed = before === null ? [] : Object.keys(vars).filter((name) => vars[name] !== before[name]);
    previous = vars;
    return { step, action, changed, vars };
  });
}

/** One checker result -> Trace. `purpose` says whether a violation is a bug or a witness goal. */
export function traceFromResult(result: CheckResult, options: { readonly id: string; readonly spec: string; readonly purpose: "counterexample" | "witness" | "pass" }): Trace {
  if (!(VERDICTS as ReadonlyArray<string>).includes(result.status)) throw new Error(`${options.id}: unexpected checker status ${JSON.stringify(result.status)}`);
  const verdict = result.status as Verdict;
  const text = result.trace_text ?? "";
  const states = text.trim() === "" ? [] : parseTraceText(text);
  if (options.purpose === "pass" && verdict !== "ok") throw new Error(`${options.id}: expected the spec to pass, checker said ${verdict} ${result.violated_name ?? ""}`);
  if (options.purpose !== "pass" && states.length === 0) throw new Error(`${options.id}: expected a trace (${options.purpose}), checker said ${verdict} with no trace`);
  return {
    id: options.id,
    spec: options.spec,
    verdict,
    violated: result.violated_name ?? null,
    violatedAtStep: verdict === "ok" || states.length === 0 ? null : states.length - 1,
    states,
    totals: { generated: result.generated, distinct: result.distinct, depth: result.depth, levelCounts: [...(result.level_counts ?? [])] },
    purpose: options.purpose,
  };
}

/** Per-level BFS statistics and the violating state's parent chain, from a result run with FLAG_GRAPH. */
export function searchStatsOf(result: CheckResult, trace: Trace): SearchStats {
  const graph = result.graph;
  if (!graph) throw new Error(`${trace.id}: no state graph in the result (run wasm_check with FLAG_GRAPH = 32)`);
  // Levels are 1-based in the graph (level 1 = the initial states), as the checker's `depth`.
  const depth = Math.max(0, ...graph.level);
  if (Math.min(...graph.level) < 1) throw new Error(`${trace.id}: graph levels are expected to start at 1`);
  const distinct = Array.from({ length: depth }, () => 0);
  const generated = Array.from({ length: depth }, () => 0);
  for (const level of graph.level) distinct[level - 1]! += 1;
  generated[0] = graph.init_indices.length;
  // Successors of the last level: in a finished search every one of them was already on file
  // (a spec with a cycle, e.g. crash and restart), so they form a final level with nothing new.
  let beyond = 0;
  for (let index = 0; index < graph.state_count; index++) {
    const out = graph.offsets[index + 1]! - graph.offsets[index]!;
    const next = graph.level[index]!; // 0-based slot of level + 1
    if (out > 0) {
      if (next >= depth) beyond += out;
      else generated[next]! += out;
    }
  }
  if (result.level_counts && result.level_counts.join() !== distinct.join()) throw new Error(`${trace.id}: per-level distinct ${distinct.join()} differs from level_counts ${result.level_counts.join()}`);
  const levels = distinct.map((count, slot) => ({ level: slot + 1, distinct: count, generated: generated[slot]!, duplicates: generated[slot]! - count }));
  if (beyond > 0) levels.push({ level: depth + 1, distinct: 0, generated: beyond, duplicates: beyond });
  const levelTotal = levels.reduce((sum, level) => sum + level.generated, 0);
  if (levelTotal !== result.generated) throw new Error(`${trace.id}: per-level generated sums to ${levelTotal}, checker says ${result.generated}`);
  let violatingChain: SearchStats["violatingChain"] = null;
  if (trace.violatedAtStep !== null) {
    const last = trace.states[trace.violatedAtStep]!;
    const lastText = Object.entries(last.vars).map(([name, value]) => `/\\ ${name} = ${value}`).join("\n");
    let index = (result.states_text ?? []).indexOf(lastText);
    if (index < 0) throw new Error(`${trace.id}: violating state not found in states_text`);
    const chain: Array<{ index: number; level: number; action: string | null }> = [];
    while (index !== -1) {
      const act = graph.in_act[index]!;
      chain.unshift({ index, level: graph.level[index]!, action: act === -1 ? null : (result.actions?.[act] ?? null) });
      index = graph.parent[index]!;
    }
    const same = chain.length === trace.states.length && chain.every((link, step) => link.action === trace.states[step]!.action);
    if (!same) throw new Error(`${trace.id}: trace_text does not match the graph's parent chain`);
    violatingChain = chain;
  }
  return { levels, violatingChain };
}

/** Red is allowed only on the violating state of a real counterexample. */
export const isViolation = ({ state, trace }: FigureContext): boolean =>
  trace.purpose === "counterexample" && trace.violatedAtStep !== null && state.step === trace.violatedAtStep;

/** A FigureDef driven by a Trace. Views are parsed once, up front, so a bad shape throws at load, not mid-animation. */
export function modelFromTrace<V>(def: FigureDef<V>, trace: Trace): StepperModel {
  if (trace.states.length === 0) throw new Error(`${def.id}: trace ${trace.id} has no states (a passing run has no path; use a witness trace)`);
  const views = trace.states.map((state) => {
    try {
      return def.read(state.vars);
    } catch (error) {
      throw new Error(`${def.id}: read failed on ${trace.id} step ${state.step}: ${(error as Error).message}`);
    }
  });
  const ctx = (step: number): FigureContext => ({ state: trace.states[step]!, trace });
  const check = (step: number): number => {
    if (!Number.isInteger(step) || step < 0 || step >= views.length) throw new Error(`${def.id}: step ${step} out of range 0..${views.length - 1}`);
    return step;
  };
  return {
    count: views.length,
    stateAt: (step) => def.poseOf(views[check(step)]!, ctx(step)),
    infoAt: (step) => def.infoOf(views[check(step)]!, ctx(step)),
    ...(def.between ? { between: def.between } : {}),
  };
}

/** Which spec a live run checked: the figure's buggy spec or its fixed one (the wording differs). */
export type LiveKind = "buggy" | "fixed";

/**
 * Id of a trace from a live run: `<figure>.<kind>-live` (`oversell.buggy-live`). Figures read the spec
 * from the part after the dot (`kind.startsWith("buggy")`, as for `buggy-witness`), and the `-live`
 * suffix tells them it is not one of their canned traces, so canned sentences keyed by step do not apply.
 */
export const liveTraceId = (figure: string, kind: LiveKind): string => `${figure}.${kind}-live`;

/** True for a trace made by `traceFromLive`. */
export const isLiveTrace = (trace: Pick<Trace, "id">): boolean => trace.id.endsWith("-live");

/**
 * A live WASM result (the playground, a Learn studio) -> Trace. A violation is a real counterexample
 * (red allowed on its last state), on either spec. A run that passed has no path: it throws, so the
 * caller shows the pass instead of a figure.
 */
export function traceFromLive(figure: string, kind: LiveKind, result: CheckResult, options: { readonly spec?: string } = {}): Trace {
  if (kind !== "buggy" && kind !== "fixed") throw new Error(`${figure}: live kind must be "buggy" or "fixed", got ${JSON.stringify(kind)}`);
  if (result.status === "ok") throw new Error(`${figure}: the ${kind} run passed, so there is no path to show (show the pass, not the figure)`);
  return traceFromResult(result, { id: liveTraceId(figure, kind), spec: options.spec ?? figure, purpose: "counterexample" });
}

/** A figure driven by a live result: `modelFromTrace(def, traceFromLive(def.id, kind, result))`. */
export function modelFromLive<V>(def: FigureDef<V>, kind: LiveKind, result: CheckResult, options: { readonly spec?: string } = {}): StepperModel {
  return modelFromTrace(def, traceFromLive(def.id, kind, result, options));
}
