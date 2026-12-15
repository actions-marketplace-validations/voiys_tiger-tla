/**
 * The WebAssembly checker (model checker + language server in a Web Worker), behind a service.
 *
 *   const check = Command.make("Check", { args: { request: WasmCheckRequest } }, ({ request }) =>
 *     Effect.gen(function* () {
 *       const wasm = yield* WasmClient;
 *       return yield* wasm.check(request).pipe(
 *         Effect.map(Message.Checked),
 *         Effect.catchTag("WasmClientError", (error) => Effect.succeed(Message.FailedCheck({ reason: error.reason }))),
 *       );
 *     }));
 *   export const Page = PageNoDeps.pipe(Component.provide(WasmClient.layer));
 *
 * - Nothing starts until a method is called. Building the Layer (on the server too) touches no `Worker`,
 *   `window` or `document`; `whenReady`, `check` and the LSP calls start the worker, `isReady` never does.
 * - A result is decoded with the `WasmCheckResult` Schema. A result that does not fit is a
 *   `WasmClientError` with `reason: "protocol"`, never a half-typed value.
 * - Not sticky. `client.ts` keeps a failed worker so every caller sees its error; this service does not:
 *   the first call after a boot failure or a crash drops the dead worker and starts a fresh one. The
 *   call that hit the failure still gets the failure.
 * - The LSP is a session inside the worker. When the worker fails, `lsp.messages` fails with the reason
 *   (once), and the next session starts on a fresh worker: subscribe again and send `initialize` again.
 *   `lsp.send` into a worker that has failed since the last call fails with that reason instead of being
 *   dropped (the raw client drops it).
 * - The Layer's scope owns the lease: closing it ends the streams and releases the page's hold on the
 *   shared worker (the worker itself stays up for other pages).
 * - Interrupting a `check` STOPS its run: the fiber's interruption (a Stop button that interrupts the
 *   Command, a newer check that replaces it, the page going) stops the worker, the only way to end a
 *   wasm run, and the next call starts a fresh one. Nothing to remember to call: the runtime interrupts.
 *   The worker is shared: a check another caller had posted to the stopped worker is posted again to the
 *   fresh one and gets its own result (the stop reaches only the run it belongs to), and every open
 *   `lsp.messages` ends with `reason: "stopped"` (its session died with the worker: subscribe again and
 *   send `initialize` again). Modelled in ttla before it was written (a naive stop hands the queued
 *   check of another page the stop; reposting does not).
 *
 * Tests provide `WasmClient.memory({...})` (canned results, no worker) or `WasmClient.layerWith(create)`
 * (the real service over a fake worker, to test its failure handling).
 */
import { Cause, Context, Effect, Layer, Queue, Result, type Scope, Stream } from "effect";

import type { WasmClient as WasmClientHandle } from "../contracts.ts";
import {
  leaseWasmClient,
  onWasmEngineStop,
  stopWasmEngine,
  wasmEngineStops,
  onWasmEngineFailure,
  peekWasmEngine,
  resetFailedWasmEngine,
  WasmClientError,
  type WasmEngineState,
} from "./client.ts";
import { decodeWasmCheckResult, type WasmCheckRequest, type WasmCheckResult } from "./schema.ts";

export { WasmClientError };
export type { WasmEngineState };

/** What the service needs from a worker. The browser's is `browserBackend`; a test brings a fake. */
export interface WasmBackend {
  /**
   * The stop (the browser's always has it): `stop` ends the SHARED worker (every caller's) and the next
   * call starts a fresh one; `stops` counts stops so far (a call compares it before and after); `onStop`
   * hears each stop. A backend without them (an older test's fake) cannot stop: an interrupted call only
   * stops waiting.
   */
  readonly stop?: () => void;
  readonly stops?: () => number;
  readonly onStop?: (listener: () => void) => () => void;
  /** The promise surface of `src/contracts.ts`. `check` is decoded by the service, whatever it resolves to. */
  readonly client: Pick<WasmClientHandle, "whenReady" | "check" | "sendLsp" | "onLspMessage" | "dispose">;
  /** The worker's state, without starting it. `failed` retires this backend. */
  readonly state: () => WasmEngineState;
  /** Calls the listener when the worker fails (boot failure, crash, bad message). Returns an unsubscribe. */
  readonly onFailure: (listener: (error: WasmClientError) => void) => () => void;
}

export interface WasmClientApi {
  /** Starts loading the checker if needed and waits for it. */
  readonly whenReady: Effect.Effect<void, WasmClientError>;
  /** True when the checker is loaded. Never starts loading. */
  readonly isReady: Effect.Effect<boolean>;
  /** One check, decoded with `WasmCheckResult`. */
  readonly check: (request: WasmCheckRequest) => Effect.Effect<WasmCheckResult, WasmClientError>;
  readonly lsp: {
    /** One JSON-RPC message to the language server. */
    readonly send: (message: string) => Effect.Effect<void, WasmClientError>;
    /** The server's JSON-RPC messages, from the moment the stream is run. Fails when the worker does. */
    readonly messages: Stream.Stream<string, WasmClientError>;
  };
}

/** The shared worker, through a page-scoped lease; a failed worker is reset before a new lease is handed out. */
export const browserBackend = (): WasmBackend => {
  resetFailedWasmEngine();
  return {
    client: leaseWasmClient(),
    state: peekWasmEngine,
    onFailure: onWasmEngineFailure,
    stop: stopWasmEngine,
    stops: wasmEngineStops,
    onStop: onWasmEngineStop,
  };
};

/** A check is posted again at most this often after other callers' stops took its worker (a bug guard, not a policy). */
const MAX_REPOSTS = 8;

interface Slot {
  readonly backend: WasmBackend;
  readonly streams: Set<(error: WasmClientError) => void>;
  unsubscribe: () => void;
  /** Spoke LSP: the worker holds a session that dies with it. */
  usedLsp: boolean;
}

const disposedError = (): WasmClientError =>
  WasmClientError.because("disposed", "the WasmClient service was closed");

const asWasmClientError = (cause: unknown): WasmClientError =>
  cause instanceof WasmClientError
    ? cause
    : WasmClientError.because("protocol", cause);

const make = (create: () => WasmBackend): Effect.Effect<WasmClientApi, never, Scope.Scope> =>
  Effect.gen(function* () {
    let current: Slot | undefined;
    let closed = false;
    /** Why the last LSP session ended, until someone is told (a new subscription starts a new session). */
    let lspLoss: WasmClientError | undefined;

    /** Forgets a slot (once) and tells its streams why. Does not dispose: pending promises keep their own reason. */
    const retire = (slot: Slot, error: WasmClientError): void => {
      if (current === slot) current = undefined;
      if (slot.usedLsp && !closed) lspLoss = error;
      slot.unsubscribe();
      const streams = [...slot.streams];
      slot.streams.clear();
      for (const fail of streams) fail(error);
    };

    const failedError = (): WasmClientError =>
      WasmClientError.because("crashed", "the tiger-tla worker failed");

    const stoppedError = (): WasmClientError => WasmClientError.because("stopped", "a check was interrupted, so its worker was stopped");

    /**
     * One call that a stop may take down: interrupting it while its call is out stops the worker (unless a
     * stop already took that worker), and a call another caller's stop took is made again on the fresh
     * worker, so the stop reaches only the run it belongs to.
     */
    const stoppable = <A>(run: (slot: Slot) => Promise<A>): Effect.Effect<A, WasmClientError> =>
      Effect.gen(function* () {
        for (let posts = 0; ; posts++) {
          const slot = yield* open;
          const stops = slot.backend.stops ?? (() => 0);
          const before = stops();
          const outcome = yield* call(slot, () => run(slot)).pipe(
            Effect.onInterrupt(() =>
              Effect.sync(() => {
                if (stops() === before) slot.backend.stop?.();
              }),
            ),
            Effect.result,
          );
          if (Result.isSuccess(outcome)) return outcome.success;
          const error = outcome.failure;
          const takenByAStop = stops() !== before && (error.reason === "disposed" || error.reason === "stopped");
          if (!takenByAStop) return yield* Effect.fail(error);
          if (posts >= MAX_REPOSTS) return yield* Effect.fail(WasmClientError.because("stopped", `the worker was stopped ${posts + 1} times under one call`));
        }
      });

    /** The live slot; a failed one is retired and replaced. `create` runs here, lazily. */
    const open = Effect.suspend((): Effect.Effect<Slot, WasmClientError> => {
      if (closed) return Effect.fail(disposedError());
      if (current !== undefined && current.backend.state() === "failed") retire(current, failedError());
      if (current === undefined) {
        const backend = create();
        const slot: Slot = { backend, streams: new Set(), unsubscribe: () => undefined, usedLsp: false };
        const offFailure = backend.onFailure((error) => retire(slot, error));
        // The shared worker was stopped (here or by another caller): this slot's session died with it.
        const offStop = (backend.onStop ?? (() => () => undefined))(() => {
          retire(slot, stoppedError());
          slot.backend.client.dispose();
        });
        slot.unsubscribe = () => {
          offFailure();
          offStop();
        };
        current = slot;
      }
      return Effect.succeed(current);
    });

    /** A call into the worker: a failure of the worker retires the slot, so the next call starts a fresh one. */
    const call = <A>(slot: Slot, run: () => Promise<A>): Effect.Effect<A, WasmClientError> =>
      Effect.tryPromise({ try: run, catch: asWasmClientError }).pipe(
        Effect.tapError((error) =>
          Effect.sync(() => {
            if (error.reason !== "disposed" || slot.backend.state() === "failed") retire(slot, error);
          }),
        ),
      );

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        closed = true;
        const slot = current;
        if (slot === undefined) return;
        retire(slot, disposedError());
        slot.backend.client.dispose();
      }),
    );

    const whenReady = stoppable((slot) => slot.backend.client.whenReady()).pipe(Effect.asVoid);

    const isReady = Effect.suspend(() => {
      if (closed) return Effect.succeed(false);
      return Effect.map(Effect.orDie(open), (slot) => slot.backend.state() === "ready");
    });

    const check = (request: WasmCheckRequest): Effect.Effect<WasmCheckResult, WasmClientError> =>
      Effect.gen(function* () {
        const raw = yield* stoppable((slot) => slot.backend.client.check(request) as Promise<unknown>);
        return yield* decodeWasmCheckResult(raw).pipe(
          Effect.mapError((error) => WasmClientError.because("protocol", `the tiger-tla checker sent a result that does not fit its schema: ${error.message}`)),
          Effect.tapError((error) => Effect.logError(`[tiger-tla] wasm ${error.reason}:`, error.cause)),
        );
      });

    const send = (message: string): Effect.Effect<void, WasmClientError> =>
      Effect.suspend(() => {
        if (closed) return Effect.fail(disposedError());
        // A worker that failed took the LSP session with it: say so once, never drop the message silently.
        if (current !== undefined && current.backend.state() === "failed") retire(current, failedError());
        if (lspLoss !== undefined) {
          const error = lspLoss;
          lspLoss = undefined;
          return Effect.fail(error);
        }
        return Effect.flatMap(open, (slot) =>
          Effect.try({
            try: () => {
              slot.usedLsp = true;
              slot.backend.client.sendLsp(message);
            },
            catch: asWasmClientError,
          }),
        );
      });

    const messages = Stream.callback<string, WasmClientError>((queue) =>
      Effect.gen(function* () {
        const slot = yield* open;
        slot.usedLsp = true;
        lspLoss = undefined;
        const fail = (error: WasmClientError): void => void Queue.failCauseUnsafe(queue, Cause.fail(error));
        slot.streams.add(fail);
        const stop = slot.backend.client.onLspMessage((payload) => void Queue.offerUnsafe(queue, payload));
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            stop();
            slot.streams.delete(fail);
          }),
        );
      }),
    );

    return { whenReady, isReady, check, lsp: { send, messages } };
  });

export class WasmClient extends Context.Service<WasmClient, WasmClientApi>()("tiger/wasm/WasmClient") {
  /** The service over any worker: `create` runs on first use and again after the worker fails. */
  static readonly layerWith = (create: () => WasmBackend) => Layer.effect(WasmClient, make(create));

  /** The browser's checker (`/worker.js`). Builds without starting anything. */
  static readonly layer = WasmClient.layerWith(browserBackend);

  /**
   * A checker that answers from the test, with no worker. `check` defaults to failing loudly (a test that
   * did not expect a check must not get a made-up result). `requests` and `sent` record what the page did.
   */
  static readonly memory = (
    handlers: {
      readonly check?: (request: WasmCheckRequest) => Effect.Effect<WasmCheckResult, WasmClientError>;
      readonly whenReady?: Effect.Effect<void, WasmClientError>;
      /** What `isReady` says. Default true. */
      readonly ready?: boolean;
      /** The LSP messages the server "sends". Default: none, ever. */
      readonly messages?: Stream.Stream<string, WasmClientError>;
    } = {},
  ) => {
    const requests: Array<WasmCheckRequest> = [];
    const sent: Array<string> = [];
    const layer = Layer.succeed(WasmClient, {
      whenReady: handlers.whenReady ?? Effect.void,
      isReady: Effect.succeed(handlers.ready ?? true),
      check: (request) => {
        requests.push(request);
        return (
          handlers.check?.(request) ??
          Effect.fail(WasmClientError.because("crashed", "WasmClient.memory has no `check` handler for this test"))
        );
      },
      lsp: {
        send: (message) => Effect.sync(() => void sent.push(message)),
        messages: handlers.messages ?? Stream.never,
      },
    });
    return { layer, requests, sent } as const;
  };
}
