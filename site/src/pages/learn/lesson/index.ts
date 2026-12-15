/**
 * Lessons: the one-machine, one-button-at-a-time format a chapter uses in place of its toy, studio
 * and challenge. This file is the whole surface the chapter page sees. DOM-free at module scope:
 * the Edge Worker imports `hasLesson` and `lessonHostTree` to render the page without JavaScript.
 *
 * The chapter page does three things with it:
 *   hasLesson(slug)                 -> render the lesson in place of toy + studio + challenge
 *   lessonHostTree(slug)            -> the lesson's first screen as a `src/ui` tree, complete as static HTML
 *   mountLesson(host, deps)         -> bring that markup to life; call `destroy` on unmount
 */
import type { LearnChapterSlug, WasmClient } from "../../../contracts.ts";
import type { UiElement } from "../../../ui/tree.ts";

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

/** Slugs that have a lesson. Empty until the first lesson lands. */
const LESSONS: ReadonlySet<string> = new Set<string>();

export const hasLesson = (slug: LearnChapterSlug | string): boolean => LESSONS.has(slug);

export function lessonHostTree(slug: LearnChapterSlug | string): UiElement {
  throw new Error(`[lesson] no lesson for "${slug}" (call hasLesson first)`);
}

export function mountLesson(host: HTMLElement, _deps: LessonDeps): LessonController {
  throw new Error(`[lesson] no lesson to mount in <${host.tagName.toLowerCase()} data-lesson="${host.dataset.lesson ?? ""}">`);
}
