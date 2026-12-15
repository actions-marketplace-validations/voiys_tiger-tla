/**
 * The lesson's Commands and refs. The engine (engine.ts) decides; these do what it asks:
 *
 *   check          -> RunLessonCheck (a Command.Service over `WasmClient`; a test provides its own)
 *   wait           -> WaitForChange (a sleep, then ElapsedWait with the engine's token)
 *   focus-primary  -> HtmlCommand.focus(PrimaryRef) (Lesson.ts)
 *
 * And this tab's memory of the lesson (sessionStorage, through `KeyValueStore`): `StartLesson` reads where the
 * reader was, the `KeepLesson` mount writes it as it changes, so the step and the typed text survive a reload.
 *
 * The first check is the reader's first tap: nothing here runs on the server or at mount.
 */
import { Effect, Option, Schema, Stream } from "effect";
import { KeyValueStore } from "effect/persistence";
import { Command, Mount } from "effect/ui";
import { Html } from "effect/ui/html";

import { WasmClient } from "../../../wasm/WasmClient.ts";
import { WasmCheckRequest } from "../../../wasm/schema.ts";
import { EngineModel, LessonMessage } from "./schema.ts";
import { LESSON_COPY } from "./script.ts";

/** The primary button: one element for the whole lesson, which keeps focus from beat to beat. */
export const PrimaryRef = Html.ref("lesson-primary", "button");

/** The values line under the drawing: scrolled to the top when the on-screen keyboard opens over the blank. */
export const ValuesRef = Html.ref("lesson-values", "p");

/**
 * One check of the spec in force, answered with the engine's id (a stale answer is the engine's to drop).
 * A failure is said on screen in plain words (`LESSON_COPY.checkerFailed`), its cause goes to the console, and
 * Retry asks again: `WasmClient` is not sticky, so the check after a boot failure or a crash starts a fresh worker.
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
          // A line ttla could not read: the page says so in plain words (panel.ts); the checker's own message goes here.
          Effect.tap((result) =>
            result.status === "parse_error" || result.status === "config_error" ? Effect.logInfo(`[lesson] ttla: ${result.message ?? result.status}`) : Effect.void,
          ),
          Effect.match({
            onSuccess: (result) => LessonMessage.SucceededCheck({ id, result }),
            // A stopped worker cut the check off: a cancel, not a failure (Lesson.ts asks it again).
            onFailure: (error) =>
              error.reason === "stopped" ? LessonMessage.CancelledCheck({ id }) : LessonMessage.FailedCheck({ id, message: LESSON_COPY.checkerFailed[error.reason], retry: true }),
          }),
        );
    }),
  );
}

/** The clock of a run on screen: the engine names each wait with a token, and a newer one makes it stale. */
export const WaitForChange = Command.make("WaitForChange", { args: { token: Schema.Number, ms: Schema.Number } }, ({ token, ms }) =>
  Effect.sleep(ms).pipe(Effect.as(LessonMessage.ElapsedWait({ token }))),
);

/** Where this tab keeps a lesson. */
const keyOfLesson = (slug: string): string => `tiger-tla/lesson/${slug}`;

/** A Storage that is not there (the server; a browser that blocks storage): every call fails, and the lesson starts fresh. */
const NO_STORAGE: Storage = {
  length: 0,
  clear: () => {
    throw new Error("no sessionStorage here");
  },
  getItem: () => {
    throw new Error("no sessionStorage here");
  },
  key: () => null,
  removeItem: () => {
    throw new Error("no sessionStorage here");
  },
  setItem: () => {
    throw new Error("no sessionStorage here");
  },
};

const sessionStorageOrNone = (): Storage => {
  try {
    return globalThis.sessionStorage ?? NO_STORAGE;
  } catch {
    // Reading `sessionStorage` itself throws where storage is blocked.
    return NO_STORAGE;
  }
};

/** This tab's memory (sessionStorage). Builds on the server too: nothing is read until a Command or the mount runs. */
export const lessonMemoryLayer = KeyValueStore.layerStorage(sessionStorageOrNone);

/**
 * Runs once the lesson is in the browser (an init Command, so never on the server): the controls come alive, from
 * where this tab left the lesson. A saved state that no longer decodes (an older page) is dropped: a fresh start.
 */
export class StartLesson extends Command.Service<StartLesson>()("tiger/lesson/StartLesson", {
  args: { slug: Schema.String },
  success: LessonMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const kv = yield* KeyValueStore.KeyValueStore;
      const store = KeyValueStore.toSchemaStore(kv, EngineModel);
      return ({ slug }: { readonly slug: string }) =>
        store.get(keyOfLesson(slug)).pipe(
          Effect.map((saved) => LessonMessage.StartedLesson({ saved: Option.getOrNull(saved) })),
          Effect.catch((error) =>
            Effect.logWarning(`[lesson] this tab's saved lesson could not be read, so it starts fresh: ${error.message}`).pipe(
              Effect.andThen(Effect.ignore(kv.remove(keyOfLesson(slug)))),
              Effect.as(LessonMessage.StartedLesson({ saved: null })),
            ),
          ),
        );
    }),
  );
}

/**
 * Keeps where the reader is in this tab, as it changes (the view passes the resting form, Lesson.ts). `live` is
 * false until `StartLesson` has read the saved state, so the first frame never overwrites it.
 */
export const KeepLesson = Mount.makeStream("KeepLesson", { args: { slug: Schema.String, live: Schema.Boolean, state: EngineModel } }, (_node: HTMLElement, first, changes) =>
  Stream.callback<never, never, KeyValueStore.KeyValueStore>(() =>
    Effect.gen(function* () {
      const store = KeyValueStore.toSchemaStore(yield* KeyValueStore.KeyValueStore, EngineModel);
      const keep = (args: { readonly slug: string; readonly live: boolean; readonly state: EngineModel }) =>
        args.live
          ? store.set(keyOfLesson(args.slug), args.state).pipe(Effect.catch((error) => Effect.logWarning(`[lesson] this tab could not keep the lesson: ${error.message}`)))
          : Effect.void;
      yield* keep(first);
      yield* Stream.runForEach(changes, keep).pipe(Effect.forkScoped);
    }),
  ),
);
