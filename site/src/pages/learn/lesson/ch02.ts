/**
 * Chapter 2's lesson: one ticket, two buyers. Data and pure word functions; DOM-free.
 *
 * Every number and every order the reader sees is read from the check result in hand (the run, the
 * graph, the state count). The script holds the words, the places a line is written, the candidates and
 * the goal. The goal mirrors CHAPTER_02.challenge.verify: it judges the behaviour, never the text of a
 * line, so a different correct fix passes (ch02.test.ts runs every row of the brief's table).
 */
import { LEARN_CHAPTER_SLUGS, type WasmCheckResult } from "../../../contracts.ts";
import { CHAPTER_02 } from "../chapters/ch02.ts";
import { specTla, unquote } from "../engine/spec.ts";
import { allStates, cfgChecksInvariant, checkerSummary, hasCompleteGraph, intOf, reachableStates } from "../engine/verify.ts";
import { counterexampleOf, movesFrom, type Run, type Vars } from "./runs.ts";
import type { LessonScript, Outcome } from "./script.ts";

const SLUG = "02-nondeterminism";
const RULE = "NeverOversold";
const BUYERS = ["alice", "bob"] as const;
type Buyer = (typeof BUYERS)[number];
const NAME: Readonly<Record<Buyer, string>> = { alice: "Alice", bob: "Bob" };

const nextHref = (): string => {
  const at = LEARN_CHAPTER_SLUGS.indexOf(SLUG);
  const next = LEARN_CHAPTER_SLUGS[at + 1];
  if (at === -1 || next === undefined) throw new Error(`[lesson] no chapter after ${SLUG}`);
  return `/learn/${next}`;
};

const status = (vars: Vars, who: Buyer): string => unquote(vars[who]);
/** A count as the page prints it: the checker's "-1" with a real minus sign (U+2212), as the drawing prints it. */
export const shownCount = (value: string): string => value.replace(/^-(?=\d)/, "\u2212");
const count = (vars: Vars): string => {
  const value = vars.tickets;
  if (value === undefined) throw new Error(`[lesson] state has no tickets: ${JSON.stringify(vars)}`);
  return shownCount(value);
};
const buyerOf = (action: string | null): Buyer => {
  if (action !== null && action.startsWith("Alice")) return "alice";
  if (action !== null && action.startsWith("Bob")) return "bob";
  throw new Error(`[lesson] step ${JSON.stringify(action)} belongs to neither buyer`);
};
const lastOf = (run: Run): Run["steps"][number] => {
  const last = run.steps[run.steps.length - 1];
  if (last === undefined) throw new Error("[lesson] empty run");
  return last;
};
const beforeLast = (run: Run): Run["steps"][number] => {
  const step = run.steps[run.steps.length - 2];
  if (step === undefined) throw new Error("[lesson] the run has no step before its last state");
  return step;
};

/** "{Winner} buys first. {Loser} can't buy at {count}." Checked against the graph: the loser really has no Buy step there. */
const winnerSentence = (run: Run, graph: WasmCheckResult): string => {
  const last = lastOf(run);
  const winners = BUYERS.filter((who) => status(last.vars, who) === "done");
  const winner = winners[0];
  const loser = BUYERS.find((who) => who !== winner);
  if (winners.length !== 1 || winner === undefined || loser === undefined) throw new Error(`[lesson] expected one buyer done at the end of the run, got ${JSON.stringify(last.vars)}`);
  const buy = `${NAME[loser]}Buys`;
  if (movesFrom(graph, last.vars).includes(buy)) throw new Error(`[lesson] the graph still has ${buy} after ${NAME[winner]} bought; the sentence would be false`);
  return `${NAME[winner]} buys first. ${NAME[loser]} can't buy at ${count(last.vars)}.`;
};

const doneBy = (who: Buyer) => (vars: Vars): boolean => status(vars, who) === "done" && BUYERS.every((other) => other === who || status(vars, other) !== "done");

const SPEC_TLA = specTla(CHAPTER_02.starterSpec);
const CFG = CHAPTER_02.starterSpec.cfg;

/** The goal, as the behaviour wanted (mirrors CHAPTER_02.challenge.verify, in the same order). */
const judge = (res: WasmCheckResult, cfg: string): Outcome => {
  if (res.status === "parse_error" || res.status === "config_error") return { kind: "unreadable", message: res.message ?? checkerSummary(res) };
  if (!cfgChecksInvariant(cfg, RULE)) return { kind: "forbidden", sentence: `The config has to keep INVARIANT ${RULE}, or ttla is not testing the rule.` };
  if (res.status === "invariant") return { kind: "breaks", run: counterexampleOf(res) };
  if (!hasCompleteGraph(res)) return { kind: "error", message: res.message ?? checkerSummary(res) };
  const states = allStates(res);
  const reach = [...reachableStates(res)];
  const init = res.graph?.init_indices ?? [];
  const start = states[init[0] ?? -1];
  if (init.length !== 1 || start === undefined || intOf(start.tickets) !== 1 || BUYERS.some((who) => status(start, who) !== "browsing")) {
    return { kind: "forbidden", sentence: "The start changed. Keep it as it was: one ticket and both buyers browsing." };
  }
  const oversold = states.find((state) => !(intOf(state.tickets) >= 0));
  if (oversold !== undefined) return { kind: "forbidden", sentence: `ttla reached a count of ${count(oversold)}. The count must never go below zero.` };
  const reachable = reach.map((index) => states[index] ?? {});
  if (reachable.some((state) => BUYERS.every((who) => status(state, who) === "done"))) {
    return { kind: "forbidden", sentence: "Both buyers can still end up with a ticket, and there is only one." };
  }
  for (const who of BUYERS) if (!reachable.some((state) => status(state, who) === "done")) return { kind: "starves", who: NAME[who] };
  return { kind: "solved", states: res.distinct ?? reach.length };
};

const outcomeSay = (outcome: Outcome, line: string): string => {
  switch (outcome.kind) {
    case "breaks": {
      const candidate = SCRIPT.candidates.find((entry) => entry.text === line.trim().replace(/\s+/g, " "));
      if (candidate?.breaks !== undefined) return candidate.breaks(outcome.run);
      const last = lastOf(outcome.run);
      return `${NAME[buyerOf(last.action)]} bought at ${count(beforeLast(outcome.run).vars)}. Your condition allowed it, and the count is ${count(last.vars)}.`;
    }
    case "starves":
      return `No ticket is sold twice, but ${outcome.who} can never buy the one ticket.`;
    case "forbidden":
      return outcome.sentence;
    case "unreadable":
      return "ttla could not read that line.";
    case "error":
      return "ttla could not check that line.";
    case "solved":
      throw new Error("[lesson] a solved answer has its own screen");
  }
};

const BOB_BUYS: ReadonlyArray<{ readonly text: string; readonly mark?: "new" }> = [
  { text: "BobBuys ==" },
  { text: '  /\\ bob = "buying"' },
  { text: "  /\\ tickets > 0", mark: "new" },
  { text: "  /\\ tickets' = tickets - 1" },
];

export const SCRIPT: LessonScript = {
  slug: SLUG,
  figure: { id: "ticket", label: "The drawing of the run on screen. Arrow keys step through it." },
  nextHref: nextHref(),
  title: "One ticket left. Alice and Bob both want it.",
  spec: { file: `${CHAPTER_02.starterSpec.moduleName}.tla`, tla: SPEC_TLA, cfg: CFG, deadlock: CHAPTER_02.starterSpec.checkOptions.deadlock },
  rule: { code: `${RULE} == tickets >= 0`, meaning: "The rule: the count must never go below zero." },
  slots: {
    bob: { anchor: 'BobBuys ==\n  /\\ bob = "buying"\n', prefix: "  /\\ ", action: "BobBuys" },
    alice: { anchor: 'AliceBuys ==\n  /\\ alice = "buying"\n', prefix: "  /\\ ", action: "AliceBuys" },
  },
  lines: { bob: { slot: "bob", text: "tickets > 0" } },
  blank: "alice",
  candidates: [
    { text: "tickets >= 0", breaks: (run) => `${count(beforeLast(run).vars)} passes your test. Taking one leaves ${count(lastOf(run).vars)}.` },
    { text: "tickets > 0" },
    { text: "tickets > 1" },
  ],
  beats: [
    {
      id: "start",
      lines: [],
      run: { kind: "none" },
      after: { say: () => "", lines: { before: [{ text: `${RULE} == tickets >= 0` }], after: [] }, task: "The rule: the count must never go below zero." },
      primary: { label: "Run the sale", to: "sale" },
    },
    {
      id: "sale",
      lines: [],
      run: { kind: "counterexample" },
      after: {
        claim: "run",
        say: ({ run }) => `ttla found this run. It breaks the rule at step ${run.steps.length - 1}: the count is ${count(lastOf(run).vars)}.`,
        ask: "What if Bob checks again as he buys?",
        lines: { before: BOB_BUYS, after: [] },
        note: '/\\ means "and". Both conditions have to hold now.',
      },
      primary: { label: "Try it for Bob", to: "bob" },
      offersFix: true,
    },
    {
      id: "bob",
      lines: ["bob"],
      run: { kind: "example", prefer: ["AliceChecks", "BobChecks", "AliceBuys"], goal: doneBy("alice") },
      after: { claim: "example", say: ({ run, results }) => winnerSentence(run, results[results.length - 1] ?? fail("no graph")), task: "Does it hold the other way round?" },
      primary: { label: "Let Bob buy first", to: "other" },
      offersFix: true,
    },
    {
      id: "other",
      lines: ["bob"],
      run: { kind: "replay" },
      after: {
        claim: "run",
        say: ({ run }) => `ttla found another order. Now ${NAME[buyerOf(lastOf(run).action)]} buys the ticket that isn't there.`,
        lines: { before: [{ text: "AliceBuys ==" }, { text: '  /\\ alice = "buying"' }], blank: "alice", after: [{ text: "  /\\ tickets' = tickets - 1" }] },
        task: "What must be true when Alice buys?",
      },
      primary: { label: "Check my change" },
      offersFix: true,
    },
    {
      id: "answer",
      lines: ["bob"],
      run: { kind: "answer" },
      after: {
        claim: "run",
        say: () => "",
        lines: { before: [{ text: "AliceBuys ==" }, { text: '  /\\ alice = "buying"' }], blank: "alice", after: [{ text: "  /\\ tickets' = tickets - 1" }] },
        task: "What must be true when Alice buys?",
      },
      primary: { label: "Check my change" },
      offersFix: true,
    },
  ],
  demo: { from: "bob", line: "tickets > 0" },
  widestValues: { tickets: "-1", alice: '"browsing"', bob: '"browsing"' },
  values: (vars) => [
    { name: "tickets", value: count(vars), bad: !(intOf(vars.tickets) >= 0) },
    ...BUYERS.map((who) => ({ name: who, value: status(vars, who), bad: false })),
  ],
  canonical: [
    {
      action: "AliceChecks",
      before: { alice: '"browsing"', bob: '"browsing"', tickets: "1" },
      after: { alice: '"buying"', bob: '"browsing"', tickets: "1" },
      line: `  /\\ alice' = "buying"`,
      caption: "Alice saw a ticket. Looking didn't reserve it.",
    },
    {
      action: "BobChecks",
      before: { alice: '"buying"', bob: '"browsing"', tickets: "1" },
      after: { alice: '"buying"', bob: '"buying"', tickets: "1" },
      line: "  /\\ UNCHANGED <<tickets, alice>>",
      caption: "Bob saw it too. Still one left.",
    },
    {
      action: "AliceBuys",
      before: { alice: '"buying"', bob: '"buying"', tickets: "1" },
      after: { alice: '"done"', bob: '"buying"', tickets: "0" },
      line: "  /\\ tickets' = tickets - 1",
      caption: "Alice bought it. The mark ' means the count after this step.",
    },
    {
      action: "BobBuys",
      before: { alice: '"done"', bob: '"buying"', tickets: "0" },
      after: { alice: '"done"', bob: '"done"', tickets: "-1" },
      line: '  /\\ bob = "buying"',
      caption: "Bob was ready. That is all his Buy step asked.",
    },
  ],
  stepLine: (action) => {
    switch (action) {
      case "AliceChecks":
        return `  /\\ alice' = "buying"`;
      case "BobChecks":
        return `  /\\ bob' = "buying"`;
      case "AliceBuys":
      case "BobBuys":
        return "  /\\ tickets' = tickets - 1";
      default:
        throw new Error(`[lesson] no line for step ${action}`);
    }
  },
  stepSentence: (action, before, after) => {
    const who = NAME[buyerOf(action)];
    if (action.endsWith("Checks")) return `${who} checked the count (${count(before)}) and started buying.`;
    if (action.endsWith("Buys")) return `${who} bought. The count went from ${count(before)} to ${count(after)}.`;
    throw new Error(`[lesson] no sentence for step ${action}`);
  },
  judge,
  outcomeSay,
  final: {
    prefer: [
      ["AliceChecks", "BobChecks", "BobBuys"],
      ["AliceChecks", "BobChecks", "AliceBuys"],
    ],
    goal: [doneBy("bob"), doneBy("alice")],
    say: winnerSentence,
    checked: (states) => `ttla tried every order: the rule holds in all ${states} states.`,
    solved: "Either buyer can get the ticket. They can't both.",
    limits: (run) => {
      const last = lastOf(run);
      const loser = BUYERS.find((who) => status(last.vars, who) !== "done") ?? fail("no loser");
      return `That covers two buyers and one ticket. The buyer who loses stays "${status(last.vars, loser)}": we didn't check for getting stuck.`;
    },
    swap: "Swap buyers",
  },
  emptyBlank: "Type a condition in the blank, or pick one.",
  oneLine: "Keep it to one line.",
  pick: "Pick a condition",
  fix: "Show the fix",
};

function fail(what: string): never {
  throw new Error(`[lesson] ${what}`);
}
