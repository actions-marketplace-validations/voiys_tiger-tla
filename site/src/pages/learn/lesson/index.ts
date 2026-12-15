/**
 * Lessons: the one-machine, one-button-at-a-time format a chapter uses in place of its toy, studio and
 * challenge. The page's CLIENT code imports this file: everything in ./static.ts plus `mountLesson`.
 * The chapter tree and the Worker import ./static.ts instead, so the client (mount.ts, stage.ts,
 * lesson.css, the WASM client) never enters the Worker bundle.
 *
 *   mountLesson(host, deps) -> bring the served markup to life (host: the element holding it); call `destroy` on unmount
 *
 * Inside: engine.ts (pure state machine), panel.ts (the view as data), tree.ts (markup), mount.ts (DOM),
 * stage.ts (the drawing), ch02.ts (chapter 2's script), lesson.css (layout only).
 */
import { mountScript } from "./mount.ts";
import { scriptFor, type LessonController, type LessonDeps } from "./static.ts";

export { hasLesson, lessonHostTree, scriptedLessonTree, scriptFor } from "./static.ts";
export type { LessonController, LessonDeps, LessonProgress } from "./static.ts";

export function mountLesson(host: HTMLElement, deps: LessonDeps): LessonController {
  const slug = host.dataset.lesson ?? host.closest<HTMLElement>("[data-lesson]")?.dataset.lesson;
  if (slug === undefined) throw new Error(`[lesson] <${host.tagName.toLowerCase()}> has no data-lesson (which lesson to mount?)`);
  return mountScript(host, scriptFor(slug), deps);
}
