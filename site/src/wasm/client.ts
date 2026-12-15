/**
 * The Dedicated Web Worker for `/worker.js` + `/tiger-tla.wasm` (model checker + language server), as
 * promises: `WasmWorkerHost` owns the app's one worker and hands out leases. The app reaches it only
 * through the `WasmClient` service (WasmClient.ts), whose root Layer builds the host.
 *
 * Worker protocol (public/worker.js): in `{ type: "check", id, ... }`,
 * `{ type: "lsp", payload }`, `{ type: "lsp_reset" }`; out `{ type: "ready", bytes }`,
 * `{ type: "result", id, result }`, `{ type: "lsp", payload }`, `{ type: "error", message }`.
 * Checks run serially inside the worker and are only posted after `ready`
 * (worker.js itself buffers LSP traffic until the wasm is instantiated).
 */
import type { WasmCheckRequest, WasmCheckResult, WasmClient } from "../contracts.ts";

export const WASM_WORKER_URL = "/worker.js";

import { WasmClientError } from "./error.ts";

export { WASM_FAILURE_MESSAGE, WasmClientError, type WasmFailureReason } from "./error.ts";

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

  /** `failureListeners`: the host's, told after the pending promises have rejected. */
  constructor(url: string, private readonly failureListeners: ReadonlySet<(error: WasmClientError) => void>) {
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
      for (const listener of [...this.failureListeners]) {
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

/**
 * The one checker worker of an app, and what is known about it: built by the root's `WasmWorker` Layer
 * (WasmClient.ts), which terminates it when the app goes. Nothing starts until a lease calls in.
 *
 * - A FAILED engine is kept (not silently respawned) so every caller sees the boot or crash error;
 *   `resetFailed` drops it, so the next call boots a fresh one.
 * - `stop` ends the worker on purpose (a check was interrupted): the run in it ends now, every pending
 *   promise rejects as on a dispose, then every stop listener hears it (before those rejections land, so
 *   a caller can tell a stop it did not cause from its own failure). The next call boots fresh.
 */
export class WasmWorkerHost {
  private engine: WasmEngine | null = null;
  private stopsSoFar = 0;
  private readonly stopListeners = new Set<() => void>();
  private readonly failureListeners = new Set<(error: WasmClientError) => void>();

  constructor(private readonly url: string = WASM_WORKER_URL) {}

  /** The live engine, booting a fresh worker if there is none yet or the last one was stopped. */
  private current(): WasmEngine {
    if (this.engine === null) this.engine = new WasmEngine(this.url, this.failureListeners);
    return this.engine;
  }

  /** The worker's state. Never starts a worker. */
  readonly state = (): WasmEngineState => (this.engine === null ? "idle" : this.engine.state);

  readonly stop = (): void => {
    this.stopsSoFar += 1;
    this.engine?.terminate();
    this.engine = null;
    for (const listener of [...this.stopListeners]) listener();
  };

  /** How many times the worker has been stopped. */
  readonly stops = (): number => this.stopsSoFar;

  /** Calls `listener` right after each `stop`. Returns an unsubscribe. */
  readonly onStop = (listener: () => void): (() => void) => {
    this.stopListeners.add(listener);
    return () => void this.stopListeners.delete(listener);
  };

  /** Drops the worker if it FAILED (a healthy one is left alone), so the next call boots a fresh one. */
  readonly resetFailed = (): void => {
    if (this.engine === null || this.engine.alive) return;
    this.engine.terminate();
    this.engine = null;
  };

  /** Calls `listener` (after the pending promises have rejected) whenever the worker fails. Returns an unsubscribe. */
  readonly onFailure = (listener: (error: WasmClientError) => void): (() => void) => {
    this.failureListeners.add(listener);
    return () => void this.failureListeners.delete(listener);
  };

  /** Ends the worker for good (the app is going). */
  readonly terminate = (): void => {
    this.engine?.terminate();
    this.engine = null;
  };

  /**
   * A lease on the worker: its `dispose()` only detaches that holder: its pending promises reject at once
   * with `reason: "disposed"`, its LSP listeners are removed, and if it ever spoke LSP the LSP session is
   * reset so the next holder starts clean. The worker keeps running.
   */
  readonly lease = (): WasmClient & { readonly resetLsp: () => void } => {
    let disposed = false;
    let usedLsp = false;
    const unsubscribers = new Set<() => void>();
    const pendingRejects = new Set<(error: WasmClientError) => void>();

    const disposedError = (): WasmClientError => WasmClientError.because("disposed", "the holder of this wasm lease went away");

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
      whenReady: () => guard(() => this.current().whenReady()),
      check: (req) => guard(() => this.current().check(req)),
      sendLsp: (payload) => {
        if (disposed) return;
        usedLsp = true;
        this.current().sendLsp(payload);
      },
      resetLsp: () => {
        if (!disposed && this.engine !== null && this.engine.alive) this.engine.resetLsp();
      },
      onLspMessage: (listener) => {
        if (disposed) return () => undefined;
        const unsubscribe = this.current().onLspMessage(listener);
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
        if (usedLsp && this.engine !== null && this.engine.alive) this.engine.resetLsp();
      },
    };
  };
}
