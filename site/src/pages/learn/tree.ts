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
 * "The first frame is the page": the Worker's tree (`interactive: false`) and the
 * app's tree render the same markup, the studio parts' first frames included
 * (studioTrees.ts, firstFrames.gen.ts), so the served page already has its final
 * boxes. The app's tree only adds the mounts (`data-mount` + `key`) on the four
 * part hosts. Controls that need scripting carry `data-requires-js` (hidden under
 * `@media (scripting: none)`); what a reader without scripting gets instead carries
 * `learn-nojs` (shown only there).
 */
import type { LearnChapterDef } from "../../contracts.ts";
import { cell, cellRow, col, commandRow, details, heading, label, lead, link, prose, small, table, tag, withTlaPlus } from "../../ui/components.ts";
import { el, toHtml, trusted, type Child, type UiElement } from "../../ui/tree.ts";
import { LEARN_CHAPTER_COPY as C, LEARN_INDEX_COPY as I, checkLabel } from "./copy.ts";
import { TOY_FIRST_FRAMES } from "./firstFrames.gen.ts";
import { inline, plain } from "./inline.ts";
import { hasLesson, lessonHostTree } from "./lesson/static.ts";
import { bilingualSpecTree } from "./specTree.ts";
import { GRAPH_HEADING_ID, TOY_HOST_ID, challengePartHtml, graphIdBase, graphPartHtml, specIdBase } from "./studioTrees.ts";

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

/** Chapter strings reach the page through `inline()` (running text) or `plain()` (inline.ts). */
export { inline, plain } from "./inline.ts";

/**
 * A studio part's host. It holds the part's first frame in both trees, so the Worker's page and the
 * app's first render have the same boxes; the client tree adds the mount (`data-mount` and `key`)
 * and the part adopts the markup it finds.
 */
const partHost = (
  interactive: boolean,
  name: string,
  key: string,
  cls: string,
  firstFrame: string,
  attrs: { readonly id?: string; readonly "data-check"?: string; readonly "data-requires-js"?: string } = {},
): UiElement =>
  el("div", { class: `learn-host ${cls}`, ...attrs, ...(interactive ? { "data-mount": name, key } : {}), inner: trusted(firstFrame) });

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
      col(1, 8, [heading(1, withTlaPlus(I.h1, { plain: true }), { id: "learn-index-title" }), lead(withTlaPlus(I.lead, { plain: true }))]),
      table({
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
        rows: chapters.map((chapter) => [
          String(chapter.index),
          [el("a", { class: "learn-row-link", href: `/learn/${chapter.slug}` }, [plain(chapter.title)])],
          plain(chapter.toyName),
          String(chapter.estimatedMinutes),
          // Nothing until the reader has started: eight "Not started" in a column is noise.
          progress(chapter.slug) === "none" ? "" : [el("span", { class: "learn-progress", "data-progress": progress(chapter.slug) }, [I.progress[progress(chapter.slug)]])],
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

/**
 * The checkpoint, above the example (the reader predicts before pressing anything). The buttons are
 * client-only and inert until the page mounts; the no-JS version (the options as a list and the
 * answer behind a disclosure) shows only under `@media (scripting: none)`.
 */
const predictionCell = (chapter: LearnChapterPage, state: PredictionState): UiElement => {
  const prediction = chapter.prediction;
  const chosen = prediction.options.find((option) => option.id === state.pick);
  const correct = prediction.options.find((option) => option.correct);
  return cell({ as: "section", labelledBy: "learn-predict-title", pad: "tight", span: 5, class: "learn-predict-cell" }, [
    heading(2, [C.predictHeading], { id: "learn-predict-title", size: "h3" }),
    el("p", {}, inline(prediction.prompt)),
    el("div", { class: "learn-answer", "data-requires-js": "" }, [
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
          ? null
          : el("p", {}, [el("strong", { class: "ui-points-lead" }, [chosen.correct ? C.predictRight : C.predictWrong]), " ", ...inline(chosen.explanation)]),
        chosen !== undefined && !chosen.correct
          ? el("div", { class: "ui-actions" }, [el("button", { class: "ui-btn ui-btn--line", type: "button", on: { click: ["learn:retry", ""] } }, [C.predictRetry])])
          : null,
      ]),
    ]),
    el("div", { class: "learn-nojs ui-flow" }, [
      // A bulleted list: the options' own words often start with a number ("3. Each engineer...").
      el("ul", { class: "learn-options-static" }, prediction.options.map((option) => el("li", {}, inline(option.label)))),
      correct === undefined ? null : details({ summary: C.predictShow }, [el("p", {}, [el("strong", { class: "ui-points-lead" }, [...inline(correct.label)]), " ", ...inline(correct.explanation)])]),
    ]),
  ]);
};

/** The narrative sections; under a lesson they sit below one "Read it through" heading (h2), so they are h3. */
const proseCell = (chapter: LearnChapterPage, level: 2 | 3): UiElement =>
  cell(level === 3 ? { as: "section", labelledBy: "learn-read-title", pad: "tight", class: "learn-block learn-steps" } : { pad: "tight", class: "learn-block learn-steps" }, [
    // The chapter's lead opens the read-through on every chapter page. Above the example it gave the
    // answer away before the prediction ("...waits for a second one that never comes free") and, on a
    // phone, pushed Check off the first screen.
    level === 3 ? col(1, 8, [heading(2, [C.readThrough], { id: "learn-read-title" }), lead(inline(chapter.directAnswerLead))]) : col(1, 8, [lead(inline(chapter.directAnswerLead))]),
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
  return cell({ as: "section", labelledBy: "learn-challenge-title", pad: "tight", class: "learn-block learn-challenge" }, [
    col(1, 8, [
      heading(2, [C.challengeHeading], { id: "learn-challenge-title" }),
      el("p", {}, inline(chapter.challenge.goal)),
      partHost(interactive, "learn:challenge", `challenge:${chapter.slug}`, "learn-host--challenge", challengePartHtml(chapter), { "data-requires-js": "" }),
      el("div", { class: "learn-nojs" }, [details({ summary: C.hint }, [el("p", {}, inline(chapter.challenge.hint))])]),
      heading(3, [C.runLocally], { id: "learn-run-title" }),
      commandRow({ command: chapter.cliBridgeCommand }),
      preset === undefined ? null : el("p", {}, [link({ href: `/playground?preset=${encodeURIComponent(preset)}`, label: C.playground })]),
    ]),
  ]);
};

const pagerCell = (side: "previous" | "next", target: LearnIndexEntry | undefined): UiElement =>
  cell({ span: 6, pad: "tight", class: `learn-pager-cell learn-pager-cell--${side}` }, [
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
        el("div", { class: "learn-title-row" }, [heading(1, [plain(chapter.title)], { id: "learn-chapter-title" }), progressTag(opts.progress)]),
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
  const toyFrame = TOY_FIRST_FRAMES[chapter.slug];
  if (toyFrame === undefined) throw new Error(`[tiger-tla learn] no first frame for ${chapter.slug}'s example (run bun src/pages/learn/testing/genFirstFrames.ts)`);
  return el("div", { class: "learn-page learn-chapter", "data-chapter": chapter.slug }, [
    // The title and lead, with the prediction beside them (above the example on a phone): the reader
    // commits to an answer before the first press.
    cellRow(
      [
        cell({ as: "section", labelledBy: "learn-chapter-title", pad: "tight", span: 7, class: "learn-head" }, [
          el("div", { class: "learn-crumbs-row" }, [
            el("nav", { class: "learn-crumbs", "aria-label": "Breadcrumb" }, [
              el("ol", { class: "learn-crumbs-list" }, [
                el("li", {}, [el("a", { class: "ui-link", href: "/learn" }, [C.crumbRoot])]),
                el("li", {}, [el("span", { "aria-current": "page" }, [C.crumbChapter(chapter.index)])]),
              ]),
            ]),
            progressTag(opts.progress),
          ]),
          heading(1, [plain(chapter.title)], { id: "learn-chapter-title" }),
          lead(inline(chapter.subtitle)),
        ]),
        predictionCell(chapter, opts.prediction ?? { pick: null }),
      ],
      { class: "learn-top" },
    ),
    cellRow(
      [
        cell({ as: "section", labelledBy: "learn-toy-title", tone: "panel", pad: "tight", span: 7, class: "learn-toy-cell" }, [
          heading(2, [plain(chapter.toyName)], { id: "learn-toy-title", size: "h3" }),
          partHost(opts.interactive, "learn:toy", `toy:${chapter.slug}`, "learn-host--toy", toyFrame, { id: TOY_HOST_ID, "data-check": checkLabel(chapter) }),
          el("div", { class: "learn-nojs ui-flow" }, [el("p", {}, inline(spec.summary)), small([C.exampleStatic])]),
        ]),
        cell({ as: "section", labelledBy: "learn-spec-title", pad: "tight", span: 5, class: "learn-spec-cell" }, [
          heading(2, [C.specHeading], { id: "learn-spec-title", size: "h3" }),
          partHost(opts.interactive, "learn:spec", `spec:${chapter.slug}`, "learn-host--spec", toHtml(bilingualSpecTree(spec, { mode: "en", interactive: true, idBase: specIdBase(chapter.slug) }))),
        ]),
      ],
      { class: "learn-studio" },
    ),
    cell({ as: "section", labelledBy: GRAPH_HEADING_ID, pad: "tight", class: "learn-graph-cell" }, [
      heading(2, [C.graphHeading], { id: GRAPH_HEADING_ID, size: "h3" }),
      partHost(opts.interactive, "learn:graph", `graph:${chapter.slug}`, "learn-host--graph", graphPartHtml(graphIdBase(chapter.slug)), { "data-requires-js": "" }),
      el("p", { class: "learn-static-note learn-nojs" }, [C.graphStatic]),
    ]),
    proseCell(chapter, 2),
    challengeCell(chapter, opts.interactive),
    pager,
  ]);
};
