/**
 * Which chapters have a switched-on lesson: pure slugs and Schema, with no lesson script imports, so
 * learn/page.ts can branch between `LearnLesson` and `LearnExercise` without bundling the lesson runtime.
 */
import { Schema } from "effect";

/** Every chapter with a switched-on lesson. A script can exist, and be tested, before its slug is here. */
export const LESSON_SLUGS = ["02-nondeterminism"] as const;
export const LessonSlug = Schema.Literals(LESSON_SLUGS);
export type LessonSlug = typeof LessonSlug.Type;

export const hasLesson = (slug: string): slug is LessonSlug => (LESSON_SLUGS as ReadonlyArray<string>).includes(slug);
