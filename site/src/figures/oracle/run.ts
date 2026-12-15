/**
 * The shape of `session.gen.ts`: what the real `@tiger-tla/core` TraceSession answered for each log line
 * (written by `data.build.ts` through `bun run traces`). Pure types, safe for the browser.
 */

/** The three fields the service logs on every line (it cannot see `net` or `seenKeys`). */
export interface LoggedFields {
  readonly client: "idle" | "waiting" | "paid";
  readonly attempts: number;
  readonly charges: number;
}

export interface VarDiff {
  readonly variable: string;
  readonly expected: string;
  readonly observed: string;
}

/** One `push` of one NDJSON line and the session's `StepResult`. */
export interface CheckedLine {
  /** 1-based line number in the log. */
  readonly line: number;
  /** The action hint on the line; null on the first line (matched against `Init`). */
  readonly action: string | null;
  readonly fields: LoggedFields;
  readonly status: string;
  readonly exitCode: number;
  /** Spec states consistent with every line pushed so far. */
  readonly candidates: number;
  /** 0 unless this line diverged. */
  readonly divergedLine: number;
  readonly message: string | null;
  readonly diffs: ReadonlyArray<VarDiff>;
  readonly candidateActions: ReadonlyArray<string>;
}

/** `finish()` of a session that never diverged (`matched_prefix` left out: it is a long witness text). */
export interface FinishSummary {
  readonly status: string;
  readonly exitCode: number;
  readonly linesProcessed: number;
  readonly statesMatched: number;
  readonly coveredActions: ReadonlyArray<string>;
  readonly missingActions: ReadonlyArray<string>;
  readonly coveredFields: ReadonlyArray<string>;
  readonly missingFields: ReadonlyArray<string>;
}

export interface CheckedRun {
  /** The NDJSON file under `spec/`. */
  readonly file: string;
  /** Every line of the file as logged, pushed or not (a diverged session stops pushing at the divergence). */
  readonly log: ReadonlyArray<{ readonly action: string | null; readonly fields: LoggedFields }>;
  /** Every line that was pushed, in order. */
  readonly lines: ReadonlyArray<CheckedLine>;
  /** null when a line diverged (the session is then terminal and `finish()` refuses). */
  readonly finish: FinishSummary | null;
}
