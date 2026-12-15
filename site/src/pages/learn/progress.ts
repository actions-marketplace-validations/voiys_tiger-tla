/**
 * Chapter progress as Effect UI Commands over localStorage (engine/progress.ts, three levels: LEARN.md
 * rule 11). The learn page reads it once in `init` and passes it down; a chapter or a lesson that reaches
 * a level asks the page to mark it.
 *
 *   $.run(ReadProgress.make().pipe(Command.map((snapshot) => Message.CompletedReadProgress({ snapshot }))))
 *   $.run(MarkProgress.make({ slug, level: "solved" }).pipe(Command.map(...)))
 *
 * No Command runs on the server (HtmlServer), so the served page shows no progress ("Not started" is
 * an empty cell and no tag), and the browser fills it in after hydration. The marks never change a box
 * (learn.css reserves the tag's room; the index puts progress on the Minutes line).
 */
import { Context, Effect, Layer, Queue, Schema, Stream } from "effect";
import { Command } from "effect/ui";

import { LEARN_PROGRESS_KEY, LEARN_VIEWED_KEY, markSolved, markViewed, progressOf, readSolved, readViewed, type ChapterProgress } from "./engine/progress.ts";

/** What the reader has reached: chapter slugs per level. */
export const ProgressSnapshot = Schema.Struct({ solved: Schema.Array(Schema.String), viewed: Schema.Array(Schema.String) });
export type ProgressSnapshot = typeof ProgressSnapshot.Type;

/** The server's view (and the browser's until `ReadProgress` answers): nothing started. */
export const NO_PROGRESS: ProgressSnapshot = { solved: [], viewed: [] };

export const ProgressLevel = Schema.Literals(["viewed", "solved"]);
export type ProgressLevel = typeof ProgressLevel.Type;

/** A chapter's level in a snapshot (Solved wins over Viewed). */
export const progressIn = (snapshot: ProgressSnapshot, slug: string): ChapterProgress => progressOf(slug, snapshot.solved, snapshot.viewed);

const snapshotNow = (): ProgressSnapshot => ({ solved: [...readSolved()], viewed: [...readViewed()] });

/** Reads every chapter's level (localStorage; a storage failure leaves this visit's memory, logged). */
export class ReadProgress extends Command.Service<ReadProgress>()("learn/ReadProgress", { success: ProgressSnapshot }) {
  static readonly layer = this.toLayer(() => Effect.sync(snapshotNow));
}

/** Marks a chapter Viewed or Solved and answers with the new snapshot. */
export class MarkProgress extends Command.Service<MarkProgress>()("learn/MarkProgress", {
  args: { slug: Schema.String, level: ProgressLevel },
  success: ProgressSnapshot,
}) {
  static readonly layer = this.toLayer(({ slug, level }) =>
    Effect.sync(() => {
      if (level === "solved") markSolved(slug);
      else markViewed(slug);
      return snapshotNow();
    }),
  );
}

/**
 * Progress another tab writes: the browser's `storage` event (fired in every other tab of this origin
 * when one writes localStorage) on either progress key, or a clear of the whole store, as a fresh
 * snapshot. The page subscribes in the browser only (a Subscription's Stream never runs on the server).
 */
export class ProgressChanges extends Context.Service<ProgressChanges, { readonly changes: Stream.Stream<ProgressSnapshot> }>()("learn/ProgressChanges") {
  static readonly layer = Layer.succeed(ProgressChanges, {
    changes: Stream.callback<ProgressSnapshot>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const onStorage = (event: StorageEvent): void => {
            if (event.key === null || event.key === LEARN_PROGRESS_KEY || event.key === LEARN_VIEWED_KEY) Queue.offerUnsafe(queue, snapshotNow());
          };
          window.addEventListener("storage", onStorage);
          return onStorage;
        }),
        (onStorage) => Effect.sync(() => window.removeEventListener("storage", onStorage)),
      ),
    ),
  });

  /** A test's changes: the snapshots given, in order. */
  static readonly memory = (snapshots: ReadonlyArray<ProgressSnapshot>) => Layer.succeed(ProgressChanges, { changes: Stream.fromIterable(snapshots) });
}

export const ProgressLayer = Layer.mergeAll(ReadProgress.layer, MarkProgress.layer, ProgressChanges.layer);
