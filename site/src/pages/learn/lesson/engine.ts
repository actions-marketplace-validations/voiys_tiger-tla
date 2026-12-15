/**
 * The lesson engine: `step(script, state, event) -> { state, effects }`. Pure and DOM-free.
 *
 * Written to the model in the report (LessonEngine.tla, checked with ttla, kept in /tmp): every edit of the
 * spec drops the check in flight and clears the result on screen, a result is accepted only for the id
 * the engine is waiting for, "Let Bob buy first" replays only a counterexample of the spec in force, and
 * every state has a way forward (a button, a check that will answer, or a timer).
 *
 * Effects are requests to the outside (Lesson.ts turns each into a Command or an event): run these checks, wake me in `ms` with this token,
 * report progress, navigate, put focus back on the primary button. What is announced is the view's
 * sentence (panel.ts), so it is written once per change from one place.
 */
import type { WasmCheckRequest, WasmCheckResult } from "../../../contracts.ts";
import type { LessonProgress } from "./lessons.ts";
import { COUNTEREXAMPLE_STATUSES, counterexampleOf, exampleIn, sharedPrefix, type Run } from "./runs.ts";
import { LESSON_COPY, graphResult, type Beat, type LessonScript, type Outcome } from "./script.ts";
import { hasLineBreak, insertLine, withoutInvariants } from "./specEdit.ts";

/** How long one change of a run stays on screen, and how long "Show the fix" holds a result before going on. */
export const TIMING = { step: 2600, first: 900, hold: 3200 } as const;

type Purpose = "counterexample" | "example" | "answer";

export interface Shown {
  /** The spec this run belongs to. */
  readonly key: string;
  readonly run: Run;
  readonly step: number;
  readonly play: "running" | "done";
  /** False for a still: the part of the last run that the new spec shares (no result, never red). */
  readonly lit: boolean;
  /** Which spec the drawing's words follow: the rule still breaks ("buggy") or holds ("fixed"). */
  readonly kind: "buggy" | "fixed";
}

export type Busy =
  | { readonly kind: "idle" }
  | {
      readonly kind: "checking";
      readonly id: number;
      readonly key: string;
      readonly purpose: Purpose;
      readonly requests: ReadonlyArray<WasmCheckRequest>;
      /** Results already in for this purpose (the verdict, while the whole graph is fetched). */
      readonly got: ReadonlyArray<WasmCheckResult>;
    }
  | { readonly kind: "failed"; readonly key: string; readonly purpose: Purpose; readonly requests: ReadonlyArray<WasmCheckRequest>; readonly got: ReadonlyArray<WasmCheckResult>; readonly message: string; readonly retry: boolean };

export interface LessonState {
  readonly beat: string;
  readonly mode: "reader" | "demo";
  /** Script lines in force (ids in script.lines). */
  readonly lines: ReadonlyArray<string>;
  /** The condition in the reader's slot that is part of the spec in force (null: the slot is not in the spec). */
  readonly answer: string | null;
  /** What the blank holds. */
  readonly draft: string;
  readonly busy: Busy;
  /** Check results for the spec in force (verdict first, then the whole graph when one was fetched). */
  readonly results: { readonly key: string; readonly list: ReadonlyArray<WasmCheckResult> } | null;
  readonly shown: Shown | null;
  readonly outcome: Outcome | null;
  /** On the final screen: which of the script's example runs shows (Swap buyers flips it). */
  readonly which: number;
  readonly picking: boolean;
  /** The beat's run has played: its words, lines and task show. */
  readonly rest: boolean;
  readonly paused: boolean;
  /** Token of the one timer that may fire next (0: none). Any other token is stale. */
  readonly timer: number;
  readonly nextId: number;
  readonly nextToken: number;
  readonly reported: { readonly viewed: boolean; readonly solved: boolean };
}

export type LessonEvent =
  | { readonly kind: "primary" }
  | { readonly kind: "fix" }
  | { readonly kind: "pick" }
  | { readonly kind: "choose"; readonly index: number }
  | { readonly kind: "swap" }
  /** After "Show the fix": back to the blank, to write the line yourself. */
  | { readonly kind: "write" }
  | { readonly kind: "draft"; readonly text: string }
  | { readonly kind: "checked"; readonly id: number; readonly result: WasmCheckResult }
  | { readonly kind: "failed"; readonly id: number; readonly message: string; readonly retry: boolean }
  | { readonly kind: "tick"; readonly token: number }
  | { readonly kind: "seek"; readonly step: number }
  /** The reader skips to the end of the run being played (LessonEngine.tla `Skip`). */
  | { readonly kind: "skip" };

export type LessonEffect =
  | { readonly kind: "check"; readonly id: number; readonly request: WasmCheckRequest }
  | { readonly kind: "wait"; readonly token: number; readonly ms: number }
  | { readonly kind: "report"; readonly progress: LessonProgress }
  | { readonly kind: "navigate"; readonly href: string }
  | { readonly kind: "focus-primary" };

export interface Stepped {
  readonly state: LessonState;
  readonly effects: ReadonlyArray<LessonEffect>;
}

// ---------------------------------------------------------------------------------------------
// The spec in force
// ---------------------------------------------------------------------------------------------

/** One string per spec: which script lines are in force, and the reader's condition. */
export const specKey = (lines: ReadonlyArray<string>, answer: string | null): string => JSON.stringify([[...lines].sort(), answer]);

export const keyOf = (state: Pick<LessonState, "lines" | "answer">): string => specKey(state.lines, state.answer);

/** The exact text the checker runs for these lines and this condition. */
export const specText = (script: LessonScript, lines: ReadonlyArray<string>, answer: string | null): string => {
  let tla = script.spec.tla;
  for (const [slotId, slot] of Object.entries(script.slots)) {
    const scripted = lines.map((id) => script.lines[id] ?? fail(`unknown script line "${id}"`)).filter((line) => line.slot === slotId);
    if (scripted.length > 1) throw new Error(`[lesson] two script lines in slot "${slotId}"`);
    const condition = slotId === script.blank ? answer : (scripted[0]?.text ?? null);
    if (slotId === script.blank && scripted.length > 0) throw new Error(`[lesson] a script line sits in the reader's slot "${slotId}"`);
    if (condition !== null) tla = insertLine(tla, slot, condition);
  }
  return tla;
};

/** The request for the spec in force (`whole`: the same search without the rule, for the whole graph). */
export const requestFor = (script: LessonScript, lines: ReadonlyArray<string>, answer: string | null, whole = false): WasmCheckRequest => ({
  tla: specText(script, lines, answer),
  cfg: whole ? withoutInvariants(script.spec.cfg) : script.spec.cfg,
  deadlock: script.spec.deadlock,
  graph: true,
});

/** The actions whose definitions differ between two specs (their slots hold different lines). */
const changedActions = (script: LessonScript, a: Pick<LessonState, "lines" | "answer">, b: Pick<LessonState, "lines" | "answer">): ReadonlySet<string> => {
  const content = (state: Pick<LessonState, "lines" | "answer">, slotId: string): string | null =>
    slotId === script.blank ? state.answer : (state.lines.map((id) => script.lines[id]).find((line) => line?.slot === slotId)?.text ?? null);
  const out = new Set<string>();
  for (const [slotId, slot] of Object.entries(script.slots)) if (content(a, slotId) !== content(b, slotId)) out.add(slot.action);
  return out;
};

/**
 * The drawing once the spec changes: the last state both specs agree on (the shown run up to the first
 * step of an action the change touched), unlit. Null when there is nothing on the drawing.
 */
const stillAfterEdit = (script: LessonScript, state: LessonState, next: Pick<LessonState, "lines" | "answer">): Shown | null => {
  const shown = state.shown;
  if (shown === null) return null;
  const touched = changedActions(script, state, next);
  const upTo = Math.min(shown.step, shown.run.steps.length - 1);
  let keep = 0;
  while (keep < upTo && !touched.has(shown.run.steps[keep + 1]?.action ?? "")) keep += 1;
  const steps = shown.run.steps.slice(0, keep + 1);
  return { key: specKey(next.lines, next.answer), run: { kind: "example", steps, violatedAt: null, violated: null, status: null }, step: steps.length - 1, play: "done", lit: false, kind: shown.kind };
};

// ---------------------------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------------------------

/** The beat after the reader's line (or the worked fix) passes. It is not a script beat: it shows the pass. */
export const FINAL = "final";

export const beatOf = (script: LessonScript, id: string): Beat => script.beats.find((beat) => beat.id === id) ?? fail(`no beat "${id}"`);

/** The script beat on screen, or null on the final screen. */
export const beatAt = (script: LessonScript, id: string): Beat | null => (id === FINAL ? null : beatOf(script, id));

/** The start: the first beat, at rest, nothing checked. `start` is the start state from a real result (the build-time one). */
export const initialState = (script: LessonScript, start: Run | null): LessonState => {
  const first = script.beats[0] ?? fail("the script has no beats");
  return {
    beat: first.id,
    mode: "reader",
    lines: first.lines,
    answer: null,
    draft: "",
    busy: { kind: "idle" },
    results: null,
    shown: start === null ? null : { key: specKey(first.lines, null), run: start, step: 0, play: "done", lit: false, kind: "buggy" },
    outcome: null,
    which: 0,
    picking: false,
    rest: true,
    paused: false,
    timer: 0,
    nextId: 1,
    nextToken: 1,
    reported: { viewed: false, solved: false },
  };
};

// ---------------------------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------------------------

const out = (state: LessonState, ...effects: ReadonlyArray<LessonEffect | null | false>): Stepped => ({
  state,
  effects: effects.filter((effect): effect is LessonEffect => effect !== null && effect !== false),
});

/** Ask for the checks of `purpose` on the spec in force. Replaces (drops) any check in flight. */
const send = (script: LessonScript, state: LessonState, purpose: Purpose): Stepped => {
  const request = requestFor(script, state.lines, state.answer);
  const id = state.nextId;
  return out(
    { ...state, busy: { kind: "checking", id, key: keyOf(state), purpose, requests: [request], got: [] }, nextId: id + 1, timer: 0, paused: false },
    { kind: "check", id, request },
  );
};

/** Start the clock for the next change or hold, unless paused. */
const schedule = (state: LessonState, ms: number): Stepped => {
  if (state.paused) return out({ ...state, timer: 0 });
  const token = state.nextToken;
  return out({ ...state, timer: token, nextToken: token + 1 }, { kind: "wait", token, ms });
};

const merge = (first: Stepped, then: (state: LessonState) => Stepped): Stepped => {
  const second = then(first.state);
  return { state: second.state, effects: [...first.effects, ...second.effects] };
};

/** Play `run` from step `from` (a result of the spec in force: it may be red at its violation). */
const play = (state: LessonState, run: Run, from: number, kind: Shown["kind"]): Stepped => {
  const last = run.steps.length - 1;
  const start = Math.max(0, Math.min(from, last));
  const shown: Shown = { key: keyOf(state), run, step: start, play: start >= last ? "done" : "running", lit: true, kind };
  const next = { ...state, shown, rest: false, picking: false };
  if (shown.play === "done") return arrive(next);
  return schedule(next, start === 0 ? TIMING.first : TIMING.step);
};

/** The run has played: the beat's words show. In "Show the fix" the story goes on after a hold. */
const arrive = (state: LessonState): Stepped => {
  const next = { ...state, rest: true, timer: 0 };
  if (state.mode === "demo" && state.beat !== FINAL) return schedule(next, TIMING.hold);
  return out(next);
};

const enterBeat = (script: LessonScript, state: LessonState, id: string): Stepped => {
  const beat = beatOf(script, id);
  const next: Pick<LessonState, "lines" | "answer"> = { lines: beat.lines, answer: state.answer };
  const moved = specKey(next.lines, next.answer) !== keyOf(state);
  const base: LessonState = {
    ...state,
    beat: id,
    lines: next.lines,
    rest: false,
    picking: false,
    timer: 0,
    ...(moved ? { results: null, outcome: null, shown: stillAfterEdit(script, state, next) } : {}),
  };
  switch (beat.run.kind) {
    case "none":
      return out({ ...base, rest: true });
    case "counterexample":
      return send(script, base, "counterexample");
    case "example":
      return send(script, base, "example");
    case "replay": {
      const results = base.results;
      if (results === null || results.key !== keyOf(base)) throw new Error(`[lesson] beat "${id}" replays a counterexample, but the result in hand is not for the spec in force`);
      const verdict = results.list[0] ?? fail("no verdict in hand");
      return play(base, counterexampleOf(verdict), 0, "buggy");
    }
    case "answer":
      throw new Error(`[lesson] beat "${id}" is entered by checking the reader's line`);
  }
};

/** Check the reader's line (or the demo's): insert it, run the check, judge on arrival. */
const checkLine = (script: LessonScript, state: LessonState, line: string): Stepped => {
  if (line.trim() === "" || hasLineBreak(line)) throw new Error(`[lesson] cannot check ${JSON.stringify(line)}`);
  const answerBeat = script.beats.find((beat) => beat.run.kind === "answer") ?? fail("the script has no answer beat");
  const target: Pick<LessonState, "lines" | "answer"> = { lines: answerBeat.lines, answer: line };
  const moved = specKey(target.lines, target.answer) !== keyOf(state);
  const base: LessonState = {
    ...state,
    beat: answerBeat.id,
    lines: target.lines,
    answer: line,
    outcome: null,
    results: null,
    picking: false,
    rest: true,
    ...(moved ? { shown: stillAfterEdit(script, state, target) } : {}),
  };
  return send(script, base, "answer");
};

const report = (state: LessonState, progress: LessonProgress): Stepped =>
  state.reported[progress] ? out(state) : out({ ...state, reported: { ...state.reported, [progress]: true } }, { kind: "report", progress });

/** A check came back with something the script was not written for: say so, with the real status. */
const unexpected = (state: LessonState, busy: Extract<Busy, { kind: "checking" }>, expected: string, result: WasmCheckResult): Stepped =>
  out({ ...state, busy: { kind: "failed", key: busy.key, purpose: busy.purpose, requests: busy.requests, got: busy.got, message: `${LESSON_COPY.unexpected(expected, result.status.replace(/_/g, " "))}${result.message === undefined ? "" : ` ${result.message}`}`, retry: true } });

const onChecked = (script: LessonScript, state: LessonState, id: number, result: WasmCheckResult): Stepped => {
  const busy = state.busy;
  // A result for any other id is for a spec that is no longer the current one (or a dropped check): ignore it.
  if (busy.kind !== "checking" || busy.id !== id) return out(state);
  if (busy.key !== keyOf(state)) throw new Error("[lesson] a check in flight outlived an edit of the spec (engine bug)");
  const idle: LessonState = { ...state, busy: { kind: "idle" } };
  const beat = beatAt(script, state.beat);
  switch (busy.purpose) {
    case "counterexample": {
      if (!COUNTEREXAMPLE_STATUSES.has(result.status)) return unexpected(state, busy, "a broken rule", result);
      return play({ ...idle, results: { key: busy.key, list: [result] } }, counterexampleOf(result), 0, "buggy");
    }
    case "example": {
      if (beat === null || beat.run.kind !== "example") throw new Error(`[lesson] example check on beat "${state.beat}"`);
      const verdictOk = result.status === "ok";
      if (busy.got.length === 0 && !verdictOk) {
        if (!COUNTEREXAMPLE_STATUSES.has(result.status)) return unexpected(state, busy, "a finished check", result);
        // The search stopped at the broken rule, so its graph may be cut short: fetch the whole graph of the
        // same spec without the rule, only to choose the example run. The verdict stays the first result.
        const whole = requestFor(script, state.lines, state.answer, true);
        const nextId = state.nextId;
        return out({ ...state, busy: { ...busy, id: nextId, requests: [...busy.requests, whole], got: [result] }, nextId: nextId + 1 }, { kind: "check", id: nextId, request: whole });
      }
      if (busy.got.length > 0 && result.status !== "ok") return unexpected(state, busy, "the whole graph of the spec", result);
      const list = [...busy.got, result];
      const run = exampleIn(graphResult(list), beat.run.prefer, beat.run.goal);
      if (run === null) return unexpected(state, busy, "a run that reaches the beat's goal", result);
      return play({ ...idle, results: { key: busy.key, list } }, run, 0, verdictOk && busy.got.length === 0 ? "fixed" : "buggy");
    }
    case "answer": {
      const outcome = script.judge(result, busy.requests[0]?.cfg ?? script.spec.cfg);
      const judged: LessonState = { ...idle, results: { key: busy.key, list: [result] }, outcome };
      if (outcome.kind === "breaks") {
        const from = state.shown === null ? 0 : Math.max(0, sharedPrefix(state.shown.run.steps.slice(0, state.shown.step + 1), outcome.run.steps) - 1);
        return play(judged, outcome.run, from, "buggy");
      }
      if (outcome.kind === "solved") {
        const run = exampleIn(result, script.final.prefer[0] ?? [], script.final.goal[0] ?? fail("no final goal"));
        if (run === null) return unexpected(state, busy, "a run where one buyer gets the ticket", result);
        const final = play({ ...judged, beat: FINAL, which: 0 }, run, 0, "fixed");
        return merge(final, (next) => report(next, state.mode === "demo" ? "viewed" : "solved"));
      }
      if (state.mode === "demo") return unexpected(state, busy, "the worked fix to pass", result);
      return out({ ...judged, rest: true });
    }
  }
};

const onTick = (script: LessonScript, state: LessonState, token: number): Stepped => {
  if (token === 0 || token !== state.timer) return out(state); // stale: an edit, a pause or a newer run replaced it
  const shown = state.shown;
  if (shown !== null && shown.play === "running") {
    const last = shown.run.steps.length - 1;
    // The last change keeps its own frame for a full step; the next tick shows the result.
    if (shown.step >= last) return arrive({ ...state, shown: { ...shown, play: "done" }, timer: 0 });
    return schedule({ ...state, shown: { ...shown, step: shown.step + 1 }, timer: 0 }, TIMING.step);
  }
  if (state.mode === "demo" && state.rest && state.beat !== FINAL) return demoNext(script, { ...state, timer: 0 });
  return out({ ...state, timer: 0 });
};

/** "Show the fix" goes on: Bob's guard -> the Bob-first break -> the guard on both -> the pass. */
const demoNext = (script: LessonScript, state: LessonState): Stepped => {
  const index = script.beats.findIndex((beat) => beat.id === state.beat);
  const beat = script.beats[index] ?? fail(`"Show the fix" has no beat "${state.beat}" to go on from`);
  const following = script.beats[index + 1];
  if (following === undefined) return out(state);
  if (following.run.kind === "answer" || beat.run.kind === "replay") return checkLine(script, { ...state, draft: script.demo.line }, script.demo.line);
  return enterBeat(script, state, following.id);
};

const startDemo = (script: LessonScript, state: LessonState): Stepped => {
  const from = beatOf(script, script.demo.from);
  const target: Pick<LessonState, "lines" | "answer"> = { lines: from.lines, answer: null };
  const base: LessonState = {
    ...state,
    mode: "demo",
    paused: false,
    picking: false,
    outcome: null,
    answer: null,
    draft: "",
    lines: target.lines,
    results: null,
    shown: stillAfterEdit(script, state, target),
  };
  return merge(enterBeat(script, base, from.id), (next) => out(next, { kind: "focus-primary" }));
};

/** What the primary button does now (mirrored by the view's label). */
const onPrimary = (script: LessonScript, state: LessonState): Stepped => {
  const busy = state.busy;
  if (busy.kind === "checking") return out(state); // "Checking": cannot be pressed twice
  if (busy.kind === "failed") {
    if (!busy.retry) return out(state);
    const request = busy.requests[busy.got.length] ?? fail("nothing to retry");
    const id = state.nextId;
    return out(
      { ...state, busy: { kind: "checking", id, key: busy.key, purpose: busy.purpose, requests: busy.requests, got: busy.got }, nextId: id + 1 },
      { kind: "check", id, request },
    );
  }
  if (isMoving(state)) {
    if (!state.paused) return out({ ...state, paused: true, timer: 0 });
    const resumed = { ...state, paused: false };
    if (state.shown?.play === "running") return schedule(resumed, TIMING.step);
    return schedule(resumed, TIMING.hold);
  }
  if (state.beat === FINAL) return out(state, { kind: "navigate", href: script.nextHref });
  const beat = beatOf(script, state.beat);
  if (beat.primary.to !== undefined) return enterBeat(script, state, beat.primary.to);
  const line = lineOf(script, state.draft);
  if (blankProblem(script, state) !== null || line === null) return out(state);
  return checkLine(script, state, line);
};

/** A run is playing, or "Show the fix" is holding a result before it goes on: the primary pauses it. */
export const isMoving = (state: LessonState): boolean =>
  state.busy.kind === "idle" && ((state.shown?.play === "running" && state.shown.lit) || (state.mode === "demo" && state.rest && state.beat !== FINAL));

/** "Show the fix" is on offer: in the reader's own story, after the first run has played. */
export const offersFix = (script: LessonScript, state: LessonState): boolean => {
  const beat = beatAt(script, state.beat);
  // Not while the checker has failed: the worked example needs it too (Retry is the way on).
  return beat !== null && state.mode === "reader" && beat.offersFix === true && state.busy.kind !== "failed" && (state.rest || state.busy.kind !== "idle");
};

/**
 * The condition that goes into the spec for what the blank holds: the reader's text as typed, minus a
 * leading copy of the junction the blank already shows (`/\ tickets > 0` becomes `tickets > 0`).
 * Null when nothing is left, or when it holds a line break (a slot takes one line).
 */
export const lineOf = (script: LessonScript, draft: string): string | null => {
  const junction = (script.slots[script.blank]?.prefix ?? "").trim();
  const line = junction !== "" && draft.trimStart().startsWith(junction) ? draft.trimStart().slice(junction.length).trimStart() : draft;
  return line.trim() === "" || hasLineBreak(line) ? null : line;
};

/** Why the reader's line cannot be checked yet (null: it can). */
export const blankProblem = (script: LessonScript, state: LessonState): string | null => {
  if (hasLineBreak(state.draft)) return script.oneLine;
  if (lineOf(script, state.draft) === null) return script.emptyBlank;
  return null;
};

/** The beat has the reader's blank and the reader may write in it. */
export const isWriting = (script: LessonScript, state: LessonState): boolean => {
  const beat = beatAt(script, state.beat);
  return beat !== null && state.mode === "reader" && beat.after.lines?.blank !== undefined && (beat.run.kind === "answer" || state.rest);
};

const onDraft = (script: LessonScript, state: LessonState, text: string): Stepped => {
  if (!isWriting(script, state)) return out(state);
  if (text === state.draft) return out(state);
  const answer = lineOf(script, text);
  const target: Pick<LessonState, "lines" | "answer"> = { lines: state.lines, answer };
  // A new spec: drop the check in flight, clear the result, stop any run, back to the state both specs share.
  return out({
    ...state,
    draft: text,
    answer,
    busy: { kind: "idle" },
    results: null,
    outcome: null,
    shown: stillAfterEdit(script, state, target),
    rest: true,
    paused: false,
    timer: 0,
  });
};

const onSwap = (script: LessonScript, state: LessonState): Stepped => {
  if (state.beat !== FINAL || state.busy.kind !== "idle" || state.results === null) return out(state);
  const which = (state.which + 1) % script.final.goal.length;
  const run = exampleIn(graphResult(state.results.list), script.final.prefer[which] ?? [], script.final.goal[which] ?? fail("no goal"));
  if (run === null) throw new Error("[lesson] the passing graph has no run where the other buyer wins (the judge would not have passed it)");
  return play({ ...state, which, paused: false }, run, 0, "fixed");
};

const onSeek = (state: LessonState, step: number): Stepped => {
  const shown = state.shown;
  if (shown === null) return out(state);
  const last = shown.run.steps.length - 1;
  const at = Math.max(0, Math.min(last, Math.round(step)));
  if (at === shown.step) return out(state);
  // The reader took the drawing: a running play stops where they put it.
  if (shown.play === "running") {
    const moved = { ...state, shown: { ...shown, step: at, play: at >= last ? ("done" as const) : ("running" as const) }, paused: at < last, timer: 0 };
    return at >= last ? arrive(moved) : out(moved);
  }
  // At rest: the drawing (and the words, panel.ts) go back to that change. "Show the fix" waits while the reader reads.
  const holding = state.mode === "demo" && state.rest && state.beat !== FINAL;
  return out({ ...state, shown: { ...shown, step: at }, ...(holding ? { paused: true, timer: 0 } : {}) });
};

/**
 * Skip: the run being played jumps to its last change and is done (its words show at once), unpaused; in
 * "Show the fix" the story goes on from there, as after any run (LessonEngine.tla `Skip`). Only while a run of
 * the spec in force plays.
 */
export const offersSkip = (state: LessonState): boolean => state.busy.kind === "idle" && state.shown?.play === "running" && state.shown.lit;

const onSkip = (state: LessonState): Stepped => {
  const shown = state.shown;
  if (shown === null || !offersSkip(state)) return out(state);
  return arrive({ ...state, shown: { ...shown, step: shown.run.steps.length - 1, play: "done" }, paused: false, timer: 0 });
};

/** After "Show the fix": the blank again, empty, on the state both specs share. Progress stays "viewed" until the reader's own line passes. */
export const offersWrite = (state: LessonState): boolean => state.beat === FINAL && state.mode === "demo" && state.busy.kind === "idle" && state.rest;

const onWrite = (script: LessonScript, state: LessonState): Stepped => {
  if (!offersWrite(state)) return out(state);
  const blankBeat = script.beats.find((beat) => beat.run.kind === "answer") ?? fail("the script has no answer beat");
  const target: Pick<LessonState, "lines" | "answer"> = { lines: blankBeat.lines, answer: null };
  return out(
    {
      ...state,
      mode: "reader",
      beat: blankBeat.id,
      lines: target.lines,
      answer: null,
      draft: "",
      busy: { kind: "idle" },
      results: null,
      outcome: null,
      shown: stillAfterEdit(script, state, target),
      which: 0,
      picking: false,
      rest: true,
      paused: false,
      timer: 0,
    },
    { kind: "focus-primary" },
  );
};

export const step = (script: LessonScript, state: LessonState, event: LessonEvent): Stepped => {
  switch (event.kind) {
    case "primary":
      return onPrimary(script, state);
    case "fix": {
      if (!offersFix(script, state)) return out(state);
      return startDemo(script, state);
    }
    case "pick":
      return isWriting(script, state) ? out({ ...state, picking: !state.picking }) : out(state);
    case "choose": {
      const candidate = script.candidates[event.index];
      if (candidate === undefined || !isWriting(script, state)) return out(state);
      const drafted = onDraft(script, state, candidate.text);
      return merge(drafted, (next) => merge(checkLine(script, { ...next, draft: candidate.text }, candidate.text), (after) => out(after, { kind: "focus-primary" })));
    }
    case "swap":
      return onSwap(script, state);
    case "write":
      return onWrite(script, state);
    case "draft":
      return onDraft(script, state, event.text);
    case "checked":
      return onChecked(script, state, event.id, event.result);
    case "failed": {
      const busy = state.busy;
      if (busy.kind !== "checking" || busy.id !== event.id) return out(state);
      return out({ ...state, busy: { kind: "failed", key: busy.key, purpose: busy.purpose, requests: busy.requests, got: busy.got, message: event.message, retry: event.retry } });
    }
    case "tick":
      return onTick(script, state, event.token);
    case "seek":
      return onSeek(state, event.step);
    case "skip":
      return onSkip(state);
  }
};

function fail(what: string): never {
  throw new Error(`[lesson] ${what}`);
}
