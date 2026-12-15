/**
 * What a lesson script is: data plus a few pure word functions. DOM-free (the Worker renders the start).
 *
 * The engine (engine.ts) knows nothing about tickets: it walks the beats of a script, edits the spec at the
 * script's slots, asks for checks, plays the runs the checker returns and judges the reader's line with
 * the script's goal. A chapter supplies one `LessonScript` (ch02.ts).
 */
import type { WasmCheckResult } from "../../../contracts.ts";
import type { Run, Vars } from "./runs.ts";
import type { LineSlot } from "./specEdit.ts";

/** Generic words of every lesson (buttons, labels, the claims). Chapter words live in the chapter's script. */
export const LESSON_COPY = {
  checking: "Checking",
  pause: "Pause",
  resume: "Play the rest",
  /** Beside Pause while a run plays: to the end of the run at once. */
  skip: "Skip to the end",
  retry: "Retry",
  next: "Next chapter",
  /** After "Show the fix": back to the blank. */
  write: "Write it yourself",
  /** The step buttons under the drawing. */
  back: "Previous change",
  forward: "Next change",
  full: "Full spec",
  lastRan: "ttla last ran this spec and config:",
  runsNext: "ttla runs this spec and config next:",
  options: "Deadlock check off.",
  optionsDeadlock: "Deadlock check on.",
  playground: "Open in the playground",
  start: "Start",
  /** The first frame of a run: nothing has happened yet. */
  startSay: "Nothing has happened yet.",
  /** Beside the position on the state that breaks the rule, so colour is never the only sign. */
  broken: "Broken",
  position: (step: number, steps: number): string => `${step} of ${steps}`,
  claim: { run: "One run", example: "One possible run", checked: "Checked", solved: "Solved" },
  /** The run could not be drawn: the values line still says where the run is. */
  noDrawing: "The drawing cannot show this state, so only the values are shown.",
  noDrawingLoad: "The drawing did not load:",
  failed: "ttla could not run.",
  /** After "could not read that line", when the checker's parser stopped at a bracket (`MismatchedDelimiter`, src/parser.zig). */
  brackets: "Check the brackets.",
  /** Why a check did not run, in plain words, by `WasmClientError` reason (the raw cause goes to the console). */
  checkerFailed: {
    boot: "The checker did not load. Check your connection and try again.",
    crashed: "The checker stopped. Try again.",
    protocol: "The checker sent an answer this page cannot read. Try again.",
    disposed: "The check was stopped. Try again.",
    stopped: "The check was stopped. Try again.",
  },
  /** Shown when the checker's answer is not the kind the script was written for (a script bug, said out loud). */
  unexpected: (expected: string, got: string): string => `The lesson expected ${expected}, but ttla returned ${got}.`,
  checkingSay: "ttla is trying every order.",
  /** The name of the region that holds the checker's own message. */
  message: "ttla's message",
  blankLabel: "Your condition",
  /** The page without JavaScript: the worked example as a numbered list. */
  workedHeading: "How it breaks, and the fix",
  workedRepair: "The repair: each Buy step checks the count again before it takes the ticket.",
} as const;

/** One spec line shown in a beat's code: plain, the step's line, a new line, the reader's line, or the blank. */
export interface ShownLine {
  readonly text: string;
  readonly mark?: "new" | "step" | "mine";
}

/** A beat's code lines. `blank` sits between `before` and `after` when the beat has the reader's blank. */
export interface CodeLines {
  readonly before: ReadonlyArray<ShownLine>;
  /** The slot the reader writes in (its id in `slots`), shown as `prefix` + an input. */
  readonly blank?: string;
  readonly after: ReadonlyArray<ShownLine>;
}

/** What a beat shows once its run has played. Every string is a function of what the checker returned. */
export interface AfterView {
  readonly claim?: keyof typeof LESSON_COPY.claim;
  /** The one sentence about the run ("" for none). */
  readonly say: (ctx: SayContext) => string;
  /** A question above the lines. */
  readonly ask?: string;
  readonly lines?: CodeLines;
  /** The question under the lines. */
  readonly task?: string;
  /** A short gloss under the lines, in small type ('/\\ means "and"'). */
  readonly note?: string;
}

export interface SayContext {
  /** The run the drawing shows (the beat's run, played to its end). */
  readonly run: Run;
  /** Results of the check this beat made or replays: the verdict first, then (if it was made) the whole graph. */
  readonly results: ReadonlyArray<WasmCheckResult>;
}

/** The result whose graph is complete: the check without the rule when there is one, else the verdict. */
export const graphResult = (results: ReadonlyArray<WasmCheckResult>): WasmCheckResult => {
  const last = results[results.length - 1];
  if (last === undefined) throw new Error("[lesson] no check result in hand");
  return last;
};

/** How a beat gets the run it plays. */
export type BeatRun =
  /** Nothing to run (the start). */
  | { readonly kind: "none" }
  /** Check the spec in force; the rule must break; play the counterexample. */
  | { readonly kind: "counterexample" }
  /** Play the counterexample of the check already in hand (the spec in force must be the one it checked). */
  | { readonly kind: "replay" }
  /** Check the spec in force (and, if the rule broke, the same spec without the rule for the whole graph); play an example path. */
  | { readonly kind: "example"; readonly prefer: ReadonlyArray<string>; readonly goal: (vars: Vars) => boolean }
  /** Insert the reader's line at the blank, check, judge with the goal. */
  | { readonly kind: "answer" };

export interface Beat {
  readonly id: string;
  /** Script lines in force on this beat (ids in `LessonScript.lines`). */
  readonly lines: ReadonlyArray<string>;
  readonly run: BeatRun;
  readonly after: AfterView;
  /** The primary button once the beat's run has played, and the beat it leads to (absent: the answer beat). */
  readonly primary: { readonly label: string; readonly to?: string };
  /** Offer "Show the fix" on this beat. */
  readonly offersFix?: boolean;
}

/** What the reader's line did, judged by the goal (never by comparing with the author's line). */
export type Outcome =
  | { readonly kind: "breaks"; readonly run: Run }
  | { readonly kind: "unreadable"; readonly message: string }
  | { readonly kind: "error"; readonly message: string }
  | { readonly kind: "starves"; readonly who: string }
  | { readonly kind: "forbidden"; readonly sentence: string }
  | { readonly kind: "solved"; readonly states: number };

export interface Candidate {
  readonly text: string;
  /** The sentence when this candidate breaks the rule (replaces the general one). */
  readonly breaks?: (run: Run) => string;
}

export interface LessonScript {
  readonly slug: string;
  /** The figure that draws this lesson's machine (its id in src/figures/registry.ts) and the slider's words. */
  readonly figure: { readonly id: string; readonly label: string };
  readonly nextHref: string;
  readonly title: string;
  readonly spec: { readonly file: string; readonly tla: string; readonly cfg: string; readonly deadlock: boolean };
  readonly rule: { readonly code: string; readonly meaning: string };
  /** Named places to write one line, and the action each place belongs to. */
  readonly slots: Readonly<Record<string, LineSlot & { readonly action: string }>>;
  /** Script lines: slot and condition. Inserted in this order. */
  readonly lines: Readonly<Record<string, { readonly slot: string; readonly text: string }>>;
  /** The slot the reader writes in. */
  readonly blank: string;
  readonly candidates: ReadonlyArray<Candidate>;
  readonly beats: ReadonlyArray<Beat>;
  /** "Show the fix": the beats it plays, and the condition it writes in the blank. */
  readonly demo: { readonly from: string; readonly line: string };
  /** The values line: `tickets 1 · alice browsing · bob browsing`. Parts in order; `bad` marks a value that breaks the rule. */
  readonly values: (vars: Vars) => ReadonlyArray<{ readonly name: string; readonly value: string; readonly bad: boolean }>;
  /** The widest values line (each value at its longest, the rule broken): the row under the drawing reserves it. */
  readonly widestValues: Vars;
  /** Captions keyed by (step, state before, state after): used only when the whole run is that sequence. */
  readonly canonical: ReadonlyArray<{ readonly action: string; readonly before: Vars; readonly after: Vars; readonly line: string; readonly caption: string }>;
  /** The line a step shows when no canonical caption applies, per action. */
  readonly stepLine: (action: string) => string;
  /** A plain sentence for any step (used when no canonical caption applies and the drawing has none). */
  readonly stepSentence: (action: string, before: Vars, after: Vars) => string;
  /** Judges the reader's check. `line` is the reader's text. */
  readonly judge: (result: WasmCheckResult, cfg: string) => Outcome;
  /** The sentence for each outcome on the answer beat. */
  readonly outcomeSay: (outcome: Outcome, line: string) => string;
  /** The final screen: the run to show, the two claims, the limits, and the swapped run. */
  readonly final: {
    readonly prefer: ReadonlyArray<ReadonlyArray<string>>;
    readonly goal: ReadonlyArray<(vars: Vars) => boolean>;
    readonly say: (run: Run, graph: WasmCheckResult) => string;
    readonly checked: (states: number) => string;
    readonly solved: string;
    readonly limits: (run: Run) => string;
    readonly swap: string;
  };
  /** Words for the empty blank (why the primary cannot check yet) and a line break typed into it. */
  readonly emptyBlank: string;
  readonly oneLine: string;
  readonly pick: string;
  readonly fix: string;
}
