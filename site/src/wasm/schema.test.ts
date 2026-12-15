/**
 * The Schema against the REAL checker: `public/worker.js` (evaluated here with a fake `self` and a
 * `fetch` that serves `public/tiger-tla.wasm`) runs the presets, and every message it posts must decode.
 * So the Schema is checked against what the worker really sends (including its `elapsed_ms` and its
 * PlusCal path), not against a shape copied from `contracts.ts`.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Exit, Schema } from "effect";

import type { WasmCheckRequest as ContractRequest, WasmCheckResult as ContractResult } from "../contracts.ts";
import { WasmCheckRequest, WasmCheckResult } from "./schema.ts";

const SITE = join(import.meta.dir, "../..");

interface Preset {
  readonly id: string;
  readonly tla: string;
  readonly cfg: string;
  readonly deadlock: boolean;
  readonly symbolic: boolean;
  readonly symmetry: boolean;
}

// The Types and the contracts.ts interfaces assign to each other (a compile-time check; `tsc` fails here if they drift).
const toContract = (result: WasmCheckResult): ContractResult => result;
const fromContract = (result: ContractResult): WasmCheckResult => result;
const requestToContract = (request: WasmCheckRequest): ContractRequest => request;
const requestFromContract = (request: ContractRequest): WasmCheckRequest => request;

const decode = Schema.decodeUnknownExit(WasmCheckResult);
const failureText = (input: unknown): string => {
  const exit = decode(input);
  if (!Exit.isFailure(exit)) throw new Error("expected the result to be rejected");
  return String(Exit.isFailure(exit) ? exit.cause : "");
};

/** Boots the real worker.js; returns a function that posts one `check` message and returns the worker's `result`. */
const bootWorker = async (): Promise<(preset: Preset) => unknown> => {
  const source = readFileSync(join(SITE, "public/worker.js"), "utf8");
  const wasm = readFileSync(join(SITE, "public/tiger-tla.wasm"));
  const posted: Array<{ type: string; id?: number; result?: unknown }> = [];
  const scope: { postMessage: (message: never) => void; onmessage?: (event: { data: unknown }) => void } = {
    postMessage: (message) => void posted.push(structuredClone(message)),
  };
  const fakeFetch = async () => ({ ok: true, status: 200, arrayBuffer: async () => wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) });
  new Function("self", "fetch", source)(scope, fakeFetch);
  for (let i = 0; i < 200 && !posted.some((m) => m.type === "ready"); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  if (!posted.some((m) => m.type === "ready")) throw new Error("worker.js never said ready");
  let nextId = 1;
  return (preset) => {
    const id = nextId++;
    scope.onmessage?.({
      data: { type: "check", id, tla: preset.tla, cfg: preset.cfg, deadlock: preset.deadlock, symbolic: preset.symbolic, symmetry: preset.symmetry, graph: true },
    });
    const reply = posted.find((m) => m.type === "result" && m.id === id);
    if (reply === undefined) throw new Error(`worker.js sent no result for ${preset.id}`);
    return reply.result;
  };
};

let presets: ReadonlyArray<Preset>;
let run: (preset: Preset) => unknown;
const real = new Map<string, unknown>();

beforeAll(async () => {
  const mod = (await import(pathToFileURL(join(SITE, "public/presets.js")).href)) as { readonly PRESETS: ReadonlyArray<Preset> };
  presets = mod.PRESETS;
  run = await bootWorker();
  for (const preset of presets) real.set(preset.id, run(preset));
}, 120_000);

const result = (id: string): Record<string, unknown> => {
  const value = real.get(id);
  if (typeof value !== "object" || value === null) throw new Error(`no real result for ${id}`);
  return value as Record<string, unknown>;
};

describe("WasmCheckResult against the real checker", () => {
  test("all 54 presets, exactly as worker.js posts them, decode (and keep every value)", () => {
    expect(presets.length).toBe(54);
    for (const preset of presets) {
      const raw = real.get(preset.id);
      const exit = decode(raw);
      expect({ id: preset.id, ok: Exit.isSuccess(exit) ? true : String(exit) }).toEqual({ id: preset.id, ok: true });
      if (Exit.isSuccess(exit)) expect(exit.value).toEqual(raw as never);
    }
  });

  test("a passing explicit-state run carries its counts and the whole graph", () => {
    const raw = result("two-phase-commit");
    const decoded = Schema.decodeUnknownSync(WasmCheckResult)(raw);
    expect(decoded.status).toBe("ok");
    expect(decoded.exit_code).toBe(0);
    expect(decoded.distinct).toBe(288);
    expect(typeof decoded.generated).toBe("number");
    expect(typeof decoded.depth).toBe("number");
    expect(typeof decoded.elapsed_ms).toBe("number");
    expect(decoded.translated_pluscal).toBe(false);
    expect(decoded.violated_name).toBeUndefined();
    expect(decoded.trace_text).toBeUndefined();
    const graph = decoded.graph;
    if (graph === undefined) throw new Error("no graph");
    expect(graph.state_count).toBe(288);
    expect(graph.offsets.length).toBe(289);
    expect(graph.edge_acts.length).toBe(graph.edges.length);
    expect(graph.init_indices.length).toBeGreaterThan(0);
    expect(graph.parent.length).toBe(288);
    expect(graph.in_act.length).toBe(288);
    expect(graph.level.length).toBe(288);
    expect(decoded.states_text?.length).toBe(288);
    expect((decoded.actions ?? []).length).toBeGreaterThan(0);
    expect(decoded.vars?.length).toBeGreaterThan(0);
    expect(decoded.level_counts?.reduce((a, b) => a + b, 0)).toBe(288);
  });

  test("a violation names what broke and has a trace", () => {
    const decoded = Schema.decodeUnknownSync(WasmCheckResult)(result("double-charge"));
    expect(decoded.status).toBe("invariant");
    expect(decoded.exit_code).toBe(12);
    expect(decoded.violated_name?.length).toBeGreaterThan(0);
    expect(decoded.trace_text?.length).toBeGreaterThan(0);
  });

  test("a deadlock, a liveness failure and a PlusCal run decode with their statuses", () => {
    expect(Schema.decodeUnknownSync(WasmCheckResult)(result("philosophers")).status).toBe("deadlock");
    expect(Schema.decodeUnknownSync(WasmCheckResult)(result("starvation")).status).toBe("property");
    const pluscal = Schema.decodeUnknownSync(WasmCheckResult)(result("pluscal-peterson"));
    expect(pluscal.status).toBe("ok");
    expect(pluscal.translated_pluscal).toBe(true);
  });

  test("a symbolic run has no graph and says what it proved", () => {
    const decoded = Schema.decodeUnknownSync(WasmCheckResult)(result("symbolic-bank"));
    expect(decoded.symbolic_active).toBe(true);
    expect(decoded.symbolic_proved).toBe(true);
    expect(decoded.graph).toBeUndefined();
    expect(decoded.actions).toBeUndefined();
    expect(decoded.states_text).toBeUndefined();
  });

  test("an auto-symmetry run reports its blocks", () => {
    const decoded = Schema.decodeUnknownSync(WasmCheckResult)(result("auto-symmetry"));
    expect(decoded.auto_sym_active).toBe(true);
    expect(decoded.auto_sym_blocks).toBeGreaterThan(0);
  });

  test("the answers the worker makes up itself decode: a parse error and a missing config", async () => {
    const parse = run({ id: "x", tla: "---- MODULE M ----\nVARIABLE x\nInit == x = \n====\n", cfg: "INIT Init\nNEXT Next\n", deadlock: true, symbolic: false, symmetry: false });
    const decodedParse = Schema.decodeUnknownSync(WasmCheckResult)(parse);
    expect(decodedParse.status).toBe("parse_error");
    expect(decodedParse.exit_code).toBe(150);
    const empty = Schema.decodeUnknownSync(WasmCheckResult)({ status: "runtime_error", exit_code: 1, message: "WASM engine returned empty result", elapsed_ms: 0 });
    expect(empty.generated).toBeUndefined();
  });
});

describe("WasmCheckResult rejects what the checker does not send", () => {
  const good = () => structuredClone(result("two-phase-commit")) as { graph: Record<string, unknown[]> } & Record<string, unknown>;

  test("not an object, or missing a required field", () => {
    for (const bad of [null, "ok", 42, [], {}, { status: "ok" }, { status: "ok", exit_code: 0 }, { exit_code: 0, elapsed_ms: 1 }]) {
      expect(Exit.isFailure(decode(bad))).toBe(true);
    }
  });

  test("a status the checker never sends, a fractional exit code, a stringly number", () => {
    expect(failureText({ ...good(), status: "success" })).toContain("status");
    expect(failureText({ ...good(), exit_code: 1.5 })).toContain("exit_code");
    expect(failureText({ ...good(), distinct: "288" })).toContain("distinct");
    expect(failureText({ ...good(), distinct: -1 })).toContain("distinct");
  });

  test("null is not absent: the checker omits a key, it never writes null", () => {
    expect(failureText({ ...good(), violated_name: null })).toContain("violated_name");
    expect(failureText({ ...good(), trace_text: null })).toContain("trace_text");
  });

  test("a graph that does not fit together is rejected with the reason", () => {
    const short = good();
    short.graph.offsets = short.graph.offsets!.slice(1);
    expect(failureText(short)).toContain("offsets must have state_count + 1");

    const backwards = good();
    backwards.graph.offsets = backwards.graph.offsets!.map((v, i) => (i === 3 ? 0 : v));
    expect(failureText(backwards)).toContain("offsets goes backwards");

    const wild = good();
    wild.graph.edges = wild.graph.edges!.map((v, i) => (i === 0 ? 100000 : v));
    expect(failureText(wild)).toContain("an edge points past state_count");

    const acts = good();
    acts.graph.edge_acts = acts.graph.edge_acts!.slice(1);
    expect(failureText(acts)).toContain("edge_acts");

    const noParent = good();
    delete (noParent.graph as Record<string, unknown>).parent;
    expect(Exit.isFailure(decode(noParent))).toBe(true);

    const text = good();
    text.states_text = (text.states_text as unknown as string[]).slice(1) as never;
    expect(failureText(text)).toContain("states_text has");
  });
});

describe("WasmCheckRequest", () => {
  test("is the contracts.ts request; the optional flags may be left out, a missing tla may not", () => {
    const decodeRequest = Schema.decodeUnknownExit(WasmCheckRequest);
    expect(Exit.isSuccess(decodeRequest({ tla: "---- MODULE M ----\n====\n", cfg: "", deadlock: true }))).toBe(true);
    expect(Exit.isSuccess(decodeRequest({ tla: "", cfg: "", deadlock: false, symbolic: true, symmetry: false, graph: false }))).toBe(true);
    expect(Exit.isFailure(decodeRequest({ cfg: "", deadlock: true }))).toBe(true);
    expect(Exit.isFailure(decodeRequest({ tla: "", cfg: "", deadlock: "yes" }))).toBe(true);
  });

  test("the Types and contracts.ts agree both ways", () => {
    const request: ContractRequest = { tla: "t", cfg: "c", deadlock: true, graph: false };
    expect(requestToContract(requestFromContract(request))).toEqual(request);
    const contract: ContractResult = { status: "ok", exit_code: 0, elapsed_ms: 1 };
    expect(toContract(fromContract(contract))).toEqual(contract);
  });
});
