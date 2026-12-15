/**
 * Lessons, the part with no client code: what the chapter tree and the Worker import. DOM-free at module
 * scope and free of the lesson's client modules (mount.ts, stage.ts, lesson.css, the WASM client), so the
 * Worker bundle carries only the markup (tree.test.ts walks this file's imports to prove it).
 *
 *   hasLesson(slug)          -> the chapter shows a lesson in place of toy + studio + challenge
 *   lessonHostTree(slug)     -> the lesson as a `src/ui` tree, complete as the served page's first frame.
 *                               Put it inside a flush cell, as opaque markup (`inner: trusted(toHtml(tree))`):
 *                               the lesson updates its own elements in place, Foldkit must not diff them.
 *   scriptedLessonTree(slug) -> the same for any scripted lesson, switched on or not (tests, previews)
 *
 * The page's client code imports `mountLesson` from ./index.ts (which re-exports all of this).
 */
import type { LearnChapterSlug, WasmClient } from "../../../contracts.ts";
import type { UiElement } from "../../../ui/tree.ts";
import { SCRIPT as CH02 } from "./ch02.ts";
import type { LessonScript } from "./script.ts";
import { lessonTree } from "./tree.ts";

/** "viewed": watched the worked example or reached the end without an edit of their own. "solved": their own edit passed. */
export type LessonProgress = "viewed" | "solved";

export interface LessonDeps {
  readonly wasm: WasmClient;
  /** Called at most once per level, in order ("viewed" may be skipped by a reader who solves first). */
  readonly onProgress: (progress: LessonProgress) => void;
  /** Client-side navigation for links inside the lesson ("Next chapter", "Open in the playground"). */
  readonly navigate: (href: string) => void;
}

export interface LessonController {
  readonly destroy: () => void;
}

/** Every lesson, by chapter slug. */
const SCRIPTS: ReadonlyMap<string, LessonScript> = new Map([[CH02.slug, CH02]]);

/** Slugs whose lesson is switched on (a script can exist, and be tested, before the page shows it). */
const LESSONS: ReadonlySet<string> = new Set<string>(["02-nondeterminism"]);

export const hasLesson = (slug: LearnChapterSlug | string): boolean => LESSONS.has(slug);

/** The script of a lesson. Throws for a slug without one. */
export const scriptFor = (slug: string): LessonScript => {
  const script = SCRIPTS.get(slug);
  if (script === undefined) throw new Error(`[lesson] no lesson for "${slug}" (call hasLesson first)`);
  return script;
};

export function lessonHostTree(slug: LearnChapterSlug | string): UiElement {
  if (!hasLesson(slug)) throw new Error(`[lesson] no lesson for "${slug}" (call hasLesson first)`);
  return lessonTree(scriptFor(slug));
}

/** The markup of a scripted lesson whether or not it is switched on (tests, previews). */
export const scriptedLessonTree = (slug: string): UiElement => lessonTree(scriptFor(slug));
