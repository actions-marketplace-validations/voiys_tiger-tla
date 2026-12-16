/**
 * Schemas the learn page and its components share (Effect UI props, Models and Messages).
 */
import { Schema } from "effect";

import { LEARN_CHAPTER_SLUGS } from "../../contracts.ts";

const [first, ...rest] = LEARN_CHAPTER_SLUGS;
if (first === undefined) throw new Error("[learn] LEARN_CHAPTER_SLUGS is empty");

/** One of the eight chapters. */
export const ChapterSlug = Schema.Literals([first, ...rest]);
export type ChapterSlug = typeof ChapterSlug.Type;

/** A step that cannot happen now, marked in the spec until the chapter clears it (`n` tells two marks apart). */
export const SpecFlash = Schema.Struct({ action: Schema.String, n: Schema.Number });
export type SpecFlash = typeof SpecFlash.Type;
