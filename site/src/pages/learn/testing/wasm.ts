/**
 * The real checker for tests: public/tiger-tla.wasm called directly (no worker), with PlusCal
 * translated first, as the browser's worker does. Same flags as a studio check (`graph: true`).
 *
 *   const check = await loadChecker();
 *   const result = check({ tla, cfg, deadlock: true });
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { WasmCheckRequest, WasmCheckResult } from "../../../contracts.ts";

interface WasmExports {
  readonly memory: WebAssembly.Memory;
  readonly wasm_alloc: (len: number) => number;
  readonly wasm_free: (ptr: number, len: number) => void;
  readonly wasm_check: (tla: number, tlaLen: number, cfg: number, cfgLen: number, flags: number) => number;
  readonly wasm_result_len: () => number;
  readonly wasm_pcal_translate: (src: number, len: number) => number;
}

export const loadChecker = async (): Promise<(req: Pick<WasmCheckRequest, "tla" | "cfg" | "deadlock">) => WasmCheckResult> => {
  const bytes = readFileSync(join(import.meta.dir, "../../../../public/tiger-tla.wasm"));
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const wasm = instance.exports as unknown as WasmExports;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const put = (data: Uint8Array): number => {
    if (data.length === 0) return 0;
    const ptr = wasm.wasm_alloc(data.length);
    new Uint8Array(wasm.memory.buffer, ptr, data.length).set(data);
    return ptr;
  };
  const take = (ptr: number): string => {
    const len = wasm.wasm_result_len();
    const text = decoder.decode(new Uint8Array(wasm.memory.buffer, ptr, len).slice());
    wasm.wasm_free(ptr, len);
    return text;
  };
  return (req) => {
    let source = req.tla;
    if (/--(?:fair\s+)?algorithm\b/.test(source)) {
      const data = encoder.encode(source);
      const ptr = put(data);
      source = take(wasm.wasm_pcal_translate(ptr, data.length));
      wasm.wasm_free(ptr, data.length);
    }
    const tla = encoder.encode(source);
    const cfg = encoder.encode(req.cfg);
    const tlaPtr = put(tla);
    const cfgPtr = put(cfg);
    const text = take(wasm.wasm_check(tlaPtr, tla.length, cfgPtr, cfg.length, (req.deadlock ? 0 : 4) | 32));
    if (tlaPtr !== 0) wasm.wasm_free(tlaPtr, tla.length);
    if (cfgPtr !== 0) wasm.wasm_free(cfgPtr, cfg.length);
    return { ...(JSON.parse(text) as Omit<WasmCheckResult, "elapsed_ms">), elapsed_ms: 0 };
  };
};
