/**
 * `RunLessonCheck` run through its Layer (Stories resolve it by hand, so they never run this body): over
 * `WasmClient.memory` with the REAL checker's answers, and over the real `WasmClient` service with a fake
 * worker that crashes once, which is what makes Retry work.
 */
import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";

import { WasmClient, WasmClientError, type WasmBackend, type WasmEngineState } from "../../../wasm/WasmClient.ts";
import { SCRIPT } from "./ch02.ts";
import { RunLessonCheck } from "./commands.ts";
import { requestFor } from "./engine.ts";
import { LessonMessage } from "./schema.ts";
import { realCheck } from "./testDriver.ts";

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

  test("a crash is said in the checker's words, and the next check (Retry) starts a fresh worker", async () => {
    const workers = [worker(() => { throw new WasmClientError({ reason: "crashed", message: "the tiger-tla worker died" }); }), worker(() => realCheck(request))];
    let created = 0;
    const wasm = WasmClient.layerWith(() => {
      const next = workers[created];
      if (next === undefined) throw new Error("the service asked for a third worker");
      created += 1;
      return next;
    });
    const [first, retry] = await withChecker(Effect.all([RunLessonCheck.make({ id: 1, request }).effect, RunLessonCheck.make({ id: 2, request }).effect]), wasm);
    expect(first).toEqual(LessonMessage.FailedCheck({ id: 1, message: "the tiger-tla worker died", retry: true }));
    expect(retry).toEqual(LessonMessage.SucceededCheck({ id: 2, result: realCheck(request) }));
    expect(created).toBe(2);
  });
});
