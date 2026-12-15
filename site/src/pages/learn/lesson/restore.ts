/**
 * What comes back after Back, forward or a reload: where the reader was, in its resting form. Pure.
 *
 * - A run that was playing comes back paused where it was (the engine's own pause: the primary plays the rest).
 * - A check in flight stays in flight: when the lesson runs again it asks the same check once more (Lesson.ts
 *   `StartedLesson`), so the reader sees it answer, never a failure for a check that was only cut off.
 * - The page's facts (keyboard, focus, drawing note) start over.
 */
import { isMoving } from "./engine.ts";
import type { EngineModel, LessonModel } from "./schema.ts";

/** The engine's part of the Model: what this tab keeps across a reload. */
export const engineOf = (model: LessonModel): EngineModel => {
  const { keyboard: _keyboard, blankFocused: _focused, mounted: _mounted, figureNote: _note, resumed: _resumed, ...engine } = model;
  return engine;
};

/** The engine's state with no timer behind it: a playing run paused where it is. */
export const restingForm = <S extends EngineModel>(state: S): S => {
  const pause = isMoving(state) && !state.paused;
  return { ...state, paused: pause ? true : state.paused, timer: 0 };
};

export const restoreModel = (model: LessonModel): LessonModel => ({ ...restingForm(model), keyboard: false, blankFocused: false, mounted: false, figureNote: null, resumed: null });
