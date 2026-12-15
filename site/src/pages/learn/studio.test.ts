/**
 * The studio's steps (studio.ts) against the real checker: what a press, a check, a pick and a play
 * do to the chapter's Model, for every exercise chapter.
 */
import { beforeAll, describe, expect, test } from "bun:test";

import type { LearnChapterDef, WasmCheckResult } from "../../contracts.ts";
import { LEARN_CHAPTERS } from "./chapters/index.ts";
import { specTla } from "./engine/spec.ts";
import { hasLesson } from "./lesson/lessons.ts";
import {
  argsOf,
  canStepForward,
  checkerVerdict,
  fire,
  initialStudio,
  moveCursor,
  received,
  selectState,
  tick,
  togglePlay,
  violatedName,
  type Studio,
} from "./studio.ts";
import { loadChecker } from "./testing/wasm.ts";
import { checkerWords } from "../../wasm/words.ts";

const EXERCISES = LEARN_CHAPTERS.filter((chapter) => !hasLesson(chapter.slug));
let check: Awaited<ReturnType<typeof loadChecker>>;
beforeAll(async () => {
  check = await loadChecker();
});

const resultFor = (chapter: LearnChapterDef, studio: Studio): WasmCheckResult => {
  const args = studio.checkArgs ?? argsOf(chapter, studio);
  return check({ tla: args.tla, cfg: args.cfg, deadlock: args.deadlock });
};

const asked = (chapter: LearnChapterDef, studio: Studio, reveal: boolean): Studio => ({ ...studio, checker: "ready", checkArgs: argsOf(chapter, studio), reveal });

describe("the studio's steps, every exercise chapter", () => {
  test("the first check starts at the start, names no rule, and judges nothing", () => {
    for (const chapter of EXERCISES) {
      const studio = asked(chapter, initialStudio(chapter), false);
      const { studio: next, passed } = received(chapter, studio, resultFor(chapter, studio));
      expect(next.cursor, chapter.slug).toBe(0);
      expect(violatedName(next), chapter.slug).toBeNull();
      expect(next.verdict, chapter.slug).toBeNull();
      expect(passed).toBe(false);
    }
  });

  test("Check jumps to the end of the counterexample, names the broken rule, and is refused", () => {
    for (const chapter of EXERCISES) {
      const studio = asked(chapter, initialStudio(chapter), true);
      const result = resultFor(chapter, studio);
      const { studio: next, passed } = received(chapter, studio, result);
      expect(next.cursor, chapter.slug).toBe(Math.max(0, next.walk.length - 1));
      expect(passed, chapter.slug).toBe(false);
      expect(next.verdict?.passed, chapter.slug).toBe(false);
      if (result.status !== "ok") expect(violatedName(next) ?? result.status, chapter.slug).not.toBeNull();
      expect(checkerVerdict(chapter, next, result, false)?.tag, chapter.slug).toBe(result.status === "ok" ? "Passed" : "Violated");
    }
  });

  test("the verdict counts the checker's shortest trace, not the steps the reader took since", () => {
    for (const chapter of EXERCISES) {
      const studio = asked(chapter, initialStudio(chapter), true);
      const result = resultFor(chapter, studio);
      if (result.status !== "invariant" && result.status !== "deadlock") continue;
      const { studio: checked } = received(chapter, studio, result);
      // The checker's own trace: parent links from the broken state back to an initial state.
      let depth = 0;
      for (let at = checked.violation?.state ?? -1; (result.graph?.parent[at] ?? -1) !== -1; at = result.graph?.parent[at] ?? -1) depth += 1;
      const sentence = checkerVerdict(chapter, checked, result, false)?.sentence ?? "";
      expect(sentence, chapter.slug).toContain(`${depth} step`);
      // Back to the start, then one step of the reader's own: the walk is now 1 step long.
      const start = moveCursor(checked, result, -checked.cursor) ?? checked;
      const first = result.actions?.[result.graph?.edge_acts[result.graph.offsets[result.graph.init_indices[0] ?? 0] ?? 0] ?? -1];
      if (first === undefined) continue;
      const stepped = fire(start, result, first);
      expect(stepped.walk.length, chapter.slug).toBe(2);
      expect(checkerVerdict(chapter, stepped, result, false)?.sentence, chapter.slug).toBe(sentence);
    }
  });

  test("chapter 7's prose gives the step count the checker reports", () => {
    const chapter = EXERCISES.find((entry) => entry.slug === "07-protocols");
    if (chapter === undefined) throw new Error("no chapter 7");
    const studio = asked(chapter, initialStudio(chapter), true);
    const result = resultFor(chapter, studio);
    const { studio: checked } = received(chapter, studio, result);
    expect(checkerVerdict(chapter, checked, result, false)?.sentence).toContain("after 5 steps");
    expect(chapter.narrativeSections.flatMap((section) => section.paragraphs).join(" ")).toContain("breaks after five steps");
  });

  test("a spec that does not parse reads the same in every chapter: the checker's words, once", () => {
    for (const chapter of EXERCISES) {
      const broken = specTla(chapter.starterSpec).replace(/\n====/, "\nBroken == ((\n====");
      const studio = asked(chapter, { ...initialStudio(chapter), buffer: broken }, true);
      const result = resultFor(chapter, studio);
      expect(result.status, chapter.slug).toBe("parse_error");
      const { studio: next } = received(chapter, studio, result);
      const words = checkerWords(result).sentence;
      expect(words).toMatch(/^Line \d+ of the spec has a bracket that does not match\. Fix it and check again\.$/);
      expect(next.verdict?.feedback, chapter.slug).toBe(words);
      expect(checkerVerdict(chapter, next, result, false)?.sentence, chapter.slug).toBe(words);
    }
  });

  test("the fix passes: Check on the fixed spec is judged solved", () => {
    for (const chapter of EXERCISES) {
      const studio = asked(chapter, { ...initialStudio(chapter), buffer: specTla(chapter.fixedSpec), shown: "fixed" }, true);
      const { studio: next, passed } = received(chapter, studio, resultFor(chapter, studio));
      expect(passed, `${chapter.slug}: ${next.verdict?.feedback}`).toBe(true);
    }
  });

  test("steps pressed before the result wait, then apply in order before anyone sees the state", () => {
    for (const chapter of EXERCISES) {
      const first = asked(chapter, initialStudio(chapter), false);
      const result = resultFor(chapter, first);
      const edge = result.graph === undefined ? undefined : result.actions?.[result.graph.edge_acts[result.graph.offsets[result.graph.init_indices[0] ?? 0] ?? 0] ?? -1];
      if (edge === undefined) continue;
      const queued = fire(first, null, edge);
      expect(queued.queued, chapter.slug).toEqual([edge]);
      const { studio: next } = received(chapter, queued, result);
      expect(next.queued).toEqual([]);
      expect(next.walk.length, chapter.slug).toBe(2);
      expect(next.walk[1]?.action, chapter.slug).toBe(edge);
    }
  });

  test("a step that cannot happen marks it, numbered, and moves nothing", () => {
    const chapter = EXERCISES.find((entry) => entry.slug === "05-deadlock");
    if (chapter === undefined) throw new Error("no chapter 5");
    const studio = asked(chapter, initialStudio(chapter), false);
    const result = resultFor(chapter, studio);
    const { studio: start } = received(chapter, studio, result);
    const once = fire(start, result, "TakeSecond(0)");
    expect(once.flash).toEqual({ action: "TakeSecond(0)", n: 1 });
    expect(once.walk).toEqual(start.walk);
    expect(fire(once, result, "TakeSecond(0)").flash?.n).toBe(2);
  });

  test("Next walks to the broken state and stops there; Play runs to the end and stops", () => {
    const chapter = EXERCISES.find((entry) => entry.slug === "05-deadlock");
    if (chapter === undefined) throw new Error("no chapter 5");
    const studio = asked(chapter, initialStudio(chapter), true);
    const result = resultFor(chapter, studio);
    const { studio: atEnd } = received(chapter, studio, result);
    expect(canStepForward(atEnd, result)).toBe(false);
    const back = moveCursor(atEnd, result, -1);
    expect(back?.cursor).toBe(atEnd.cursor - 1);
    let playing = togglePlay(atEnd);
    expect(playing.cursor).toBe(0);
    for (let guard = 0; playing.playing && guard < 20; guard += 1) playing = tick(playing, result);
    expect(playing.playing).toBe(false);
    expect(playing.cursor).toBe(atEnd.walk.length - 1);
    const picked = selectState(atEnd, result, result.graph?.init_indices[0] ?? 0);
    expect(picked.cursor).toBe(0);
  });
});
