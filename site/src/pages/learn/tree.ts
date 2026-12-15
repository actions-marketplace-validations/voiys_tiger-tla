/**
 * The Learn section as DOM-free ui trees (src/ui/tree.ts): one markup for the
 * Foldkit view (index.ts, through `toFoldkit`) and the Worker's no-JS HTML
 * (through `toHtml`). Imports no DOM code, no CSS and no chapter or toy
 * module: callers pass the chapter data in, so this file never pulls toy code
 * into the Worker bundle.
 *
 *   learnIndexTree(chapters, { progress })                 the <main> content of /learn
 *   learnChapterTree(chapter, { chapters, interactive })   the <main> content of /learn/:slug
 *
 * Interactive trees hold empty keyed hosts (`data-mount="learn:toy"`, `learn:spec`,
 * `learn:graph`, `learn:challenge`) that the studio fills; static trees hold the
 * starting picture in words, the spec, the prose and the challenge as text.
 */
import type { LearnChapterDef } from "../../contracts.ts";
import { cell, cellRow, codeBlock, col, commandRow, details, heading, label, lead, link, prose, small, table, tag } from "../../ui/components.ts";
import { el, toHtml, trusted, type Child, type UiElement } from "../../ui/tree.ts";
import { LEARN_CHAPTER_COPY as C, LEARN_INDEX_COPY as I } from "./copy.ts";
import { hasLesson, lessonHostTree } from "./lesson/index.ts";
import { bilingualSpecTree } from "./specTree.ts";

/** What the index needs from a chapter. */
export type LearnIndexEntry = Pick<LearnChapterDef, "index" | "slug" | "title" | "toyName" | "estimatedMinutes">;

/** What a chapter page needs (everything but the toy implementation). */
export type LearnChapterPage = Omit<LearnChapterDef, "mountToy">;

export type ProgressLabel = keyof typeof I.progress;

/** Where a chapter's lesson comes from (the lesson module; tests pass a fake). */
export interface LessonSource {
  readonly has: (slug: string) => boolean;
  /** The lesson's first screen, complete as static HTML. */
  readonly tree: (slug: string) => UiElement;
}

export const LESSONS: LessonSource = { has: hasLesson, tree: lessonHostTree };

/** The progress tag in a chapter header (nothing for Not started). */
const progressTag = (progress: ProgressLabel | undefined): UiElement | null =>
  progress === "solved" ? tag(I.progress.solved, "pass") : progress === "viewed" ? tag(I.progress.viewed) : null;

// ---------------------------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------------------------

/** Inline `code` spans in chapter prose (backticks), everything else as text. */
export const inline = (text: string): ReadonlyArray<Child> =>
  text.split(/(`[^`]+`)/).map((part) => (part.startsWith("`") && part.endsWith("`") && part.length > 2 ? el("code", { class: "ui-inline-code" }, [part.slice(1, -1)]) : part));

const host = (name: string, key: string, cls: string): UiElement => el("div", { class: `learn-host ${cls}`, "data-mount": name, key });

// ---------------------------------------------------------------------------------------------
// /learn
// ---------------------------------------------------------------------------------------------

export const learnIndexTree = (
  chapters: ReadonlyArray<LearnIndexEntry>,
  opts: { readonly progress?: (slug: string) => ProgressLabel } = {},
): UiElement => {
  const progress = opts.progress ?? ((): ProgressLabel => "none");
  return el("div", { class: "learn-page learn-index" }, [
    cell({ as: "section", labelledBy: "learn-index-title" }, [
      col(1, 8, [heading(1, [I.h1], { id: "learn-index-title" }), lead([I.lead])]),
      table({
        caption: I.caption,
        captionHidden: true,
        head: I.head,
        rowHeaders: false,
        numeric: [3],
        mobile: "stack",
        class: "learn-chapters",
        rows: chapters.map((chapter) => [
          String(chapter.index),
          [el("a", { class: "learn-row-link", href: `/learn/${chapter.slug}` }, [chapter.title])],
          chapter.toyName,
          String(chapter.estimatedMinutes),
          [el("span", { class: "learn-progress", "data-progress": progress(chapter.slug) }, [I.progress[progress(chapter.slug)]])],
        ]),
      }),
    ]),
  ]);
};

// ---------------------------------------------------------------------------------------------
// /learn/:slug
// ---------------------------------------------------------------------------------------------

export interface PredictionState {
  /** The option the reader picked, if any. */
  readonly pick: string | null;
}

const predictionCell = (chapter: LearnChapterPage, interactive: boolean, state: PredictionState): UiElement => {
  const prediction = chapter.prediction;
  const chosen = prediction.options.find((option) => option.id === state.pick);
  const correct = prediction.options.find((option) => option.correct);
  const body: ReadonlyArray<Child> = interactive
    ? [
        el(
          "div",
          { class: "learn-options", role: "group", "aria-labelledby": "learn-predict-title" },
          prediction.options.map((option) =>
            el(
              "button",
              {
                class: "ui-btn ui-btn--line learn-option",
                type: "button",
                "aria-pressed": option.id === state.pick ? "true" : "false",
                "data-answer": chosen === undefined ? "open" : option.id === state.pick ? (option.correct ? "right" : "wrong") : option.correct ? "answer" : "other",
                ...(chosen === undefined ? { on: { click: ["learn:pick", option.id] } } : { "aria-disabled": "true" }),
              },
              inline(option.label),
            ),
          ),
        ),
        // Always in the DOM so the verdict is announced when it appears.
        el("div", { class: "learn-predict-result", role: "status", "aria-live": "polite" }, [
          chosen === undefined
            ? el("p", { class: "ui-small" }, [C.predictPick])
            : el("p", {}, [el("strong", { class: "ui-points-lead" }, [chosen.correct ? C.predictRight : C.predictWrong]), " ", ...inline(chosen.explanation)]),
          chosen !== undefined && !chosen.correct
            ? el("div", { class: "ui-actions" }, [el("button", { class: "ui-btn ui-btn--line", type: "button", on: { click: ["learn:retry", ""] } }, [C.predictRetry])])
            : null,
        ]),
      ]
    : [
        el("ol", { class: "learn-options-static" }, prediction.options.map((option) => el("li", {}, inline(option.label)))),
        correct === undefined ? null : details({ summary: C.predictShow }, [el("p", {}, [el("strong", { class: "ui-points-lead" }, [...inline(correct.label)]), " ", ...inline(correct.explanation)])]),
      ];
  return cell({ as: "section", labelledBy: "learn-predict-title", class: "learn-block" }, [
    col(1, 8, [heading(2, [C.predictHeading], { id: "learn-predict-title" }), el("p", {}, inline(prediction.prompt)), ...body]),
  ]);
};

/** The narrative sections; under a lesson they sit below one "Read it through" heading (h2), so they are h3. */
const proseCell = (chapter: LearnChapterPage, level: 2 | 3): UiElement =>
  cell(level === 3 ? { as: "section", labelledBy: "learn-read-title", class: "learn-block learn-steps" } : { class: "learn-block learn-steps" }, [
    level === 3 ? col(1, 8, [heading(2, [C.readThrough], { id: "learn-read-title" }), lead(inline(chapter.directAnswerLead))]) : null,
    col(
      1,
      8,
      chapter.narrativeSections.map((section, index) =>
        el("section", { class: "learn-step", "aria-labelledby": `learn-step-${index + 1}` }, [
          prose([
            heading(level, [section.heading], { id: `learn-step-${index + 1}` }),
            ...section.paragraphs.map((paragraph) => el("p", {}, inline(paragraph))),
            section.callout === undefined
              ? null
              : el("aside", { class: "learn-callout", "data-kind": section.callout.kind }, [
                  el("p", {}, [el("strong", { class: "ui-points-lead" }, [C.callout[section.callout.kind]]), " ", ...inline(section.callout.text)]),
                ]),
          ]),
        ]),
      ),
    ),
  ]);

const challengeCell = (chapter: LearnChapterPage, interactive: boolean): UiElement => {
  const preset = chapter.relatedPresetIds[0];
  return cell({ as: "section", labelledBy: "learn-challenge-title", class: "learn-block learn-challenge" }, [
    col(1, 8, [
      heading(2, [C.challengeHeading], { id: "learn-challenge-title" }),
      el("p", {}, inline(chapter.challenge.goal)),
      interactive
        ? host("learn:challenge", `challenge:${chapter.slug}`, "learn-host--challenge")
        : details({ summary: C.hint }, [el("p", {}, inline(chapter.challenge.hint))]),
      heading(3, [C.runLocally], { id: "learn-run-title" }),
      commandRow({ command: chapter.cliBridgeCommand }),
      preset === undefined ? null : el("p", {}, [link({ href: `/playground?preset=${encodeURIComponent(preset)}`, label: C.playground })]),
    ]),
  ]);
};

const pagerCell = (side: "previous" | "next", target: LearnIndexEntry | undefined): UiElement =>
  cell({ span: 6, class: `learn-pager-cell learn-pager-cell--${side}` }, [
    el("div", { class: "ui-flow" }, [
      label([side === "previous" ? C.previous : C.next]),
      el("p", { class: "learn-pager-link" }, [
        target === undefined
          ? link({ href: "/learn", label: C.allChapters })
          : link({ href: `/learn/${target.slug}`, label: `${C.crumbChapter(target.index)}: ${target.title}` }),
      ]),
    ]),
  ]);

export interface LearnChapterTreeOptions {
  /** Every chapter, in order (for the pager). */
  readonly chapters: ReadonlyArray<LearnIndexEntry>;
  /** Client: hosts for the studio and a working checkpoint. Worker: the same page as text. */
  readonly interactive: boolean;
  readonly prediction?: PredictionState;
  /** The reader's progress on this chapter (client only: the Worker cannot know it). */
  readonly progress?: ProgressLabel;
  /** Lesson lookup; defaults to the lesson module. */
  readonly lesson?: LessonSource;
}

/**
 * A chapter with a lesson: the title, then the lesson as the first thing on the first screen (nothing
 * between), then the narrative as the read-through, then previous and next. No prediction, toy, studio
 * or challenge (LEARN.md). The chapter's lead opens the read-through, not the page: above the lesson
 * it gave the ending away ("...both of them get it") before the reader pressed anything, and on a
 * phone its four lines pushed the lesson's button off the first screen.
 */
const lessonChapterTree = (chapter: LearnChapterPage, opts: LearnChapterTreeOptions, lessons: LessonSource, pager: UiElement): UiElement => {
  const lesson = lessons.tree(chapter.slug);
  return el("div", { class: "learn-page learn-chapter learn-chapter--lesson", "data-chapter": chapter.slug }, [
    cell({ as: "section", labelledBy: "learn-chapter-title", pad: "tight", class: "learn-head learn-head--lesson" }, [
      col(1, 9, [
        el("div", { class: "learn-title-row" }, [heading(1, [chapter.title], { id: "learn-chapter-title" }), progressTag(opts.progress)]),
      ]),
    ]),
    cell({ pad: "flush", class: "learn-lesson-cell" }, [
      opts.interactive
        ? el("div", { class: "learn-lesson-host", "data-mount": "learn:lesson", "data-lesson": chapter.slug, key: `lesson:${chapter.slug}`, inner: trusted(toHtml(lesson)) })
        : el("div", { class: "learn-lesson-host", "data-lesson": chapter.slug }, [lesson]),
    ]),
    proseCell(chapter, 3),
    pager,
  ]);
};

export const learnChapterTree = (chapter: LearnChapterPage, opts: LearnChapterTreeOptions): UiElement => {
  const position = opts.chapters.findIndex((entry) => entry.slug === chapter.slug);
  const previous = position > 0 ? opts.chapters[position - 1] : undefined;
  const next = position >= 0 ? opts.chapters[position + 1] : undefined;
  const spec = chapter.starterSpec;
  const pager = el("nav", { class: "learn-pager", "aria-label": "Previous and next chapter" }, [cellRow([pagerCell("previous", previous), pagerCell("next", next)])]);
  const lessons = opts.lesson ?? LESSONS;
  if (lessons.has(chapter.slug)) return lessonChapterTree(chapter, opts, lessons, pager);
  return el("div", { class: "learn-page learn-chapter", "data-chapter": chapter.slug }, [
    cell({ as: "section", labelledBy: "learn-chapter-title", pad: "tight", class: "learn-head" }, [
      col(1, 9, [
        el("div", { class: "learn-crumbs-row" }, [
          el("nav", { class: "learn-crumbs", "aria-label": "Breadcrumb" }, [
            el("ol", { class: "learn-crumbs-list" }, [
              el("li", {}, [el("a", { class: "ui-link", href: "/learn" }, [C.crumbRoot])]),
              el("li", {}, [el("span", { "aria-current": "page" }, [C.crumbChapter(chapter.index)])]),
            ]),
          ]),
          progressTag(opts.progress),
        ]),
        heading(1, [chapter.title], { id: "learn-chapter-title" }),
        lead(inline(chapter.directAnswerLead)),
      ]),
    ]),
    cellRow(
      [
        cell({ as: "section", labelledBy: "learn-toy-title", tone: "panel", pad: "tight", span: 7, class: "learn-toy-cell" }, [
          heading(2, [chapter.toyName], { id: "learn-toy-title", size: "h3" }),
          opts.interactive
            ? host("learn:toy", `toy:${chapter.slug}`, "learn-host--toy")
            : el("div", { class: "ui-flow" }, [el("p", {}, inline(spec.summary)), small([C.exampleStatic])]),
        ]),
        cell({ as: "section", labelledBy: "learn-spec-title", pad: "tight", span: 5, class: "learn-spec-cell" }, [
          heading(2, [C.specHeading], { id: "learn-spec-title", size: "h3" }),
          opts.interactive
            ? host("learn:spec", `spec:${chapter.slug}`, "learn-host--spec")
            : el("div", { class: "ui-flow" }, [
                bilingualSpecTree(spec, { mode: "en", interactive: false, idBase: `learn-spec-${chapter.slug}` }),
                details({ summary: C.specInTla }, [codeBlock({ title: `${spec.moduleName}.tla`, code: spec.lines.map((line) => line.tla).join("\n"), lang: "tla", numbered: true })]),
              ]),
        ]),
      ],
      { class: "learn-studio" },
    ),
    cell({ as: "section", labelledBy: "learn-graph-title", pad: "tight", class: "learn-graph-cell" }, [
      heading(2, [C.graphHeading], { id: "learn-graph-title", size: "h3" }),
      opts.interactive ? host("learn:graph", `graph:${chapter.slug}`, "learn-host--graph") : el("p", { class: "learn-static-note" }, [C.graphStatic]),
    ]),
    proseCell(chapter, 2),
    predictionCell(chapter, opts.interactive, opts.prediction ?? { pick: null }),
    challengeCell(chapter, opts.interactive),
    pager,
  ]);
};
