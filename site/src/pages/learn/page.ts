/**
 * /learn and /learn/:slug on Effect UI (MIGRATION.md section 3): one instance for both routes (the App
 * keys the page by `pageOf`), following the route through its props.
 *
 * - The page owns what outlives a chapter: the reader's progress (three levels, localStorage, read once
 *   in `init` by a browser Command; the server renders none) and the prediction picks of this visit.
 * - /learn is `learnIndexContent` (content.ts) over the Effect UI kit.
 * - An exercise chapter is `ExerciseChapter` (chapter.ts), keyed by its slug.
 * - A lesson chapter is the frame (content.ts) around the lesson engineer's `Lesson` component; its
 *   Viewed and Solved mark progress, its Next goes to the next chapter.
 */
import { Layer, Option, Schema } from "effect";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { kitFor } from "../../components/ui/kit.ts";
import { SITE_TITLES } from "../../contracts.ts";
import { AppRoute } from "../../routes.ts";
import { ExerciseChapter, chapterOf } from "./chapter.ts";
import { LEARN_CHAPTERS } from "./chapters/index.ts";
import { CheckLayer } from "./check.ts";
import { learnIndexContent, learnLessonChapterContent } from "./content.ts";
import { Lesson, hasLesson } from "./lesson/Lesson.ts";
import { MarkProgress, NO_PROGRESS, ProgressLayer, ProgressSnapshot, ReadProgress, progressIn, type ProgressLevel } from "./progress.ts";

/** The page's title, as the Worker's head says it (seo.ts): pages.test.ts holds them equal. */
const titleOf = (route: AppRoute): string => {
  switch (route._tag) {
    case "LearnIndex":
      return SITE_TITLES.learnIndex;
    case "LearnChapter":
      return SITE_TITLES.chapter(chapterOf(route.params.slug).title);
    default:
      throw new Error(`[learn] the learn page got the route ${route._tag}`);
  }
};

const Pick = Schema.Struct({ slug: Schema.String, id: Schema.String });

export const LearnPageMessage = UiSchema.TaggedEnum({
  CompletedReadProgress: { snapshot: ProgressSnapshot },
  CompletedMarkProgress: { snapshot: ProgressSnapshot },
  SolvedChapter: { slug: Schema.String },
  ViewedLesson: { slug: Schema.String },
  SolvedLesson: { slug: Schema.String },
  PickedPrediction: { slug: Schema.String, id: Schema.String },
  RetriedPrediction: { slug: Schema.String },
  /** The lesson's "Next chapter". */
  RequestedNextChapter: { slug: Schema.String },
});
const M = LearnPageMessage;

const mark = (slug: string, level: ProgressLevel) => MarkProgress.make({ slug, level }).pipe(Command.map((snapshot) => M.CompletedMarkProgress({ snapshot })));

export const LearnPage = Html.component({
  name: "LearnPage",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({ progress: ProgressSnapshot, picks: Schema.Array(Pick) }),
  message: LearnPageMessage,
}).make({
  init: ($) => $.set({ progress: NO_PROGRESS, picks: [] }).run(ReadProgress.make().pipe(Command.map((snapshot) => M.CompletedReadProgress({ snapshot })))),
  update: {
    CompletedReadProgress: ($, { snapshot }) => $.evolve({ progress: snapshot }),
    CompletedMarkProgress: ($, { snapshot }) => $.evolve({ progress: snapshot }),
    SolvedChapter: ($, { slug }) => $.run(mark(slug, "solved")),
    ViewedLesson: ($, { slug }) => $.run(mark(slug, "viewed")),
    SolvedLesson: ($, { slug }) => $.run(mark(slug, "solved")),
    PickedPrediction: ($, { slug, id }) => $.evolve({ picks: (picks) => [...picks.filter((pick) => pick.slug !== slug), { slug, id }] }),
    RetriedPrediction: ($, { slug }) => $.evolve({ picks: (picks) => picks.filter((pick) => pick.slug !== slug) }),
    RequestedNextChapter: ($, { slug }) => {
      const position = LEARN_CHAPTERS.findIndex((chapter) => chapter.slug === slug);
      const next = LEARN_CHAPTERS[position + 1];
      const route = AppRoute.parse(next === undefined ? "/learn" : `/learn/${next.slug}`);
      if (Option.isNone(route)) throw new Error(`[learn] the chapter after "${slug}" has no route`);
      return $.run(Router.push(AppRoute, route.value).pipe(Command.asNoop));
    },
  },
  head: ($) => [Head.title(titleOf($.props.route))],
  view: (h, model) => {
    const route = h.props.route;
    const k = kitFor(h);
    const progress = (slug: string) => progressIn(model.progress, slug);
    switch (route._tag) {
      case "LearnIndex":
        return learnIndexContent(k, LEARN_CHAPTERS, progress);
      case "LearnChapter": {
        const slug = route.params.slug;
        const chapter = chapterOf(slug);
        if (hasLesson(slug)) {
          return learnLessonChapterContent(k, chapter, { chapters: LEARN_CHAPTERS, progress: progress(slug) }, [
            k.el("div", { class: "learn-lesson-host", "data-lesson": slug }, [
              Lesson(h, {
                key: slug,
                props: { slug },
                onEmit: { Viewed: () => M.ViewedLesson({ slug }), Solved: () => M.SolvedLesson({ slug }), Next: () => M.RequestedNextChapter({ slug }) },
              }),
            ]),
          ]);
        }
        return ExerciseChapter(h, {
          key: slug,
          props: { slug, progress: progress(slug), pick: model.picks.find((pick) => pick.slug === slug)?.id ?? null },
          onEmit: {
            Solved: () => M.SolvedChapter({ slug }),
            PickedPrediction: ({ id }) => M.PickedPrediction({ slug, id }),
            RetriedPrediction: () => M.RetriedPrediction({ slug }),
          },
        });
      }
      default:
        throw new Error(`[learn] the learn page got the route ${route._tag}`);
    }
  },
});

export const Page = LearnPage.pipe(Component.provide(Layer.mergeAll(ProgressLayer, CheckLayer)));
