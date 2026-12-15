/**
 * An exercise chapter on Effect UI: the studio's flows as Stories (Commands and the check query
 * resolved by hand with the real checker's results), and its first render against the chapter's golden
 * page (test/golden, the baseline Worker's), with the hosts filled as the Worker fills them.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { Effect, Layer, type Scope } from "effect";
import { Component } from "effect/ui";
import { HtmlCommand, HtmlServer } from "effect/ui/html";
import { Story } from "effect/ui/testing";

import { canonicalMarkup, goldenHtml, goldenSource, portedMarkup, regionsOf } from "../../../test/support/golden.ts";
import type { LearnChapterDef, WasmCheckResult } from "../../contracts.ts";
import { ExerciseChapter, ExerciseChapterEvents, ExerciseChapterMessage as M, WaitForFlash } from "./chapter.ts";
import { LEARN_CHAPTERS } from "./chapters/index.ts";
import { CheckLayer, LoadChecker } from "./check.ts";
import { specTla } from "./engine/spec.ts";
import { TOY_FIRST_FRAMES } from "./firstFrames.gen.ts";
import { hasLesson } from "./lesson/lessons.ts";
import { argsOf } from "./studio.ts";
import { graphPartSkeletonHtml } from "./studioTrees.ts";
import { loadChecker } from "./testing/wasm.ts";

const run = <A>(effect: Effect.Effect<A, never, Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));
const EXERCISES = LEARN_CHAPTERS.filter((chapter) => !hasLesson(chapter.slug));
const ch5 = LEARN_CHAPTERS.find((chapter) => chapter.slug === "05-deadlock") as LearnChapterDef;

let check: Awaited<ReturnType<typeof loadChecker>>;
beforeAll(async () => {
  check = await loadChecker();
});
const starterResult = (chapter: LearnChapterDef): WasmCheckResult => {
  const args = argsOf(chapter, { buffer: specTla(chapter.starterSpec), shown: "starter" });
  return check(args);
};
const fixedResult = (chapter: LearnChapterDef): WasmCheckResult => {
  const args = argsOf(chapter, { buffer: specTla(chapter.fixedSpec), shown: "fixed" });
  return check(args);
};

const props = (chapter: LearnChapterDef) => ({ slug: chapter.slug, progress: "none" as const, pick: null });

describe("ExerciseChapter: the studio's flows", () => {
  test("the first press loads the checker, checks the starter, and shows the start", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(ExerciseChapter, props(ch5));
        story.send(M.PressedStudio());
        expect(story.model.studio.checker).toBe("loading");
        story.resolve(LoadChecker, undefined);
        expect(story.model.studio.checkArgs?.tla).toBe(specTla(ch5.starterSpec));
        story.loaded("check", starterResult(ch5));
        expect(story.model.studio.cursor).toBe(0);
        expect(story.model.studio.walk.length).toBeGreaterThan(1);
        expect(story.model.studio.verdict).toBeNull();
      }),
    ));

  test("the example's Check: loads, checks, lands at the end with the rule named, and takes focus to the verdict", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(ExerciseChapter, props(ch5));
        story.send(M.ClickedToyCheck());
        expect(story.model.studio.reveal).toBe(true);
        story.resolve(LoadChecker, undefined).resolve(HtmlCommand.Focus, { found: true }).resolve(HtmlCommand.ScrollIntoView, { found: true });
        const result = starterResult(ch5);
        story.loaded("check", result);
        expect(story.model.studio.cursor).toBe(story.model.studio.walk.length - 1);
        expect(story.model.studio.verdict?.passed).toBe(false);
      }),
    ));

  test("Apply fix checks the fix and reports Solved; a repeated Check on the same text answers from the cache at once", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(ExerciseChapter, props(ch5));
        story.send(M.PressedStudio()).resolve(LoadChecker, undefined).loaded("check", starterResult(ch5));
        story.send(M.ClickedApplyFix());
        expect(story.model.studio.buffer).toBe(specTla(ch5.fixedSpec));
        story.loaded("check", fixedResult(ch5)).emitted(ExerciseChapterEvents.Solved());
        // Same text again: no new result arrives, the cached one is judged in the same step.
        story.send(M.ClickedCheck()).emitted(ExerciseChapterEvents.Solved());
        expect(story.model.studio.verdict?.passed).toBe(true);
      }),
    ));

  test("steps pressed before the result wait and apply in order; a step that cannot happen is marked, then cleared", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(ExerciseChapter, props(ch5));
        story.send(M.FiredToyAction({ tag: "TakeFirst(0)" }));
        expect(story.model.studio.queued).toEqual(["TakeFirst(0)"]);
        story.resolve(LoadChecker, undefined).loaded("check", starterResult(ch5));
        expect(story.model.studio.walk[1]?.action).toBe("TakeFirst(0)");
        story.send(M.FiredToyAction({ tag: "ReleaseBoth(1)" })).expectExact(WaitForFlash.make({ n: 1 }));
        expect(story.model.studio.flash).toEqual({ action: "ReleaseBoth(1)", n: 1 });
        story.resolve(WaitForFlash, M.ClearedFlash({ n: 1 }));
        expect(story.model.studio.flash).toBeNull();
      }),
    ));

  test("Play steps from the start on a timer while it plays, and stops at the end", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(ExerciseChapter, props(ch5));
        story.send(M.ClickedToyCheck()).resolve(LoadChecker, undefined).resolve(HtmlCommand.Focus, { found: true }).resolve(HtmlCommand.ScrollIntoView, { found: true });
        story.loaded("check", starterResult(ch5));
        story.send(M.ClickedPlay());
        expect(story.model.studio.playing).toBe(true);
        expect(story.subscriptions).toContain("learn-play:null");
        for (let guard = 0; story.model.studio.playing && guard < 10; guard += 1) story.send(M.TickedPlay());
        expect(story.model.studio.playing).toBe(false);
        expect(story.model.studio.cursor).toBe(story.model.studio.walk.length - 1);
      }),
    ));

  test("the prediction is the page's: a pick and a retry are reported", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(ExerciseChapter, props(ch5));
        story.send(M.PickedPrediction({ id: "b" })).emitted(ExerciseChapterEvents.PickedPrediction({ id: "b" }));
        story.send(M.ClickedRetryPrediction()).emitted(ExerciseChapterEvents.RetriedPrediction());
      }),
    ));
});

describe("ExerciseChapter: the first render", () => {
  // Once the goldens are snapshots of this app (source "app", after learn's parity report), test/pages.test.ts checks the served chapters.
  test.skipIf(EXERCISES.every((chapter) => goldenSource(`learn-${chapter.slug}`) === "app"))("is the chapter's golden page (the baseline Worker's), for every exercise chapter, hosts filled as the Worker fills them", async () => {
    const Chapter = ExerciseChapter.pipe(Component.provide(CheckLayer));
    for (const chapter of EXERCISES) {
      const rendered = await Effect.runPromise(HtmlServer.renderToHtml(Chapter, props(chapter)));
      expect(rendered.failures, chapter.slug).toEqual([]);
      const filled = rendered.html
        .replace(/<tiger-toy([^>]*)><\/tiger-toy>/, (_whole, attrs: string) => `<div${attrs.replace(/ data-toy="[^"]*"/, "")}>${TOY_FIRST_FRAMES[chapter.slug] ?? ""}</div>`)
        .replace(/<tiger-state-graph([^>]*)><\/tiger-state-graph>/, (_whole, attrs: string) => `<div${attrs.replace(/ data-id-base="[^"]*"/, "")}>${graphPartSkeletonHtml(`learn-graph-${chapter.slug}`)}</div>`);
      const served = regionsOf(goldenHtml(`learn-${chapter.slug}`)).page;
      // The one difference by design: a prediction option with code in it keeps its words in one span
      // (the kit's Button), where the served button split them into flex items around the code.
      // And the verdict's heading takes focus (tabindex -1): the example's Check moves focus there.
      const unwrapped = filled
        .replace(/<span class="ui-btn-label">([\s\S]*?)<\/span><\/button>/g, "$1</button>")
        .replace(/(<h2 class="ui-h3" id="learn-graph-title") tabindex="-1"/, "$1");
      expect(portedMarkup(canonicalMarkup(unwrapped)), chapter.slug).toBe(portedMarkup(canonicalMarkup(served)));
      expect(filled.includes("`"), `${chapter.slug}: a code mark reached the page`).toBe(false);
    }
  });
});
