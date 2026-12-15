import { afterEach, describe, expect, test } from "bun:test";
import { Cause, Effect, Exit, Fiber, Layer, Scope, Stream } from "effect";

import type { WasmCheckRequest as ContractRequest } from "../contracts.ts";
import { WASM_FAILURE_MESSAGE, type WasmEngineState } from "./client.ts";
import type { WasmCheckResult } from "./schema.ts";
import { WasmBackend, WasmClient, WasmClientError } from "./WasmClient.ts";
import { WasmWorker, layerOverWorker } from "./live.ts";

const request: ContractRequest = { tla: "---- MODULE M ----\n====\n", cfg: "INIT Init\nNEXT Next\n", deadlock: true };

const okResult: WasmCheckResult = { status: "ok", exit_code: 0, generated: 4, distinct: 4, depth: 3, elapsed_ms: 1.5, translated_pluscal: false };

/** A worker the test steers: it boots, fails to boot, crashes, and answers with whatever it is told. */
class FakeWorker {
  state: WasmEngineState = "idle";
  disposed = false;
  bootError: WasmClientError | undefined;
  checkError: WasmClientError | undefined;
  answer: unknown = okResult;
  rejectWith: unknown;
  readonly checks: Array<ContractRequest> = [];
  readonly sentLsp: Array<string> = [];
  readonly lspListeners = new Set<(payload: string) => void>();
  readonly failureListeners = new Set<(error: WasmClientError) => void>();

  fail(error: WasmClientError): void {
    this.state = "failed";
    for (const listener of [...this.failureListeners]) listener(error);
  }

  readonly backend: WasmBackend = {
    state: () => this.state,
    onFailure: (listener) => {
      this.failureListeners.add(listener);
      return () => void this.failureListeners.delete(listener);
    },
    client: {
      whenReady: async () => {
        if (this.bootError !== undefined) {
          this.state = "failed";
          throw this.bootError;
        }
        this.state = "ready";
        return { bytes: 1 };
      },
      check: async (req) => {
        this.checks.push(req);
        if (this.state === "idle") this.state = "ready";
        await new Promise((resolve) => setTimeout(resolve, 1));
        if (this.rejectWith !== undefined) throw this.rejectWith;
        if (this.checkError !== undefined) {
          this.state = "failed";
          throw this.checkError;
        }
        return this.answer as never;
      },
      sendLsp: (payload) => void this.sentLsp.push(payload),
      onLspMessage: (listener) => {
        this.lspListeners.add(listener);
        return () => void this.lspListeners.delete(listener);
      },
      dispose: () => void (this.disposed = true),
    },
  };
}

/** `create` hands out the next prepared worker; `created` is how many the service has asked for. */
const fakes = (...workers: Array<FakeWorker>) => {
  const state = { created: 0 };
  const layer = WasmClient.layerWith(() => {
    const worker = workers[state.created];
    if (worker === undefined) throw new Error(`the service asked for worker #${state.created + 1}, the test prepared ${workers.length}`);
    state.created++;
    return worker.backend;
  });
  return { layer, state };
};

const boot = (message: string) => new WasmClientError({ reason: "boot", message });
const crash = (message: string) => new WasmClientError({ reason: "crashed", message });

const run = <A, E>(effect: Effect.Effect<A, E, WasmClient>, layer: Layer.Layer<WasmClient>) => Effect.runPromise(effect.pipe(Effect.provide(layer)));
const runExit = <A, E, R>(effect: Effect.Effect<A, E, R>, layer: Layer.Layer<R>) => Effect.runPromiseExit(effect.pipe(Effect.provide(layer)));
const failure = <A>(exit: Exit.Exit<A, WasmClientError>): WasmClientError => {
  if (!Exit.isFailure(exit)) throw new Error("expected a failure");
  const error = Cause.findErrorOption(exit.cause);
  if (error._tag !== "Some") throw new Error(`expected a typed failure, got ${Cause.pretty(exit.cause)}`);
  return error.value;
};

describe("WasmClient service", () => {
  test("building the Layer starts nothing; isReady never starts loading; whenReady does", async () => {
    const worker = new FakeWorker();
    const { layer, state } = fakes(worker);
    const program = Effect.gen(function* () {
      const wasm = yield* WasmClient;
      expect(state.created).toBe(0);
      expect(yield* wasm.isReady).toBe(false);
      expect(worker.state).toBe("idle");
      yield* wasm.whenReady;
      expect(yield* wasm.isReady).toBe(true);
    });
    await run(program, layer);
    expect(state.created).toBe(1);
  });

  test("the browser Layer builds and closes without a Worker, and isReady does not start one", async () => {
    const seen = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const host = yield* WasmWorker;
      const before = host.state();
      const wasm = yield* WasmClient;
      const ready = yield* wasm.isReady;
      return { before, ready, after: host.state() };
    }).pipe(Effect.provide(layerOverWorker.pipe(Layer.provideMerge(WasmWorker.layer))))));
    expect(seen).toEqual({ before: "idle", ready: false, after: "idle" });
  });

  test("check decodes the checker's result", async () => {
    const worker = new FakeWorker();
    const result = await run(WasmClient.use((wasm) => wasm.check(request)), fakes(worker).layer);
    expect(result).toEqual(okResult);
    expect(worker.checks).toEqual([request]);
  });

  test("a result that does not fit the Schema is a protocol error naming the field, and the worker stays", async () => {
    const worker = new FakeWorker();
    worker.answer = { ...okResult, status: "success" };
    const { layer, state } = fakes(worker);
    const exit = await runExit(Effect.gen(function* () {
      const wasm = yield* WasmClient;
      const first = yield* Effect.exit(wasm.check(request));
      worker.answer = okResult;
      const second = yield* wasm.check(request);
      return { first, second };
    }), layer);
    if (!Exit.isSuccess(exit)) throw new Error("program failed");
    const error = failure(exit.value.first);
    expect(error.reason).toBe("protocol");
    expect(error.message).toBe(WASM_FAILURE_MESSAGE.protocol);
    expect(String((error.cause as Error).message)).toContain("status");
    expect(exit.value.second).toEqual(okResult);
    expect(state.created).toBe(1);
  });

  test("errors keep their reason; anything else becomes protocol", async () => {
    for (const reason of ["boot", "crashed", "disposed", "protocol"] as const) {
      const worker = new FakeWorker();
      worker.checkError = new WasmClientError({ reason, message: `it said ${reason}` });
      const error = failure(await runExit(WasmClient.use((wasm) => wasm.check(request)), fakes(worker).layer));
      expect({ reason: error.reason, message: error.message }).toEqual({ reason, message: `it said ${reason}` });
    }
    const worker = new FakeWorker();
    worker.rejectWith = new TypeError("DataCloneError");
    const error = failure(await runExit(WasmClient.use((wasm) => wasm.check(request)), fakes(worker).layer));
    expect({ reason: error.reason, message: error.message }).toEqual({ reason: "protocol", message: WASM_FAILURE_MESSAGE.protocol });
    expect(error.cause).toBe(worker.rejectWith);
  });

  test("not sticky after a failed boot: the next whenReady starts a fresh worker", async () => {
    const dead = new FakeWorker();
    dead.bootError = boot("Failed to fetch tiger-tla.wasm (HTTP 404)");
    const fresh = new FakeWorker();
    const { layer, state } = fakes(dead, fresh);
    const exit = await runExit(Effect.gen(function* () {
      const wasm = yield* WasmClient;
      const first = yield* Effect.exit(wasm.whenReady);
      const ready = yield* wasm.isReady;
      yield* wasm.whenReady;
      return { first, ready, readyAfter: yield* wasm.isReady };
    }), layer);
    if (!Exit.isSuccess(exit)) throw new Error("program failed");
    expect(failure(exit.value.first).reason).toBe("boot");
    expect(exit.value.ready).toBe(false);
    expect(exit.value.readyAfter).toBe(true);
    expect(state.created).toBe(2);
    expect(fresh.state).toBe("ready");
  });

  test("not sticky after a crash: the failing check gets the crash, the next check runs on a fresh worker", async () => {
    const dying = new FakeWorker();
    dying.checkError = crash("tiger-tla worker error: out of memory");
    const fresh = new FakeWorker();
    const { layer, state } = fakes(dying, fresh);
    const exit = await runExit(Effect.gen(function* () {
      const wasm = yield* WasmClient;
      const first = yield* Effect.exit(wasm.check(request));
      const second = yield* wasm.check(request);
      return { first, second };
    }), layer);
    if (!Exit.isSuccess(exit)) throw new Error("program failed");
    expect(failure(exit.value.first).reason).toBe("crashed");
    expect(exit.value.second).toEqual(okResult);
    expect(state.created).toBe(2);
    expect(fresh.checks).toEqual([request]);
    expect(dying.checks.length).toBe(1);
  });

  test("a worker that dies between calls (nobody saw it) is replaced before the next call, not after it fails", async () => {
    const first = new FakeWorker();
    const second = new FakeWorker();
    const { layer, state } = fakes(first, second);
    await run(Effect.gen(function* () {
      const wasm = yield* WasmClient;
      yield* wasm.check(request);
      first.state = "failed";
      yield* wasm.whenReady;
      expect(yield* wasm.isReady).toBe(true);
    }), layer);
    expect(state.created).toBe(2);
    expect(second.state).toBe("ready");
    expect(first.checks.length).toBe(1);
  });

  test("two checks that fail on the same worker retire it once: a later worker is not dropped by the late failure", async () => {
    const dying = new FakeWorker();
    dying.checkError = crash("boom");
    const fresh = new FakeWorker();
    const { layer, state } = fakes(dying, fresh);
    const exit = await runExit(Effect.gen(function* () {
      const wasm = yield* WasmClient;
      const [a, b] = yield* Effect.all([Effect.exit(wasm.check(request)), Effect.exit(wasm.check(request))], { concurrency: "unbounded" });
      yield* wasm.check(request);
      yield* wasm.check(request);
      return [a, b];
    }), layer);
    if (!Exit.isSuccess(exit)) throw new Error("program failed");
    expect(exit.value.map((e) => failure(e).reason)).toEqual(["crashed", "crashed"]);
    expect(state.created).toBe(2);
    expect(fresh.checks.length).toBe(2);
  });

  test("closing the Layer releases the worker, ends later calls with disposed, and fails open streams", async () => {
    const worker = new FakeWorker();
    const { layer } = fakes(worker);
    const scope = await Effect.runPromise(Scope.make());
    const context = await Effect.runPromise(Layer.buildWithScope(layer, scope));
    const wasm = Effect.runSync(Effect.service(WasmClient).pipe(Effect.provideContext(context)));
    await Effect.runPromise(wasm.check(request));
    const pending = Effect.runPromiseExit(Stream.runDrain(wasm.lsp.messages));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(worker.lspListeners.size).toBe(1);
    await Effect.runPromise(Scope.close(scope, Exit.void));
    expect(worker.disposed).toBe(true);
    expect(failure(await pending).reason).toBe("disposed");
    expect(worker.lspListeners.size).toBe(0);
    expect(failure(await Effect.runPromiseExit(wasm.check(request))).reason).toBe("disposed");
    expect(await Effect.runPromise(wasm.isReady)).toBe(false);
  });

  describe("lsp", () => {
    test("send reaches the worker and messages streams what it sends, then unsubscribes", async () => {
      const worker = new FakeWorker();
      const { layer } = fakes(worker);
      const got = await run(Effect.gen(function* () {
        const wasm = yield* WasmClient;
        const collected = yield* Effect.forkChild(Stream.runCollect(wasm.lsp.messages.pipe(Stream.take(2))));
        yield* Effect.sleep("5 millis");
        expect(worker.lspListeners.size).toBe(1);
        yield* wasm.lsp.send('{"jsonrpc":"2.0","id":1,"method":"initialize"}');
        for (const listener of worker.lspListeners) {
          listener('{"id":1}');
          listener('{"method":"textDocument/publishDiagnostics"}');
        }
        return yield* Fiber.join(collected);
      }), layer);
      expect(Array.from(got)).toEqual(['{"id":1}', '{"method":"textDocument/publishDiagnostics"}']);
      expect(worker.sentLsp).toEqual(['{"jsonrpc":"2.0","id":1,"method":"initialize"}']);
      expect(worker.lspListeners.size).toBe(0);
    });

    test("when the worker fails, the stream fails with the reason, send says so once, then a new session runs on a fresh worker", async () => {
      const dying = new FakeWorker();
      const fresh = new FakeWorker();
      const { layer, state } = fakes(dying, fresh);
      const exit = await runExit(Effect.gen(function* () {
        const wasm = yield* WasmClient;
        const stream = yield* Effect.forkChild(Effect.exit(Stream.runDrain(wasm.lsp.messages)));
        yield* Effect.sleep("5 millis");
        dying.fail(crash("worker died"));
        const streamExit = yield* Fiber.join(stream);
        const lost = yield* Effect.exit(wasm.lsp.send("after the crash"));
        yield* wasm.lsp.send("a new session");
        return { streamExit, lost };
      }), layer);
      if (!Exit.isSuccess(exit)) throw new Error("program failed");
      expect(failure(exit.value.streamExit).reason).toBe("crashed");
      expect(failure(exit.value.streamExit).message).toBe("worker died");
      expect(failure(exit.value.lost).reason).toBe("crashed");
      expect(dying.sentLsp).toEqual([]);
      expect(fresh.sentLsp).toEqual(["a new session"]);
      expect(state.created).toBe(2);
    });
  });
});

describe("what a reader sees of a checker that failed", () => {
  test("every reason has a sentence that names no file, function, worker or service", () => {
    for (const [reason, message] of Object.entries(WASM_FAILURE_MESSAGE)) {
      expect({ reason, message, leaks: /\.(?:ts|js|wasm)\b|\bsrc\/|worker|WasmClient|tiger-tla|schema/i.test(message) }).toEqual({ reason, message, leaks: false });
    }
  });
});

describe("WasmClient.memory", () => {
  test("answers check from the test, records the requests, and says so when it has no answer", async () => {
    const memory = WasmClient.memory({ check: () => Effect.succeed(okResult) });
    const result = await run(WasmClient.use((wasm) => wasm.check(request)), memory.layer);
    expect(result).toEqual(okResult);
    expect(memory.requests).toEqual([request]);
    const none = WasmClient.memory();
    const error = failure(await runExit(WasmClient.use((wasm) => wasm.check(request)), none.layer));
    expect(error.message).toBe(WASM_FAILURE_MESSAGE.crashed);
    expect(String((error.cause as Error).message)).toContain("no `check` handler");
  });

  test("a test's checker can fail like the real one, be not ready, and feed the LSP", async () => {
    const memory = WasmClient.memory({
      check: () => Effect.fail(boot("no wasm here")),
      whenReady: Effect.fail(boot("no wasm here")),
      ready: false,
      messages: Stream.make("a", "b"),
    });
    const exit = await runExit(Effect.gen(function* () {
      const wasm = yield* WasmClient;
      yield* wasm.lsp.send("hello");
      return {
        ready: yield* wasm.isReady,
        boot: yield* Effect.exit(wasm.whenReady),
        check: yield* Effect.exit(wasm.check(request)),
        messages: Array.from(yield* Stream.runCollect(wasm.lsp.messages)),
      };
    }), memory.layer);
    if (!Exit.isSuccess(exit)) throw new Error("program failed");
    expect(exit.value.ready).toBe(false);
    expect(failure(exit.value.boot).reason).toBe("boot");
    expect(failure(exit.value.check).reason).toBe("boot");
    expect(exit.value.messages).toEqual(["a", "b"]);
    expect(memory.sent).toEqual(["hello"]);
  });
});

/** The real browser backend over a stub `Worker` (the only global this file touches, restored after each test). */
describe("WasmClient.layer over client.ts", () => {
  const realWorker = (globalThis as { Worker?: unknown }).Worker;
  afterEach(() => {
    (globalThis as { Worker?: unknown }).Worker = realWorker;
  });

  class StubWorker {
    static readonly made: Array<StubWorker> = [];
    static script: Array<"ready" | "error"> = [];
    readonly listeners = new Map<string, Array<(event: unknown) => void>>();
    terminated = false;
    constructor(readonly url: string) {
      StubWorker.made.push(this);
      const next = StubWorker.script.shift();
      queueMicrotask(() => {
        if (next === "ready") this.emit("message", { data: { type: "ready", bytes: 7 } });
        if (next === "error") this.emit("error", { message: "boom", preventDefault: () => undefined });
      });
    }
    addEventListener(type: string, listener: (event: unknown) => void) {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }
    emit(type: string, event: unknown) {
      for (const listener of this.listeners.get(type) ?? []) listener(event);
    }
    postMessage(message: { type: string; id?: number }) {
      if (message.type === "check") queueMicrotask(() => this.emit("message", { data: { type: "result", id: message.id, result: okResult } }));
    }
    terminate() {
      this.terminated = true;
    }
  }

  test("a boot failure, then a crash after ready, each leave the next call a fresh worker; the shared one is never left failed", async () => {
    StubWorker.made.length = 0;
    StubWorker.script = ["error", "ready", "ready"];
    (globalThis as { Worker?: unknown }).Worker = StubWorker;
    const exit = await runExit(Effect.gen(function* () {
      const host = yield* WasmWorker;
      const wasm = yield* WasmClient;
      const first = yield* Effect.exit(wasm.whenReady);
      const stateAfterBoot = host.state();
      const checked = yield* wasm.check(request);
      StubWorker.made[1]?.emit("error", { message: "oom", preventDefault: () => undefined });
      yield* Effect.sleep("2 millis");
      const readyAfterCrash = yield* wasm.isReady;
      const again = yield* wasm.check(request);
      const freshAlive = StubWorker.made[2]?.terminated === false;
      return { first, stateAfterBoot, checked, readyAfterCrash, again, freshAlive };
    }), layerOverWorker.pipe(Layer.provideMerge(WasmWorker.layer)));
    if (!Exit.isSuccess(exit)) throw new Error(`program failed: ${Cause.pretty(exit.cause)}`);
    const bootFailure = failure(exit.value.first);
    expect(bootFailure.reason).toBe("boot");
    // The reader's sentence names no worker or file; the worker's own words are the cause.
    expect(bootFailure.message).toBe(WASM_FAILURE_MESSAGE.boot);
    expect(String((bootFailure.cause as Error).message)).toBe("tiger-tla worker error: boom");
    expect(exit.value.stateAfterBoot).toBe("failed");
    expect(exit.value.checked).toEqual(okResult);
    expect(exit.value.readyAfterCrash).toBe(false);
    expect(exit.value.again).toEqual(okResult);
    expect(StubWorker.made.length).toBe(3);
    expect(StubWorker.made[0]?.terminated).toBe(true);
    expect(StubWorker.made[1]?.terminated).toBe(true);
    // The fresh one ran the last check; the app's scope closing (the root Layer's release) ended it.
    expect(exit.value.freshAlive).toBe(true);
    expect(StubWorker.made[2]?.terminated).toBe(true);
  });
});

/**
 * One worker shared by every service instance (as the realm's one worker is), that runs nothing until the
 * test answers. `stop` ends the worker: its pending checks reject as a terminated worker's do, the next
 * call goes to a fresh worker, and every instance hears the stop.
 */
class SharedEngine {
  stops = 0;
  generation = 1;
  readonly listeners = new Set<() => void>();
  pending: Array<{ readonly req: ContractRequest; readonly generation: number; readonly resolve: (result: WasmCheckResult) => void; readonly reject: (error: unknown) => void }> = [];
  readonly lspListeners = new Set<(payload: string) => void>();

  /** Answers every check on the current worker with its own module's result (the request's tla names it). */
  answerAll(): void {
    const now = this.pending;
    this.pending = [];
    for (const entry of now) entry.resolve({ ...okResult, violated_name: entry.req.tla });
  }

  backend(): WasmBackend {
    return {
      state: () => "ready",
      onFailure: () => () => undefined,
      stop: () => {
        this.stops++;
        this.generation++;
        const dead = this.pending;
        this.pending = [];
        for (const entry of dead) entry.reject(new WasmClientError({ reason: "disposed", message: "tiger-tla wasm client was disposed" }));
        this.lspListeners.clear();
        for (const listener of [...this.listeners]) listener();
      },
      stops: () => this.stops,
      onStop: (listener) => {
        this.listeners.add(listener);
        return () => void this.listeners.delete(listener);
      },
      client: {
        whenReady: async () => ({ bytes: 1 }),
        check: (req) => new Promise<WasmCheckResult>((resolve, reject) => this.pending.push({ req, generation: this.generation, resolve, reject })) as never,
        sendLsp: () => undefined,
        onLspMessage: (listener) => {
          this.lspListeners.add(listener);
          return () => void this.lspListeners.delete(listener);
        },
        dispose: () => undefined,
      },
    };
  }
}

const checkOf = (name: string): ContractRequest => ({ ...request, tla: name });

/** Waits (a few ms at a time) until the engine holds `count` posted checks. */
const posted = (engine: SharedEngine, count: number) =>
  Effect.gen(function* () {
    for (let tries = 0; engine.pending.length < count; tries++) {
      if (tries > 200) throw new Error(`expected ${count} posted checks, the engine holds ${engine.pending.length}`);
      yield* Effect.sleep("1 millis");
    }
  });

describe("interrupting a check stops its run (QA P0: a check that never ends could not be stopped)", () => {
  test("interrupt mid-check: the worker is stopped, and the next check runs on a fresh worker with its own result", async () => {
    const engine = new SharedEngine();
    const layer = WasmClient.layerWith(() => engine.backend());
    const result = await run(Effect.gen(function* () {
      const wasm = yield* WasmClient;
      const runaway = yield* Effect.forkChild(wasm.check(checkOf("Runaway")));
      yield* posted(engine, 1);
      yield* Fiber.interrupt(runaway);
      expect(engine.stops).toBe(1);
      expect(engine.pending).toEqual([]);
      const next = yield* Effect.forkChild(wasm.check(checkOf("Next")));
      yield* posted(engine, 1);
      expect(engine.pending[0]?.generation).toBe(2);
      engine.answerAll();
      return yield* Fiber.join(next);
    }), layer);
    expect(result.violated_name).toBe("Next");
  });

  test("two overlapping checks from two callers: the first is interrupted, the second still gets its own result", async () => {
    const engine = new SharedEngine();
    // Two instances (the playground and a lesson) on the one shared worker.
    const playground = WasmClient.layerWith(() => engine.backend());
    const lesson = WasmClient.layerWith(() => engine.backend());
    const program = Effect.gen(function* () {
      const first = yield* Effect.forkChild(WasmClient.use((wasm) => wasm.check(checkOf("Interrupted"))).pipe(Effect.provide(playground)));
      yield* posted(engine, 1);
      const second = yield* Effect.forkChild(WasmClient.use((wasm) => wasm.check(checkOf("Mine"))).pipe(Effect.provide(lesson)));
      yield* posted(engine, 2);
      yield* Fiber.interrupt(first);
      // The second was posted to the stopped worker: it is posted again to the fresh one, never handed the stop.
      yield* posted(engine, 1);
      expect(engine.pending.map((entry) => [entry.req.tla, entry.generation])).toEqual([["Mine", 2]]);
      engine.answerAll();
      return yield* Fiber.join(second);
    });
    const result = await Effect.runPromise(Effect.scoped(program));
    expect(result.violated_name).toBe("Mine");
    expect(engine.stops).toBe(1);
  });

  test("a check that finished is not stopped by a later interrupt of nothing", async () => {
    const engine = new SharedEngine();
    const layer = WasmClient.layerWith(() => engine.backend());
    await run(Effect.gen(function* () {
      const wasm = yield* WasmClient;
      const done = yield* Effect.forkChild(wasm.check(checkOf("Done")));
      yield* posted(engine, 1);
      engine.answerAll();
      yield* Fiber.join(done);
      yield* Fiber.interrupt(done);
    }), layer);
    expect(engine.stops).toBe(0);
  });

  test("an open language-server stream ends with the stop's reason, so the editor starts a new session", async () => {
    const engine = new SharedEngine();
    const layer = WasmClient.layerWith(() => engine.backend());
    const streamExit = await run(Effect.gen(function* () {
      const wasm = yield* WasmClient;
      const stream = yield* Effect.forkChild(Effect.exit(Stream.runDrain(wasm.lsp.messages)));
      yield* Effect.sleep("5 millis");
      const runaway = yield* Effect.forkChild(wasm.check(checkOf("Runaway")));
      yield* posted(engine, 1);
      yield* Fiber.interrupt(runaway);
      return yield* Fiber.join(stream);
    }), layer);
    expect(failure(streamExit).reason).toBe("stopped");
  });
});

describe("the root's facade (WasmClient.layer)", () => {
  test("builds without loading the implementation or starting a worker: not ready until a call loads it", async () => {
    const ready = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const wasm = yield* WasmClient;
      return yield* wasm.isReady;
    }).pipe(Effect.provide(WasmClient.layer))));
    expect(ready).toBe(false);
  });
});
