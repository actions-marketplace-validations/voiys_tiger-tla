/**
 * Chapter 7 — Real-World Protocols: Two-Phase Commit (`TwoPhaseCommit`). Owned by P-03b.
 * Specs transcribed verbatim from refs/motion-and-curriculum-blueprint.md §4.
 * Module scope is DOM-free (the Edge Worker imports it via chapters/index.ts).
 */
import type { LearnChapterDef } from "../../../contracts.ts";
import {
  BLANK,
  cfgHas,
  checkerProblem,
  defineSpec,
  definitionBody,
  specSource,
  squash,
  stripTlaComments,
  type SpecRow,
} from "../engine/source.ts";
import { outgoingEdges, parseFunctionValue, unquote } from "../engine/spec.ts";
import { allStates, reachableStates } from "../engine/verify.ts";

const CONSISTENT_BODY =
  /^\\A\s*r1\s*,\s*r2\s*\\in\s*RMs\s*:\s*~\s*\(\s*rmState\[r1\]\s*=\s*"committed"\s*\/\\\s*rmState\[r2\]\s*=\s*"aborted"\s*\)$/;

const CFG = 'CONSTANT RMs = {"rm1", "rm2", "rm3"}\nINIT Init\nNEXT Next\nINVARIANT Consistent\nCHECK_DEADLOCK FALSE\n';

const before: ReadonlyArray<SpecRow> = [
  ["header", "---- MODULE TwoPhaseCommit ----", "This file is called TwoPhaseCommit."],
  ["constant", "CONSTANT RMs", "RMs is the set of databases. The config file fills it in.", { vars: ["RMs"] }],
  [
    "variables",
    "VARIABLES rmState, tmState, prepared, msgs",
    "Four things can change: rmState, tmState, prepared and msgs.",
    { vars: ["rmState", "tmState", "prepared", "msgs"] },
  ],
  BLANK,
  ["init", "Init ==", "At the start:", { action: "Init" }],
  [
    "init",
    '  /\\ rmState = [r \\in RMs |-> "working"]',
    "  every database is working.",
    { action: "Init", vars: ["rmState"] },
  ],
  ["init", '  /\\ tmState = "init"', '  tmState is "init": the coordinator has not decided.', { action: "Init", vars: ["tmState"] }],
  ["init", "  /\\ prepared = {}", "  prepared is empty: the coordinator has no promises yet.", { action: "Init", vars: ["prepared"] }],
  ["init", "  /\\ msgs = {}", "  msgs is empty: no message has been sent.", { action: "Init", vars: ["msgs"] }],
  BLANK,
  ["action_header", "Prepare(r) ==", "The step Prepare, for a database r:", { action: "Prepare" }],
  ["guard", '  /\\ rmState[r] = "working"', "  r has to be working.", { action: "Prepare", vars: ["rmState"] }],
  [
    "update",
    "  /\\ rmState' = [rmState EXCEPT ![r] = \"prepared\"]",
    "  Afterwards r is prepared. The other databases are as they were.",
    { action: "Prepare", vars: ["rmState"] },
  ],
  [
    "update",
    '  /\\ msgs\' = msgs \\cup {[type |-> "prepared", rm |-> r]}',
    '  Afterwards msgs also holds a "prepared" message from r.',
    { action: "Prepare", vars: ["msgs"] },
  ],
  [
    "frame",
    "  /\\ UNCHANGED <<tmState, prepared>>",
    "  tmState and prepared stay unchanged.",
    { action: "Prepare", vars: ["tmState", "prepared"] },
  ],
  BLANK,
  ["action_header", "CrashAbort(r) ==", "The step CrashAbort, for a database r that fails:", { action: "CrashAbort" }],
  [
    "guard",
    '  /\\ rmState[r] = "working"',
    "  r has to be working.",
    { action: "CrashAbort", vars: ["rmState"] },
  ],
  [
    "update",
    "  /\\ rmState' = [rmState EXCEPT ![r] = \"aborted\"]",
    "  Afterwards r is aborted. The other databases are as they were.",
    { action: "CrashAbort", vars: ["rmState"] },
  ],
  [
    "frame",
    "  /\\ UNCHANGED <<tmState, prepared, msgs>>",
    "  tmState, prepared and msgs stay unchanged.",
    { action: "CrashAbort", vars: ["tmState", "prepared", "msgs"] },
  ],
  BLANK,
  ["action_header", "ReceivePrepared(r) ==", "The step ReceivePrepared, for a database r:", { action: "ReceivePrepared" }],
  [
    "guard",
    '  /\\ tmState = "init"',
    '  tmState has to be "init".',
    { action: "ReceivePrepared", vars: ["tmState"] },
  ],
  [
    "guard",
    '  /\\ [type |-> "prepared", rm |-> r] \\in msgs',
    '  A "prepared" message from r has to be in msgs.',
    { action: "ReceivePrepared", vars: ["msgs"] },
  ],
  [
    "update",
    "  /\\ prepared' = prepared \\cup {r}",
    "  Afterwards prepared also holds r.",
    { action: "ReceivePrepared", vars: ["prepared"] },
  ],
  [
    "frame",
    "  /\\ UNCHANGED <<rmState, tmState, msgs>>",
    "  rmState, tmState and msgs stay unchanged.",
    { action: "ReceivePrepared", vars: ["rmState", "tmState", "msgs"] },
  ],
  BLANK,
  ["action_header", "Commit ==", "The step Commit, taken by the coordinator:", { action: "Commit" }],
  ["guard", '  /\\ tmState = "init"', '  tmState has to be "init".', { action: "Commit", vars: ["tmState"] }],
];

const starterCommitGuard: SpecRow = [
  "guard",
  "  /\\ prepared # {}",
  "  prepared must not be empty: one promise is enough.",
  { action: "Commit", vars: ["prepared"] },
];

const fixedCommitGuard: SpecRow = [
  "guard",
  "  /\\ prepared = RMs",
  "  prepared has to hold every database in RMs.",
  { action: "Commit", vars: ["prepared"] },
];

const after: ReadonlyArray<SpecRow> = [
  ["update", '  /\\ tmState\' = "committed"', '  Afterwards tmState is "committed".', { action: "Commit", vars: ["tmState"] }],
  [
    "update",
    '  /\\ msgs\' = msgs \\cup {[type |-> "commit"]}',
    '  Afterwards msgs also holds a "commit" message, meant for every database.',
    { action: "Commit", vars: ["msgs"] },
  ],
  [
    "frame",
    "  /\\ UNCHANGED <<rmState, prepared>>",
    "  rmState and prepared stay unchanged.",
    { action: "Commit", vars: ["rmState", "prepared"] },
  ],
  BLANK,
  ["action_header", "Abort ==", "The step Abort, taken by the coordinator:", { action: "Abort" }],
  ["guard", '  /\\ tmState = "init"', '  tmState has to be "init".', { action: "Abort", vars: ["tmState"] }],
  ["update", '  /\\ tmState\' = "aborted"', '  Afterwards tmState is "aborted".', { action: "Abort", vars: ["tmState"] }],
  [
    "update",
    '  /\\ msgs\' = msgs \\cup {[type |-> "abort"]}',
    '  Afterwards msgs also holds an "abort" message, meant for every database.',
    { action: "Abort", vars: ["msgs"] },
  ],
  [
    "frame",
    "  /\\ UNCHANGED <<rmState, prepared>>",
    "  rmState and prepared stay unchanged.",
    { action: "Abort", vars: ["rmState", "prepared"] },
  ],
  BLANK,
  ["action_header", "ReceiveDecision(r) ==", "The step ReceiveDecision, for a database r:", { action: "ReceiveDecision" }],
  [
    "guard",
    '  \\/ /\\ [type |-> "commit"] \\in msgs',
    '  Either a "commit" message is in msgs,',
    { action: "ReceiveDecision", vars: ["msgs"] },
  ],
  [
    "update",
    "     /\\ rmState' = [rmState EXCEPT ![r] = \"committed\"]",
    "    and afterwards r is committed,",
    { action: "ReceiveDecision", vars: ["rmState"] },
  ],
  [
    "frame",
    "     /\\ UNCHANGED <<tmState, prepared, msgs>>",
    "    and tmState, prepared and msgs stay unchanged.",
    { action: "ReceiveDecision", vars: ["tmState", "prepared", "msgs"] },
  ],
  [
    "guard",
    '  \\/ /\\ [type |-> "abort"] \\in msgs',
    '  Or an "abort" message is in msgs,',
    { action: "ReceiveDecision", vars: ["msgs"] },
  ],
  [
    "guard",
    '     /\\ rmState[r] # "committed"',
    "    and r is not committed,",
    { action: "ReceiveDecision", vars: ["rmState"] },
  ],
  [
    "update",
    "     /\\ rmState' = [rmState EXCEPT ![r] = \"aborted\"]",
    "    and afterwards r is aborted,",
    { action: "ReceiveDecision", vars: ["rmState"] },
  ],
  [
    "frame",
    "     /\\ UNCHANGED <<tmState, prepared, msgs>>",
    "    and tmState, prepared and msgs stay unchanged.",
    { action: "ReceiveDecision", vars: ["tmState", "prepared", "msgs"] },
  ],
  BLANK,
  ["next", "Next ==", "Every step is one of these:"],
  ["next", "  \\/ Commit \\/ Abort", "  Commit or Abort,"],
  [
    "next",
    "  \\/ \\E r \\in RMs : Prepare(r) \\/ CrashAbort(r) \\/ ReceivePrepared(r) \\/ ReceiveDecision(r)",
    "  or Prepare, CrashAbort, ReceivePrepared or ReceiveDecision for some database r in RMs.",
  ],
  BLANK,
  ["invariant", "Consistent ==", "The rule Consistent says:", { rule: "Consistent" }],
  [
    "invariant",
    '  \\A r1, r2 \\in RMs : ~(rmState[r1] = "committed" /\\ rmState[r2] = "aborted")',
    "  for any two databases r1 and r2: r1 is not committed while r2 is aborted.",
    { rule: "Consistent", vars: ["rmState"] },
  ],
  ["footer", "====", "End of the file."],
];

export const TPC_STARTER_SPEC = defineSpec(
  {
    id: "ch07-two-phase-commit-starter",
    moduleName: "TwoPhaseCommit",
    title: "TwoPhaseCommit.tla",
    summary: "The coordinator commits after one promise, so one database can save while another gives up.",
    cfg: CFG,
    checkOptions: { deadlock: false },
  },
  [...before, starterCommitGuard, ...after],
);

export const TPC_FIXED_SPEC = defineSpec(
  {
    id: "ch07-two-phase-commit-fixed",
    moduleName: "TwoPhaseCommit",
    title: "TwoPhaseCommit.tla (fixed)",
    summary: "The coordinator commits only when every database has promised, so all of them end the same way.",
    cfg: CFG,
    checkOptions: { deadlock: false },
  },
  [...before, fixedCommitGuard, ...after],
);

/** CrashAbort as the chapter gives it: the fix must leave the fault in place. */
const STARTER_CRASH_ABORT = definitionBody(stripTlaComments(specSource(TPC_STARTER_SPEC)), "CrashAbort") ?? "";

export const CHAPTER_07: LearnChapterDef = {
  index: 7,
  slug: "07-protocols",
  title: "All or nothing",
  subtitle: "Messages that arrive late or never, a database that gives up, and one rule: all of them save or none do.",
  description: "Two-phase commit in TLA+: the checker finds the order of late messages and failures in which one database saves and another gives up.",
  estimatedMinutes: 20,
  toyName: "Three databases that must all agree",
  prerequisites: [
    "01-states",
    "02-nondeterminism",
    "03-invariants",
    "04-sets-functions",
    "05-deadlock",
    "06-liveness",
  ],
  conceptsIntroduced: [
    "[type |-> \"commit\"] is a record: named values kept together",
    "{} is the empty set",
    "# means not equal",
    "~ means not",
    "a set of messages that only grows stands in for a network",
    "a failure is written as one more step",
  ],
  directAnswerLead:
    "One change has to be saved in three databases: in all of them or in none. The coordinator, the program in charge, tells them to save as soon as one database says it is ready, so one can save while another gives up.",
  narrativeSections: [
    {
      heading: "The plan",
      paragraphs: [
        "The three databases are rm1, rm2 and rm3. RM is short for resource manager, the usual name for a database that takes part in a plan like this. Each one starts out `\"working\"`.",
        "A database then does one of two things. It prepares: it promises it can save the change, and sends a message saying so. Or it gives up, which the spec calls `\"aborted\"`.",
        "The coordinator collects the promises and sends one decision to everybody: commit, which means save for good, or abort, which means throw the change away. The plan is called two-phase commit: first the promises, then the decision. `tmState` is where the coordinator keeps its decision (TM is short for transaction manager, another name for the coordinator).",
        "The rule is `Consistent`, on lines 54 and 55. `~` means not. So it reads: for any two databases `r1` and `r2`, it is not true that `r1` is committed and `r2` is aborted. In short, no database saves the change while another has thrown it away.",
      ],
    },
    {
      heading: "Messages",
      paragraphs: [
        "A message is a record: a few named values kept together, like a dict in Python or an object in JavaScript. `[type |-> \"prepared\", rm |-> r]` has two of them, `type` and `rm`.",
        "`msgs` is the set of every message sent so far. It starts empty, which is written `{}`. Sending adds a message: `msgs' = msgs \\cup {m}`. Nothing is ever taken out.",
        "A step that receives a message only asks whether the message is in `msgs`. Nothing says when a step happens, so it may happen at once, much later, more than once or never. That gives you a network that delays, repeats and loses messages, and you did not have to write one.",
      ],
      callout: {
        kind: "tip",
        text: "A set of messages that only grows is the usual way to describe a network in TLA+.",
      },
    },
    {
      heading: "A failure is one more step",
      paragraphs: [
        "`CrashAbort(r)` says a database that is still working may give up at any moment. It is an ordinary step. The checker tries it at every point where it is possible, in every order with everything else.",
      ],
    },
    {
      heading: "Run it",
      paragraphs: [
        "Press Check. `Consistent` breaks after five steps. rm1 prepares. The coordinator receives the promise and commits. rm1 receives the decision and commits. Then rm2, which never promised anything, gives up.",
        "Now rm1 is committed and rm2 is aborted. One saved the change and one threw it away.",
        "Line 30 is the reason. `Commit` needs `prepared # {}`. `#` means not equal, so the condition is that the set of promises is not empty. One promise is enough.",
      ],
      callout: {
        kind: "note",
        text: "This config file has `CHECK_DEADLOCK FALSE`, and here that is right. Once the decision has reached everybody the job is finished, and a finished job is not a stuck one (chapter 5).",
      },
    },
    {
      heading: "What waiting for everyone costs",
      paragraphs: [
        "After your fix the checker reaches 288 states, and `Consistent` holds in every one of them.",
        "The fix has a price. If the coordinator stops after it has collected the promises, the databases that promised can only wait, because nobody else knows the decision.",
        "Other plans ask for more than half of the group where this one asks for everybody. Any two groups that are each more than half share at least one member, so two opposite decisions cannot both win. Paxos is the best-known plan built on that idea.",
      ],
      callout: {
        kind: "note",
        text: "The playground has a small Paxos example called `paxos-voting`.",
      },
    },
  ],
  prediction: {
    prompt:
      "rm1 has prepared and the coordinator has received its promise. rm2 and rm3 are still working. What can happen now?",
    options: [
      {
        id: "a",
        label: "Nothing yet. The coordinator has to wait for rm2 and rm3.",
        correct: false,
        explanation:
          "That is what it should do, but line 30 does not say so. `Commit` needs `prepared` to be non-empty, and `prepared` already holds rm1.",
      },
      {
        id: "b",
        label: "The coordinator commits, rm1 commits, and rm2 gives up.",
        correct: true,
        explanation:
          "One promise is enough for `Commit` on line 30. rm1 receives the decision and commits. rm2 is still working, so `CrashAbort` can happen for it. One database is committed and one is aborted, and `Consistent` breaks.",
      },
      {
        id: "c",
        label: "The coordinator commits and all three databases commit, so no harm is done.",
        correct: false,
        explanation:
          "That run exists too, but nothing forces it. A database that is still working can give up at any moment, and the checker tries that as well. One bad run is enough to break the rule.",
      },
    ],
  },
  starterSpec: TPC_STARTER_SPEC,
  fixedSpec: TPC_FIXED_SPEC,
  challenge: {
    goal: "Make it impossible for one database to commit while another has aborted. Leave the rule `Consistent` and the step `CrashAbort` as they are.",
    hint: "Line 30 is what the coordinator needs before it commits. Compare `prepared`, the set of promises it has, with `RMs`, the set of all databases.",
    solutionTla: specSource(TPC_FIXED_SPEC),
    solutionCfg: CFG,
    verify: (res, tla, cfg) => {
      const problem = checkerProblem(res);
      if (problem !== null) return { passed: false, feedback: problem };
      if (res.status === "invariant") {
        return {
          passed: false,
          feedback: `One database committed while another aborted: ${res.violated_name ?? "Consistent"} still breaks. Look at what Commit needs on line 30.`,
        };
      }
      const src = stripTlaComments(tla);
      const consistent = definitionBody(src, "Consistent");
      if (consistent === null || !CONSISTENT_BODY.test(consistent) || !cfgHas(cfg, "INVARIANT", "Consistent")) {
        return {
          passed: false,
          feedback: "Leave Consistent as it was, in the spec and in the config file. Changing the rule hides the bug. Change what Commit needs.",
        };
      }
      if (res.status !== "ok" || res.exit_code !== 0 || res.graph === undefined) {
        return { passed: false, feedback: `The checker stopped with ${res.status} (exit code ${res.exit_code}).` };
      }
      // Judge the goal, not one answer (learn tests pin the supplied solution's 288 states): every
      // database can still commit, a crash can still abort the round, and no run ends with a
      // database left undecided.
      const crashAbort = definitionBody(src, "CrashAbort");
      if (crashAbort === null || squash(crashAbort) !== squash(STARTER_CRASH_ABORT)) {
        return { passed: false, feedback: "Leave CrashAbort as it was. A database must still be able to fail and give up at any time; the fix has to survive that." };
      }
      const reach = [...reachableStates(res)];
      const rmStates = (index: number): ReadonlyArray<string> => Object.values(parseFunctionValue(allStates(res)[index]?.rmState)).map(unquote);
      if (!reach.some((index) => { const all = rmStates(index); return all.length > 0 && all.every((state) => state === "committed"); })) {
        return { passed: false, feedback: "Consistent holds, but no run lets all three databases commit any more. The change still has to be saved when every database is ready." };
      }
      if (!reach.some((index) => rmStates(index).some((state) => state === "aborted"))) {
        return { passed: false, feedback: "Consistent holds, but no database can give up any more. Keep the steps that abort." };
      }
      const undecided = reach.find((index) => outgoingEdges(res, index).length === 0 && rmStates(index).some((state) => state !== "committed" && state !== "aborted"));
      if (undecided !== undefined) {
        return { passed: false, feedback: `State ${undecided + 1} ends with a database that never learns the outcome. Every run has to finish with each database committed or aborted.` };
      }
      return {
        passed: true,
        feedback: `All three databases now end the same way. Consistent holds in all ${reach.length} states the checker reached, whenever a database gives up and whatever order the messages arrive in.`,
      };
    },
  },
  relatedPresetIds: ["two-phase-commit", "tpc-buggy", "paxos-voting"],
  cliBridgeCommand: "ttla -workers auto --diff-trace TwoPhaseCommit.tla",
};
