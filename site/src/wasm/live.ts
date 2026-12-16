/**
 * The checker service's implementation, in its own chunk: the root's `WasmClient.layer` (WasmClient.ts) loads
 * it on the first call, so the entry carries none of it. What it does is WasmClient.ts's header.
 *
 *   liveLayer                                  // the browser's checker with the worker it owns (the root's, lazily)
 *   layerWith(() => backend)                   // the service over any worker (a test's fake)
 *   layerOverWorker                            // over a `WasmWorker` provided beside it (a test that looks at it)
 */
import { Cause, Context, Effect, Layer, Queue, Result, type Scope, Stream } from "effect";

import { WasmClientError, WasmWorkerHost } from "./client.ts";
import { decodeWasmCheckResult, type WasmCheckRequest, type WasmCheckResult } from "./schema.ts";
import { WasmClient, type WasmBackend, type WasmClientApi } from "./WasmClient.ts";

/** The app's worker, through a lease; a failed worker is reset before a new lease is handed out. */
export const browserBackend = (host: WasmWorkerHost): WasmBackend => {
  host.resetFailed();
  return { client: host.lease(), state: host.state, onFailure: host.onFailure, stop: host.stop, stops: host.stops, onStop: host.onStop };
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
            // The last listener went (the editor closed): end the session, so the next one starts clean.
            if (slot.streams.size === 0 && current === slot) slot.backend.client.resetLsp?.();
          }),
        );
      }),
    );

    return { whenReady, isReady, check, lsp: { send, messages } };
  });

/**
 * The app's one checker worker. Its Layer is scoped: it builds the host (starting nothing) and terminates
 * the worker when the app goes. `WasmClient.layer` builds it; nothing else needs it.
 */
export class WasmWorker extends Context.Service<WasmWorker, WasmWorkerHost>()("tiger/wasm/WasmWorker") {
  static readonly layer = Layer.effect(
    WasmWorker,
    Effect.acquireRelease(
      Effect.sync(() => new WasmWorkerHost()),
      (host) => Effect.sync(() => host.terminate()),
    ),
  );
}

/** The service over any worker: `create` runs on first use and again after the worker fails. */
export const layerWith = (create: () => WasmBackend) => Layer.effect(WasmClient, make(create));

/** The browser's checker over a `WasmWorker` provided beside it (a test that looks at the worker). */
export const layerOverWorker = Layer.effect(
  WasmClient,
  Effect.gen(function* () {
    const host = yield* WasmWorker;
    return yield* make(() => browserBackend(host));
  }),
);

/** The browser's checker with the worker it owns. */
export const liveLayer = layerOverWorker.pipe(Layer.provide(WasmWorker.layer));
