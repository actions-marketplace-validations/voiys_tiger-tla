/**
 * The chapter's studio as data: the part of the chapter's Model the toy, the spec, the state graph and
 * the challenge share, and the pure steps that move it. The chapter component (chapter.ts) runs them in
 * `update`; the check result comes from the `CheckSpec` query, never from here.
 *
 *   buffer --Check--> checkArgs --query--> result --received--> walk + cursor (+ verdict)
 *   toy / spec row / graph node --fire / select--> walk grows or jumps
 *   hover anywhere --> hover --> spec rows, graph edges, toy buttons
 *
 * The checker is not loaded on first paint: the first press anywhere in the studio loads it and checks
 * the starter spec. A step pressed before the result is in waits in `queued` and is applied when it
 * arrives, before anyone sees the new state.
 */
import { Schema } from "effect";

import type { BilingualSpec, LearnChapterDef, WasmCheckResult } from "../../contracts.ts";
import { outgoingEdges, parseStateText, specTla } from "./engine/spec.ts";
import { changedVariables, findEdge, initialWalk, pathToState } from "./engine/trace.ts";
import { EMPTY_SPEC_WORDS, checkerFailureWords, checkerWords } from "../../wasm/words.ts";
import { SpecFlash } from "./schemas.ts";

export type StudioChapter = Pick<LearnChapterDef, "slug" | "starterSpec" | "fixedSpec" | "challenge">;

export const VIOLATION_STATUSES: ReadonlySet<string> = new Set(["invariant", "deadlock", "property", "action_property", "assertion"]);

export const WalkStep = Schema.Struct({ state: Schema.Number, action: Schema.NullOr(Schema.String) });
export type WalkStep = typeof WalkStep.Type;

/** What a check reads: the spec text, its config and the checker's switches (the query's args). */
export const CheckArgs = Schema.Struct({ tla: Schema.String, cfg: Schema.String, deadlock: Schema.Boolean, symbolic: Schema.Boolean, symmetry: Schema.Boolean });
export type CheckArgs = typeof CheckArgs.Type;

/** The challenge's judgment; `tag` when it is not about a check at all (an empty editor). */
export const ChallengeVerdict = Schema.Struct({ passed: Schema.Boolean, feedback: Schema.String, tag: Schema.optionalKey(Schema.String) });
export type ChallengeVerdict = typeof ChallengeVerdict.Type;

export const CheckerPhase = Schema.Literals(["idle", "loading", "ready", "failed"]);

export const Studio = Schema.Struct({
  /** The challenge editor's text. */
  buffer: Schema.String,
  /** The last spec the buffer matched (shown while the reader's edit matches neither). */
  shown: Schema.Literals(["starter", "fixed"]),
  checker: CheckerPhase,
  /** Why the checker gave no result (`WasmClientError`'s reason and its reader clause). */
  checkerError: Schema.NullOr(Schema.Struct({ reason: Schema.String, message: Schema.String })),
  /** What the reader last asked to check (the query's args); null before the first press. */
  checkArgs: Schema.NullOr(CheckArgs),
  /** The last ask was the reader's Check: jump to the end and name the broken rule. */
  reveal: Schema.Boolean,
  verdict: Schema.NullOr(ChallengeVerdict),
  walk: Schema.Array(WalkStep),
  cursor: Schema.Number,
  /** The state that breaks the rule, the rule, and how many steps the checker's shortest trace takes to it. */
  violation: Schema.NullOr(Schema.Struct({ state: Schema.NullOr(Schema.Number), name: Schema.NullOr(Schema.String), steps: Schema.Number })),
  violationRevealed: Schema.Boolean,
  queued: Schema.Array(Schema.String),
  hover: Schema.NullOr(Schema.String),
  flash: Schema.NullOr(SpecFlash),
  flashes: Schema.Number,
  playing: Schema.Boolean,
});
export type Studio = typeof Studio.Type;

export const initialStudio = (chapter: StudioChapter): Studio => ({
  buffer: specTla(chapter.starterSpec),
  shown: "starter",
  checker: "idle",
  checkerError: null,
  checkArgs: null,
  reveal: false,
  verdict: null,
  walk: [],
  cursor: 0,
  violation: null,
  violationRevealed: false,
  queued: [],
  hover: null,
  flash: null,
  flashes: 0,
  playing: false,
});

/** The chapter's spec the buffer matches exactly, if any. */
export const syncedOf = (chapter: StudioChapter, buffer: string): "starter" | "fixed" | null =>
  buffer === specTla(chapter.starterSpec) ? "starter" : buffer === specTla(chapter.fixedSpec) ? "fixed" : null;

const specOf = (chapter: StudioChapter, which: "starter" | "fixed"): BilingualSpec => (which === "starter" ? chapter.starterSpec : chapter.fixedSpec);

/** What a check of the buffer reads: the spec's own switches, the challenge's config when it has one. */
export const argsOf = (chapter: StudioChapter, studio: Pick<Studio, "buffer" | "shown">): CheckArgs => {
  const spec = specOf(chapter, syncedOf(chapter, studio.buffer) ?? studio.shown);
  return {
    tla: studio.buffer,
    cfg: chapter.challenge.solutionCfg ?? spec.cfg,
    deadlock: spec.checkOptions.deadlock,
    symbolic: spec.checkOptions.symbolic ?? false,
    symmetry: spec.checkOptions.symmetry ?? false,
  };
};

export const sameArgs = (a: CheckArgs | null, b: CheckArgs | null): boolean =>
  a !== null && b !== null && a.tla === b.tla && a.cfg === b.cfg && a.deadlock === b.deadlock && a.symbolic === b.symbolic && a.symmetry === b.symmetry;

/** The reader edited the challenge's spec. */
export const edited = (chapter: StudioChapter, studio: Studio, buffer: string): Studio => ({ ...studio, buffer, shown: syncedOf(chapter, buffer) ?? studio.shown });

/** Reaching the broken state names the broken rule from then on. */
const reached = (studio: Studio): Studio => {
  const at = studio.walk[studio.cursor]?.state;
  return studio.violation !== null && at !== undefined && at === studio.violation.state && !studio.violationRevealed ? { ...studio, violationRevealed: true } : studio;
};

const jumpTo = (studio: Studio, result: WasmCheckResult, state: number): Studio => {
  const path = pathToState(result, state);
  return path.length === 0 ? studio : reached({ ...studio, walk: path, cursor: path.length - 1 });
};

/** One step of the walk, or the mark that the step cannot happen from here. */
export const applyStep = (studio: Studio, result: WasmCheckResult, tag: string): Studio => {
  if (result.graph === undefined) return studio;
  if (tag === "Init") return jumpTo(studio, result, result.graph.init_indices[0] ?? 0);
  const from = studio.walk[studio.cursor]?.state ?? -1;
  const edge = findEdge(result, from, tag);
  if (edge === null) return { ...studio, flash: { action: tag, n: studio.flashes + 1 }, flashes: studio.flashes + 1 };
  const walk = [...studio.walk.slice(0, studio.cursor + 1), { state: edge.to, action: edge.action }];
  return reached({ ...studio, walk, cursor: walk.length - 1 });
};

/** A step from the toy or the spec: applied now, or queued until the first result. */
export const fire = (studio: Studio, result: WasmCheckResult | null, tag: string): Studio => {
  if (result === null || result.graph === undefined) return studio.checker === "failed" ? studio : { ...studio, queued: [...studio.queued, tag] };
  return applyStep({ ...studio, playing: false }, result, tag);
};

export const selectState = (studio: Studio, result: WasmCheckResult | null, state: number): Studio =>
  result === null ? studio : jumpTo({ ...studio, playing: false }, result, state);

/** Whether Next can go further: along the walk, or one edge out of its last state (never past a broken rule). */
export const canStepForward = (studio: Studio, result: WasmCheckResult | null): boolean => {
  if (studio.cursor < studio.walk.length - 1) return true;
  const last = studio.walk[studio.walk.length - 1];
  if (last === undefined) return false;
  if (studio.violation !== null && studio.violation.state === last.state) return false;
  return outgoingEdges(result, last.state).length > 0;
};

/** Previous or Next (or a play tick): along the walk, or Next extends it along the first edge. `null` when it cannot move. */
export const moveCursor = (studio: Studio, result: WasmCheckResult | null, delta: number): Studio | null => {
  const target = studio.cursor + delta;
  if (target >= 0 && target < studio.walk.length) return reached({ ...studio, cursor: target });
  if (delta > 0 && canStepForward(studio, result)) {
    const state = studio.walk[studio.walk.length - 1]?.state ?? -1;
    const edge = outgoingEdges(result, state)[0];
    if (edge === undefined) return null;
    const walk = [...studio.walk, { state: edge.to, action: edge.action }];
    return reached({ ...studio, walk, cursor: walk.length - 1 });
  }
  return null;
};

export const togglePlay = (studio: Studio): Studio => {
  if (studio.playing) return { ...studio, playing: false };
  if (studio.walk.length < 2) return studio;
  return { ...studio, playing: true, cursor: studio.cursor >= studio.walk.length - 1 ? 0 : studio.cursor };
};

/** A play tick: one step on, or stop at the end. */
export const tick = (studio: Studio, result: WasmCheckResult | null): Studio => {
  if (!studio.playing) return studio;
  if (studio.cursor >= studio.walk.length - 1) return { ...studio, playing: false };
  return moveCursor(studio, result, 1) ?? { ...studio, playing: false };
};

/**
 * A result arrived for `checkArgs`. The walk starts at the counterexample's start, or at its end when
 * the reader asked (Check). A user's check, or any check of their own edit, is judged by the
 * challenge; `passed` says to mark the chapter solved. Steps pressed while the checker loaded are
 * applied before anyone sees the state.
 */
export const received = (chapter: StudioChapter, studio: Studio, result: WasmCheckResult): { readonly studio: Studio; readonly passed: boolean } => {
  const walk = initialWalk(result);
  const isViolation = VIOLATION_STATUSES.has(result.status);
  const args = studio.checkArgs;
  let verdict = studio.verdict;
  let passed = false;
  if (args !== null && (studio.reveal || args.tla !== specTla(chapter.starterSpec))) {
    try {
      verdict = chapter.challenge.verify(result, args.tla, args.cfg);
    } catch (error) {
      console.error(`[tiger-tla learn] ${chapter.slug} challenge.verify threw:`, error);
      verdict = { passed: false, feedback: `The challenge check itself failed: ${error instanceof Error ? error.message : String(error)}` };
    }
    passed = verdict.passed;
  }
  let next: Studio = {
    ...studio,
    checker: "ready",
    checkerError: null,
    playing: false,
    walk,
    cursor: studio.reveal ? Math.max(0, walk.length - 1) : 0,
    violation: isViolation ? { state: walk[walk.length - 1]?.state ?? null, name: result.violated_name ?? null, steps: Math.max(0, walk.length - 1) } : null,
    violationRevealed: studio.reveal,
    verdict,
    queued: [],
  };
  if (studio.queued.length > 0) next = { ...next, cursor: 0 };
  for (const tag of studio.queued) next = applyStep(next, result, tag);
  return { studio: reached(next), passed };
};

/** The check failed (the checker did not load, or crashed). */
export const failed = (studio: Studio, failure: { readonly reason: string; readonly message: string }): Studio => ({
  ...studio,
  checker: "failed",
  checkerError: { reason: failure.reason, message: failure.message },
  queued: [],
  playing: false,
});

// ---------------------------------------------------------------------------------------------
// What the parts show
// ---------------------------------------------------------------------------------------------

export const currentState = (studio: Studio): number => studio.walk[studio.cursor]?.state ?? -1;
export const activeAction = (studio: Studio): string | null => studio.walk[studio.cursor]?.action ?? null;
export const changedVars = (studio: Studio, result: WasmCheckResult | null): ReadonlyArray<string> => {
  const step = studio.walk[studio.cursor];
  return step === undefined ? [] : changedVariables(result, studio.walk[studio.cursor - 1]?.state ?? null, step.state);
};
export const violatedName = (studio: Studio): string | null => (studio.violationRevealed ? (studio.violation?.name ?? null) : null);
export const violatedState = (studio: Studio): number | null => studio.violation?.state ?? null;
/** The spec the panel shows, and whether it is not the code being checked. */
export const shownSpec = (chapter: StudioChapter, studio: Studio): { readonly which: "starter" | "fixed"; readonly stale: boolean } => {
  const synced = syncedOf(chapter, studio.buffer);
  return { which: synced ?? studio.shown, stale: synced === null };
};
export const isFixApplied = (chapter: StudioChapter, studio: Studio): boolean => studio.buffer === specTla(chapter.fixedSpec);

/** The verdict line above the graph: a tag and one ink sentence. */
export interface Verdict {
  readonly tag: string;
  readonly tone: "violated" | "pass" | "default";
  readonly sentence: string;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** What the checker said, for the graph cell (null before it ran). `checking`: the query is in flight. */
export const checkerVerdict = (chapter: StudioChapter, studio: Studio, result: WasmCheckResult | null, checking: boolean): Verdict | null => {
  const module = chapter.starterSpec.moduleName;
  if (studio.checker === "idle") return null;
  if (studio.checker === "loading") return { tag: "Loading", tone: "default", sentence: "The checker is loading. It is downloaded once." };
  if (studio.checker === "failed") {
    const words = checkerFailureWords(studio.checkerError ?? { reason: "boot", message: "The checker could not start" });
    return { tag: words.tag, tone: "default", sentence: words.sentence };
  }
  if (checking || result === null) return { tag: "Checking", tone: "default", sentence: `Checking ${module}.` };
  // The checker's shortest trace, not the walk on screen: the reader may have stepped since.
  const words = checkerWords(result, isTrace(result.status) ? { steps: studio.violation?.steps ?? Math.max(0, studio.walk.length - 1) } : undefined);
  // What only this page can add: the graph marks the trace, or the loop.
  const marked = isTrace(result.status) ? " The marked path is the shortest way there." : result.status === "property" ? " The marked steps are that loop." : "";
  return { tag: words.tag, tone: words.tone === "problem" ? "default" : words.tone, sentence: `${words.sentence}${marked}` };
};

/** Statuses that come with a counterexample to a state (the graph marks the path to it). */
const isTrace = (status: WasmCheckResult["status"]): boolean => status === "invariant" || status === "action_property" || status === "deadlock" || status === "assertion";

/** An empty editor: nothing is sent, and the challenge says so. */
export const refusedEmpty = (studio: Studio): Studio => ({ ...studio, playing: false, verdict: { passed: false, feedback: EMPTY_SPEC_WORDS.sentence, tag: EMPTY_SPEC_WORDS.tag } });

/** The challenge's verdict line: the last judgment, or "solved before", or nothing yet. */
export const challengeVerdict = (studio: Studio, result: WasmCheckResult | null, solvedBefore: boolean): Verdict | null => {
  const verdict = studio.verdict;
  if (verdict === null) return solvedBefore ? { tag: "Passed", tone: "pass", sentence: "You solved this chapter before. Edit the spec and press Check to try again." } : null;
  if (verdict.passed) return { tag: "Passed", tone: "pass", sentence: verdict.feedback };
  if (verdict.tag !== undefined) return { tag: verdict.tag, tone: "default", sentence: verdict.feedback };
  const violated = result !== null && VIOLATION_STATUSES.has(result.status);
  return { tag: violated ? "Violated" : "Not yet", tone: violated ? "violated" : "default", sentence: verdict.feedback };
};

/** The position under the trace controls. */
export const positionText = (studio: Studio): string => (studio.walk.length === 0 ? "" : studio.cursor === 0 ? "Start" : `Step ${studio.cursor} of ${studio.walk.length - 1}`);

/** The state showing now, in words (the toy's sentence), or "" before a result. */
export const nowText = (studio: Studio, result: WasmCheckResult | null, describe: (values: Readonly<Record<string, string>>) => string): string => {
  const state = currentState(studio);
  if (state < 0 || result === null) return "";
  const values = parseStateText(result.states_text?.[state] ?? "");
  const action = activeAction(studio);
  return `${action === null ? "At the start" : `After ${action}`}: ${describe(values)}`;
};
