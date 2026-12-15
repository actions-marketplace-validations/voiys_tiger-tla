/**
 * The learn pages written over the kit (src/components/ui/kit.ts): page.ts and chapter.ts call these with
 * `kitFor(h)`; the slots take what only Effect UI draws (buttons, the spec, the hosts).
 *
 *   learnIndexContent(k, { progress })   the whole content of /learn's main
 *   inlineWith(k, text)                  a chapter string as running text (code marks, raised plus)
 *
 * DOM-free: imports no browser code, no chapter or toy module (callers pass the data in).
 */
import type { LearnChapterDef } from "../../contracts.ts";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import type { Child, Node, SiteKit } from "../../components/ui/kit.ts";
import { LEARN_CHAPTER_COPY, LEARN_INDEX_COPY as I } from "./copy.ts";
import type { ChapterProgress } from "./progress.ts";
import { GRAPH_HEADING_ID } from "./studioMarkup.ts";

/** What the index needs from a chapter. */
export type LearnIndexEntry = Pick<LearnChapterDef, "index" | "slug" | "title" | "toyName" | "estimatedMinutes">;

const MARKED = /(`[^`]+`)/;

/** A chapter string as plain text (titles, accessible names): the code marks dropped. */
export const plain = (text: string): string => text.replace(/`([^`]+)`/g, "$1");

/**
 * A chapter string as running text: backticked spans are the kit's inline `code` (mono, never broken at
 * a hyphen) and "TLA+" gets the raised plus. `plain` is the same words for accessible names.
 */
export const inlineWith = <M>(k: SiteKit<M>, text: string): ReadonlyArray<Child<M>> =>
  text
    .split(MARKED)
    .flatMap((part): ReadonlyArray<Child<M>> => (part.length > 2 && part.startsWith("`") && part.endsWith("`") ? [k.code(part.slice(1, -1))] : k.withTlaPlus(part, { plain: true })));

/** The index: H1, lead, and one ruled row per chapter (number, name, the system that breaks, minutes, progress). */
export const learnIndexContent = <M>(
  k: SiteKit<M>,
  chapters: ReadonlyArray<LearnIndexEntry>,
  progress: (slug: string) => ChapterProgress,
): Node<M> =>
  k.el("div", { class: "learn-page learn-index" }, [
    k.cell({ as: "section", labelledBy: "learn-index-title" }, [
      k.col(1, 8, [k.heading(1, k.withTlaPlus(I.h1, { plain: true }), { id: "learn-index-title" }), k.lead(k.withTlaPlus(I.lead, { plain: true }))]),
      k.table({
        caption: I.caption,
        captionHidden: true,
        head: I.head,
        rowHeaders: false,
        numeric: [3],
        mobile: "stack",
        // Stacked, a row is the number beside the chapter's name (its title), the system under it,
        // then "Minutes 12" with the reader's progress at the end of that line (learn.css).
        stackLabels: [3],
        class: "learn-chapters",
        rows: chapters.map((chapter) => {
          const level = progress(chapter.slug);
          return [
            String(chapter.index),
            [k.el("a", { class: "learn-row-link", href: `/learn/${chapter.slug}` }, [plain(chapter.title)])],
            plain(chapter.toyName),
            String(chapter.estimatedMinutes),
            // Nothing until the reader has started: eight "Not started" in a column is noise.
            level === "none" ? "" : [k.el("span", { class: "learn-progress", "data-progress": level }, [I.progress[level]])],
          ];
        }),
      }),
    ]),
  ]);

// ---------------------------------------------------------------------------------------------
// A chapter
// ---------------------------------------------------------------------------------------------

/** What a chapter page draws from a chapter. */
export type LearnChapterPage = Omit<LearnChapterDef, "mountToy">;

/** The tag in a chapter's header (nothing for Not started: the row keeps its height, learn.css). */
export const progressTag = <M>(k: SiteKit<M>, progress: ChapterProgress): Node<M> | null =>
  progress === "solved" ? k.tag(I.progress.solved, "pass") : progress === "viewed" ? k.tag(I.progress.viewed) : null;

/**
 * The checkpoint, above the example (the reader predicts before pressing anything). `answer` is the live
 * part (the options as buttons and the result), drawn by the caller and hidden without scripting; the
 * no-JS version (the options as a list and the answer behind a disclosure) shows only then.
 */
const predictionCell = <M>(k: SiteKit<M>, chapter: LearnChapterPage, answer: Child<M>): Node<M> => {
  const prediction = chapter.prediction;
  const correct = prediction.options.find((option) => option.correct);
  return k.cell({ as: "section", labelledBy: "learn-predict-title", pad: "tight", span: 5, class: "learn-predict-cell" }, [
    k.heading(2, [LEARN_CHAPTER_COPY.predictHeading], { id: "learn-predict-title", size: "h3" }),
    k.el("p", {}, inlineWith(k, prediction.prompt)),
    answer,
    k.el("div", { class: "learn-nojs ui-flow" }, [
      // A bulleted list: the options' own words often start with a number ("3. Each engineer...").
      k.el("ul", { class: "learn-options-static" }, prediction.options.map((option) => k.el("li", {}, inlineWith(k, option.label)))),
      correct === undefined
        ? null
        : k.details({ summary: LEARN_CHAPTER_COPY.predictShow }, [
            k.el("p", {}, [k.el("strong", { class: "ui-points-lead" }, [...inlineWith(k, correct.label)]), " ", ...inlineWith(k, correct.explanation)]),
          ]),
    ]),
  ]);
};

/** The verdict after a pick: right or not, then the option's explanation. */
export const predictionVerdict = <M>(k: SiteKit<M>, option: LearnChapterPage["prediction"]["options"][number]): Node<M> =>
  k.el("p", {}, [
    k.el("strong", { class: "ui-points-lead" }, [option.correct ? LEARN_CHAPTER_COPY.predictRight : LEARN_CHAPTER_COPY.predictWrong]),
    " ",
    ...inlineWith(k, option.explanation),
  ]);

/**
 * The narrative sections. Under a lesson they sit below one "Read it through" heading (h2), so they are
 * h3. The chapter's lead opens the read-through on every chapter page: above the example it gave the
 * answer away before the prediction and, on a phone, pushed Check off the first screen.
 */
const proseCell = <M>(k: SiteKit<M>, chapter: LearnChapterPage, level: 2 | 3): Node<M> =>
  k.cell(level === 3 ? { as: "section", labelledBy: "learn-read-title", pad: "tight", class: "learn-block learn-steps" } : { pad: "tight", class: "learn-block learn-steps" }, [
    level === 3
      ? k.col(1, 8, [
          // A lesson chapter on a phone: the head's intro line, moved here under the lesson (learn.css).
          k.lead(inlineWith(k, chapter.subtitle), { class: "learn-intro learn-intro--after" }),
          k.heading(2, [LEARN_CHAPTER_COPY.readThrough], { id: "learn-read-title" }),
          k.lead(inlineWith(k, chapter.directAnswerLead)),
        ])
      : k.col(1, 8, [k.lead(inlineWith(k, chapter.directAnswerLead))]),
    k.col(
      1,
      8,
      chapter.narrativeSections.map((section, index) =>
        k.el("section", { class: "learn-step", "aria-labelledby": `learn-step-${index + 1}` }, [
          k.prose([
            k.heading(level, [section.heading], { id: `learn-step-${index + 1}` }),
            ...section.paragraphs.map((paragraph) => k.el("p", {}, inlineWith(k, paragraph))),
            section.callout === undefined
              ? null
              : k.el("aside", { class: "learn-callout", "data-kind": section.callout.kind }, [
                  k.el("p", {}, [k.el("strong", { class: "ui-points-lead" }, [LEARN_CHAPTER_COPY.callout[section.callout.kind]]), " ", ...inlineWith(k, section.callout.text)]),
                ]),
          ]),
        ]),
      ),
    ),
  ]);

/** The challenge: goal, the live part (editor … Apply fix, drawn by the caller), the no-JS hint, the command and the playground link. */
const challengeCell = <M>(k: SiteKit<M>, chapter: LearnChapterPage, live: Child<M>): Node<M> => {
  const preset = chapter.relatedPresetIds[0];
  return k.cell({ as: "section", labelledBy: "learn-challenge-title", pad: "tight", class: "learn-block learn-challenge" }, [
    k.col(1, 8, [
      k.heading(2, [LEARN_CHAPTER_COPY.challengeHeading], { id: "learn-challenge-title" }),
      k.el("p", {}, inlineWith(k, chapter.challenge.goal)),
      live,
      k.el("div", { class: "learn-nojs" }, [k.details({ summary: LEARN_CHAPTER_COPY.hint }, [k.el("p", {}, inlineWith(k, chapter.challenge.hint))])]),
      k.heading(3, [LEARN_CHAPTER_COPY.runLocally], { id: "learn-run-title" }),
      k.commandRow({ command: chapter.cliBridgeCommand }),
      preset === undefined ? null : k.el("p", {}, [k.link({ href: `/playground?preset=${encodeURIComponent(preset)}`, label: LEARN_CHAPTER_COPY.playground })]),
    ]),
  ]);
};

const pagerCell = <M>(k: SiteKit<M>, side: "previous" | "next", target: LearnIndexEntry | undefined): Node<M> =>
  k.cell({ span: 6, pad: "tight", class: `learn-pager-cell learn-pager-cell--${side}` }, [
    k.el("div", { class: "ui-flow" }, [
      k.label([side === "previous" ? LEARN_CHAPTER_COPY.previous : LEARN_CHAPTER_COPY.next]),
      k.el("p", { class: "learn-pager-link" }, [
        target === undefined
          ? k.link({ href: "/learn", label: LEARN_CHAPTER_COPY.allChapters })
          : k.link({ href: `/learn/${target.slug}`, label: `${LEARN_CHAPTER_COPY.crumbChapter(target.index)}: ${target.title}` }),
      ]),
    ]),
  ]);

const pager = <M>(k: SiteKit<M>, chapter: LearnChapterPage, chapters: ReadonlyArray<LearnIndexEntry>): Node<M> => {
  const position = chapters.findIndex((entry) => entry.slug === chapter.slug);
  if (position === -1) throw new Error(`[learn] ${chapter.slug} is not in the chapter list`);
  return k.el("nav", { class: "learn-pager", "aria-label": "Previous and next chapter" }, [
    k.cellRow([pagerCell(k, "previous", chapters[position - 1]), pagerCell(k, "next", chapters[position + 1])]),
  ]);
};

export interface ChapterFrame {
  /** Every chapter, in order (the pager). */
  readonly chapters: ReadonlyArray<LearnIndexEntry>;
  /** The reader's level on this chapter ("none" on the server). */
  readonly progress: ChapterProgress;
}

/**
 * Every chapter's head, the same on all eight: the breadcrumb with the reader's progress, the title, the
 * subtitle (`learn-intro--head`: on a phone a lesson chapter shows it under the lesson instead, learn.css).
 */
const chapterHead = <M>(k: SiteKit<M>, chapter: LearnChapterPage, frame: ChapterFrame): ReadonlyArray<Node<M>> => [
  k.el("div", { class: "learn-crumbs-row" }, [
    k.el("nav", { class: "learn-crumbs", "aria-label": "Breadcrumb" }, [
      k.el("ol", { class: "learn-crumbs-list" }, [
        k.el("li", {}, [k.el("a", { class: "ui-link", href: "/learn" }, [LEARN_CHAPTER_COPY.crumbRoot])]),
        k.el("li", {}, [k.el("span", { "aria-current": "page" }, [LEARN_CHAPTER_COPY.crumbChapter(chapter.index)])]),
      ]),
    ]),
    progressTag(k, frame.progress),
  ]),
  k.heading(1, [plain(chapter.title)], { id: "learn-chapter-title" }),
  k.lead(inlineWith(k, chapter.subtitle), { class: "learn-intro learn-intro--head" }),
];

/**
 * A chapter with a lesson: the head every chapter has, then the lesson (the caller's, the body only),
 * then the read-through, then previous and next. No prediction, toy, studio or challenge (design/LEARN.md).
 */
export const learnLessonChapterContent = <M, R>(h: Html.H<M>, k: SiteKit<M>, chapter: LearnChapterPage, frame: ChapterFrame, lesson: View.Content<M, R>) =>
  // The lesson is placed with `h`, not the kit: it needs the app's checker (`WasmClient`, the root's), and
  // the kit's elements take only children that need nothing (src/components/ui/kit/options.ts).
  h.div.attrs({ class: "learn-page learn-chapter learn-chapter--lesson", "data-chapter": chapter.slug }).children(
    k.cell({ as: "section", labelledBy: "learn-chapter-title", pad: "tight", class: "learn-head learn-head--lesson" }, [k.col(1, 7, [k.stack(3, chapterHead(k, chapter, frame))])]),
    // The kit's `cell({ pad: "flush", class: "learn-lesson-cell" })`, drawn with `h` for the lesson.
    h.div.attrs({ class: "cell cell--flush learn-lesson-cell" }).children(lesson),
    proseCell(k, chapter, 3),
    pager(k, chapter, frame.chapters),
  );

/** The live parts of an exercise chapter, drawn by the caller (Effect UI components and hosts). */
export interface ExerciseParts<M> {
  /** The prediction's options and result (hidden without scripting). */
  readonly prediction: Child<M>;
  /** The toy's host. */
  readonly toy: Child<M>;
  /** The spec panel. */
  readonly spec: Child<M>;
  /** The graph cell's heading (the example's Check focuses it). */
  readonly graphHeading: Child<M>;
  /** The graph part: verdict, Find every state, the drawing, the trace controls, the state in words. */
  readonly graph: Child<M>;
  /** The challenge's live part: editor, Check, verdict, hint, Apply fix. */
  readonly challenge: Child<M>;
}

/**
 * An exercise chapter: the title and the one-line subtitle beside the prediction, the example and its
 * spec, every state the checker found, the read-through, the challenge, previous and next.
 */
export const learnExerciseChapterContent = <M>(k: SiteKit<M>, chapter: LearnChapterPage, frame: ChapterFrame, parts: ExerciseParts<M>): Node<M> =>
  k.el("div", { class: "learn-page learn-chapter", "data-chapter": chapter.slug }, [
    // The title, with the prediction beside it (above the example on a phone): the reader commits to
    // an answer before the first press.
    k.cellRow(
      [
        k.cell({ as: "section", labelledBy: "learn-chapter-title", pad: "tight", span: 7, class: "learn-head" }, chapterHead(k, chapter, frame)),
        predictionCell(k, chapter, parts.prediction),
      ],
      { class: "learn-top" },
    ),
    k.cellRow(
      [
        k.cell({ as: "section", labelledBy: "learn-toy-title", tone: "panel", pad: "tight", span: 7, class: "learn-toy-cell" }, [
          k.heading(2, [plain(chapter.toyName)], { id: "learn-toy-title", size: "h3" }),
          parts.toy,
          k.el("div", { class: "learn-nojs ui-flow" }, [k.el("p", {}, inlineWith(k, chapter.starterSpec.summary)), k.small([LEARN_CHAPTER_COPY.exampleStatic])]),
        ]),
        k.cell({ as: "section", labelledBy: "learn-spec-title", pad: "tight", span: 5, class: "learn-spec-cell" }, [
          k.heading(2, [LEARN_CHAPTER_COPY.specHeading], { id: "learn-spec-title", size: "h3" }),
          parts.spec,
        ]),
      ],
      { class: "learn-studio" },
    ),
    k.cell({ as: "section", labelledBy: GRAPH_HEADING_ID, pad: "tight", class: "learn-graph-cell" }, [
      parts.graphHeading,
      parts.graph,
      k.el("p", { class: "learn-static-note learn-nojs" }, [LEARN_CHAPTER_COPY.graphStatic]),
    ]),
    proseCell(k, chapter, 2),
    challengeCell(k, chapter, parts.challenge),
    pager(k, chapter, frame.chapters),
  ]);

/** The graph cell's heading (drawn with a `ref`, so the example's Check can focus it). */
export const graphHeadingWith = <M>(k: SiteKit<M>): Node<M> => k.heading(2, [LEARN_CHAPTER_COPY.graphHeading], { id: GRAPH_HEADING_ID, size: "h3" });
