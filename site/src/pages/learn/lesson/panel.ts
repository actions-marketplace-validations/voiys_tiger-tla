/**
 * The panel as a pure function of the engine's state: every word, line, button and value the reader sees.
 * DOM-free: the component's view (view.ts) draws it, on the server and after every Message, and the tests
 * read it.
 *
 * Numbers in words come only from the run, the graph or the result in hand (ch02.test.ts checks it).
 */
import { encodeHashSpec } from "../../playground/source.ts";
import { blankProblem, beatAt, FINAL, isMoving, isWriting, keyOf, offersFix, offersSkip, offersWrite, specText, type LessonState } from "./engine.ts";
import type { Run } from "./runs.ts";
import { LESSON_COPY, graphResult, type LessonScript, type ShownLine } from "./script.ts";

export type Tone = "default" | "violated" | "pass";
export interface Tag {
  readonly text: string;
  readonly tone: Tone;
}

/** Which arrangement of the body shows (the CSS reserves the tallest at each width). */
export type Layer = "start" | "checking" | "play" | "rest" | "write" | "final" | "failed";

export interface LinesView {
  readonly before: ReadonlyArray<ShownLine>;
  /** The reader's blank: `prefix` then an input holding `value` (`editable` false in "Show the fix"). */
  readonly blank: { readonly prefix: string; readonly value: string; readonly editable: boolean } | null;
  readonly after: ReadonlyArray<ShownLine>;
}

export interface PanelView {
  readonly layer: Layer;
  readonly beat: string;
  readonly title: string;
  readonly values: ReadonlyArray<{ readonly name: string; readonly value: string; readonly bad: boolean }>;
  /** What the drawing shows: a run and a step (lit: a result of the spec in force; it may be red at its violation). */
  readonly drawing: { readonly run: Run; readonly step: number; readonly kind: "buggy" | "fixed"; readonly lit: boolean } | null;
  readonly say: { readonly tags: ReadonlyArray<Tag>; readonly text: string } | null;
  readonly ask: string | null;
  readonly lines: LinesView | null;
  readonly task: string | null;
  readonly note: string | null;
  /** The final screen's two claims, kept apart, each with its own label. */
  readonly claims: ReadonlyArray<{ readonly tag: Tag; readonly text: string }>;
  readonly limits: string | null;
  /** The checker's own message, verbatim. */
  readonly detail: string | null;
  readonly primary: { readonly label: string; readonly disabled: boolean; readonly why: string | null };
  readonly secondary: ReadonlyArray<{ readonly id: "skip" | "fix" | "pick" | "swap" | "write"; readonly label: string; readonly expanded?: boolean }>;
  /**
   * The row under the drawing: the counter ("2 of 4") between two step buttons, which show once a run the
   * checker returned is on the drawing (`on`), each off at its end of the run.
   */
  readonly steps: { readonly counter: string; readonly on: boolean; readonly back: boolean; readonly forward: boolean };
  readonly picks: ReadonlyArray<string> | null;
  readonly full: { readonly heading: string; readonly tla: string; readonly cfg: string; readonly options: string; readonly playground: string };
  /** The one sentence a screen reader hears for this view (written once per change). */
  readonly announce: string;
}

/** The figure's sentence for a step of a run, when the drawing is loaded and can show the run. */
export type FigureWords = (run: Run, step: number, kind: "buggy" | "fixed") => string | null;

const isCanonical = (script: LessonScript, run: Run): boolean =>
  run.steps.length === script.canonical.length + 1 &&
  script.canonical.every((entry, index) => {
    const before = run.steps[index];
    const after = run.steps[index + 1];
    return before !== undefined && after !== undefined && after.action === entry.action && same(before.vars, entry.before) && same(after.vars, entry.after);
  });

const same = (a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => a[key] === b[key]);
};

/** The caption and the spec line of one change of a run. */
export const changeAt = (script: LessonScript, state: Pick<LessonState, "answer">, run: Run, step: number, kind: "buggy" | "fixed", figure: FigureWords | null): { readonly caption: string; readonly line: ShownLine | null } => {
  if (step === 0) return { caption: LESSON_COPY.startSay, line: null };
  const here = run.steps[step];
  const before = run.steps[step - 1];
  if (here === undefined || before === undefined || here.action === null) throw new Error(`[lesson] no change at step ${step}`);
  if (isCanonical(script, run)) {
    const entry = script.canonical[step - 1];
    if (entry === undefined) throw new Error(`[lesson] no canonical caption for step ${step}`);
    return { caption: entry.caption, line: { text: entry.line, mark: "step" } };
  }
  const blankSlot = script.slots[script.blank];
  const mine = blankSlot !== undefined && here.action === blankSlot.action && state.answer !== null;
  const line: ShownLine = mine ? { text: `${blankSlot.prefix}${state.answer}`, mark: "mine" } : { text: script.stepLine(here.action), mark: "step" };
  const caption = figure?.(run, step, kind) ?? script.stepSentence(here.action, before.vars, here.vars);
  return { caption, line };
};

/** The counter under the drawing: "Start", then "2 of 4" (changes counted from the first one, the start is not one). */
const positionText = (step: number, run: Run): string => (step === 0 ? LESSON_COPY.start : LESSON_COPY.position(step, run.steps.length - 1));

/** What the primary does once the beat's run has played (its job on that beat). */
const restPrimary = (script: LessonScript, state: LessonState): PanelView["primary"] => {
  if (state.beat === FINAL) return { label: LESSON_COPY.next, disabled: false, why: null };
  const beat = beatAt(script, state.beat);
  if (beat === null) throw new Error("[lesson] no beat on screen");
  if (beat.primary.to !== undefined) return { label: beat.primary.label, disabled: false, why: null };
  const why = state.mode === "reader" ? blankProblem(script, state) : null;
  return { label: beat.primary.label, disabled: why !== null, why };
};

const claimTag = (claim: keyof typeof LESSON_COPY.claim): Tag => ({ text: LESSON_COPY.claim[claim], tone: claim === "checked" ? "pass" : "default" });

/**
 * The arrangements with the most words (a result with its lines, the blank, the pass, a failure): on a short
 * phone the drawing folds to its row on these so the primary stays on the first screen (lesson.css).
 */
export const isTall = (view: Pick<PanelView, "layer" | "lines">): boolean =>
  view.layer === "write" || view.layer === "final" || view.layer === "failed" || (view.layer === "rest" && view.lines !== null);

export const panelView = (script: LessonScript, state: LessonState, figure: FigureWords | null = null): PanelView => {
  const beat = beatAt(script, state.beat);
  const shown = state.shown;
  const step = shown?.run.steps[shown.step];
  const values = step === undefined ? [] : script.values(step.vars).map((part) => ({ ...part, bad: part.bad && shown?.lit === true }));
  const drawing = shown === null ? null : { run: shown.run, step: shown.step, kind: shown.kind, lit: shown.lit };
  const inHand = state.results !== null && state.results.key === keyOf(state) ? state.results.list : null;
  const writing = isWriting(script, state);
  const blankSlot = script.slots[script.blank];

  const linesOf = (): LinesView | null => {
    const lines = beat?.after.lines;
    if (lines === undefined) return null;
    if (lines.blank === undefined) return { before: lines.before, blank: null, after: lines.after };
    if (blankSlot === undefined) throw new Error(`[lesson] no slot "${script.blank}"`);
    const value = state.mode === "demo" ? (state.answer ?? "") : state.draft;
    return { before: lines.before, blank: { prefix: blankSlot.prefix, value, editable: writing }, after: lines.after };
  };

  const secondary: Array<PanelView["secondary"][number]> = [];
  if (offersSkip(state)) secondary.push({ id: "skip", label: LESSON_COPY.skip });
  if (writing) secondary.push({ id: "pick", label: script.pick, expanded: state.picking });
  if (offersFix(script, state)) secondary.push({ id: "fix", label: script.fix });
  if (state.beat === FINAL && state.busy.kind === "idle" && shown?.play === "done") secondary.push({ id: "swap", label: script.final.swap });
  if (offersWrite(state)) secondary.push({ id: "write", label: LESSON_COPY.write });

  const lastStep = shown === null ? 0 : shown.run.steps.length - 1;
  const steps = {
    counter: shown === null ? "" : shown.lit ? positionText(shown.step, shown.run) : shown.step === 0 ? LESSON_COPY.start : "",
    on: shown?.lit === true,
    back: shown?.lit === true && shown.step > 0,
    forward: shown?.lit === true && shown.step < lastStep,
  };
  // The reader stepped back through a run that has finished playing: its words and line show again,
  // and the primary keeps its job.
  const reviewing = shown !== null && shown.lit && state.rest && shown.step < lastStep;

  const tla = specText(script, state.lines, state.answer);
  const ran = inHand !== null && state.busy.kind === "idle";
  const full = {
    heading: ran ? LESSON_COPY.lastRan : LESSON_COPY.runsNext,
    tla,
    cfg: script.spec.cfg,
    options: script.spec.deadlock ? LESSON_COPY.optionsDeadlock : LESSON_COPY.options,
    playground: `/playground#spec=${encodeHashSpec({ tla, cfg: script.spec.cfg, flags: { deadlock: script.spec.deadlock, symbolic: false, symmetry: false } })}`,
  };

  const base = {
    beat: state.beat,
    title: script.title,
    values,
    drawing,
    ask: null,
    lines: null,
    task: null,
    note: null,
    claims: [],
    limits: null,
    detail: null,
    secondary,
    steps,
    picks: writing && state.picking && !reviewing ? script.candidates.map((candidate) => candidate.text) : null,
    full,
  } as const;

  const busy = state.busy;
  if (busy.kind === "failed") {
    // A failure is plain words (the Command's, or the lesson's own "expected" sentence), never a raw error: no checker box.
    const say = busy.message.startsWith("The lesson expected") ? busy.message : `${LESSON_COPY.failed} ${busy.message}`;
    return {
      ...base,
      layer: "failed",
      say: { tags: [], text: say },
      detail: null,
      primary: { label: LESSON_COPY.retry, disabled: !busy.retry, why: null },
      announce: say,
    };
  }

  if (busy.kind === "checking") {
    const primary = { label: LESSON_COPY.checking, disabled: true, why: null };
    if (writing || (beat?.run.kind === "answer" && state.mode === "demo")) {
      return { ...base, layer: "write", say: { tags: [], text: LESSON_COPY.checkingSay }, lines: linesOf(), task: beat?.after.task ?? null, primary, announce: LESSON_COPY.checkingSay };
    }
    return { ...base, layer: "checking", say: { tags: [], text: LESSON_COPY.checkingSay }, primary, announce: LESSON_COPY.checkingSay };
  }

  const moving = isMoving(state);
  const movingPrimary = { label: state.paused ? LESSON_COPY.resume : LESSON_COPY.pause, disabled: false, why: null };

  if (shown !== null && shown.lit && (!state.rest || reviewing)) {
    const change = changeAt(script, state, shown.run, shown.step, shown.kind, figure);
    // The position is the counter under the drawing; the caption carries the word for a broken rule.
    const broken = shown.run.violatedAt === shown.step;
    const tags: Array<Tag> = broken ? [{ text: LESSON_COPY.broken, tone: "violated" }] : [];
    return {
      ...base,
      layer: "play",
      say: { tags, text: change.caption },
      lines: change.line === null ? null : { before: [change.line], blank: null, after: [] },
      primary: reviewing && !moving ? restPrimary(script, state) : moving ? movingPrimary : { label: LESSON_COPY.resume, disabled: false, why: null },
      announce: `${steps.counter}${broken ? `, ${LESSON_COPY.broken}` : ""}: ${change.caption}`,
    };
  }

  if (state.beat === FINAL) {
    if (shown === null || inHand === null || state.outcome?.kind !== "solved") throw new Error("[lesson] the final screen needs the passing result and its run");
    const sayText = script.final.say(shown.run, graphResult(inHand));
    const claims = [{ tag: claimTag("checked"), text: script.final.checked(state.outcome.states) }];
    if (state.mode === "reader") claims.push({ tag: claimTag("solved"), text: script.final.solved });
    return {
      ...base,
      layer: "final",
      say: { tags: [claimTag("example")], text: sayText },
      claims,
      limits: script.final.limits(shown.run),
      primary: { label: LESSON_COPY.next, disabled: false, why: null },
      // One sentence: what ttla checked (the run's own sentence was said as it played).
      announce: claims[0]?.text ?? sayText,
    };
  }

  if (beat === null) throw new Error("[lesson] no beat on screen");
  const primaryRest = moving ? movingPrimary : restPrimary(script, state);

  if (beat.run.kind === "none") {
    return { ...base, layer: "start", say: null, lines: linesOf(), task: beat.after.task ?? null, primary: primaryRest, announce: "" };
  }

  // The run's words, only while the result is for the spec in force (an edit clears them).
  const ctxRun = shown?.lit === true && inHand !== null ? shown.run : null;
  let say: PanelView["say"] = null;
  let detail: string | null = null;
  if (beat.run.kind === "answer") {
    const outcome = state.outcome;
    if (outcome !== null && inHand !== null) {
      const said = script.outcomeSay(outcome, state.answer ?? "");
      // A line the parser could not read is said in plain words about the reader's line; the checker's message
      // (a line and column of a spec the lesson does not number) goes to the console (commands.ts). A check that
      // ran and failed shows ttla's own words.
      const brackets = outcome.kind === "unreadable" && /: MismatchedDelimiter at line /.test(outcome.message);
      const text = brackets ? `${said} ${LESSON_COPY.brackets}` : said;
      say = { tags: outcome.kind === "breaks" ? [claimTag("run")] : [], text };
      if (outcome.kind === "error") detail = outcome.message;
    }
  } else if (ctxRun !== null && inHand !== null) {
    const text = beat.after.say({ run: ctxRun, results: inHand });
    if (text !== "") say = { tags: beat.after.claim === undefined ? [] : [claimTag(beat.after.claim)], text };
  }
  const announce = say === null ? "" : detail === null ? say.text : `${say.text} ${detail}`;
  return {
    ...base,
    layer: writing || beat.after.lines?.blank !== undefined ? "write" : "rest",
    say,
    ask: beat.after.ask ?? null,
    lines: linesOf(),
    task: beat.after.task ?? null,
    note: beat.after.note ?? null,
    detail,
    primary: primaryRest,
    announce,
  };
};
