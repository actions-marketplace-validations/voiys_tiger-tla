/**
 * The checker for a chapter: one query per spec (its text, config and switches), and the Command that
 * loads the checker on the reader's first press.
 *
 *   queries: { check: { query: CheckSpec, args: ({ model }) => model.studio.checkArgs ?? undefined, … } }
 *   $.run(LoadChecker.make().pipe(Command.match({ … })))
 *
 * - `server: false`: the server never loads the checker; the served page says it has not run yet.
 * - `staleTime: "Infinity"`: a check of the same text is the same answer, so it is one cache entry,
 *   shared, and restored on Back.
 *
 * Both run on the shared `WasmClient` (`src/wasm`); `CheckLayer` provides them over one client, so the
 * page holds one lease on the worker.
 */
import { Effect, Layer, Schema } from "effect";
import { Command, Query } from "effect/ui";

import { WasmCheckResult } from "../../wasm/schema.ts";
import { WasmClient } from "../../wasm/WasmClient.ts";
import { checkerWords } from "../../wasm/words.ts";
import { CheckArgs } from "./studio.ts";

/** A checker result: the shared Schema, decoded by `WasmClient`. */
export const CheckResult = WasmCheckResult;

/** Why the checker gave no result (it did not load, or it crashed). */
export const CheckFailure = Schema.Struct({ reason: Schema.String, message: Schema.String });
export type CheckFailure = typeof CheckFailure.Type;

const failureOf = (error: { readonly reason: string; readonly message: string }): CheckFailure => ({ reason: error.reason, message: error.message });

/** Checks one spec, with the state graph (the studio draws it). */
export class CheckSpec extends Query.Service<CheckSpec>()("learn/CheckSpec", {
  args: CheckArgs,
  success: CheckResult,
  error: CheckFailure,
  staleTime: "Infinity",
  server: false,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const wasm = yield* WasmClient;
      return (args: CheckArgs) =>
        wasm.check({ ...args, graph: true }).pipe(
          Effect.mapError(failureOf),
          // The reader gets plain words (src/wasm/words.ts); the checker's own message goes to the console.
          Effect.tap((result) => {
            const detail = checkerWords(result).detail;
            return detail === undefined ? Effect.void : Effect.logWarning(`[tiger-tla learn] the checker said (${result.status}): ${detail}`);
          }),
        );
    }),
  );
}

export class LoadChecker extends Command.Service<LoadChecker>()("learn/LoadChecker", {
  success: Schema.Void,
  error: CheckFailure,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const wasm = yield* WasmClient;
      return () => wasm.whenReady.pipe(Effect.mapError(failureOf));
    }),
  );
}

/** The chapter's checker Commands and Query over one `WasmClient`. */
export const CheckLayer = Layer.mergeAll(CheckSpec.layer, LoadChecker.layer).pipe(Layer.provide(WasmClient.layer));
