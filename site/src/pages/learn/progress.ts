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
import { Effect, Layer, Schema } from "effect";
import { Command } from "effect/ui";

import { markSolved, markViewed, progressOf, readSolved, readViewed, type ChapterProgress } from "./engine/progress.ts";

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

export const ProgressLayer = Layer.mergeAll(ReadProgress.layer, MarkProgress.layer);
