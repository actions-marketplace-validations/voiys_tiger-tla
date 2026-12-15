/**
 * Chapter progress in three levels (design/LEARN.md rule 11): "Not started", "Viewed" (watched a lesson's worked
 * example, or reached its last beat without an edit of their own) and "Solved" (their own edit passed).
 *
 * `LearnProgress` is the one service over it: each level is a JSON array of chapter slugs under its own
 * localStorage key, read and written through a Schema store. Solved keeps the key the site has always used
 * ("tiger-tla-learn-progress"), so nobody loses progress. A value that does not decode is logged and counts
 * as no progress; a storage that fails is logged and the page keeps what it has for this visit.
 *
 * The learn page reads it once in `init` and passes it down; a chapter or a lesson that reaches a level asks
 * the page to mark it:
 *
 *   $.run(ReadProgress.make().pipe(Command.map((snapshot) => Message.CompletedReadProgress({ snapshot }))))
 *   $.run(MarkProgress.make({ slug, level: "solved" }).pipe(Command.map(...)))
 *
 * No Command runs on the server (HtmlServer), so the served page shows no progress ("Not started" is
 * an empty cell and no tag), and the browser fills it in after hydration. The marks never change a box
 * (learn.css reserves the tag's room; the index puts progress on the Minutes line).
 */
import { Context, Effect, Layer, Option, Queue, Schema, Stream } from "effect";
import { KeyValueStore } from "effect/persistence";
import { Command } from "effect/ui";

import { storageOrNone } from "./storage.ts";

/** Solved chapters (the key predates the three levels: it held "passed" chapters). */
export const LEARN_PROGRESS_KEY = "tiger-tla-learn-progress" as const;
export const LEARN_VIEWED_KEY = "tiger-tla-learn-viewed" as const;

export type ChapterProgress = "solved" | "viewed" | "none";

/** What the reader has reached: chapter slugs per level. */
export const ProgressSnapshot = Schema.Struct({ solved: Schema.Array(Schema.String), viewed: Schema.Array(Schema.String) });
export type ProgressSnapshot = typeof ProgressSnapshot.Type;

/** The server's view (and the browser's until `ReadProgress` answers): nothing started. */
export const NO_PROGRESS: ProgressSnapshot = { solved: [], viewed: [] };

export const ProgressLevel = Schema.Literals(["viewed", "solved"]);
export type ProgressLevel = typeof ProgressLevel.Type;

/** What one key holds: the slugs reached at one level. */
const Slugs = Schema.Array(Schema.String);

const KEY_OF: Readonly<Record<ProgressLevel, string>> = { solved: LEARN_PROGRESS_KEY, viewed: LEARN_VIEWED_KEY };

/** A chapter's level in a snapshot (Solved wins over Viewed). */
export const progressIn = (snapshot: ProgressSnapshot, slug: string): ChapterProgress =>
  snapshot.solved.includes(slug) ? "solved" : snapshot.viewed.includes(slug) ? "viewed" : "none";

/** The reader's progress in the browser's localStorage. Builds on the server too: nothing is read until a Command runs. */
export const progressStorageLayer = KeyValueStore.layerStorage(() => storageOrNone("localStorage", () => globalThis.localStorage));

export class LearnProgress extends Context.Service<
  LearnProgress,
  {
    /** Every level, as stored now. */
    readonly read: Effect.Effect<ProgressSnapshot>;
    /** Adds the chapter to a level and answers with every level; a chapter already there is not written again. */
    readonly mark: (slug: string, level: ProgressLevel) => Effect.Effect<ProgressSnapshot>;
  }
>()("learn/LearnProgress") {
  static readonly layer = Layer.effect(
    LearnProgress,
    Effect.gen(function* () {
      const store = KeyValueStore.toSchemaStore(yield* KeyValueStore.KeyValueStore, Slugs);

      const readLevel = (level: ProgressLevel): Effect.Effect<ReadonlyArray<string>> =>
        store.get(KEY_OF[level]).pipe(
          Effect.map(Option.getOrElse((): ReadonlyArray<string> => [])),
          Effect.catch((error) =>
            Effect.logWarning(`[learn] the ${level} chapters could not be read from ${KEY_OF[level]}, so none count as ${level}: ${error.message}`, error).pipe(
              Effect.as<ReadonlyArray<string>>([]),
            ),
          ),
        );

      const read = Effect.all({ solved: readLevel("solved"), viewed: readLevel("viewed") });

      const mark = (slug: string, level: ProgressLevel) =>
        Effect.gen(function* () {
          const current = yield* readLevel(level);
          const next = current.includes(slug) ? current : [...current, slug];
          if (next !== current) {
            yield* store
              .set(KEY_OF[level], next)
              .pipe(Effect.catch((error) => Effect.logWarning(`[learn] ${slug} is ${level} for this visit only, ${KEY_OF[level]} could not be written: ${error.message}`, error)));
          }
          const other = yield* readLevel(level === "solved" ? "viewed" : "solved");
          return level === "solved" ? { solved: next, viewed: other } : { solved: other, viewed: next };
        });

      return LearnProgress.of({ read, mark });
    }),
  );
}

/** Reads every chapter's level (localStorage). */
export class ReadProgress extends Command.Service<ReadProgress>()("learn/ReadProgress", { success: ProgressSnapshot }) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const progress = yield* LearnProgress;
      return () => progress.read;
    }),
  );
}

/** Marks a chapter Viewed or Solved and answers with the new snapshot. */
export class MarkProgress extends Command.Service<MarkProgress>()("learn/MarkProgress", {
  args: { slug: Schema.String, level: ProgressLevel },
  success: ProgressSnapshot,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const progress = yield* LearnProgress;
      return ({ slug, level }: { readonly slug: string; readonly level: ProgressLevel }) => progress.mark(slug, level);
    }),
  );
}

/**
 * Progress another tab writes: the browser's `storage` event (fired in every other tab of this origin
 * when one writes localStorage) on either progress key, or a clear of the whole store, as a fresh
 * snapshot. The page subscribes in the browser only (a Subscription's Stream never runs on the server).
 */
export class ProgressChanges extends Context.Service<ProgressChanges, { readonly changes: Stream.Stream<ProgressSnapshot> }>()("learn/ProgressChanges") {
  static readonly layer = Layer.effect(
    ProgressChanges,
    Effect.gen(function* () {
      const progress = yield* LearnProgress;
      const written = Stream.callback<void>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const onStorage = (event: StorageEvent): void => {
              if (event.key === null || event.key === LEARN_PROGRESS_KEY || event.key === LEARN_VIEWED_KEY) Queue.offerUnsafe(queue, undefined);
            };
            window.addEventListener("storage", onStorage);
            return onStorage;
          }),
          (onStorage) => Effect.sync(() => window.removeEventListener("storage", onStorage)),
        ),
      );
      return ProgressChanges.of({ changes: written.pipe(Stream.mapEffect(() => progress.read)) });
    }),
  );

  /** A test's changes: the snapshots given, in order. */
  static readonly memory = (snapshots: ReadonlyArray<ProgressSnapshot>) => Layer.succeed(ProgressChanges, { changes: Stream.fromIterable(snapshots) });
}

/** Everything the page's Commands and Subscription need, over the browser's localStorage. */
export const ProgressLayer = Layer.mergeAll(ReadProgress.layer, MarkProgress.layer, ProgressChanges.layer).pipe(
  Layer.provide(LearnProgress.layer),
  Layer.provide(progressStorageLayer),
);
