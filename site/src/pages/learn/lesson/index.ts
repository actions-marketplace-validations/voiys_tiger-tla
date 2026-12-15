/**
 * Lessons: the one-machine, one-button-at-a-time format a chapter uses in place of its toy, studio
 * and challenge. This file is the whole surface the chapter page sees. DOM-free at module scope:
 * the Edge Worker imports `hasLesson` and `lessonHostTree` to render the page without JavaScript.
 *
 * The chapter page does three things with it:
 *   hasLesson(slug)                 -> render the lesson in place of toy + studio + challenge
 *   lessonHostTree(slug)            -> the lesson's first screen as a `src/ui` tree, complete as static HTML.
 *                                      Put it inside a flush cell, as opaque markup (`inner: trusted(toHtml(tree))`):
 *                                      the lesson updates its own elements in place, Foldkit must not diff them.
 *   mountLesson(host, deps)         -> bring that markup to life (host: the element holding it); call `destroy` on unmount
 *
 * Inside: engine.ts (pure state machine), panel.ts (the view as data), tree.ts (markup), mount.ts (DOM),
 * stage.ts (the drawing), ch02.ts (chapter 2's script), lesson.css (layout only).
 */
import type { LearnChapterSlug, WasmClient } from "../../../contracts.ts";
import type { UiElement } from "../../../ui/tree.ts";
import { SCRIPT as CH02 } from "./ch02.ts";
import { mountScript } from "./mount.ts";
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

const scriptFor = (slug: string): LessonScript => {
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

export function mountLesson(host: HTMLElement, deps: LessonDeps): LessonController {
  const slug = host.dataset.lesson ?? host.closest<HTMLElement>("[data-lesson]")?.dataset.lesson;
  if (slug === undefined) throw new Error(`[lesson] <${host.tagName.toLowerCase()}> has no data-lesson (which lesson to mount?)`);
  return mountScript(host, scriptFor(slug), deps);
}
