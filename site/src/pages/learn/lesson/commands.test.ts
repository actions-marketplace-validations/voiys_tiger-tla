/**
 * `RunLessonCheck` run through its Layer (Stories resolve it by hand, so they never run this body): over
 * `WasmClient.memory` with the REAL checker's answers, and over the real `WasmClient` service with a fake
 * worker that crashes once, which is what makes Retry work. A failure reaches the reader as plain words.
 */
import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { KeyValueStore } from "effect/persistence";

import { WasmClient, WasmClientError, type WasmBackend, type WasmEngineState } from "../../../wasm/WasmClient.ts";
import { SCRIPT } from "./ch02.ts";
import { RunLessonCheck, StartLesson } from "./commands.ts";
import { requestFor } from "./engine.ts";
import { EngineModel, LessonMessage } from "./schema.ts";
import { Driver, realCheck } from "./testDriver.ts";

const request = requestFor(SCRIPT, [], null);

const withChecker = <A>(effect: Effect.Effect<A, never, RunLessonCheck>, wasm: Layer.Layer<WasmClient>) =>
  Effect.runPromise(Effect.scoped(effect.pipe(Effect.provide(RunLessonCheck.layer.pipe(Layer.provide(wasm))))));

/** A worker that answers each check with `answer`: a result, or a thrown failure that leaves it failed. */
const worker = (answer: () => unknown): WasmBackend => {
  let state: WasmEngineState = "idle";
  return {
    state: () => state,
    onFailure: () => () => undefined,
    client: {
      whenReady: async () => ({ bytes: 1 }),
      check: async () => {
        try {
          state = "ready";
          return answer() as never;
        } catch (error) {
          state = "failed";
          throw error;
        }
      },
      sendLsp: () => undefined,
      onLspMessage: () => () => undefined,
      dispose: () => undefined,
    },
  };
};

describe("RunLessonCheck", () => {
  test("answers with the checker's result under the engine's id", async () => {
    const memory = WasmClient.memory({ check: (asked) => Effect.succeed(realCheck(asked)) });
    const message = await withChecker(RunLessonCheck.make({ id: 7, request }).effect, memory.layer);
    expect(message).toEqual(LessonMessage.SucceededCheck({ id: 7, result: realCheck(request) }));
    expect(memory.requests).toEqual([request]);
  });

  test("a crash is said in plain words, and the next check (Retry) starts a fresh worker", async () => {
    const workers = [worker(() => { throw new WasmClientError({ reason: "crashed", message: "the tiger-tla worker died" }); }), worker(() => realCheck(request))];
    let created = 0;
    const wasm = WasmClient.layerWith(() => {
      const next = workers[created];
      if (next === undefined) throw new Error("the service asked for a third worker");
      created += 1;
      return next;
    });
    const [first, retry] = await withChecker(Effect.all([RunLessonCheck.make({ id: 1, request }).effect, RunLessonCheck.make({ id: 2, request }).effect]), wasm);
    // Plain words on screen; the raw cause ("the tiger-tla worker died") only in the console.
    expect(first).toEqual(LessonMessage.FailedCheck({ id: 1, message: "The checker stopped. Try again.", retry: true }));
    expect(retry).toEqual(LessonMessage.SucceededCheck({ id: 2, result: realCheck(request) }));
    expect(created).toBe(2);
  });
});

describe("StartLesson (this tab's memory)", () => {
  const start = <A>(effect: Effect.Effect<A, never, KeyValueStore.KeyValueStore | StartLesson>) =>
    Effect.runPromise(effect.pipe(Effect.provide(StartLesson.layer.pipe(Layer.provideMerge(KeyValueStore.layerMemory)))));
  const KEY = `tiger-tla/lesson/${SCRIPT.slug}`;

  test("nothing kept: a fresh start", async () => {
    expect(await start(StartLesson.make({ slug: SCRIPT.slug }).effect)).toEqual(LessonMessage.StartedLesson({ saved: null }));
  });

  test("the state this tab kept comes back, decoded", async () => {
    const d = new Driver(SCRIPT).press().settle().press().settle().press().settle().send({ kind: "draft", text: "tickets >= 1" });
    const message = await start(
      Effect.gen(function* () {
        const store = KeyValueStore.toSchemaStore(yield* KeyValueStore.KeyValueStore, EngineModel);
        yield* Effect.orDie(store.set(KEY, d.state));
        return yield* StartLesson.make({ slug: SCRIPT.slug }).effect;
      }),
    );
    expect(message).toEqual(LessonMessage.StartedLesson({ saved: d.state }));
  });

  test("a kept value that no longer decodes (an older page) is dropped: a fresh start", async () => {
    const [message, left] = await start(
      Effect.gen(function* () {
        const kv = yield* KeyValueStore.KeyValueStore;
        yield* Effect.orDie(kv.set(KEY, JSON.stringify({ beat: 3, mode: "teacher" })));
        const message = yield* StartLesson.make({ slug: SCRIPT.slug }).effect;
        return [message, yield* Effect.orDie(kv.get(KEY))] as const;
      }),
    );
    expect(message).toEqual(LessonMessage.StartedLesson({ saved: null }));
    expect(left).toBeUndefined();
  });
});
