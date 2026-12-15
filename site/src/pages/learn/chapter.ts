/**
 * An exercise chapter (chapters 1 and 3 to 8) as an Effect UI component: the frame (content.ts), the
 * prediction, the example and its spec, every state the checker found, the read-through, the
 * challenge. Its Model is the studio (studio.ts): the editor's text, what the reader asked to check,
 * the walk through the states, what is lit. The check result is the `CheckSpec` query's (check.ts),
 * never the Model's.
 *
 *   ExerciseChapter(h, { key: slug, props: { slug, progress, pick }, onEmit: { Solved, PickedPrediction, RetriedPrediction } })
 *
 * - The checker loads on the reader's first press in the studio (pointerdown on the example, the
 *   spec, the graph or the challenge), never on the server and never on focus alone.
 * - The toy and the state graph are drawn by their own code on hosts the Worker fills (mounts.ts);
 *   the Model tells them what to show and they report what the reader did.
 * - The example's Check runs the check and takes the reader to the verdict's heading.
 * - Progress and the prediction's pick are the page's (they outlive a chapter): this component
 *   reports `Solved` and the pick, and gets them back as props.
 */
import { Effect, Option, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Mount, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";

import { BilingualSpec } from "../../components/BilingualSpec.ts";
import { Button } from "../../components/ui/Button.ts";
import { kitFor, type Child, type SiteKit } from "../../components/ui/kit.ts";
import type { WasmCheckResult } from "../../contracts.ts";
import { isEmptySpec } from "../../wasm/words.ts";
import { cx } from "../../ui/cx.ts";
import { LEARN_CHAPTERS } from "./chapters/index.ts";
import { CheckFailure, CheckSpec, LoadChecker } from "./check.ts";
import { inlineWith, learnExerciseChapterContent, predictionVerdict, type LearnChapterPage } from "./content.ts";
import { LEARN_CHAPTER_COPY as C, checkLabel } from "./copy.ts";
import type { ChapterProgress } from "./engine/progress.ts";
import { STEP_PACE_MS } from "./engine/motion.ts";
import { AttachStateGraph, AttachToy, GraphEvent, StateGraphHost, ToyEvent, ToyHost } from "./mounts.ts";
import { ChapterSlug } from "./schemas.ts";
import {
  activeAction,
  argsOf,
  canStepForward,
  challengeVerdict,
  changedVars,
  checkerVerdict,
  currentState,
  edited,
  failed,
  fire,
  initialStudio,
  isFixApplied,
  moveCursor,
  nowText,
  positionText,
  received,
  sameArgs,
  selectState,
  shownSpec,
  Studio,
  tick,
  togglePlay,
  violatedName,
  violatedState,
  type Verdict,
  refusedEmpty,
} from "./studio.ts";
import { CHALLENGE_IDLE_SENTENCE, GRAPH_HEADING_ID, GRAPH_IDLE_SENTENCE, TOY_HOST_ID, editorId, editorRows, graphIdBase, specIdBase } from "./studioTrees.ts";
import { TOYS } from "./toys/registry.ts";
import { specTla } from "./engine/spec.ts";

/** How long a step that cannot happen stays marked in the spec. */
export const FLASH_MS = 900;

export const chapterOf = (slug: string): LearnChapterPage => {
  const chapter = LEARN_CHAPTERS.find((entry) => entry.slug === slug);
  if (chapter === undefined) throw new Error(`[learn] no chapter "${slug}"`);
  return chapter;
};

/** The verdict's heading: the example's Check moves focus here. */
export const VerdictHeading = Html.ref("LearnVerdictHeading", "h2");

export const ExerciseChapterProps = Schema.Struct({
  slug: ChapterSlug,
  progress: Schema.Literals(["none", "viewed", "solved"]),
  /** The prediction option the reader picked (the page keeps it across chapters). */
  pick: Schema.NullOr(Schema.String),
});

export const ExerciseChapterModel = Schema.Struct({ studio: Studio });
export type ExerciseChapterModel = typeof ExerciseChapterModel.Type;

export const ExerciseChapterMessage = UiSchema.TaggedEnum({
  PickedPrediction: { id: Schema.String },
  ClickedRetryPrediction: {},
  PressedStudio: {},
  SucceededLoadChecker: {},
  FailedLoadChecker: { failure: CheckFailure },
  ReceivedCheck: {},
  FailedCheck: { failure: CheckFailure },
  FiredToyAction: { tag: Schema.String },
  HoveredToyAction: { tag: Schema.NullOr(Schema.String) },
  PickedToyState: { state: Schema.Number },
  ClickedToyCheck: {},
  PickedGraphState: { state: Schema.Number },
  HoveredGraphEdge: { action: Schema.NullOr(Schema.String) },
  PickedSpecStep: { action: Schema.String },
  HoveredSpecStep: { action: Schema.NullOr(Schema.String) },
  ClickedFindEveryState: {},
  ClickedPreviousStep: {},
  ClickedPlay: {},
  ClickedNextStep: {},
  TickedPlay: {},
  UpdatedEditor: { text: Schema.String },
  ClickedCheck: {},
  PressedCheckShortcut: {},
  ClickedApplyFix: {},
  ClickedBackToStart: {},
  CompletedFocusVerdict: {},
  CompletedScrollToVerdict: {},
  ClearedFlash: { n: Schema.Number },
});
export type ExerciseChapterMessage = typeof ExerciseChapterMessage.Type;
const M = ExerciseChapterMessage;

export const ExerciseChapterEvents = UiSchema.TaggedEnum({
  /** The challenge passed: the page marks the chapter Solved. */
  Solved: {},
  PickedPrediction: { id: Schema.String },
  RetriedPrediction: {},
});

/** Waits, then clears a step's mark in the spec (a newer mark is not cleared by an older timer). */
export const WaitForFlash = Command.make("WaitForFlash", { args: { n: Schema.Number } }, ({ n }) =>
  Effect.sleep(FLASH_MS).pipe(Effect.as(ExerciseChapterMessage.ClearedFlash({ n }))),
);

/** Reads `prefers-reduced-motion` and scrolls the verdict's heading to the top (instantly when reduced). */
const scrollToVerdict = HtmlCommand.scrollIntoView(VerdictHeading, () => M.CompletedScrollToVerdict(), { block: "start" });
const focusVerdict = HtmlCommand.focus(VerdictHeading, () => M.CompletedFocusVerdict(), { preventScroll: true });

const loadChecker = LoadChecker.make().pipe(
  Command.match({ onSuccess: () => M.SucceededLoadChecker(), onFailure: (failure: CheckFailure) => M.FailedLoadChecker({ failure }) }),
);

/** The query's result, when it is a finished one. */
const resultOf = (query: AsyncResult.AsyncResult<WasmCheckResult, CheckFailure>): WasmCheckResult | null => Option.getOrNull(AsyncResult.value(query));

export const ExerciseChapter = Html.component({
  name: "ExerciseChapter",
  props: ExerciseChapterProps,
  model: ExerciseChapterModel,
  message: ExerciseChapterMessage,
  events: ExerciseChapterEvents,
  queries: {
    check: {
      query: CheckSpec,
      args: ({ model }) => model.studio.checkArgs ?? undefined,
      onChange: (result) =>
        AsyncResult.isSuccess(result) && !result.waiting
          ? M.ReceivedCheck()
          : AsyncResult.isFailure(result) && !result.waiting
            ? M.FailedCheck({ failure: Option.getOrElse(AsyncResult.error(result), () => ({ reason: "stopped", message: "The checker was stopped" })) })
            : undefined,
    },
  },
}).make({
  init: ($) => ({ studio: initialStudio(chapterOf($.props.slug)) }),
  update: ($, message) => {
    const chapter = chapterOf($.props.slug);
    const studio = $.model.studio;
    const result = resultOf($.queries.check);
    const set = (next: Studio) => $.evolve({ studio: next });
    /** The reader's first press in the studio loads the checker. */
    const begin = (next: Studio) => (next.checker === "idle" ? set({ ...next, checker: "loading" }).run(loadChecker) : set(next));
    /** A check of the editor's text: asked by the reader (reveal) or after loading (not). */
    const ask = (next: Studio, reveal: boolean) => {
      // Nothing to check: say so, and send nothing (the checker has no useful words for an empty buffer).
      if (isEmptySpec(next.buffer)) return set(refusedEmpty(next));
      const args = argsOf(chapter, next);
      const asked: Studio = { ...next, checkArgs: args, reveal, playing: false };
      // The cache answers a check of the same text at once, and then no new result arrives: apply it here.
      if (asked.checker === "ready" && result !== null && sameArgs(studio.checkArgs, args)) {
        const done = received(chapter, asked, result);
        const step = set(done.studio);
        return done.passed ? step.emit(ExerciseChapterEvents.Solved()) : step;
      }
      return asked.checker === "idle" ? set({ ...asked, checker: "loading" }).run(loadChecker) : set(asked);
    };
    switch (message._tag) {
      case "PickedPrediction":
        return $.emit(ExerciseChapterEvents.PickedPrediction({ id: message.id }));
      case "ClickedRetryPrediction":
        return $.emit(ExerciseChapterEvents.RetriedPrediction());
      case "PressedStudio":
      case "ClickedFindEveryState":
        return begin(studio);
      case "SucceededLoadChecker":
        // Loaded: check what the editor holds (the starter on a first press).
        return set({ ...studio, checker: "ready", checkArgs: studio.checkArgs ?? argsOf(chapter, studio), reveal: studio.checkArgs === null ? false : studio.reveal });
      case "FailedLoadChecker":
        return set(failed(studio, message.failure));
      case "ReceivedCheck": {
        if (result === null) return $.model;
        const done = received(chapter, studio, result);
        const step = set(done.studio);
        return done.passed ? step.emit(ExerciseChapterEvents.Solved()) : step;
      }
      case "FailedCheck":
        return set(failed(studio, message.failure));
      case "FiredToyAction":
      case "PickedSpecStep": {
        const tag = message._tag === "FiredToyAction" ? message.tag : message.action;
        const next = fire(studio, result, tag);
        const step = begin(next);
        return next.flash !== null && next.flash !== studio.flash ? step.run(WaitForFlash.make({ n: next.flash.n })) : step;
      }
      case "HoveredToyAction":
        return set({ ...studio, hover: message.tag });
      case "HoveredGraphEdge":
      case "HoveredSpecStep":
        return set({ ...studio, hover: message.action });
      case "PickedToyState":
      case "PickedGraphState":
        return result === null ? begin(studio) : set(selectState(studio, result, message.state));
      case "ClickedToyCheck":
        return ask(studio, true).run(focusVerdict).run(scrollToVerdict);
      case "ClickedCheck":
      case "PressedCheckShortcut":
        return ask(studio, true);
      case "ClickedApplyFix":
        return ask({ ...studio, buffer: specTla(chapter.fixedSpec), shown: "fixed" }, true);
      case "ClickedBackToStart":
        return ask({ ...studio, buffer: specTla(chapter.starterSpec), shown: "starter", verdict: null }, false);
      case "UpdatedEditor":
        return set(edited(chapter, studio, message.text));
      case "ClickedPreviousStep":
        return set(moveCursor({ ...studio, playing: false }, result, -1) ?? { ...studio, playing: false });
      case "ClickedNextStep":
        return set(moveCursor({ ...studio, playing: false }, result, 1) ?? { ...studio, playing: false });
      case "ClickedPlay":
        return set(togglePlay(studio));
      case "TickedPlay":
        return set(tick(studio, result));
      case "ClearedFlash":
        return studio.flash?.n === message.n ? set({ ...studio, flash: null }) : $.model;
      case "CompletedFocusVerdict":
      case "CompletedScrollToVerdict":
        return $.model;
    }
  },
  subscriptions: ({ model }) => [
    model.studio.playing && Subscription.make("learn-play", null, () => Stream.tick(`${STEP_PACE_MS} millis`).pipe(Stream.drop(1), Stream.map(() => M.TickedPlay()))),
  ],
  view: (h, model) => {
    const props = h.props;
    const chapter = chapterOf(props.slug);
    const k = kitFor(h);
    const studio = model.studio;
    const query = h.queries.check;
    const result = resultOf(query);
    const checking = studio.checkArgs !== null && (AsyncResult.isInitial(query) || query.waiting);
    const spec = shownSpec(chapter, studio);
    const toy = TOYS[props.slug];
    return learnExerciseChapterContent(k, chapter, { chapters: LEARN_CHAPTERS, progress: props.progress }, {
      prediction: predictionAnswer(h, k, chapter, props.pick),
      toy: ToyHost(h)
        .attrs({ class: "learn-host learn-host--toy", id: TOY_HOST_ID, "data-check": checkLabel(chapter), "data-toy": props.slug })
        .on("pointerdown", M.PressedStudio())
        .onMount(
          AttachToy({ slug: props.slug, which: spec.which, result, activeStep: currentState(studio), activeAction: activeAction(studio), highlightedAction: studio.hover }).pipe(
            Mount.map((event: ToyEvent) =>
              ToyEvent.match(event, {
                FiredAction: ({ tag }) => M.FiredToyAction({ tag }),
                HoveredAction: ({ tag }) => M.HoveredToyAction({ tag }),
                PickedState: ({ state }) => M.PickedToyState({ state }),
                ClickedCheck: () => M.ClickedToyCheck(),
              }),
            ),
          ),
        ),
      spec: h.div
        .attrs({ class: "learn-host learn-host--spec" })
        .on("pointerdown", M.PressedStudio())
        .children(
          BilingualSpec(h, {
            key: "spec",
            props: {
              slug: props.slug,
              which: spec.which,
              idBase: specIdBase(props.slug),
              activeAction: activeAction(studio),
              hoverAction: studio.hover,
              changedVars: changedVars(studio, result),
              violatedName: violatedName(studio),
              flash: studio.flash,
              staleNotice: spec.stale ? "Showing the chapter's spec. The checker is using your edit below." : null,
            },
            onEmit: { PickedStep: ({ action }) => M.PickedSpecStep({ action }), HoveredStep: ({ action }) => M.HoveredSpecStep({ action }) },
          }),
        ),
      // The example's Check moves focus here, so the heading takes focus (tabindex -1). Drawn with `h` because
      // the kit's heading takes no tabIndex; same element and classes as k.heading.
      graphHeading: h.h2.attrs({ class: "ui-h3", id: GRAPH_HEADING_ID, tabindex: "-1" }).ref(VerdictHeading).children(C.graphHeading),
      graph: h.div
        .attrs({ class: "learn-host learn-host--graph", "data-requires-js": "" })
        .on("pointerdown", M.PressedStudio())
        .children(
          verdictLine(h, k, checkerVerdict(chapter, studio, result, checking), GRAPH_IDLE_SENTENCE),
          h.div
            .attrs({ class: "ui-actions learn-run", "data-part": "run-row", hidden: studio.checker === "idle" ? undefined : "" })
            .children(Button(h, { variant: "line", label: "Find every state", onPress: M.ClickedFindEveryState(), attrs: { "data-part": "run" } })),
          StateGraphHost(h)
            .attrs({ class: "learn-graph", "data-part": "graph", "data-id-base": graphIdBase(props.slug) })
            .onMount(
              AttachStateGraph({
                slug: props.slug,
                idBase: graphIdBase(props.slug),
                result,
                walk: studio.walk,
                cursor: studio.cursor,
                highlightedAction: studio.hover,
                violatedState: violatedState(studio),
              }).pipe(
                Mount.map((event: GraphEvent) =>
                  GraphEvent.match(event, { PickedState: ({ state }) => M.PickedGraphState({ state }), HoveredEdge: ({ action }) => M.HoveredGraphEdge({ action }) }),
                ),
              ),
            ),
          traceControls(h, studio, result),
          h.p.attrs({ class: "learn-now", "data-part": "now" }).children(nowText(studio, result, toy.describe)),
        ),
      challenge: h.div
        .attrs({ class: "learn-host learn-host--challenge", "data-requires-js": "" })
        .on("pointerdown", M.PressedStudio())
        .children(...challengePart(h, k, chapter, studio, result, checking, props.progress)),
    });
  },
});

/** A verdict line: a tag when there is something to say, then one ink sentence (a polite live region). */
const verdictLine = <Msg>(h: Html.H<Msg>, k: SiteKit<Msg>, verdict: Verdict | null, idle: string) =>
  h.p.attrs({ class: "learn-verdict", role: "status", "aria-live": "polite", "data-part": "verdict" }).children(
    h.span
      .attrs({
        class: cx("ui-tag", verdict?.tone === "violated" && "ui-tag--violated", verdict?.tone === "pass" && "ui-tag--pass"),
        hidden: verdict === null ? "" : undefined,
        "data-part": "tag",
      })
      .children(verdict?.tag ?? ""),
    h.span.attrs({ class: "learn-verdict-text", "data-part": "sentence" }).children(...(inlineWith(k, verdict?.sentence ?? idle) as ReadonlyArray<Child<Msg>>)),
  );

/** Previous step, Play, Next step and where the walk is (hidden until there is a walk). */
const traceControls = (h: Html.H<ExerciseChapterMessage>, studio: Studio, result: WasmCheckResult | null) => {
  const hasWalk = studio.walk.length > 0;
  return h.div
    .attrs({ class: "learn-trace-controls ui-actions", role: "group", "aria-label": "Step through the path", hidden: hasWalk ? undefined : "", "data-part": "controls" })
    .children(
      Button(h, { variant: "line", label: "Previous step", onPress: M.ClickedPreviousStep(), disabled: hasWalk && studio.cursor <= 0, attrs: { "data-part": "prev" } }),
      Button(h, {
        variant: "line",
        label: studio.playing ? "Pause" : studio.cursor >= studio.walk.length - 1 && studio.walk.length > 1 ? "Replay" : "Play",
        onPress: M.ClickedPlay(),
        disabled: hasWalk && studio.walk.length < 2,
        attrs: { "data-part": "play" },
      }),
      Button(h, { variant: "line", label: "Next step", onPress: M.ClickedNextStep(), disabled: hasWalk && !canStepForward(studio, result), attrs: { "data-part": "next" } }),
      h.span.attrs({ class: "learn-position", "data-part": "position" }).children(positionText(studio)),
    );
};

/** The prediction's options and the verdict after a pick (hidden without scripting). */
const predictionAnswer = (h: Html.H<ExerciseChapterMessage>, k: SiteKit<ExerciseChapterMessage>, chapter: LearnChapterPage, pick: string | null) => {
  const options = chapter.prediction.options;
  const chosen = options.find((option) => option.id === pick);
  return h.div.attrs({ class: "learn-answer", "data-requires-js": "" }).children(
    h.div.attrs({ class: "learn-options", role: "group", "aria-labelledby": "learn-predict-title" }).children(
      ...options.map((option) =>
        Button(h, {
          variant: "line",
          class: "learn-option",
          label: inlineWith(k, option.label) as ReadonlyArray<Child<ExerciseChapterMessage>>,
          onPress: M.PickedPrediction({ id: option.id }),
          pressed: option.id === pick,
          // A right answer ends the checkpoint; after a wrong one the other options still answer.
          disabled: chosen !== undefined && (chosen.correct || option.id === pick),
          attrs: { "data-answer": chosen === undefined ? "open" : option.id === pick ? (option.correct ? "right" : "wrong") : option.correct ? "answer" : "other" },
        }),
      ),
    ),
    // Always in the DOM so the verdict is announced when it appears.
    h.div
      .attrs({ class: "learn-predict-result", role: "status", "aria-live": "polite" })
      .children(
        chosen === undefined ? null : predictionVerdict(k, chosen),
        chosen !== undefined && !chosen.correct ? h.div.attrs({ class: "ui-actions" }).children(Button(h, { variant: "line", label: C.predictRetry, onPress: M.ClickedRetryPrediction() })) : null,
      ),
  );
};

/** The challenge's live part: the editor, Check, the verdict, the hint, Apply fix and Back to the starting spec. */
const challengePart = (
  h: Html.H<ExerciseChapterMessage>,
  k: SiteKit<ExerciseChapterMessage>,
  chapter: LearnChapterPage,
  studio: Studio,
  result: WasmCheckResult | null,
  checking: boolean,
  progress: ChapterProgress,
) => {
  const id = editorId(chapter.slug);
  const busy = studio.checker === "loading" || checking;
  return [
    h.div.attrs({ class: "learn-editor-frame" }).children(
      h.div.attrs({ class: "learn-editor-bar" }).children(h.label.attrs({ class: "learn-editor-title", for: id }).children(`${chapter.starterSpec.moduleName}.tla, your copy`)),
      h.textarea
        .attrs({ class: "learn-editor", id, spellcheck: "false", autocapitalize: "off", autocomplete: "off", wrap: "off", rows: String(editorRows(studio.buffer)), "data-part": "editor" })
        .value(studio.buffer)
        .on("input", ({ value }) => M.UpdatedEditor({ text: value }))
        .on("keydown", ({ key, ctrl, meta }) => (key === "Enter" && (ctrl || meta) ? M.PressedCheckShortcut() : undefined), { preventDefault: true }),
    ),
    h.div
      .attrs({ class: "ui-actions" })
      .children(Button(h, { variant: "solid", label: busy ? "Checking…" : "Check", onPress: M.ClickedCheck(), busy, attrs: { "data-part": "check" } })),
    verdictLine(h, k, challengeVerdict(studio, result, progress === "solved"), CHALLENGE_IDLE_SENTENCE),
    k.details({ summary: "Hint", class: "learn-hint" }, [k.el("p", {}, inlineWith(k, chapter.challenge.hint))]),
    h.p
      .attrs({ class: "learn-after-hint" })
      .children(
        Button(h, { variant: "bare", class: "learn-text-btn", label: C.applyFix, onPress: M.ClickedApplyFix(), disabled: isFixApplied(chapter, studio), attrs: { "data-part": "fix" } }),
        Button(h, { variant: "bare", class: "learn-text-btn", label: C.backToStart, onPress: M.ClickedBackToStart(), attrs: { "data-part": "reset" } }),
      ),
  ];
};
