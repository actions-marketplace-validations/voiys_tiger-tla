/**
 * The playground's trace and graph words, pure: column order from the spec, the one counter ("Start",
 * "Step n of N"), what the polite region says at a step, the line above a trace and the graph's summary.
 * DOM-free: the page's views, the Studio and the tests import it.
 */
import { GRAPH_BEFORE, STEP_THROUGH } from "./copy.ts";
import { formatCount, stepsOf, type ResultState } from "./states.ts";

export interface TraceRow {
  /** The action that led here; null for the start. */
  readonly action: string | null;
  readonly values: Readonly<Record<string, string>>;
}

export interface TraceData {
  readonly vars: ReadonlyArray<string>;
  readonly rows: ReadonlyArray<TraceRow>;
  /** 0-based row the trace loops back to (liveness), or null. */
  readonly loopTo: number | null;
}

/** What the last row of a trace breaks (it is marked), and how the announcement says it. */
export interface BrokenAt {
  readonly rule: string;
  readonly said: string;
}

/**
 * The trace table's columns in the order the spec declares them (`VARIABLES stock, step, ...`), so
 * the author's first variable comes first. Variables the declaration does not name keep the checker's
 * order, after the declared ones.
 */
export const declaredOrder = (tla: string, vars: ReadonlyArray<string>): ReadonlyArray<string> => {
  const declared: Array<string> = [];
  const pattern = /^\s*VARIABLES?\b([\s\S]*?)(?=^\s*$|^\s*[A-Za-z_][A-Za-z0-9_]*(?:\([^)]*\))?\s*==|^\s*(?:CONSTANTS?|VARIABLES?|ASSUME|EXTENDS)\b|^={4,})/gm;
  for (const match of tla.matchAll(pattern)) {
    const body = (match[1] ?? "").replace(/\\\*.*$/gm, "").replace(/\(\*[\s\S]*?\*\)/g, "");
    for (const name of body.split(/[\s,]+/)) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) declared.push(name);
  }
  const known = new Set(vars);
  const first = declared.filter((name, index) => known.has(name) && declared.indexOf(name) === index);
  return [...first, ...vars.filter((name) => !first.includes(name))];
};

/** The body of a top-level definition `name == ...` (its indented continuation lines included), or null. */
const definitionBody = (tla: string, name: string): string | null => {
  const lines = tla.split("\n");
  const head = new RegExp(`^${name}(?:\\([^)]*\\))?\\s*==(.*)$`);
  for (let index = 0; index < lines.length; index += 1) {
    const match = head.exec(lines[index] ?? "");
    if (match === null) continue;
    const body = [match[1] ?? ""];
    for (let next = index + 1; next < lines.length && /^\s+\S/.test(lines[next] ?? ""); next += 1) body.push(lines[next] ?? "");
    return body.join("\n").replace(/\\\*.*$/gm, "");
  }
  return null;
};

/**
 * The variables a rule reads, following the definitions it uses two levels down
 * (`CacheNotStale == Quiet => ...` reads Quiet's variables too).
 */
export const ruleVariables = (tla: string, rule: string, vars: ReadonlyArray<string>): ReadonlyArray<string> => {
  const known = new Set(vars);
  const found = new Set<string>();
  let frontier = [rule];
  for (let depth = 0; depth < 3 && frontier.length > 0; depth += 1) {
    const next: Array<string> = [];
    for (const name of frontier) {
      const body = definitionBody(tla, name);
      if (body === null) continue;
      for (const word of body.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []) {
        if (known.has(word)) found.add(word);
        else if (word !== name && /^[A-Z]/.test(word)) next.push(word);
      }
    }
    frontier = next;
  }
  return vars.filter((name) => found.has(name));
};

/** Table columns: the broken rule's variables first, then the rest, each group in declared order. */
export const columnOrder = (tla: string, vars: ReadonlyArray<string>, rule: string | null): ReadonlyArray<string> => {
  const declared = declaredOrder(tla, vars);
  if (rule === null) return declared;
  const inRule = new Set(ruleVariables(tla, rule, vars));
  return [...declared.filter((name) => inRule.has(name)), ...declared.filter((name) => !inRule.has(name))];
};

/** "Start" for the first row, then "Step n of N": the one counter (COPY.md, Fig 1 plate). */
export const positionText = (step: number, rows: number): string =>
  step === 0 ? "Start" : `Step ${formatCount(step)} of ${formatCount(stepsOf(rows))}`;

/** What the polite region says when the reader moves to `step`. */
export const stepAnnouncement = (input: { readonly trace: TraceData; readonly brokenAt: BrokenAt | null }, step: number): string => {
  const row = input.trace.rows[step];
  if (row === undefined) throw new Error(`playground: no trace row ${step}`);
  const position = positionText(step, input.trace.rows.length);
  const last = step === input.trace.rows.length - 1;
  const what = row.action === null ? position : `${position}: ${row.action}`;
  return last && input.brokenAt !== null ? `${what}, ${input.brokenAt.said}.` : `${what}.`;
};

/**
 * The line above a trace. The verdict a few lines up already names the rule and the step count, so this
 * only says what the stepper is for.
 */
export const traceLead = (state: ResultState): string | null => {
  switch (state.kind) {
    case "violated":
    case "deadlock":
    case "liveness":
    case "assertion":
      return STEP_THROUGH;
    default:
      return null;
  }
};

/** Play / Pause / Replay (Replay when the last step is showing), as on the figures. */
export const playLabel = (playing: boolean, atEnd: boolean): "Play" | "Pause" | "Replay" => (playing ? "Pause" : atEnd ? "Replay" : "Play");

/**
 * A TLA+ value split where it may wrap: after `@@` and after a comma, never inside `alice :> 1`.
 * Each piece is unbreakable; the spaces between pieces are the only break points.
 */
export const valuePieces = (value: string): ReadonlyArray<string> => value.split(/(?<=@@|,) /);

/** "States", as the result pane counts them and the docs define them: one word for one thing on this page. */
const statesFound = (n: number): string => `${formatCount(n)} ${n === 1 ? "state" : "states"}`;

/** The text summary above the drawing (the brief's words for a broken rule; the rest not in COPY.md). */
export const graphSummary = (input: {
  readonly state: ResultState;
  readonly distinct: number | null;
  readonly drawn: boolean;
  readonly hasPath: boolean;
  /** The run was symbolic: it proves or refutes with a solver and lists no states. */
  readonly symbolic?: boolean;
}): string => {
  if (input.drawn && input.distinct !== null) {
    if (input.hasPath) return `${statesFound(input.distinct)} found. The highlighted path is the shortest one that breaks the rule.`;
    if (input.state.kind === "passed" || input.state.kind === "proved") return `${statesFound(input.distinct)} found. None of them breaks a rule.`;
    return `${statesFound(input.distinct)} found.`;
  }
  switch (input.state.kind) {
    case "notChecked":
    case "loading":
    case "checking":
      return GRAPH_BEFORE;
    default:
      // (not in COPY.md) A symbolic run did check the spec: it just keeps no states to draw.
      if (input.symbolic === true && (input.state.kind === "passed" || input.state.kind === "proved" || input.state.kind === "violated" || input.state.kind === "deadlock" || input.state.kind === "liveness"))
        return "Nothing to draw: a symbolic run checks with a solver and lists no states.";
      return "Nothing to draw: the spec was not checked.";
  }
};
