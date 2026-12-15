/**
 * What the checker sends back, as Effect Schemas. `WasmClient.check` decodes every result with
 * `WasmCheckResult`, so a page gets this shape or a `WasmClientError` with `reason: "protocol"`;
 * nothing is defaulted or coerced.
 *
 * The shape is what `public/worker.js` posts, which is the JSON `wasm_check` writes (`src/wasm.zig`
 * `json()`: `std.json.Stringify` with `emit_null_optional_fields = false`, so an absent value is an
 * absent key, never `null`) plus the two keys the worker adds (`elapsed_ms`, `translated_pluscal`).
 * The Types are assignable to the interfaces in `src/contracts.ts` and back (`schema.test.ts` pins it).
 *
 * Where a key is absent (checked against `wasm.zig` and `worker.js`):
 * - `generated`, `distinct`, `depth`: always written by `wasm_check`; absent only in the two answers
 *   the worker makes up itself (`runtime_error` for an empty result or a thrown error).
 * - `graph`, `actions`, `states_text`: only when a graph was captured and has states (`graph: true`
 *   in the request, the explicit-state tier, at most 5000 states); `vars` and `level_counts` need a
 *   captured graph too. A symbolic run has none.
 * - `violated_name`, `trace_text`: only for a violation. `message`: only when there is something to say.
 * - `translated_pluscal`: only on the path that ran `wasm_check` (not on a PlusCal translation error).
 *
 * Unknown keys are dropped, not rejected: a newer checker may add output.
 */
import { Schema } from "effect";

/** A whole number from 0 up: a count, an index, a level. */
const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** `Zig @tagName(CheckStatus)` (`src/types.zig`); `contracts.ts` `WasmCheckStatus`. */
export const WasmCheckStatus = Schema.Literals([
  "ok",
  "invariant",
  "deadlock",
  "property",
  "action_property",
  "assumption",
  "assertion",
  "tautology",
  "parse_error",
  "config_error",
  "runtime_error",
]);
export type WasmCheckStatus = typeof WasmCheckStatus.Type;

/**
 * The state graph in compressed sparse rows (`wasm.zig` `JsonGraph`): state `u`'s edges are
 * `edges[offsets[u] .. offsets[u + 1]]`, each with its action id in `edge_acts`. `parent` is -1 for an
 * initial state; `in_act` is the action that first reached a state (-1: none, `init_indices` are the
 * initial states). Both are always written with the graph (the issue asked for them optional; the
 * checker never omits them, so they are required here, as in `contracts.ts`).
 *
 * A graph whose arrays do not fit together (lengths, offsets that go backwards, an edge to a state that
 * is not there) fails to decode: the visualizer indexes these arrays without checking.
 */
export const WasmCsrGraph = Schema.Struct({
  state_count: Count,
  init_indices: Schema.Array(Count),
  offsets: Schema.Array(Count),
  edges: Schema.Array(Count),
  edge_acts: Schema.Array(Schema.Int),
  parent: Schema.Array(Schema.Int),
  level: Schema.Array(Count),
  in_act: Schema.Array(Schema.Int),
}).check(
  Schema.makeFilter((graph) => {
    const n = graph.state_count;
    if (graph.offsets.length !== n + 1) return `offsets must have state_count + 1 = ${n + 1} entries, got ${graph.offsets.length}`;
    if (graph.level.length !== n) return `level must have state_count = ${n} entries, got ${graph.level.length}`;
    if (graph.parent.length !== n) return `parent must have state_count = ${n} entries, got ${graph.parent.length}`;
    if (graph.in_act.length !== n) return `in_act must have state_count = ${n} entries, got ${graph.in_act.length}`;
    if (graph.edge_acts.length !== graph.edges.length) return `edge_acts (${graph.edge_acts.length}) must be as long as edges (${graph.edges.length})`;
    if (graph.offsets[0] !== 0) return "offsets must start at 0";
    for (let i = 1; i < graph.offsets.length; i++) {
      if ((graph.offsets[i] ?? 0) < (graph.offsets[i - 1] ?? 0)) return `offsets goes backwards at ${i}`;
    }
    if (graph.offsets[n] !== graph.edges.length) return `offsets must end at edges.length = ${graph.edges.length}, got ${graph.offsets[n]}`;
    if (graph.edges.some((to) => to >= n)) return "an edge points past state_count";
    if (graph.init_indices.some((i) => i >= n)) return "an initial state index is past state_count";
    if (graph.parent.some((p) => p < -1 || p >= n)) return "a parent is neither -1 nor a state index";
    return undefined;
  }),
);
export type WasmCsrGraph = typeof WasmCsrGraph.Type;

/** One check's answer: `contracts.ts` `WasmCheckResult`, field for field. */
export const WasmCheckResult = Schema.Struct({
  status: WasmCheckStatus,
  /** 0 ok · 10 assumption · 11 deadlock · 12 invariant · 13 property · 14 assertion · 75/76 evaluation error · 77 tautology · 150 parse · 151 config · 255 runtime; the worker's own failures say 1 or 150. */
  exit_code: Schema.Int,
  generated: Schema.optionalKey(Count),
  distinct: Schema.optionalKey(Count),
  depth: Schema.optionalKey(Count),
  /** The invariant or property that failed. */
  violated_name: Schema.optionalKey(Schema.String),
  /** The counterexample, as text. */
  trace_text: Schema.optionalKey(Schema.String),
  message: Schema.optionalKey(Schema.String),
  symbolic_active: Schema.optionalKey(Schema.Boolean),
  symbolic_proved: Schema.optionalKey(Schema.Boolean),
  symbolic_k: Schema.optionalKey(Count),
  auto_sym_active: Schema.optionalKey(Schema.Boolean),
  auto_sym_blocks: Schema.optionalKey(Count),
  auto_sym_elems: Schema.optionalKey(Count),
  auto_sym_fallback: Schema.optionalKey(Schema.String),
  /** The spec's variables (needs a captured graph). */
  vars: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Action names; an action id in `graph.edge_acts` / `graph.in_act` indexes this. */
  actions: Schema.optionalKey(Schema.Array(Schema.String)),
  /** One printed state per graph state, in graph order. */
  states_text: Schema.optionalKey(Schema.Array(Schema.String)),
  graph: Schema.optionalKey(WasmCsrGraph),
  /** States per BFS level. */
  level_counts: Schema.optionalKey(Schema.Array(Count)),
  /** Added by the worker: milliseconds this check took (fractional). */
  elapsed_ms: Schema.Number.check(Schema.isFinite(), Schema.isGreaterThanOrEqualTo(0)),
  translated_pluscal: Schema.optionalKey(Schema.Boolean),
}).check(
  Schema.makeFilter((result) => {
    if (result.graph !== undefined && result.states_text !== undefined && result.states_text.length !== result.graph.state_count) {
      return `states_text has ${result.states_text.length} entries for a graph of ${result.graph.state_count} states`;
    }
    return undefined;
  }),
);
export type WasmCheckResult = typeof WasmCheckResult.Type;

/** What a page asks the checker: `contracts.ts` `WasmCheckRequest`. The defaults the worker applies (`symbolic`/`symmetry` false, `graph` true) are written out by the client, not here. */
export const WasmCheckRequest = Schema.Struct({
  tla: Schema.String,
  cfg: Schema.String,
  deadlock: Schema.Boolean,
  symbolic: Schema.optionalKey(Schema.Boolean),
  symmetry: Schema.optionalKey(Schema.Boolean),
  graph: Schema.optionalKey(Schema.Boolean),
});
export type WasmCheckRequest = typeof WasmCheckRequest.Type;

/** Decodes anything the checker could have sent; the error is a `SchemaError` that names the path. */
export const decodeWasmCheckResult = Schema.decodeUnknownEffect(WasmCheckResult);
