/**
 * Singleton Dedicated Web Worker client for `/worker.js` + `/tiger-tla.wasm`
 * (model checker + language server).
 *
 * - `createWasmClient()` returns the process-wide ROOT client. Its `dispose()`
 *   terminates the worker (hard stop, e.g. to abort a runaway check); the next
 *   call on any client lazily boots a fresh worker.
 * - `leaseWasmClient()` returns a page-scoped view (what `PageContext.wasm`
 *   hands to pages). Its `dispose()` only detaches that page: its pending
 *   promises reject immediately with `reason: "disposed"`, its LSP listeners
 *   are removed, and if it ever spoke LSP the shared LSP session is reset so
 *   the next page starts clean. The worker keeps running.
 *
 * Worker protocol (docs/worker.js): in `{ type: "check", id, ... }`,
 * `{ type: "lsp", payload }`, `{ type: "lsp_reset" }`; out `{ type: "ready", bytes }`,
 * `{ type: "result", id, result }`, `{ type: "lsp", payload }`, `{ type: "error", message }`.
 * Checks run serially inside the worker and are only posted after `ready`
 * (worker.js itself buffers LSP traffic until the wasm is instantiated).
 */
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";

import type { WasmCheckRequest, WasmCheckResult, WasmClient } from "../contracts.ts";

export const WASM_WORKER_URL = "/worker.js";

/** boot: worker/wasm failed to load · crashed: worker died · disposed: client torn down · protocol: bad message · stopped: a check was interrupted, so the worker was stopped (WasmClient.ts) */
export type WasmFailureReason = "boot" | "crashed" | "disposed" | "protocol" | "stopped";

/** What a reader sees for each reason: no file, function or worker name. The detail for a developer rides in the error's `cause`. */
export const WASM_FAILURE_MESSAGE: Readonly<Record<WasmFailureReason, string>> = {
  boot: "The checker could not start",
  crashed: "The checker stopped working",
  disposed: "The checker was closed before it finished",
  protocol: "The checker's answer could not be read",
  stopped: "The checker was stopped",
};

/** `message` is the reader's sentence; `cause` is the detail for the console and the logs. */
export class WasmClientError extends Data.TaggedError("WasmClientError")<{
  readonly reason: WasmFailureReason;
  readonly message: string;
  readonly cause?: unknown;
}> {
  /** The error for `reason`, with the reader's sentence for it and `cause` (an Error or a message) as the detail. */
  static because(reason: WasmFailureReason, cause?: unknown): WasmClientError {
    return new WasmClientError({ reason, message: WASM_FAILURE_MESSAGE[reason], cause: typeof cause === "string" ? new Error(cause) : cause });
  }
}

type WorkerInbound =
  | { readonly type: "ready"; readonly bytes: number }
  | { readonly type: "result"; readonly id: number; readonly result: WasmCheckResult }
  | { readonly type: "lsp"; readonly payload: string }
  | { readonly type: "error"; readonly message: string };

interface PendingCheck {
  readonly resolve: (result: WasmCheckResult) => void;
  readonly reject: (error: WasmClientError) => void;
}

const isInbound = (data: unknown): data is WorkerInbound =>
  typeof data === "object" && data !== null && typeof (data as { type?: unknown }).type === "string";

const toWasmClientError = (cause: unknown): WasmClientError =>
  cause instanceof WasmClientError
    ? cause
    : WasmClientError.because("protocol", cause);

/** One live worker. Replaced (never revived) after dispose or crash. */
class WasmEngine {
  private readonly worker: Worker;
  private readonly pending = new Map<number, PendingCheck>();
  private readonly lspListeners = new Set<(payload: string) => void>();
  private readonly readyPromise: Promise<{ readonly bytes: number }>;
  private resolveReady!: (value: { readonly bytes: number }) => void;
  private rejectReady!: (error: WasmClientError) => void;
  private nextId = 1;
  private isReady = false;
  private failure: WasmClientError | null = null;
  private terminated = false;

  constructor(url: string) {
    this.readyPromise = new Promise((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    // A boot failure nobody awaited yet must not surface as an unhandled
    // rejection; every caller still observes it through `whenReady()`/`check()`.
    this.readyPromise.catch(() => undefined);

    this.worker = new Worker(url, { name: "tiger-tla-wasm" });
    this.worker.addEventListener("message", (event: MessageEvent<unknown>) => this.onMessage(event.data));
    this.worker.addEventListener("error", (event: ErrorEvent) => {
      event.preventDefault();
      this.fail(WasmClientError.because(this.isReady ? "crashed" : "boot", `tiger-tla worker error: ${event.message || `failed to load ${url}`}`));
    });
    this.worker.addEventListener("messageerror", () => {
      this.fail(WasmClientError.because("protocol", "tiger-tla worker sent an undecodable message"));
    });
  }

  get alive(): boolean {
    return !this.terminated && this.failure === null;
  }

  get state(): WasmEngineState {
    if (!this.alive) return "failed";
    return this.isReady ? "ready" : "booting";
  }

  whenReady(): Promise<{ readonly bytes: number }> {
    return this.readyPromise;
  }

  async check(req: WasmCheckRequest): Promise<WasmCheckResult> {
    if (this.failure !== null) throw this.failure;
    await this.readyPromise;
    if (this.failure !== null) throw this.failure;
    if (this.terminated) throw WasmClientError.because("disposed", "tiger-tla wasm client was disposed");
    const id = this.nextId++;
    return new Promise<WasmCheckResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({
        type: "check",
        id,
        tla: req.tla,
        cfg: req.cfg,
        deadlock: req.deadlock,
        symbolic: req.symbolic ?? false,
        symmetry: req.symmetry ?? false,
        graph: req.graph ?? true,
      });
    });
  }

  sendLsp(payload: string): void {
    if (this.alive) this.worker.postMessage({ type: "lsp", payload });
  }

  resetLsp(): void {
    if (this.alive) this.worker.postMessage({ type: "lsp_reset" });
  }

  onLspMessage(listener: (payload: string) => void): () => void {
    this.lspListeners.add(listener);
    return () => {
      this.lspListeners.delete(listener);
    };
  }

  terminate(): void {
    if (this.terminated) return;
    this.terminated = true;
    this.worker.terminate();
    const error = WasmClientError.because("disposed", "tiger-tla wasm client was disposed");
    if (!this.isReady) this.rejectReady(error);
    this.rejectAll(error);
    this.lspListeners.clear();
  }

  private onMessage(data: unknown): void {
    if (!isInbound(data)) {
      this.fail(WasmClientError.because("protocol", `unexpected worker message: ${String(data)}`));
      return;
    }
    switch (data.type) {
      case "ready":
        this.isReady = true;
        this.resolveReady({ bytes: data.bytes });
        return;
      case "result": {
        const entry = this.pending.get(data.id);
        if (entry === undefined) return;
        this.pending.delete(data.id);
        entry.resolve(data.result);
        return;
      }
      case "lsp":
        for (const listener of [...this.lspListeners]) {
          try {
            listener(data.payload);
          } catch (error) {
            console.error("[tiger-tla] lsp listener threw:", error);
          }
        }
        return;
      case "error":
        this.fail(WasmClientError.because(this.isReady ? "crashed" : "boot", data.message));
        return;
    }
  }

  private fail(error: WasmClientError): void {
    if (this.failure !== null || this.terminated) return;
    this.failure = error;
    console.error(`[tiger-tla] wasm ${error.reason}:`, error.cause);
    this.rejectReady(error);
    this.rejectAll(error);
    // After the rejections: a listener that drops its lease must not beat the pending promises' own reasons.
    queueMicrotask(() => {
      for (const listener of [...failureListeners]) {
        try {
          listener(error);
        } catch (cause) {
          console.error("[tiger-tla] failure listener threw:", cause);
        }
      }
    });
  }

  private rejectAll(error: WasmClientError): void {
    const entries = [...this.pending.values()];
    this.pending.clear();
    for (const entry of entries) entry.reject(error);
  }
}

/** idle: no worker yet · booting: loading the wasm · ready: loaded · failed: boot failure, crash or bad message (sticky until reset). */
export type WasmEngineState = "idle" | "booting" | "ready" | "failed";

const failureListeners = new Set<(error: WasmClientError) => void>();

let engine: WasmEngine | null = null;

/**
 * The live engine, booting a fresh worker if there is none yet or the last one
 * was disposed. A FAILED engine is kept (not silently respawned) so every caller
 * sees the boot/crash error; call `createWasmClient().dispose()` to retry.
 */
const currentEngine = (): WasmEngine => {
  if (engine === null) engine = new WasmEngine(WASM_WORKER_URL);
  return engine;
};

const rootClient: WasmClient = {
  whenReady: () => currentEngine().whenReady(),
  check: (req) => currentEngine().check(req),
  sendLsp: (payload) => currentEngine().sendLsp(payload),
  resetLsp: () => currentEngine().resetLsp(),
  onLspMessage: (listener) => currentEngine().onLspMessage(listener),
  dispose: () => {
    engine?.terminate();
    engine = null;
  },
};

/** The shared worker's state. Never starts a worker. */
export const peekWasmEngine = (): WasmEngineState => (engine === null ? "idle" : engine.state);

/** How often the shared worker has been stopped, and who hears it: kept with the worker they are about. */
let engineStops = 0;
const stopListeners = new Set<() => void>();

/**
 * Stops the shared worker on purpose (a check was interrupted: WasmClient.ts): the run in it ends now,
 * every pending promise rejects as on a dispose, then every listener hears it (before those rejections
 * land, so a caller can tell a stop it did not cause from its own failure). The next call boots fresh.
 */
export const stopWasmEngine = (): void => {
  engineStops += 1;
  engine?.terminate();
  engine = null;
  for (const listener of [...stopListeners]) listener();
};

/** How many times the shared worker has been stopped (`stopWasmEngine`). */
export const wasmEngineStops = (): number => engineStops;

/** Calls `listener` right after each `stopWasmEngine`. Returns an unsubscribe. */
export const onWasmEngineStop = (listener: () => void): (() => void) => {
  stopListeners.add(listener);
  return () => {
    stopListeners.delete(listener);
  };
};

/** Drops the shared worker if it FAILED (a healthy one is left alone), so the next call boots a fresh one. */
export const resetFailedWasmEngine = (): void => {
  if (engine === null || engine.alive) return;
  engine.terminate();
  engine = null;
};

/** Calls `listener` (after the pending promises have rejected) whenever the shared worker fails. Returns an unsubscribe. */
export const onWasmEngineFailure = (listener: (error: WasmClientError) => void): (() => void) => {
  failureListeners.add(listener);
  return () => {
    failureListeners.delete(listener);
  };
};

/** The process-wide singleton client (lazy: no worker is spawned until first use). */
export const createWasmClient = (): WasmClient => rootClient;

/** A page-scoped lease on the singleton; see the module doc for `dispose()` semantics. */
export const leaseWasmClient = (): WasmClient => {
  let disposed = false;
  let usedLsp = false;
  const unsubscribers = new Set<() => void>();
  const pendingRejects = new Set<(error: WasmClientError) => void>();

  const disposedError = (): WasmClientError =>
    WasmClientError.because("disposed", "the page that owned this wasm lease was unmounted");

  const guard = <A>(start: () => Promise<A>): Promise<A> => {
    if (disposed) return Promise.reject(disposedError());
    return new Promise<A>((resolve, reject) => {
      pendingRejects.add(reject);
      start().then(
        (value) => {
          pendingRejects.delete(reject);
          if (disposed) reject(disposedError());
          else resolve(value);
        },
        (error: unknown) => {
          pendingRejects.delete(reject);
          reject(toWasmClientError(error));
        },
      );
    });
  };

  return {
    whenReady: () => guard(() => currentEngine().whenReady()),
    check: (req) => guard(() => currentEngine().check(req)),
    sendLsp: (payload) => {
      if (disposed) return;
      usedLsp = true;
      currentEngine().sendLsp(payload);
    },
    resetLsp: () => {
      if (!disposed) currentEngine().resetLsp();
    },
    onLspMessage: (listener) => {
      if (disposed) return () => undefined;
      const unsubscribe = currentEngine().onLspMessage(listener);
      unsubscribers.add(unsubscribe);
      return () => {
        unsubscribe();
        unsubscribers.delete(unsubscribe);
      };
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const unsubscribe of unsubscribers) unsubscribe();
      unsubscribers.clear();
      const error = disposedError();
      for (const reject of pendingRejects) reject(error);
      pendingRejects.clear();
      if (usedLsp && engine !== null && engine.alive) engine.resetLsp();
    },
  };
};

/** Effect wrapper for a check: `yield* checkSpec(client, req)` (the WasmClient service replaces it, kit round 1). */
export const checkSpec = (client: WasmClient, req: WasmCheckRequest): Effect.Effect<WasmCheckResult, WasmClientError> =>
  Effect.tryPromise({ try: () => client.check(req), catch: toWasmClientError });

/** Effect wrapper resolving once the wasm is instantiated (yields its byte size). */
export const awaitWasmReady = (client: WasmClient): Effect.Effect<{ readonly bytes: number }, WasmClientError> =>
  Effect.tryPromise({ try: () => client.whenReady(), catch: toWasmClientError });
