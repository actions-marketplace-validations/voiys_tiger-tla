/**
 * Which chapters have a lesson, and each lesson's script. Static data, DOM-free.
 *
 *   hasLesson(slug)   -> the chapter shows its lesson in place of toy + studio + challenge
 *   scriptFor(slug)   -> the lesson's script (throws for a slug without one)
 */
import { Schema } from "effect";

import { SCRIPT as CH02 } from "./ch02.ts";
import type { LessonScript } from "./script.ts";

/** "viewed": watched the worked example (Show the fix). "solved": the reader's own line passed. */
export type LessonProgress = "viewed" | "solved";

/** Every chapter with a switched-on lesson. A script can exist, and be tested, before its slug is here. */
export const LESSON_SLUGS = ["02-nondeterminism"] as const;
export const LessonSlug = Schema.Literals(LESSON_SLUGS);
export type LessonSlug = typeof LessonSlug.Type;

/** Every lesson script, by chapter slug. */
const SCRIPTS: ReadonlyMap<string, LessonScript> = new Map([[CH02.slug, CH02]]);

export const hasLesson = (slug: string): slug is LessonSlug => (LESSON_SLUGS as ReadonlyArray<string>).includes(slug);

/** The script of a lesson. Throws for a slug without one. */
export const scriptFor = (slug: string): LessonScript => {
  const script = SCRIPTS.get(slug);
  if (script === undefined) throw new Error(`[lesson] no lesson for "${slug}" (call hasLesson first)`);
  return script;
};
