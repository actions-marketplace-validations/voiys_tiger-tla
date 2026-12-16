/**
 * /learn and /learn/:slug on Effect UI: one instance for both routes (the App
 * keys the page by `pageOf`), following the route through its props.
 *
 * - The page owns what outlives a chapter: the reader's progress (three levels, localStorage, read once
 *   in `init` by a browser Command; the server renders none) and the prediction picks of this visit.
 * - /learn is `learnIndexContent` (content.ts) over the Effect UI kit.
 * - An exercise chapter is `ExerciseChapter` (chapter.ts), keyed by its slug.
 * - A lesson chapter is the frame (content.ts) around the `Lesson` component (lesson/Lesson.ts); its
 *   Viewed and Solved mark progress, its Next goes to the next chapter.
 */
import { Effect, Option, Schema, Stream } from "effect";
import { Command, Component, Router, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ReloadPage, failureFallback } from "../../components/shell/failure.ts";
import { lazyParts } from "../../components/shell/lazyParts.ts";
import { kitFor } from "../../components/ui/kit.ts";
import { pageHead } from "../../head/pageHead.ts";
import { AppRoute, PageProps, toSiteRoute } from "../../routes.ts";
import { LEARN_CHAPTERS, chapterOf } from "./chapters/index.ts";
import { learnHead } from "./head.ts";
import { learnIndexContent, learnLessonChapterContent } from "./content.ts";
import { hasLesson } from "./lesson/slugs.ts";
import { MarkProgress, NO_PROGRESS, ProgressChanges, ProgressLayer, ProgressSnapshot, ReadProgress, progressIn, type ProgressLevel } from "./progress.ts";

const Pick = Schema.Struct({ slug: Schema.String, id: Schema.String });

export const LearnPageMessage = UiSchema.TaggedEnum({
  CompletedReadProgress: { snapshot: ProgressSnapshot },
  CompletedMarkProgress: { snapshot: ProgressSnapshot },
  /** Another tab wrote progress (the `storage` event). */
  ChangedProgressElsewhere: { snapshot: ProgressSnapshot },
  SolvedChapter: { slug: Schema.String },
  ViewedLesson: { slug: Schema.String },
  SolvedLesson: { slug: Schema.String },
  PickedPrediction: { slug: Schema.String, id: Schema.String },
  RetriedPrediction: { slug: Schema.String },
  /** The lesson's "Next chapter". */
  RequestedNextChapter: { slug: Schema.String },
  /** A failed chapter part's Reload. */
  ClickedReload: {},
});
const M = LearnPageMessage;

/** Progress written in another tab reaches this one without a reload. */
const otherTabs = Subscription.make(
  "learn-progress-elsewhere",
  Stream.unwrap(
    Effect.gen(function* () {
      const progress = yield* ProgressChanges;
      return progress.changes;
    }),
  ).pipe(Stream.map((snapshot) => M.ChangedProgressElsewhere({ snapshot }))),
);

const mark = (slug: string, level: ProgressLevel) => MarkProgress.make({ slug, level }).pipe(Command.map((snapshot) => M.CompletedMarkProgress({ snapshot })));

export const LearnPage = Html.component({
  name: "LearnPage",
  props: PageProps,
  model: Schema.Struct({ progress: ProgressSnapshot, picks: Schema.Array(Pick) }),
  message: LearnPageMessage,
}).make({
  init: ($) => $.set({ progress: NO_PROGRESS, picks: [] }).run(ReadProgress.make().pipe(Command.map((snapshot) => M.CompletedReadProgress({ snapshot })))),
  update: {
    CompletedReadProgress: ($, { snapshot }) => $.evolve({ progress: snapshot }),
    CompletedMarkProgress: ($, { snapshot }) => $.evolve({ progress: snapshot }),
    ChangedProgressElsewhere: ($, { snapshot }) => $.evolve({ progress: snapshot }),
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
    ClickedReload: ($) => $.run(ReloadPage.make()),
  },
  head: ($) => {
    const route = toSiteRoute($.props.route);
    if (route._tag !== "LearnIndex" && route._tag !== "LearnChapter") throw new Error(`[learn] the learn page got the route ${route._tag}`);
    return pageHead(learnHead(route, $.props.origin));
  },
  subscriptions: () => [otherTabs],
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
        const fallback = failureFallback(h, M.ClickedReload(), false);
        if (hasLesson(slug)) {
          return learnLessonChapterContent(
            h,
            k,
            chapter,
            { chapters: LEARN_CHAPTERS, progress: progress(slug) },
            h.div.attrs({ class: "learn-lesson-host", "data-lesson": slug }).children(
              lazyParts.LearnLesson(h, {
                key: slug,
                props: { slug },
                onEmit: { Viewed: () => M.ViewedLesson({ slug }), Solved: () => M.SolvedLesson({ slug }), Next: () => M.RequestedNextChapter({ slug }) },
                fallback,
              }),
            ),
          );
        }
        return lazyParts.LearnExercise(h, {
          key: slug,
          props: { slug, progress: progress(slug), pick: model.picks.find((pick) => pick.slug === slug)?.id ?? null },
          onEmit: {
            Solved: () => M.SolvedChapter({ slug }),
            PickedPrediction: ({ id }) => M.PickedPrediction({ slug, id }),
            RetriedPrediction: () => M.RetriedPrediction({ slug }),
          },
          fallback,
        });
      }
      default:
        throw new Error(`[learn] the learn page got the route ${route._tag}`);
    }
  },
});

export const Page = LearnPage.pipe(Component.provide(ProgressLayer));
