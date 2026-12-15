/**
 * Chapter 6 — Liveness & Fairness (`FairScheduler`). Owned by P-03b.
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
  stripTlaComments,
  type SpecRow,
} from "../engine/source.ts";

const CFG = "SPECIFICATION Spec\nPROPERTY NoStarvation\n";

const before: ReadonlyArray<SpecRow> = [
  ["header", "---- MODULE FairScheduler ----", "This file is called FairScheduler."],
  ["constant", 'Workers == {"alice", "bob"}', "Workers is a set of two names: alice and bob.", { vars: ["Workers"] }],
  ["variables", "VARIABLES status, lock", "Two things can change: status and lock.", { vars: ["status", "lock"] }],
  ["constant", "vars == <<status, lock>>", "vars is a short name for the pair status and lock.", { vars: ["vars"] }],
  BLANK,
  ["init", "Init ==", "At the start:", { action: "Init" }],
  [
    "init",
    '  /\\ status = [w \\in Workers |-> "idle"]',
    "  every worker is idle.",
    { action: "Init", vars: ["status"] },
  ],
  ["init", '  /\\ lock = "free"', "  the lock is free.", { action: "Init", vars: ["lock"] }],
  BLANK,
  ["action_header", "Want(w) ==", "The step Want, for a worker w:", { action: "Want" }],
  ["guard", '  /\\ status[w] = "idle"', "  w has to be idle.", { action: "Want", vars: ["status"] }],
  [
    "update",
    "  /\\ status' = [status EXCEPT ![w] = \"waiting\"]",
    "  Afterwards w is waiting. The other worker is as it was.",
    { action: "Want", vars: ["status"] },
  ],
  ["frame", "  /\\ UNCHANGED lock", "  lock stays unchanged.", { action: "Want", vars: ["lock"] }],
  BLANK,
  ["action_header", "Enter(w) ==", "The step Enter, for a worker w:", { action: "Enter" }],
  ["guard", '  /\\ status[w] = "waiting"', "  w has to be waiting.", { action: "Enter", vars: ["status"] }],
  ["guard", '  /\\ lock = "free"', "  The lock has to be free.", { action: "Enter", vars: ["lock"] }],
  ["update", "  /\\ lock' = w", "  Afterwards w has the lock.", { action: "Enter", vars: ["lock"] }],
  [
    "update",
    "  /\\ status' = [status EXCEPT ![w] = \"running\"]",
    "  Afterwards w is running. The other worker is as it was.",
    { action: "Enter", vars: ["status"] },
  ],
  BLANK,
  ["action_header", "Leave(w) ==", "The step Leave, for a worker w:", { action: "Leave" }],
  ["guard", '  /\\ status[w] = "running"', "  w has to be running.", { action: "Leave", vars: ["status"] }],
  ["update", '  /\\ lock\' = "free"', "  Afterwards the lock is free.", { action: "Leave", vars: ["lock"] }],
  [
    "update",
    "  /\\ status' = [status EXCEPT ![w] = \"idle\"]",
    "  Afterwards w is idle. The other worker is as it was.",
    { action: "Leave", vars: ["status"] },
  ],
  BLANK,
  [
    "next",
    "Next == \\E w \\in Workers : Want(w) \\/ Enter(w) \\/ Leave(w)",
    "Every step is Want, Enter or Leave for some worker w.",
  ],
  BLANK,
];

const starterSpecLine: SpecRow = [
  "spec",
  "Spec == Init /\\ [][Next]_vars /\\ WF_vars(Next)",
  "A run starts at Init. Every step is a Next step or changes nothing. The run does not stand still forever while a Next step is possible.",
  { action: "Spec", vars: ["vars"] },
];

const fixedSpecLine: SpecRow = [
  "spec",
  "Spec == Init /\\ [][Next]_vars /\\ (\\A w \\in Workers : SF_vars(Enter(w)) /\\ WF_vars(Leave(w)))",
  "A run starts at Init. Every step is a Next step or changes nothing. A worker who can enter again and again eventually does. A worker who can leave eventually does.",
  { action: "Spec", vars: ["vars"] },
];

const after: ReadonlyArray<SpecRow> = [
  BLANK,
  ["property", "NoStarvation ==", "The rule NoStarvation says:", { rule: "NoStarvation" }],
  [
    "property",
    '  \\A w \\in Workers : status[w] = "waiting" ~> status[w] = "running"',
    "  for every worker w: whenever w is waiting, w is running at some later point.",
    { rule: "NoStarvation", vars: ["status"] },
  ],
  ["footer", "====", "End of the file."],
];

export const FAIR_STARTER_SPEC = defineSpec(
  {
    id: "ch06-fair-scheduler-starter",
    moduleName: "FairScheduler",
    title: "FairScheduler.tla",
    summary: "The spec only promises that some step keeps happening, so Bob can take every turn while Alice waits.",
    cfg: CFG,
    checkOptions: { deadlock: false },
  },
  [...before, starterSpecLine, ...after],
);

export const FAIR_FIXED_SPEC = defineSpec(
  {
    id: "ch06-fair-scheduler-fixed",
    moduleName: "FairScheduler",
    title: "FairScheduler.tla (fixed)",
    summary: "A worker who can enter again and again eventually does, so nobody waits forever.",
    cfg: CFG,
    checkOptions: { deadlock: false },
  },
  [...before, fixedSpecLine, ...after],
);

export const CHAPTER_06: LearnChapterDef = {
  index: 6,
  slug: "06-liveness",
  title: "Waiting forever",
  subtitle: "Some rules say a thing must eventually happen. The checker looks for a loop in which it never does.",
  description: "A rule says Alice eventually gets the lock, and the checker finds the loop in which Bob takes it again and again while she waits.",
  estimatedMinutes: 18,
  toyName: "A worker that never gets its turn",
  prerequisites: ["01-states", "02-nondeterminism", "03-invariants", "04-sets-functions", "05-deadlock"],
  conceptsIntroduced: [
    "~> means leads to",
    "a liveness rule says something eventually happens",
    "PROPERTY tests a rule about a whole run",
    "[][Next]_vars means every step is a Next step or changes nothing",
    "WF_vars and SF_vars say which steps cannot be put off forever",
  ],
  directAnswerLead:
    "Two workers, Alice and Bob, take turns with one lock. Nothing in this example says the turns get shared out, so Bob can take the lock again and again while Alice waits forever.",
  narrativeSections: [
    {
      heading: "A rule about what happens later",
      paragraphs: [
        "Every rule so far looked at one state at a time and asked whether it is allowed. The deadlock test looked at one state too and asked whether anything can happen from it.",
        "The trouble Alice is in shows up in neither. No state is wrong. Something can always happen, because Bob can always move. Alice never gets a turn.",
        "`NoStarvation`, on lines 30 and 31, is a rule about a whole run from the start onwards. For every worker `w` it says `status[w] = \"waiting\" ~> status[w] = \"running\"`. Read `~>` as \"leads to\": whenever the left side is true, the right side is true at some later point. A rule that says something eventually happens is called a liveness rule.",
      ],
      callout: {
        kind: "note",
        text: "The config file tests this rule with `PROPERTY NoStarvation`. Rules about one state go under `INVARIANT`. Rules about a whole run go under `PROPERTY`.",
      },
    },
    {
      heading: "The loop the checker shows you",
      paragraphs: [
        "Press Check. `NoStarvation` is violated, and the trace ends in a new way: it goes back to an earlier state.",
        "Alice asks for the lock. Bob asks, enters and leaves. Then Bob asks again, and that is a state the trace has been in before. From there the same three steps can repeat forever, and Alice is waiting the whole time.",
        "A loop is how the checker shows \"never\". It cannot run forever. But there are only 8 states here, so a run that never ends has to come round to a state it has been in before.",
      ],
    },
    {
      heading: "What line 28 promises",
      paragraphs: [
        "Line 28 describes a whole run in three parts. `Init`: the run starts there. `[][Next]_vars`: every step is a `Next` step, or a step in which `status` and `lock` stay exactly as they are (`vars`, on line 4, is a short name for the pair). `WF_vars(Next)`: the run may not stand still forever while a `Next` step is possible.",
        "That third part is called fairness. Without it the checker would tell you that everyone could stand still forever, which is true and no help. `WF_vars(Next)` rules that run out.",
        "But any `Next` step satisfies it, and the steps Bob takes are `Next` steps. The spec still allows a run in which only Bob moves.",
      ],
    },
    {
      heading: "Weak and strong",
      paragraphs: [
        "Fairness comes in two strengths. `WF_vars(A)` is the weak kind: if step `A` stays possible without a break, it eventually happens. `SF_vars(A)` is the strong kind: if step `A` is possible again and again, even with gaps in between, it eventually happens.",
        "Look at the `Enter` step for Alice in the loop. It is possible each time Bob leaves, and impossible again as soon as Bob enters. It never stays possible without a break, so the weak kind says nothing about it. It is possible again and again, so the strong kind does.",
        "`Leave` is different. Once a worker is running, `Leave` stays possible until it happens. The weak kind is enough to say that a running worker eventually gives the lock back.",
      ],
      callout: {
        kind: "pitfall",
        text: "`WF_vars(Enter(w))` is not enough. Each time Bob takes the lock, `Enter` stops being possible for Alice, so it never stays possible without a break.",
      },
    },
    {
      heading: "What kind of fix this is",
      paragraphs: [
        "This fix is not like the others. You do not change a step. You tell the checker which runs to leave out: the ones in which a worker could enter again and again and never does.",
        "That is a promise about whatever hands out the lock in the real program. If the real thing keeps a queue, the promise holds. If it gives the lock to whoever happens to grab it first, Alice can still wait forever in real life.",
        "Leave `NoStarvation` as it is. A rule that is always true makes the error go away and tells you nothing.",
      ],
    },
  ],
  prediction: {
    prompt:
      "Alice is waiting. Bob asks for the lock, enters, leaves and starts again, forever. Line 28 says `WF_vars(Next)`: the run may not stand still while a step is possible. Does the loop Bob is in break that promise?",
    options: [
      {
        id: "a",
        label: "No. Steps keep happening, and `WF_vars(Next)` does not say whose they have to be.",
        correct: true,
        explanation:
          "`WF_vars(Next)` is satisfied by any step of `Next`, and Bob keeps taking them. It says nothing about which worker moves, so this run is allowed and Alice waits forever.",
      },
      {
        id: "b",
        label: "Yes. The `Enter` step for Alice is possible and never happens.",
        correct: false,
        explanation:
          "That is the promise you want, but it is not what `WF_vars(Next)` says. It asks for some step of `Next` to happen, and the steps Bob takes count.",
      },
      {
        id: "c",
        label: "Nobody can tell. The checker cannot follow a run that never ends.",
        correct: false,
        explanation:
          "The checker can follow it. There are only 8 states, so a run that never ends has to come back to a state it has been in before. The checker finds that loop and shows it as the trace.",
      },
    ],
  },
  starterSpec: FAIR_STARTER_SPEC,
  fixedSpec: FAIR_FIXED_SPEC,
  challenge: {
    goal: "Make it impossible for a worker to wait forever while the lock keeps coming free. Leave the steps and the rule `NoStarvation` as they are.",
    hint: "Line 28 ends in `WF_vars(Next)`, which any step satisfies. Say something about `Enter(w)` and about `Leave(w)` instead, for every worker: `\\A w \\in Workers :` starts a statement about each of them. `Enter` is possible on and off. `Leave` stays possible until it happens.",
    solutionTla: specSource(FAIR_FIXED_SPEC),
    solutionCfg: CFG,
    verify: (res, tla, cfg) => {
      const problem = checkerProblem(res);
      if (problem !== null) return { passed: false, feedback: problem };
      if (res.status === "property") {
        return {
          passed: false,
          feedback: `${res.violated_name ?? "NoStarvation"} still breaks: the checker found a loop in which a worker waits forever. Find the step in that loop that is possible again and again and never happens.`,
        };
      }
      const src = stripTlaComments(tla);
      if (!cfgHas(cfg, "PROPERTY", "NoStarvation")) {
        return { passed: false, feedback: "The config file has to keep the line PROPERTY NoStarvation. Without it the checker is not testing the rule." };
      }
      const property = definitionBody(src, "NoStarvation") ?? "";
      if (!/"waiting"[^~]*~>[^~]*"running"/.test(property)) {
        return {
          passed: false,
          feedback: 'Leave NoStarvation as it was: status[w] = "waiting" ~> status[w] = "running" for every worker. Changing the rule hides the waiting. It does not end it.',
        };
      }
      if (!/\bSF_vars\s*\(\s*Enter\s*\(/.test(definitionBody(src, "Spec") ?? "")) {
        return { passed: false, feedback: "Say it about the Enter step itself: SF_vars(Enter(w)), inside Spec on line 28." };
      }
      if (res.status !== "ok" || res.exit_code !== 0) {
        return { passed: false, feedback: `The checker stopped with ${res.status} (exit code ${res.exit_code}).` };
      }
      const passed = (res.distinct ?? 0) >= 8;
      return {
        passed,
        feedback: passed
          ? "No worker can wait forever now. With strong fairness on Enter(w), the checker finds no loop that leaves one waiting."
          : `The checker reached only ${res.distinct ?? 0} states. Keep Init, Next and the steps as they were, and change only the fairness part of Spec.`,
      };
    },
  },
  relatedPresetIds: ["starvation", "starvation-fixed", "starved-elevator"],
  cliBridgeCommand: "ttla -workers auto --diff-trace FairScheduler.tla",
};
