/**
 * Zero-dependency ES module client for `tiger-tla-core.wasm` (ABI v1, 0 host imports).
 *
 * Works in Node.js 20+, Bun, Deno, browsers, and Cloudflare Workers.
 * All linear-memory allocations are freed in `try/finally` blocks, and `memory.buffer`
 * views are always re-acquired after calls so `memory.grow()` never detaches buffers.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8");

export const RC_REJECTED = 1;
export const RC_OK = 0;
export const RC_INVALID = -1;
export const RC_OOM = -2;
export const RC_UNSUPPORTED = -3;
export const RC_BUSY = -4;

export class TigerTlaError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "TigerTlaError";
    this.code = code;
  }
}

export class PrepareRejectedError extends TigerTlaError {
  constructor(diagnostic) {
    const msg = diagnostic?.message || "TLA+ workspace rejected during prepare";
    super(RC_REJECTED, msg);
    this.name = "PrepareRejectedError";
    this.diagnostic = diagnostic;
  }
}

function errorForCode(code, op) {
  switch (code) {
    case RC_INVALID:
      return new TigerTlaError(code, `${op}: invalid argument or malformed request`);
    case RC_OOM:
      return new TigerTlaError(code, `${op}: out of WebAssembly memory`);
    case RC_UNSUPPORTED:
      return new TigerTlaError(code, `${op}: unsupported option for wasm-core`);
    case RC_BUSY:
      return new TigerTlaError(code, `${op}: model or session is busy (exclusive lease active)`);
    default:
      return new TigerTlaError(code, `${op}: unexpected error code ${code}`);
  }
}

function allocBytes(exports, bytes) {
  if (bytes.length === 0) return { ptr: 0, len: 0 };
  const ptr = exports.wasm_alloc(bytes.length);
  if (ptr === 0) throw errorForCode(RC_OOM, "wasm_alloc");
  new Uint8Array(exports.memory.buffer, ptr, bytes.length).set(bytes);
  return { ptr, len: bytes.length };
}

function readAndFreeDesc(exports, descPtr) {
  const view = new Uint32Array(exports.memory.buffer, descPtr, 2);
  const outPtr = view[0];
  const outLen = view[1];
  if (outPtr === 0 || outLen === 0) return null;
  try {
    const slice = new Uint8Array(exports.memory.buffer, outPtr, outLen);
    return JSON.parse(decoder.decode(slice));
  } finally {
    exports.wasm_free(outPtr, outLen);
  }
}

function normalizeCheckOpts(opts = {}) {
  return {
    check_deadlock: opts.checkDeadlock ?? opts.check_deadlock ?? true,
    max_states: opts.maxStates ?? opts.max_states ?? 0,
    max_bytes: opts.maxBytes ?? opts.max_bytes ?? 0,
  };
}

function normalizeTraceOpts(opts = {}) {
  return {
    max_bytes: opts.maxBytes ?? opts.max_bytes ?? 0,
    max_hidden_steps: opts.maxHiddenSteps ?? opts.max_hidden_steps ?? 0,
    require_all_actions: opts.requireAllActions ?? opts.require_all_actions ?? false,
    require_all_fields: opts.requireAllFields ?? opts.require_all_fields ?? false,
    check_invariants: opts.checkInvariants ?? opts.check_invariants ?? true,
    check_constraints: opts.checkConstraints ?? opts.check_constraints ?? true,
  };
}

function normalizeWorkspace(ws) {
  return {
    root: { name: ws.root.name, source: ws.root.source },
    modules: (ws.modules ?? []).map((m) => ({ name: m.name, source: m.source })),
    config: ws.config ?? null,
  };
}

export class TraceSession {
  #exports;
  #handle;

  constructor(exports, handle) {
    this.#exports = exports;
    this.#handle = handle;
  }

  get closed() {
    return this.#handle === 0;
  }

  #requireOpen(op) {
    if (this.#handle === 0) {
      throw new TigerTlaError(RC_INVALID, `${op}: TraceSession is already closed`);
    }
    return this.#handle;
  }

  push(obs) {
    const handle = this.#requireOpen("TraceSession.push");
    const text = typeof obs === "string" ? obs : JSON.stringify(obs);
    const bytes = encoder.encode(text);
    const req = allocBytes(this.#exports, bytes);
    const descPtr = this.#exports.wasm_alloc(8);
    if (descPtr === 0) {
      if (req.ptr) this.#exports.wasm_free(req.ptr, req.len);
      throw errorForCode(RC_OOM, "TraceSession.push");
    }
    try {
      const rc = this.#exports.wasm_session_push_v1(handle, req.ptr, req.len, descPtr);
      if (rc !== RC_OK) throw errorForCode(rc, "TraceSession.push");
      return readAndFreeDesc(this.#exports, descPtr);
    } finally {
      if (req.ptr) this.#exports.wasm_free(req.ptr, req.len);
      this.#exports.wasm_free(descPtr, 8);
    }
  }

  finish() {
    const handle = this.#requireOpen("TraceSession.finish");
    const descPtr = this.#exports.wasm_alloc(8);
    if (descPtr === 0) throw errorForCode(RC_OOM, "TraceSession.finish");
    try {
      const rc = this.#exports.wasm_session_finish_v1(handle, descPtr);
      if (rc !== RC_OK) throw errorForCode(rc, "TraceSession.finish");
      return readAndFreeDesc(this.#exports, descPtr);
    } finally {
      this.#exports.wasm_free(descPtr, 8);
    }
  }

  reset() {
    const handle = this.#requireOpen("TraceSession.reset");
    const rc = this.#exports.wasm_session_reset_v1(handle);
    if (rc !== RC_OK) throw errorForCode(rc, "TraceSession.reset");
  }

  close() {
    if (this.#handle !== 0) {
      const handle = this.#handle;
      this.#handle = 0;
      this.#exports.wasm_session_free_v1(handle);
    }
  }

  [Symbol.dispose]() {
    this.close();
  }
}

export class Model {
  #exports;
  #handle;

  constructor(exports, handle) {
    this.#exports = exports;
    this.#handle = handle;
  }

  get closed() {
    return this.#handle === 0;
  }

  #requireOpen(op) {
    if (this.#handle === 0) {
      throw new TigerTlaError(RC_INVALID, `${op}: Model is already closed`);
    }
    return this.#handle;
  }

  #run(payload, op) {
    const handle = this.#requireOpen(op);
    const bytes = encoder.encode(JSON.stringify(payload));
    const req = allocBytes(this.#exports, bytes);
    const descPtr = this.#exports.wasm_alloc(8);
    if (descPtr === 0) {
      if (req.ptr) this.#exports.wasm_free(req.ptr, req.len);
      throw errorForCode(RC_OOM, op);
    }
    try {
      const rc = this.#exports.wasm_model_run_v1(handle, req.ptr, req.len, descPtr);
      if (rc !== RC_OK) throw errorForCode(rc, op);
      return readAndFreeDesc(this.#exports, descPtr);
    } finally {
      if (req.ptr) this.#exports.wasm_free(req.ptr, req.len);
      this.#exports.wasm_free(descPtr, 8);
    }
  }

  check(options = {}) {
    return this.#run({ version: 1, op: "check", ...normalizeCheckOpts(options) }, "Model.check");
  }

  validateTrace(ndjson, options = {}) {
    return this.#run(
      { version: 1, op: "trace", ndjson, ...normalizeTraceOpts(options) },
      "Model.validateTrace",
    );
  }

  startTraceSession(options = null) {
    const handle = this.#requireOpen("Model.startTraceSession");
    const outPtr = this.#exports.wasm_alloc(4);
    if (outPtr === 0) throw errorForCode(RC_OOM, "Model.startTraceSession");
    let req = { ptr: 0, len: 0 };
    try {
      if (options != null) {
        const bytes = encoder.encode(JSON.stringify({ version: 1, ...normalizeTraceOpts(options) }));
        req = allocBytes(this.#exports, bytes);
      }
      const rc = this.#exports.wasm_session_create_v1(handle, req.ptr, req.len, outPtr);
      if (rc !== RC_OK) throw errorForCode(rc, "Model.startTraceSession");
      const sessHandle = new Uint32Array(this.#exports.memory.buffer, outPtr, 1)[0];
      return new TraceSession(this.#exports, sessHandle);
    } finally {
      if (req.ptr) this.#exports.wasm_free(req.ptr, req.len);
      this.#exports.wasm_free(outPtr, 4);
    }
  }

  close() {
    if (this.#handle !== 0) {
      const handle = this.#handle;
      this.#handle = 0;
      this.#exports.wasm_model_free_v1(handle);
    }
  }

  [Symbol.dispose]() {
    this.close();
  }
}

export class TigerTla {
  #exports;

  constructor(instance) {
    const exports = instance.exports;
    if (typeof exports.wasm_abi_version !== "function" || exports.wasm_abi_version() !== 1) {
      throw new TigerTlaError(RC_UNSUPPORTED, "Expected tiger-tla-core.wasm ABI v1");
    }
    this.#exports = exports;
  }

  get abiVersion() {
    return this.#exports.wasm_abi_version();
  }

  #runOneShot(payload, op) {
    const bytes = encoder.encode(JSON.stringify(payload));
    const req = allocBytes(this.#exports, bytes);
    const descPtr = this.#exports.wasm_alloc(8);
    if (descPtr === 0) {
      if (req.ptr) this.#exports.wasm_free(req.ptr, req.len);
      throw errorForCode(RC_OOM, op);
    }
    try {
      const rc = this.#exports.wasm_run_v1(req.ptr, req.len, descPtr);
      if (rc !== RC_OK) throw errorForCode(rc, op);
      return readAndFreeDesc(this.#exports, descPtr);
    } finally {
      if (req.ptr) this.#exports.wasm_free(req.ptr, req.len);
      this.#exports.wasm_free(descPtr, 8);
    }
  }

  check(workspace, options = {}) {
    return this.#runOneShot(
      { version: 1, op: "check", ...normalizeWorkspace(workspace), ...normalizeCheckOpts(options) },
      "TigerTla.check",
    );
  }

  validateTrace(workspace, ndjson, options = {}) {
    return this.#runOneShot(
      {
        version: 1,
        op: "trace",
        ...normalizeWorkspace(workspace),
        ndjson,
        ...normalizeTraceOpts(options),
      },
      "TigerTla.validateTrace",
    );
  }

  tryPrepare(workspace) {
    const bytes = encoder.encode(JSON.stringify({ version: 1, ...normalizeWorkspace(workspace) }));
    const req = allocBytes(this.#exports, bytes);
    const handlePtr = this.#exports.wasm_alloc(4);
    const descPtr = this.#exports.wasm_alloc(8);
    if (handlePtr === 0 || descPtr === 0) {
      if (req.ptr) this.#exports.wasm_free(req.ptr, req.len);
      if (handlePtr) this.#exports.wasm_free(handlePtr, 4);
      if (descPtr) this.#exports.wasm_free(descPtr, 8);
      throw errorForCode(RC_OOM, "TigerTla.prepare");
    }
    try {
      const rc = this.#exports.wasm_prepare_v1(req.ptr, req.len, handlePtr, descPtr);
      if (rc === RC_OK) {
        const handle = new Uint32Array(this.#exports.memory.buffer, handlePtr, 1)[0];
        return { ok: true, model: new Model(this.#exports, handle) };
      }
      if (rc === RC_REJECTED) {
        return { ok: false, diagnostic: readAndFreeDesc(this.#exports, descPtr) };
      }
      throw errorForCode(rc, "TigerTla.prepare");
    } finally {
      if (req.ptr) this.#exports.wasm_free(req.ptr, req.len);
      this.#exports.wasm_free(handlePtr, 4);
      this.#exports.wasm_free(descPtr, 8);
    }
  }

  prepare(workspace) {
    const res = this.tryPrepare(workspace);
    if (!res.ok) throw new PrepareRejectedError(res.diagnostic);
    return res.model;
  }
}

async function readDefaultWasmBytes() {
  const url = new URL("./tiger-tla-core.wasm", import.meta.url);
  if (url.protocol === "file:") {
    const { readFile } = await import("node:fs/promises");
    return readFile(url);
  }
  return fetch(url);
}

/**
 * Loads `tiger-tla-core.wasm` (0 host imports required).
 * When `source` is omitted, loads the bundled `./tiger-tla-core.wasm` next to this module.
 * Also accepts a `WebAssembly.Module`, `BufferSource` (`Uint8Array` / `ArrayBuffer`),
 * `URL`, or fetch `Response`.
 */
export async function loadTigerTla(source) {
  let resolved = source;
  if (resolved === undefined) {
    resolved = await readDefaultWasmBytes();
  } else if (resolved instanceof URL) {
    if (resolved.protocol === "file:") {
      const { readFile } = await import("node:fs/promises");
      resolved = await readFile(resolved);
    } else {
      resolved = await fetch(resolved);
    }
  }
  let instance;
  if (resolved instanceof WebAssembly.Module) {
    instance = await WebAssembly.instantiate(resolved, {});
  } else if (typeof Response !== "undefined" && resolved instanceof Response) {
    if (typeof WebAssembly.instantiateStreaming === "function") {
      try {
        ({ instance } = await WebAssembly.instantiateStreaming(resolved.clone(), {}));
      } catch {
        const bytes = await resolved.arrayBuffer();
        ({ instance } = await WebAssembly.instantiate(bytes, {}));
      }
    } else {
      const bytes = await resolved.arrayBuffer();
      ({ instance } = await WebAssembly.instantiate(bytes, {}));
    }
  } else {
    ({ instance } = await WebAssembly.instantiate(resolved, {}));
  }
  return new TigerTla(instance);
}
