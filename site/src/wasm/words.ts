/**
 * A checker result in the reader's words: one function for every page that shows one (learn's chapters
 * and studio, the lesson, the playground), so a parse error reads the same everywhere.
 *
 *   const words = checkerWords(result);                    // { tag: "Parse error", tone: "problem", sentence: "The spec did not parse: … Fix it and check again." }
 *   const words = checkerWords(result, { steps: 5 });      // a violation with the length of its trace
 *   if (isEmptySpec(tla)) show(EMPTY_SPEC_WORDS);          // before anything is sent: the checker says nothing useful about an empty buffer
 *
 * - Every `WasmCheckStatus` by name (the switch is exhaustive: a new status fails the typecheck here).
 * - One sentence or two, each ending in exactly one period, in the reader's terms: what is wrong and
 *   where (a line of the spec or of the config), never the checker's own wording ("MismatchedDelimiter",
 *   "buffer pointer"). That raw message is `detail`, for the console: a caller logs it. No exit codes.
 * - `steps` is the counterexample's length (the checker's shortest trace), when the caller has it; a
 *   page adds what only it can say ("The marked path is the shortest way there.").
 * Pure: no DOM, Worker-safe.
 */
import type { WasmCheckStatus } from "./schema.ts";

export type CheckerTone = "pass" | "violated" | "problem";

export interface CheckerWords {
  /** A short label for the result ("Passed", "Violated", "Parse error"). */
  readonly tag: string;
  /** `pass`: nothing broken; `violated`: the spec breaks a rule; `problem`: the checker could not check it. */
  readonly tone: CheckerTone;
  /** What happened, for the reader. */
  readonly sentence: string;
  /** The checker's own message, for the console (a problem's words leave it out). */
  readonly detail?: string;
}

/** What a page has said about the result beyond the checker's own fields. */
export interface CheckerTrace {
  /** Steps from the start to the state that breaks the rule (the checker's shortest trace). */
  readonly steps: number;
}

/** The fields the words read (a `WasmCheckResult` has them all). */
export interface CheckerResult {
  readonly status: WasmCheckStatus;
  readonly message?: string | undefined;
  readonly violated_name?: string | undefined;
  readonly distinct?: number | undefined;
  readonly graph?: { readonly state_count: number } | undefined;
}

/** The checker's message as a clause: trimmed, one line, no trailing periods. "" when it said nothing. */
const clause = (message: string | undefined): string => (message ?? "").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");

/** The raw message for the console, when there is one. */
const withDetail = (words: Omit<CheckerWords, "detail">, message: string | undefined): CheckerWords => {
  const text = clause(message);
  return text === "" ? words : { ...words, detail: text };
};

/** What the parser's code means, in the reader's terms. */
const PARSE_PROBLEM: ReadonlyArray<readonly [RegExp, string]> = [
  [/MismatchedDelimiter|Unclosed|Unbalanced/i, "a bracket that does not match"],
  [/UnexpectedEof|UnexpectedEnd|end of (?:input|file)/i, "something left unfinished"],
  [/UnexpectedToken|Unexpected/i, "a word or symbol the checker did not expect there"],
];

/** A spec the checker cannot read: which line, and what kind of mistake. */
const parseSentence = (message: string): string => {
  if (/UnterminatedModule/i.test(message)) return "The spec does not end: its last line, ====, is missing. Add it and check again.";
  const unknown = /Unknown (?:operator|identifier|variable|constant|name)\s+`?([^\s`.]+)`?/i.exec(message);
  if (unknown !== null) return `The spec uses ${unknown[1]}, but never defines it. Define it or fix the name, then check again.`;
  const line = /\bline (\d+)/i.exec(message)?.[1];
  const what = PARSE_PROBLEM.find(([pattern]) => pattern.test(message))?.[1] ?? "something the checker cannot read";
  return line === undefined ? `The spec has ${what}. Fix it and check again.` : `Line ${line} of the spec has ${what}. Fix it and check again.`;
};

/** A config the checker cannot use: the name it checks that the spec lacks, or the line it cannot read. */
const configSentence = (message: string): string => {
  const missing = /The (invariant|property|constant)\s+(\S+)\s+specified in the configuration file\s+is not defined/i.exec(message);
  if (missing !== null) return `The config checks ${missing[2]}, but the spec does not define it. Fix the name in the config or define it in the spec.`;
  const line = /configuration file at line (\d+)/i.exec(message)?.[1];
  return line === undefined ? "The config has a line the checker cannot read. Fix it and check again." : `Line ${line} of the config is not something the checker understands. Fix it and check again.`;
};

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const after = (trace: CheckerTrace | undefined): string => (trace === undefined ? "" : ` after ${plural(trace.steps, "step", "steps")}`);

/** The reader's words for one checker result. */
export const checkerWords = (result: CheckerResult, trace?: CheckerTrace): CheckerWords => {
  const rule = result.violated_name ?? "A rule";
  const status: WasmCheckStatus = result.status;
  switch (status) {
    case "ok": {
      const total = result.graph?.state_count ?? result.distinct;
      return {
        tag: "Passed",
        tone: "pass",
        sentence: total === undefined ? "No rule was broken." : `No rule was broken in any of the ${plural(total, "state", "states")} the checker found.`,
      };
    }
    case "invariant":
      return { tag: "Violated", tone: "violated", sentence: `${rule} is broken${after(trace)}.` };
    case "action_property":
      return { tag: "Violated", tone: "violated", sentence: `${rule} is broken by a step${after(trace)}.` };
    case "deadlock":
      return {
        tag: "Violated",
        tone: "violated",
        sentence: trace === undefined ? "The system can get stuck: there is a state in which no step can happen." : `After ${plural(trace.steps, "step", "steps")} nothing more can happen: the system is stuck.`,
      };
    case "property":
      return { tag: "Violated", tone: "violated", sentence: `${rule} is broken: some steps can repeat forever, so what it promises never happens.` };
    case "assertion":
      return withDetail({ tag: "Violated", tone: "violated", sentence: `An Assert in the spec failed${after(trace)}.` }, result.message);
    case "assumption":
      return withDetail({ tag: "Violated", tone: "violated", sentence: "An ASSUME in the spec is false." }, result.message);
    case "tautology":
      return { tag: "Checks nothing", tone: "problem", sentence: `${result.violated_name ?? "The property"} is true whatever the spec does, so checking it tells you nothing.` };
    case "parse_error":
      return withDetail({ tag: "Cannot read", tone: "problem", sentence: parseSentence(result.message ?? "") }, result.message);
    case "config_error":
      return withDetail({ tag: "Config error", tone: "problem", sentence: configSentence(result.message ?? "") }, result.message);
    case "runtime_error":
      return withDetail({ tag: "Checker error", tone: "problem", sentence: "The checker stopped on an error while it ran the spec. Check the spec and try again." }, result.message);
  }
};

/** True when there is nothing to check: only whitespace. */
export const isEmptySpec = (tla: string): boolean => tla.trim() === "";

/** What a page says instead of sending an empty spec. */
export const EMPTY_SPEC_WORDS: CheckerWords = { tag: "Empty", tone: "problem", sentence: "The spec is empty." };

/**
 * The checker itself failed (it did not load, crashed or was stopped): `WasmClientError`'s `message` is
 * already the reader's clause (`WASM_FAILURE_MESSAGE`), so this only finishes the sentence.
 */
export const checkerFailureWords = (failure: { readonly reason: string; readonly message: string }): CheckerWords => ({
  tag: failure.reason === "boot" ? "Not loaded" : "Stopped",
  tone: "problem",
  sentence: `${clause(failure.message)}. Reload the page and check again.`,
});
