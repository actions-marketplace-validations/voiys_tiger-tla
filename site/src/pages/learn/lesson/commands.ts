/**
 * The lesson's Commands and refs. The engine (engine.ts) decides; these do what it asks:
 *
 *   check          -> RunLessonCheck (a Command.Service over `WasmClient`; a test provides its own)
 *   wait           -> WaitForChange (a sleep, then ElapsedWait with the engine's token)
 *   focus-primary  -> HtmlCommand.focus(PrimaryRef) (Lesson.ts)
 *
 * The first check is the reader's first tap: nothing here runs on the server or at mount.
 */
import { Effect, Schema } from "effect";
import { Command } from "effect/ui";
import { Html } from "effect/ui/html";

import { WasmClient } from "../../../wasm/WasmClient.ts";
import { WasmCheckRequest } from "../../../wasm/schema.ts";
import { LessonMessage } from "./schema.ts";

/** The primary button: one element for the whole lesson, which keeps focus from beat to beat. */
export const PrimaryRef = Html.ref("lesson-primary", "button");

/** The values line under the drawing: scrolled to the top when the on-screen keyboard opens over the blank. */
export const ValuesRef = Html.ref("lesson-values", "p");

/**
 * One check of the spec in force, answered with the engine's id (a stale answer is the engine's to drop).
 * Every failure is said on screen with the checker's own words, and Retry asks again: `WasmClient` is not
 * sticky, so the check after a boot failure or a crash starts a fresh worker.
 */
export class RunLessonCheck extends Command.Service<RunLessonCheck>()("tiger/lesson/RunLessonCheck", {
  args: { id: Schema.Number, request: WasmCheckRequest },
  success: LessonMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const wasm = yield* WasmClient;
      return ({ id, request }: { readonly id: number; readonly request: WasmCheckRequest }) =>
        wasm.check(request).pipe(
          Effect.tapError((error) => Effect.logError(`[lesson] the check failed (${error.reason}): ${error.message}`)),
          Effect.match({
            onSuccess: (result) => LessonMessage.SucceededCheck({ id, result }),
            onFailure: (error) => LessonMessage.FailedCheck({ id, message: error.message, retry: true }),
          }),
        );
    }),
  );
}

/** The clock of a run on screen: the engine names each wait with a token, and a newer one makes it stale. */
export const WaitForChange = Command.make("WaitForChange", { args: { token: Schema.Number, ms: Schema.Number } }, ({ token, ms }) =>
  Effect.sleep(ms).pipe(Effect.as(LessonMessage.ElapsedWait({ token }))),
);

/** Runs once the lesson is in the browser (an init Command, so never on the server): the controls come alive. */
export const StartLesson = Command.make("StartLesson", {}, () => Effect.succeed(LessonMessage.StartedLesson()));
