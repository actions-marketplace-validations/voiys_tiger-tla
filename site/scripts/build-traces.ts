/**
 * `bun run traces`: run every spec folder through the real checker (site/public/tiger-tla.wasm, the
 * same calling convention as public/worker.js) and write `<folder>/trace.gen.ts`. No trace is typed by hand.
 * Every `src/figures/<id>/spec/` is traced, whether or not `<id>` has a figure (build.ts) yet
 * (`traceDirs()` in src/figures/build/discover.ts); `<id>/data.build.ts` files run too.
 *
 * Spec convention, per figure: `<figure>/spec/<kind>.cfg` (+ `<kind>.tla`; without one, the kind's prefix
 * before the last `-` names the module file: `fixed-witness.cfg` runs `fixed.tla`).
 *   buggy, buggy-*     counterexample: must violate a rule and produce a trace
 *   fixed, fixed-*     pass: must check clean (no trace)
 *   *-witness          witness: a cfg whose invariant states "not yet at the goal", so the checker prints a
 *                      path to the goal (never drawn red). Use it to show the fixed system doing its job.
 * Flags: no-deadlock + graph (36), one fresh WASM instance per run. Output is deterministic: no timings.
 *
 *   bun run traces            regenerate every trace.gen.ts
 *   bun run traces --check    exit 1 if any committed trace.gen.ts differs from a fresh run
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { traceDirs, type FigureDir } from "../src/figures/build/discover.ts";
import { searchStatsOf, traceFromResult, type CheckResult } from "../src/figures/runtime/trace.ts";
import type { SearchStats, Trace } from "../src/figures/runtime/types.ts";

export const WASM_PATH = join(import.meta.dir, "..", "public", "tiger-tla.wasm");
const FLAG_NO_DEADLOCK = 4;
const FLAG_GRAPH = 32;

let compiled: WebAssembly.Module | null = null;

/** One fresh instance per run, as public/worker.js runCheck(). */
export function check(tla: string, cfg: string, flags = FLAG_NO_DEADLOCK | FLAG_GRAPH): CheckResult {
  if (!compiled) {
    if (!existsSync(WASM_PATH)) throw new Error(`${WASM_PATH} is missing: run \`bun run sync-assets\` (or \`bun run build\`) first`);
    compiled = new WebAssembly.Module(readFileSync(WASM_PATH));
  }
  // The WASM exports are untyped.
  const wasm = new WebAssembly.Instance(compiled, {}).exports as any;
  const encoder = new TextEncoder();
  const put = (text: string): [number, number] => {
    const bytes = encoder.encode(text);
    const ptr = wasm.wasm_alloc(bytes.length);
    if (!ptr) throw new Error(`wasm_alloc(${bytes.length}) failed`);
    new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
    return [ptr, bytes.length];
  };
  const [tlaPtr, tlaLen] = put(tla);
  const [cfgPtr, cfgLen] = put(cfg);
  const resultPtr = wasm.wasm_check(tlaPtr, tlaLen, cfgPtr, cfgLen, flags);
  const resultLen = wasm.wasm_result_len();
  if (!resultPtr || !resultLen) throw new Error("wasm_check returned no result");
  const text = new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, resultPtr, resultLen).slice());
  wasm.wasm_free(resultPtr, resultLen);
  wasm.wasm_free(tlaPtr, tlaLen);
  wasm.wasm_free(cfgPtr, cfgLen);
  return JSON.parse(text) as CheckResult;
}

export function purposeOf(kind: string): Trace["purpose"] {
  if (kind === "witness" || kind.endsWith("-witness")) return "witness";
  if (kind === "buggy" || kind.startsWith("buggy-")) return "counterexample";
  if (kind === "fixed" || kind.startsWith("fixed-")) return "pass";
  throw new Error(`spec kind "${kind}": name cfgs buggy*, fixed* or *-witness`);
}

function tlaFor(specDir: string, kind: string): string {
  let stem = kind;
  for (;;) {
    const path = join(specDir, `${stem}.tla`);
    if (existsSync(path)) return path;
    const cut = stem.lastIndexOf("-");
    if (cut < 0) throw new Error(`${relative(process.cwd(), specDir)}: no ${kind}.tla (or a prefix of it) for ${kind}.cfg`);
    stem = stem.slice(0, cut);
  }
}

export interface FigureTraces {
  readonly traces: Readonly<Record<string, Trace>>;
  readonly search: Readonly<Record<string, SearchStats>>;
}

export function runFigureSpecs(figure: FigureDir): FigureTraces | null {
  const specDir = join(figure.dir, "spec");
  if (!existsSync(specDir)) return null;
  const kinds = readdirSync(specDir).filter((file) => file.endsWith(".cfg")).map((file) => file.slice(0, -4)).sort();
  if (kinds.length === 0) throw new Error(`${figure.id}: spec/ has no .cfg files`);
  const traces: Record<string, Trace> = {};
  const search: Record<string, SearchStats> = {};
  for (const kind of kinds) {
    const tlaPath = tlaFor(specDir, kind);
    const tla = readFileSync(tlaPath, "utf8");
    if (/--(algorithm|fair algorithm)/.test(tla)) throw new Error(`${figure.id}/${kind}: PlusCal source; commit the translated TLA+ instead`);
    const spec = tla.match(/-{4,}\s*MODULE\s+(\w+)\s*-{4,}/)?.[1];
    if (!spec) throw new Error(`${figure.id}/${kind}: no ---- MODULE Name ---- header in ${tlaPath}`);
    const result = check(tla, readFileSync(join(specDir, `${kind}.cfg`), "utf8"));
    const purpose = purposeOf(kind);
    if (purpose === "counterexample" && (result.status === "ok" || !result.trace_text)) throw new Error(`${figure.id}/${kind}: expected a counterexample, checker said ${result.status}`);
    const trace = traceFromResult(result, { id: `${figure.id}.${kind}`, spec, purpose });
    traces[kind] = trace;
    search[kind] = searchStatsOf(result, trace);
  }
  return { traces, search };
}

const key = (name: string): string => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));

export function renderTraceModule(figure: FigureDir, data: FigureTraces): string {
  const types = relative(figure.dir, join(import.meta.dir, "..", "src", "figures", "runtime", "types.ts")).replace(/\\/g, "/");
  const entries = (record: Readonly<Record<string, unknown>>): string =>
    Object.entries(record)
      .map(([kind, value]) => `  ${key(kind)}: ${JSON.stringify(value, null, 2).replace(/\n/g, "\n  ")},`)
      .join("\n");
  const kinds = Object.keys(data.traces);
  return [
    `// GENERATED by scripts/build-traces.ts from ./spec with site/public/tiger-tla.wasm. Do not edit: run \`bun run traces\`.`,
    `import type { SearchStats, Trace } from "${types.startsWith(".") ? types : `./${types}`}";`,
    ``,
    `export const TRACES: { ${kinds.map((kind) => `readonly ${key(kind)}: Trace`).join("; ")} } = {`,
    entries(data.traces),
    `};`,
    ``,
    `/** Breadth-first search statistics per spec run (per-level distinct/generated/duplicates, the violating parent chain). */`,
    `export const SEARCH: { ${kinds.map((kind) => `readonly ${key(kind)}: SearchStats`).join("; ")} } = {`,
    entries(data.search),
    `};`,
    ``,
  ].join("\n");
}

/**
 * Figures whose data is not a checker trace (a TraceSession run, search statistics): an optional
 * `<figure>/data.build.ts` exporting `generate(): Record<string, string>` (or a Promise of one), file name
 * (`*.gen.ts`, written beside it) to content. Written and checked exactly like trace.gen.ts.
 */
export async function generatedFiles(figure: FigureDir): Promise<Record<string, string> | null> {
  const path = join(figure.dir, "data.build.ts");
  if (!existsSync(path)) return null;
  const module = (await import(path)) as { generate?: () => Record<string, string> | Promise<Record<string, string>> };
  if (typeof module.generate !== "function") throw new Error(`${figure.id}/data.build.ts must export generate()`);
  const files = await module.generate();
  for (const name of Object.keys(files)) if (!/^[\w-]+\.gen\.ts$/.test(name)) throw new Error(`${figure.id}/data.build.ts: "${name}" must be a *.gen.ts file name`);
  return files;
}

if (import.meta.main) {
  const checkOnly = process.argv.includes("--check");
  let stale = 0;
  const emit = (path: string, text: string, summary: string): void => {
    const current = existsSync(path) ? readFileSync(path, "utf8") : null;
    if (current === text) console.log(`ok     ${relative(process.cwd(), path)}  ${summary}`);
    else if (checkOnly) {
      stale++;
      console.error(`STALE  ${relative(process.cwd(), path)}  (run \`bun run traces\`)`);
    } else {
      writeFileSync(path, text);
      console.log(`wrote  ${relative(process.cwd(), path)}  ${summary}`);
    }
  };
  for (const figure of traceDirs()) {
    const data = runFigureSpecs(figure);
    if (data) {
      const summary = Object.entries(data.traces).map(([kind, t]) => `${kind}: ${t.verdict}${t.violated ? ` ${t.violated}` : ""}, ${t.states.length} states, ${t.totals.distinct} distinct`).join(" · ");
      emit(join(figure.dir, "trace.gen.ts"), renderTraceModule(figure, data), summary);
    }
    for (const [name, text] of Object.entries((await generatedFiles(figure)) ?? {})) emit(join(figure.dir, name), text, "data.build.ts");
  }
  if (stale) process.exit(1);
}
