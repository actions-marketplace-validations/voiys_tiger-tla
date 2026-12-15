/**
 * Chapter 5 — Deadlock & Concurrency Bugs (`DiningEngineers`). Owned by P-03b.
 * Specs transcribed verbatim from refs/motion-and-curriculum-blueprint.md §4.
 * Module scope is DOM-free (the Edge Worker imports it via chapters/index.ts).
 */
import type { LearnChapterDef } from "../../../contracts.ts";
import {
  BLANK,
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

const CFG = "INIT Init\nNEXT Next\n";

const head: ReadonlyArray<SpecRow> = [
  ["header", "---- MODULE DiningEngineers ----", "This file is called DiningEngineers."],
  ["extends", "EXTENDS Naturals", "Bring in the counting numbers 0, 1, 2 and so on, with their arithmetic."],
  [
    "comment",
    "\\* Three engineers share three debug probes arranged in a circle.",
    "Note: three engineers share three debug probes arranged in a circle.",
  ],
  ["constant", "Seats == 0..2", "Seats is the numbers 0, 1 and 2: one for each engineer and one for each probe.", { vars: ["Seats"] }],
  ["constant", "Free == 3", "Free is 3, a number that stands for a probe nobody holds.", { vars: ["Free"] }],
];

const starterOrdering: ReadonlyArray<SpecRow> = [
  ["constant", "First(s) == s", "Engineer s takes probe s first.", { vars: ["First"] }],
  [
    "constant",
    "Second(s) == (s + 1) % 3",
    "Engineer s takes the next probe round the table second: probe s + 1, or probe 0 for engineer 2.",
    { vars: ["Second"] },
  ],
];

const fixedOrdering: ReadonlyArray<SpecRow> = [
  [
    "constant",
    "First(s) == IF s < (s + 1) % 3 THEN s ELSE (s + 1) % 3",
    "Engineer s takes the lower-numbered of their two probes first.",
    { vars: ["First"] },
  ],
  [
    "constant",
    "Second(s) == IF s < (s + 1) % 3 THEN (s + 1) % 3 ELSE s",
    "Engineer s takes the higher-numbered of their two probes second.",
    { vars: ["Second"] },
  ],
];

const body: ReadonlyArray<SpecRow> = [
  BLANK,
  ["variables", "VARIABLES state, probe", "Two things can change: state and probe.", { vars: ["state", "probe"] }],
  BLANK,
  ["init", "Init ==", "At the start:", { action: "Init" }],
  [
    "init",
    '  /\\ state = [s \\in Seats |-> "coding"]',
    "  every engineer is coding.",
    { action: "Init", vars: ["state"] },
  ],
  ["init", "  /\\ probe = [p \\in Seats |-> Free]", "  every probe is Free.", { action: "Init", vars: ["probe"] }],
  BLANK,
  ["action_header", "TakeFirst(s) ==", "The step TakeFirst, for an engineer s:", { action: "TakeFirst" }],
  ["guard", '  /\\ state[s] = "coding"', "  s has to be coding.", { action: "TakeFirst", vars: ["state"] }],
  ["guard", "  /\\ probe[First(s)] = Free", "  The first probe of s has to be Free.", { action: "TakeFirst", vars: ["probe"] }],
  [
    "update",
    "  /\\ probe' = [probe EXCEPT ![First(s)] = s]",
    "  Afterwards s holds that probe. The other probes are as they were.",
    { action: "TakeFirst", vars: ["probe"] },
  ],
  [
    "update",
    "  /\\ state' = [state EXCEPT ![s] = \"one_probe\"]",
    "  Afterwards s has one probe. The other engineers are as they were.",
    { action: "TakeFirst", vars: ["state"] },
  ],
  BLANK,
  ["action_header", "TakeSecond(s) ==", "The step TakeSecond, for an engineer s:", { action: "TakeSecond" }],
  [
    "guard",
    '  /\\ state[s] = "one_probe"',
    "  s has to have one probe.",
    { action: "TakeSecond", vars: ["state"] },
  ],
  [
    "guard",
    "  /\\ probe[Second(s)] = Free",
    "  The second probe of s has to be Free.",
    { action: "TakeSecond", vars: ["probe"] },
  ],
  [
    "update",
    "  /\\ probe' = [probe EXCEPT ![Second(s)] = s]",
    "  Afterwards s holds that probe too. The other probes are as they were.",
    { action: "TakeSecond", vars: ["probe"] },
  ],
  [
    "update",
    "  /\\ state' = [state EXCEPT ![s] = \"debugging\"]",
    "  Afterwards s is debugging. The other engineers are as they were.",
    { action: "TakeSecond", vars: ["state"] },
  ],
  BLANK,
  ["action_header", "ReleaseBoth(s) ==", "The step ReleaseBoth, for an engineer s:", { action: "ReleaseBoth" }],
  [
    "guard",
    '  /\\ state[s] = "debugging"',
    "  s has to be debugging.",
    { action: "ReleaseBoth", vars: ["state"] },
  ],
  [
    "update",
    "  /\\ probe' = [probe EXCEPT ![First(s)] = Free, ![Second(s)] = Free]",
    "  Afterwards both probes of s are Free. The other probe is as it was.",
    { action: "ReleaseBoth", vars: ["probe"] },
  ],
  [
    "update",
    "  /\\ state' = [state EXCEPT ![s] = \"coding\"]",
    "  Afterwards s is coding. The other engineers are as they were.",
    { action: "ReleaseBoth", vars: ["state"] },
  ],
  BLANK,
  [
    "next",
    "Next == \\E s \\in Seats : TakeFirst(s) \\/ TakeSecond(s) \\/ ReleaseBoth(s)",
    "Every step is TakeFirst, TakeSecond or ReleaseBoth for some engineer s.",
  ],
  ["footer", "====", "End of the file."],
];

export const DINING_STARTER_SPEC = defineSpec(
  {
    id: "ch05-dining-engineers-starter",
    moduleName: "DiningEngineers",
    title: "DiningEngineers.tla",
    summary: "Each engineer takes the probe with their own number first. All three can end up holding one probe and waiting for the next.",
    cfg: CFG,
    checkOptions: { deadlock: true },
  },
  [...head, ...starterOrdering, ...body],
);

export const DINING_FIXED_SPEC = defineSpec(
  {
    id: "ch05-dining-engineers-fixed",
    moduleName: "DiningEngineers",
    title: "DiningEngineers.tla (fixed)",
    summary: "Each engineer takes the lower-numbered probe first, so they cannot all be left holding one.",
    cfg: CFG,
    checkOptions: { deadlock: true },
  },
  [...head, ...fixedOrdering, ...body],
);

export const CHAPTER_05: LearnChapterDef = {
  index: 5,
  slug: "05-deadlock",
  title: "Getting stuck",
  subtitle: "No rule is broken, and still no step is possible.",
  description: "Three engineers each hold one probe and wait for a second: the checker finds the state in which no step is possible.",
  estimatedMinutes: 14,
  toyName: "Three engineers who all wait for each other",
  prerequisites: ["01-states", "02-nondeterminism", "03-invariants", "04-sets-functions"],
  conceptsIntroduced: [
    "a deadlock is a state where no step is possible",
    "% is the remainder after dividing",
    "< means less than",
    "EXCEPT can change two entries at once",
    "CHECK_DEADLOCK FALSE switches the test off",
  ],
  directAnswerLead:
    "Three engineers sit at a round table with three probes between them, and each needs two probes to work. If all three pick up one probe, each of them waits for a second one that never comes free.",
  narrativeSections: [
    {
      heading: "Nothing is wrong and nothing moves",
      paragraphs: [
        "Press Check. This time the error names no rule. The checker has found a state where no step is possible. Getting stuck like that is called a deadlock.",
        "The rules from chapter 3 catch states that are wrong. In this state nothing is wrong. No probe has two owners and every value is in range. The engineers are only waiting.",
        "So the checker tests for this separately. After each state it asks whether at least one step can happen from there. If none can, it shows you the trace to that state.",
      ],
      callout: {
        kind: "pitfall",
        text: "Passing every rule does not mean the thing still works. Here every rule still passes, and nobody can move.",
      },
    },
    {
      heading: "Reading the table",
      paragraphs: [
        "A probe here is a tool an engineer plugs into a circuit board. All that matters is that there are three of them and each engineer needs two at once.",
        "`Seats == 0..2` numbers the engineers 0, 1 and 2, and the probes get the same numbers. Engineer `s` sits between probe `s` and probe `(s + 1) % 3`. `%` is the remainder after dividing, so for engineer 2 that is `3 % 3 = 0`: the table is round. Line 2, `EXTENDS Naturals`, brings in these numbers and their arithmetic.",
        "`Free == 3` is a made-up value that means nobody holds this probe. `probe` records who holds each probe. `state` records what each engineer is doing: `\"coding\"`, then `\"one_probe\"`, then `\"debugging\"`, then `\"coding\"` again.",
        "`TakeFirst` and `TakeSecond` each need the probe to be `Free`, like the condition you added to `Grant` in chapter 4. `ReleaseBoth` changes two entries in one step: `[probe EXCEPT ![First(s)] = Free, ![Second(s)] = Free]`.",
      ],
    },
    {
      heading: "How the circle closes",
      paragraphs: [
        "Lines 6 and 7 say which probe an engineer takes first and which second. `First(s) == s` means everyone starts with the probe that has their own number.",
        "Nothing says who moves when, so all three can take a first probe before anyone takes a second. Now engineer 0 holds probe 0, engineer 1 holds probe 1 and engineer 2 holds probe 2. Each one needs a probe that a neighbor is holding.",
        "Nobody can take a second probe. Nobody can let go either, because `ReleaseBoth` needs an engineer who has both. Three steps from the start, everything has stopped.",
      ],
      callout: { kind: "tip", text: "Have all three engineers take their first probe in the example, then look at who is waiting for whom." },
    },
    {
      heading: "Agree on an order",
      paragraphs: [
        "The circle needs every engineer to wait for the next one round the table. Suppose everyone takes the lower-numbered of their two probes first. Engineers 0 and 2 both sit next to probe 0, so both reach for it first. One gets it. The other waits with empty hands.",
        "Now anyone holding one probe is waiting for a higher-numbered one. Follow the waiting from engineer to engineer and the numbers only go up, so it can never come back round to where it started. Somebody always gets a second probe, debugs, lets go of both, and the table keeps moving.",
      ],
      callout: {
        kind: "tip",
        text: "Real programs avoid this the same way. If every part picks up the things it shares in one agreed order, a circle of waiting cannot form.",
      },
    },
    {
      heading: "When stopping is fine",
      paragraphs: [
        "Some things are meant to stop. A job that has finished is not stuck. For a spec like that you switch the test off, with `CHECK_DEADLOCK FALSE` in the config file or `-deadlock` on the command line. Leave it on for anything that should keep running. Leave it on in this chapter too: switching it off would hide the bug.",
      ],
      callout: {
        kind: "note",
        text: "`-deadlock` switches the test off, although it reads as if it asked for one. On the command line ttla ends with the number 11 for a deadlock and 12 for a broken rule (its exit code), so a script can tell the two apart.",
      },
    },
  ],
  prediction: {
    prompt: "Engineers 0, 1 and 2 have each taken their first probe: probes 0, 1 and 2. How many steps can happen next?",
    options: [
      {
        id: "a",
        label: "3. Each engineer takes a second probe.",
        correct: false,
        explanation:
          "Each engineer's second probe is in a neighbor's hand: engineer 0 needs probe 1, engineer 1 needs probe 2 and engineer 2 needs probe 0. `TakeSecond` needs that probe to be `Free`, so it cannot happen for anyone.",
      },
      {
        id: "b",
        label: "0. Nobody can move.",
        correct: true,
        explanation:
          "`TakeFirst` needs an engineer who is coding, `TakeSecond` needs a free second probe and `ReleaseBoth` needs an engineer who is debugging. None of those is true for anyone, so no step can happen. This is the deadlock the checker reports.",
      },
      {
        id: "c",
        label: "1. One engineer puts a probe back.",
        correct: false,
        explanation:
          "The spec has no step for putting one probe back. `ReleaseBoth` is the only step that frees a probe, and it needs an engineer who already has both.",
      },
    ],
  },
  starterSpec: DINING_STARTER_SPEC,
  fixedSpec: DINING_FIXED_SPEC,
  challenge: {
    goal: "Make it impossible for all three engineers to end up holding one probe each. Leave the deadlock test switched on.",
    hint: "Lines 6 and 7 decide which probe an engineer takes first and second. For engineer 2 the two probes are 2 and 0. `IF`, `THEN` and `ELSE` from chapter 1 can choose between them, and `<` means less than.",
    solutionTla: specSource(DINING_FIXED_SPEC),
    solutionCfg: CFG,
    // Judge the goal, not one answer: no stuck state, each engineer only ever holds the two probes
    // beside them, and every engineer can get both and debug. Any ordering (lower first, higher
    // first) or an extra condition that achieves that passes. learn tests pin the supplied
    // solution's 12 states.
    verify: (res, tla, cfg) => {
      const problem = checkerProblem(res);
      if (problem !== null) return { passed: false, feedback: problem };
      if (res.status === "deadlock") {
        return {
          passed: false,
          feedback: "Still stuck: the checker found a state where no step is possible. Read the trace and see who is holding what.",
        };
      }
      const src = stripTlaComments(tla);
      if (/\bCHECK_DEADLOCK\s+FALSE\b/.test(stripTlaComments(cfg))) {
        return { passed: false, feedback: "CHECK_DEADLOCK FALSE switches the test off, so the checker stops looking. The engineers can still get stuck. Take that line out." };
      }
      const next = definitionBody(src, "Next");
      if (next === null || /\bUNCHANGED\b/.test(next)) {
        return { passed: false, feedback: "Keep Next as it was: TakeFirst, TakeSecond or ReleaseBoth. A step that changes nothing gives the checker something to do, but the engineers are still stuck." };
      }
      const guarded =
        (definitionBody(src, "TakeFirst") ?? "").includes(squash("probe[First(s)] = Free")) &&
        (definitionBody(src, "TakeSecond") ?? "").includes(squash("probe[Second(s)] = Free"));
      if (!guarded) {
        return {
          passed: false,
          feedback: "Keep both conditions: probe[First(s)] = Free in TakeFirst and probe[Second(s)] = Free in TakeSecond. An engineer may only take a probe nobody holds.",
        };
      }
      if (res.status !== "ok" || res.exit_code !== 0 || res.graph === undefined) {
        return { passed: false, feedback: `The checker stopped with ${res.status} (exit code ${res.exit_code}).` };
      }
      const states = allStates(res);
      const reach = [...reachableStates(res)];
      const seats = [0, 1, 2] as const;
      const view = (index: number): { readonly state: ReadonlyArray<string>; readonly probe: ReadonlyArray<number> } => {
        const state = parseFunctionValue(states[index]?.state);
        const probe = parseFunctionValue(states[index]?.probe);
        return { state: seats.map((seat) => unquote(state[String(seat)])), probe: seats.map((seat) => Number(probe[String(seat)])) };
      };
      // Stuck also means: the only step left changes nothing (a stutter hides a deadlock from the checker).
      const stuck = reach.find((index) => outgoingEdges(res, index).every((edge) => edge.to === index));
      if (stuck !== undefined) {
        return { passed: false, feedback: `State ${stuck + 1} is stuck: the only step left changes nothing. Every engineer is still waiting.` };
      }
      // A probe sits between two seats: probe s belongs to seats s and s - 1. Nobody may hold any other.
      const wrongProbe = reach.find((index) => view(index).probe.some((holder, p) => holder !== 3 && holder !== p && holder !== (p + 2) % 3));
      if (wrongProbe !== undefined) {
        return { passed: false, feedback: `In state ${wrongProbe + 1} an engineer holds a probe that is not beside them. Each engineer may only use the two probes next to their seat.` };
      }
      const debugging = reach.filter((index) => view(index).state.some((state) => state === "debugging"));
      const twoProbes = debugging.find((index) => {
        const { state, probe } = view(index);
        return seats.some((seat) => state[seat] === "debugging" && !(probe[seat] === seat && probe[(seat + 1) % 3] === seat));
      });
      if (twoProbes !== undefined) {
        return { passed: false, feedback: `In state ${twoProbes + 1} an engineer is debugging without holding both probes beside them.` };
      }
      const never = seats.filter((seat) => !debugging.some((index) => view(index).state[seat] === "debugging"));
      if (never.length > 0) {
        return {
          passed: false,
          feedback: `Nothing is stuck, but engineer ${never.join(" and ")} can never hold both probes and debug. Check that First(s) and Second(s) are the two different probes beside seat s.`,
        };
      }
      return {
        passed: true,
        feedback: `No state is stuck now. In all ${reach.length} states the checker reached, a step can happen, and every engineer can get both probes and debug.`,
      };
    },
  },
  relatedPresetIds: ["philosophers", "blocking-handshake"],
  cliBridgeCommand: "ttla --diff-trace DiningEngineers.tla",
};
