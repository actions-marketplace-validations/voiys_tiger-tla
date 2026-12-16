/**
 * Lazy page sub-parts (`Component.lazy`), kept separate from `pages.ts` so pages can render their own lazy
 * sub-parts without creating a circular type dependency through `components` in `pages.ts`.
 */
import { Component } from "effect/ui";

const docsFigureModule = () => import("../../pages/docs/DocsFigure.ts");

export const lazyParts = {
  /** The CLI reference's command builder: its code (and its Field and Checkbox) loads with that article alone. */
  CommandBuilder: Component.lazy("CommandBuilder", () => import("../../pages/docs/CommandBuilder.ts").then((module) => module.CommandBuilder)),
  /** Docs figures: only two of sixteen articles place a figure, so FigureHost and FigureSteps load for those alone. */
  DocsFigure: Component.lazy("DocsFigure", () => docsFigureModule().then((module) => module.DocsFigure)),
  DocsFigureSteps: Component.lazy("DocsFigureSteps", () => docsFigureModule().then((module) => module.DocsFigureSteps)),
  /** Learn chapters: index loads neither the lesson nor the 8 exercise toys / Query runtime. */
  LearnLesson: Component.lazy("Lesson", () => import("../../pages/learn/lesson/Lesson.ts").then((module) => module.Lesson)),
  LearnExercise: Component.lazy("ExerciseChapter", () => import("../../pages/learn/exercisePart.ts").then((module) => module.ExerciseChapterPart)),
  /** Playground live figure: loads only after a check on a Start here example produces a figure trace. */
  PlaygroundFigure: Component.lazy("PlaygroundFigure", () => import("../../pages/playground/PlaygroundFigure.ts").then((module) => module.PlaygroundFigure)),
};
