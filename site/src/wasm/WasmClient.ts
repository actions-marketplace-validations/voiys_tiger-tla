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
 *   // The root provides it once (entry.ts): `WasmClient.layer`. A page provides nothing.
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
 * - One instance for the app, at the root: its Layer owns the worker (`WasmWorker`), started on first use
 *   and terminated when the app goes. An LSP session ends when its last listener goes (the editor closed),
 *   so the next one starts clean.
 * - Interrupting a `check` STOPS its run: the fiber's interruption (a Stop button that interrupts the
 *   Command, a newer check that replaces it, the page going) stops the worker, the only way to end a
 *   wasm run, and the next call starts a fresh one. Nothing to remember to call: the runtime interrupts.
 *   The worker is shared: a check another caller had posted to the stopped worker is posted again to the
 *   fresh one and gets its own result (the stop reaches only the run it belongs to), and every open
 *   `lsp.messages` ends with `reason: "stopped"` (its session died with the worker: subscribe again and
 *   send `initialize` again). Modelled in ttla before it was written (a naive stop hands the queued
 *   check of another page the stop; reposting does not).
 *
 * - The implementation is live.ts, its own chunk: the root's Layer is a facade that loads it on the first call
 *   (`whenReady`, `check`, the LSP), so the entry carries none of it. Code that did not arrive is a
 *   `WasmClientError` with `reason: "boot"`, like a worker that could not start.
 *
 * Tests provide `WasmClient.memory({...})` (canned results, no worker) or `WasmClient.layerWith(create)`
 * (the real service over a fake worker, to test its failure handling).
 */
import { Context, Effect, Layer, Stream } from "effect";

import type { WasmClient as WasmClientHandle } from "../contracts.ts";
import type { WasmEngineState } from "./client.ts";
import { WasmClientError } from "./error.ts";
import type { WasmCheckRequest, WasmCheckResult } from "./schema.ts";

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
  /**
   * The promise surface of `src/contracts.ts`. `check` is decoded by the service, whatever it resolves to.
   * `resetLsp` (the browser's has it) ends the language server's session when the last listener goes, so
   * the next one starts clean.
   */
  readonly client: Pick<WasmClientHandle, "whenReady" | "check" | "sendLsp" | "onLspMessage" | "dispose"> & { readonly resetLsp?: () => void };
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

export class WasmClient extends Context.Service<WasmClient, WasmClientApi>()("tiger/wasm/WasmClient") {
  /** The service over any worker (live.ts, loaded here): `create` runs on first use and again after the worker fails. */
  static readonly layerWith = (create: () => WasmBackend) => Layer.unwrap(Effect.promise(() => import("./live.ts")).pipe(Effect.map((live) => live.layerWith(create))));

  /**
   * The browser's checker (`/worker.js`), with the worker it owns: provided ONCE, at the root (entry.ts,
   * and the Worker's render, which builds it and never calls it). Pages ask for `WasmClient` and provide
   * nothing. Builds without starting or loading anything: the first call loads live.ts and builds its
   * Layer in this one's scope, so the worker is terminated when the app goes.
   */
  static readonly layer = Layer.effect(
    WasmClient,
    Effect.gen(function* () {
      const scope = yield* Effect.scope;
      let loaded: WasmClientApi | undefined;
      const live = yield* Effect.cached(
        Effect.tryPromise({ try: () => import("./live.ts"), catch: (cause) => WasmClientError.because("boot", cause) }).pipe(
          Effect.flatMap((module) => Layer.buildWithScope(module.liveLayer, scope)),
          Effect.map((context) => {
            loaded = Context.get(context, WasmClient);
            return loaded;
          }),
        ),
      );
      return WasmClient.of({
        whenReady: Effect.flatMap(live, (client) => client.whenReady),
        isReady: Effect.suspend(() => (loaded === undefined ? Effect.succeed(false) : loaded.isReady)),
        check: (request) => Effect.flatMap(live, (client) => client.check(request)),
        lsp: {
          send: (message) => Effect.flatMap(live, (client) => client.lsp.send(message)),
          messages: Stream.unwrap(Effect.map(live, (client) => client.lsp.messages)),
        },
      });
    }),
  );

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
