/**
 * Every state of the playground's result pane, from one table. Each state has
 * a tag (Label style, so colour is never the only cue), one short paragraph
 * and, when a check finishes, the sentence the polite live region speaks.
 * The words are COPY.md "Playground"; states COPY.md does not cover are
 * marked `(not in COPY.md)` and listed in the hand-back report.
 *
 * DOM-free and CSS-free: tests and the Worker import it.
 */
/**
 * A paragraph, renderer-neutral: plain text (where "TLA+" is set with the raised plus when drawn) and
 * inline code (identifiers). `richWith(k, text)` draws it with any kit.
 */
export type RichPiece = string | { readonly code: string };
export type RichText = ReadonlyArray<RichPiece>;

const code = (value: string): RichPiece => ({ code: value });

/** Draws a paragraph with a kit: inline code as `k.code`, "TLA+" with the raised plus. */
export const richWith = <C>(k: { readonly code: (value: string) => C; readonly withTlaPlus: (value: string, opts?: { readonly plain?: boolean }) => ReadonlyArray<C | string> }, text: RichText): ReadonlyArray<C | string> =>
  text.flatMap((piece) => (typeof piece === "string" ? k.withTlaPlus(piece, { plain: true }) : [k.code(piece.code)]));

/** The paragraph as plain text (announcements, tests). */
export const plainOf = (text: RichText): string => text.map((piece) => (typeof piece === "string" ? piece : piece.code)).join("");

// ---------------------------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------------------------

/** What the page knows about a finished check (a subset of studio.ts ResultSummary). */
export interface CheckSummary {
  readonly status: string;
  readonly distinct: number | null;
  readonly generated: number | null;
  readonly depth: number | null;
  readonly violatedName: string | null;
  readonly message: string | null;
  readonly errorLine: number | null;
  readonly errorCol: number | null;
  /** States in the trace (the start counts), 0 without a trace. */
  readonly traceStates: number;
  readonly symbolicProved: boolean;
  readonly symbolicK: number | null;
}

export interface ResultInput {
  /** The checker (WebAssembly in a worker). */
  readonly wasm: "loading" | "ready" | "failed";
  readonly wasmError: string;
  /** The editor, graph and preset assets. */
  readonly assets: "loading" | "ready" | "failed";
  readonly assetsError: string;
  readonly checkPhase: "idle" | "checking" | "done" | "failed" | "stopped" | "empty";
  readonly checkFailure: string;
  /** The MODULE name of the spec being checked. */
  readonly checkModule: string;
  readonly result: CheckSummary | null;
}

// ---------------------------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------------------------

export type ResultState =
  | { readonly kind: "notChecked" }
  | { readonly kind: "loading" }
  | { readonly kind: "failedLoad"; readonly error: string }
  | { readonly kind: "failedEditor"; readonly error: string }
  | { readonly kind: "checking"; readonly module: string }
  | { readonly kind: "stopped"; readonly module: string }
  | { readonly kind: "emptySpec" }
  | { readonly kind: "parseError"; readonly line: number | null; readonly column: number | null; readonly message: string }
  | { readonly kind: "configError"; readonly message: string }
  | { readonly kind: "passed"; readonly distinct: number; readonly generated: number; readonly depth: number }
  | { readonly kind: "proved"; readonly k: number | null }
  | { readonly kind: "violated"; readonly rule: string; readonly steps: number; readonly distinct: number }
  | { readonly kind: "deadlock"; readonly steps: number; readonly distinct: number }
  | { readonly kind: "liveness"; readonly rule: string; readonly distinct: number }
  | { readonly kind: "assertion"; readonly steps: number; readonly message: string }
  | { readonly kind: "assumption"; readonly rule: string | null }
  | { readonly kind: "tautology"; readonly rule: string | null }
  | { readonly kind: "runtimeError"; readonly message: string }
  | { readonly kind: "checkFailed"; readonly message: string };

export type ResultKind = ResultState["kind"];

export type TagTone = "default" | "violated" | "pass";

export interface ResultCopy {
  /** Label-style tag, exactly as COPY.md spells it. */
  readonly tag: string;
  readonly tone: TagTone;
  /** One paragraph; inline `code` for identifiers. */
  readonly text: RichText;
  /** What the polite live region says when this state arrives; null for states that need no announcement. */
  readonly announce: string | null;
}

const COUNT = new Intl.NumberFormat("en-US");

export const formatCount = (value: number): string => COUNT.format(value);

const plural = (n: number, one: string, many: string): string => `${COUNT.format(n)} ${n === 1 ? one : many}`;

/** Drops one trailing full stop so "{error}." never reads "..". */
const clause = (text: string): string => text.trim().replace(/\.+$/, "");

/** `ExpectedDefinition` -> `expected definition` (the parser's error codes, read aloud). */
const words = (token: string): string =>
  /^[A-Z][A-Za-z]+$/.test(token) ? token.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase() : token;

/**
 * Splits the checker's parse message ("Could not parse the TLA+ module: ExpectedDefinition at line 4,
 * column 6.") into what went wrong and where. Falls back to the message as it is.
 */
export const parseErrorOf = (
  message: string,
  line: number | null,
  column: number | null,
): { readonly line: number | null; readonly column: number | null; readonly message: string } => {
  const match = /^Could not parse the TLA\+ module:\s*(.*?)\s+at line (\d+),? col(?:umn)? (\d+)\.?$/.exec(message.trim());
  if (match !== null) return { message: words(match[1] ?? ""), line: Number(match[2]), column: Number(match[3]) };
  return { message: clause(message), line, column };
};

/** Steps in a trace of `states` states: the start is not a step. */
export const stepsOf = (states: number): number => Math.max(0, states - 1);

const numberOr = (value: number | null): number => value ?? 0;

/** The state the pane shows, from what the page knows. Order matters: a failed load beats everything. */
export const resultStateOf = (input: ResultInput): ResultState => {
  if (input.assets === "failed") return { kind: "failedEditor", error: input.assetsError };
  if (input.wasm === "failed") return { kind: "failedLoad", error: input.wasmError };
  if (input.checkPhase === "checking") return input.wasm === "ready" ? { kind: "checking", module: input.checkModule } : { kind: "loading" };
  if (input.checkPhase === "failed") return { kind: "checkFailed", message: input.checkFailure };
  if (input.checkPhase === "stopped") return { kind: "stopped", module: input.checkModule };
  if (input.checkPhase === "empty") return { kind: "emptySpec" };
  const result = input.result;
  if (input.checkPhase === "done" && result !== null) return fromSummary(result);
  return input.wasm === "ready" && input.assets === "ready" ? { kind: "notChecked" } : { kind: "loading" };
};

const fromSummary = (result: CheckSummary): ResultState => {
  const steps = stepsOf(result.traceStates);
  const distinct = numberOr(result.distinct);
  const rule = result.violatedName;
  switch (result.status) {
    case "ok":
      return result.symbolicProved
        ? { kind: "proved", k: result.symbolicK }
        : { kind: "passed", distinct, generated: numberOr(result.generated), depth: numberOr(result.depth) };
    case "invariant":
    case "action_property":
      return { kind: "violated", rule: rule ?? "A rule", steps, distinct };
    case "property":
      return { kind: "liveness", rule: rule ?? "A rule", distinct };
    case "deadlock":
      return { kind: "deadlock", steps, distinct };
    case "assertion":
      return { kind: "assertion", steps, message: result.message ?? "" };
    case "assumption":
      return { kind: "assumption", rule };
    case "tautology":
      return { kind: "tautology", rule };
    case "parse_error":
      return { kind: "parseError", ...parseErrorOf(result.message ?? "", result.errorLine, result.errorCol) };
    case "config_error":
      return { kind: "configError", message: result.message ?? "" };
    case "runtime_error":
      return { kind: "runtimeError", message: result.message ?? "" };
    default:
      return { kind: "runtimeError", message: `the checker answered with status ${result.status}` };
  }
};

// ---------------------------------------------------------------------------------------------
// Copy
// ---------------------------------------------------------------------------------------------

/** The tag, the paragraph and the announcement for a state. */
export const resultCopy = (state: ResultState): ResultCopy => {
  switch (state.kind) {
    case "notChecked":
      return {
        tag: "NOT CHECKED",
        tone: "default",
        text: ["Press Check to run the spec in the editor, a TLA+ file that lists steps and rules. Edit it or paste your own. The checker runs in this tab."],
        announce: null,
      };
    case "loading":
      // One state with Check enabled: pressing it now waits for the checker (planCheck's pendingCheck).
      return { tag: "LOADING", tone: "default", text: ["The checker is loading (it is downloaded once). Press Check now and it runs as soon as the checker is in."], announce: null };
    case "failedLoad":
      return {
        tag: "NOT LOADED",
        tone: "default",
        // Plain words; the browser's own message goes to the console (studioService.ts WatchChecker). "Try again" starts a fresh worker.
        text: ["The checker could not start in this tab. Your spec is still in the editor. Try again, or reload the page."],
        announce: "The checker could not start.",
      };
    case "failedEditor":
      // (not in COPY.md) The editor bundle, graph or examples failed: the spec is not in an editor.
      return {
        tag: "NOT LOADED",
        tone: "default",
        text: [`The editor did not load: ${clause(state.error)}. Reload the page to try again.`],
        announce: `The editor did not load: ${clause(state.error)}.`,
      };
    case "checking":
      return { tag: "CHECKING", tone: "default", text: ["Checking ", code(state.module), "."], announce: null };
    // (not in COPY.md) Nothing was sent: there is nothing to check.
    case "emptySpec":
      return { tag: "NOT CHECKED", tone: "default", text: ["The spec is empty. Write or paste a TLA+ spec, then press Check."], announce: "The spec is empty." };
    // (not in COPY.md)
    case "stopped":
      return { tag: "STOPPED", tone: "default", text: ["You stopped the check of ", code(state.module), ". Press Check to run it again."], announce: "Check stopped." };
    case "parseError": {
      const where = state.line === null ? "" : state.column === null ? `Line ${state.line}: ` : `Line ${state.line}, column ${state.column}: `;
      return {
        tag: "PARSE ERROR",
        tone: "default",
        text: [`The spec did not parse. ${where}${clause(state.message)}. Nothing was checked.`],
        announce: `The spec did not parse. ${where}${clause(state.message)}.`,
      };
    }
    case "configError":
      // (not in COPY.md)
      return {
        tag: "CONFIG ERROR",
        tone: "default",
        text: [`The config has a problem: ${clause(state.message)}. Nothing was checked.`],
        announce: `The config has a problem: ${clause(state.message)}.`,
      };
    case "passed":
      return {
        tag: "PASSED",
        tone: "pass",
        text: [
          "No rule was broken. This covers the limits in the Config tab and nothing larger.",
        ],
        announce: `Passed. ${plural(state.distinct, "state", "states")} checked.`,
      };
    case "proved":
      // (not in COPY.md) A symbolic proof that closed.
      return {
        tag: "PASSED",
        tone: "pass",
        text: [
          `Every rule was proved for every step${state.k === null ? "" : ` (k = ${state.k})`}, without listing every state. This covers the limits in the Config tab and nothing larger.`,
        ],
        announce: "Passed. Every rule was proved.",
      };
    case "violated":
      return {
        tag: "VIOLATED",
        tone: "violated",
        text: [
          code(state.rule),
          ` is broken after ${plural(state.steps, "step", "steps")}. The trace below shows those steps, and it is the shortest one.`,
        ],
        announce: `${state.rule} is broken after ${plural(state.steps, "step", "steps")}.`,
      };
    case "deadlock":
      // (not in COPY.md)
      return {
        tag: "DEADLOCK",
        tone: "violated",
        text: [
          `After ${plural(state.steps, "step", "steps")} no step can run any more, which the checker calls a deadlock. The trace below shows those steps, and it is the shortest one.`,
        ],
        announce: `Deadlock after ${plural(state.steps, "step", "steps")}.`,
      };
    case "liveness":
      // (not in COPY.md) A rule that says something eventually happens.
      return {
        tag: "VIOLATED",
        tone: "violated",
        text: [
          code(state.rule),
          " is broken: the trace below can go on forever without it happening.",
        ],
        announce: `${state.rule} is broken.`,
      };
    case "assertion":
      // (not in COPY.md)
      return {
        tag: "VIOLATED",
        tone: "violated",
        text: [
          "An ",
          code("Assert"),
          ` in the spec failed after ${plural(state.steps, "step", "steps")}${state.message === "" ? "" : `: ${clause(state.message)}`}.`,
        ],
        announce: `An Assert failed after ${plural(state.steps, "step", "steps")}.`,
      };
    case "assumption":
      // (not in COPY.md)
      return {
        tag: "VIOLATED",
        tone: "violated",
        text:
          state.rule === null
            ? ["An ", code("ASSUME"), " in the spec is false. Nothing was checked."]
            : [code(state.rule), ", an ", code("ASSUME"), " in the spec, is false. Nothing was checked."],
        announce: state.rule === null ? "An ASSUME in the spec is false." : `${state.rule}, an ASSUME in the spec, is false.`,
      };
    case "tautology":
      // (not in COPY.md)
      return {
        tag: "ALWAYS TRUE",
        tone: "default",
        text:
          state.rule === null
            ? ["A property in the Config tab is true in every state, so checking it tells you nothing."]
            : [code(state.rule), " is true in every state, so checking it tells you nothing."],
        announce: "A property is true in every state.",
      };
    case "runtimeError":
      // (not in COPY.md)
      return {
        tag: "ERROR",
        tone: "default",
        text: [`The check stopped with an error: ${clause(state.message)}.`],
        announce: `The check stopped with an error: ${clause(state.message)}.`,
      };
    case "checkFailed":
      // (not in COPY.md) The worker threw or crashed mid-check.
      return {
        tag: "ERROR",
        tone: "default",
        text: [`The checker stopped before it finished: ${clause(state.message)}. Your spec is still in the editor.`],
        announce: `The checker stopped before it finished: ${clause(state.message)}.`,
      };
  }
};

/** One example of every state, for tests and the review matrix. */
export const SAMPLE_STATES: ReadonlyArray<ResultState> = [
  { kind: "notChecked" },
  { kind: "loading" },
  { kind: "failedLoad", error: "tiger-tla worker error: failed to load /worker.js" },
  { kind: "failedEditor", error: "/editor.bundle.js: could not be downloaded" },
  { kind: "checking", module: "Oversell" },
  { kind: "stopped", module: "Oversell" },
  { kind: "emptySpec" },
  { kind: "parseError", line: 4, column: 6, message: "expected definition" },
  { kind: "configError", message: "The constant parameter Buyers is not assigned a value by the configuration file." },
  { kind: "passed", distinct: 14, generated: 15, depth: 5 },
  { kind: "proved", k: 2 },
  { kind: "violated", rule: "NoOversell", steps: 4, distinct: 12 },
  { kind: "deadlock", steps: 3, distinct: 9 },
  { kind: "liveness", rule: "EventuallyDone", distinct: 9 },
  { kind: "assertion", steps: 2, message: "Assertion failed" },
  { kind: "assumption", rule: "ValidConstants" },
  { kind: "tautology", rule: "AlwaysTrue" },
  { kind: "runtimeError", message: "TLC threw an unexpected exception" },
  { kind: "checkFailed", message: "tiger-tla worker error: out of memory" },
];
