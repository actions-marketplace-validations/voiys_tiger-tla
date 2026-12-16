/**
 * The exercise chapter (chapters 1 and 3 to 8), wrapped with its `CheckLayer` (`effect/ui/Query`) so
 * `LearnPage` can load it lazily (`components.LearnExercise`): `/learn` and the lesson chapter
 * (`02-nondeterminism`) never download the toys, studio or `Query` runtime.
 *
 * `chapter.ts` keeps `ExerciseChapter` un-provided for `chapter.test.ts`.
 */
import { Component } from "effect/ui";

import { ExerciseChapter } from "./chapter.ts";
import { CheckLayer } from "./check.ts";

export const ExerciseChapterPart = ExerciseChapter.pipe(Component.provide(CheckLayer));
