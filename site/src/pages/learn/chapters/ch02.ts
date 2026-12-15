/**
 * Chapter 2 — Nondeterminism & Race Conditions (LastTicket). DOM-free at
 * module scope: the Edge Worker imports this through LEARN_CHAPTERS.
 */
import type { LearnChapterDef } from "../../../contracts.ts";
import { defineSpec, specTla, unquote, type SpecHead, type SpecRow } from "../engine/spec.ts";
import { allStates, cfgChecksInvariant, checkerSummary, hasCompleteGraph, intOf, reachableStates, verdict } from "../engine/verify.ts";

const r = String.raw;
const CFG = "INIT Init\nNEXT Next\nINVARIANT NeverOversold\n";

const head = (id: string, title: string, summary: string): SpecHead => ({
  id,
  moduleName: "LastTicket",
  title,
  summary,
  cfg: CFG,
  checkOptions: { deadlock: false },
});

const buyGuard = (action: string): SpecRow => ["guard", r`  /\ tickets > 0`, r`  At least 1 ticket has to be left.`, { action, vars: ["tickets"] }];

const rows = (fixed: boolean): ReadonlyArray<SpecRow> => [
  ["header", r`---- MODULE LastTicket ----`, r`This file is called LastTicket.`],
  ["extends", r`EXTENDS Integers`, r`Bring in whole numbers and the arithmetic on them.`],
  ["comment", r`\* Two people try to buy the last concert ticket at the same time.`, r`Note: two people try to buy the last concert ticket at the same time.`],
  ["variables", r`VARIABLES tickets, alice, bob`, r`Three things can change: tickets, alice and bob.`, { vars: ["tickets", "alice", "bob"] }],
  ["blank", "", ""],
  ["init", r`Init == tickets = 1 /\ alice = "browsing" /\ bob = "browsing"`, r`Start with 1 ticket and both buyers browsing.`, { action: "Init", vars: ["tickets", "alice", "bob"] }],
  ["blank", "", ""],
  ["action_header", r`AliceChecks ==`, r`The step AliceChecks:`, { action: "AliceChecks" }],
  ["guard", r`  /\ alice = "browsing"`, r`  Alice has to be browsing.`, { action: "AliceChecks", vars: ["alice"] }],
  ["guard", r`  /\ tickets > 0`, r`  At least 1 ticket has to be left.`, { action: "AliceChecks", vars: ["tickets"] }],
  ["update", r`  /\ alice' = "buying"`, r`  Afterwards Alice is buying.`, { action: "AliceChecks", vars: ["alice"] }],
  ["frame", r`  /\ UNCHANGED <<tickets, bob>>`, r`  tickets and bob stay unchanged.`, { action: "AliceChecks", vars: ["tickets", "bob"] }],
  ["blank", "", ""],
  ["action_header", r`AliceBuys ==`, r`The step AliceBuys:`, { action: "AliceBuys" }],
  ["guard", r`  /\ alice = "buying"`, r`  Alice has to be buying.`, { action: "AliceBuys", vars: ["alice"] }],
  ...(fixed ? [buyGuard("AliceBuys")] : []),
  ["update", r`  /\ tickets' = tickets - 1`, r`  Afterwards there is 1 ticket fewer.`, { action: "AliceBuys", vars: ["tickets"] }],
  ["update", r`  /\ alice' = "done"`, r`  Afterwards Alice is done.`, { action: "AliceBuys", vars: ["alice"] }],
  ["frame", r`  /\ UNCHANGED bob`, r`  bob stays unchanged.`, { action: "AliceBuys", vars: ["bob"] }],
  ["blank", "", ""],
  ["action_header", r`BobChecks ==`, r`The step BobChecks:`, { action: "BobChecks" }],
  ["guard", r`  /\ bob = "browsing"`, r`  Bob has to be browsing.`, { action: "BobChecks", vars: ["bob"] }],
  ["guard", r`  /\ tickets > 0`, r`  At least 1 ticket has to be left.`, { action: "BobChecks", vars: ["tickets"] }],
  ["update", r`  /\ bob' = "buying"`, r`  Afterwards Bob is buying.`, { action: "BobChecks", vars: ["bob"] }],
  ["frame", r`  /\ UNCHANGED <<tickets, alice>>`, r`  tickets and alice stay unchanged.`, { action: "BobChecks", vars: ["tickets", "alice"] }],
  ["blank", "", ""],
  ["action_header", r`BobBuys ==`, r`The step BobBuys:`, { action: "BobBuys" }],
  ["guard", r`  /\ bob = "buying"`, r`  Bob has to be buying.`, { action: "BobBuys", vars: ["bob"] }],
  ...(fixed ? [buyGuard("BobBuys")] : []),
  ["update", r`  /\ tickets' = tickets - 1`, r`  Afterwards there is 1 ticket fewer.`, { action: "BobBuys", vars: ["tickets"] }],
  ["update", r`  /\ bob' = "done"`, r`  Afterwards Bob is done.`, { action: "BobBuys", vars: ["bob"] }],
  ["frame", r`  /\ UNCHANGED alice`, r`  alice stays unchanged.`, { action: "BobBuys", vars: ["alice"] }],
  ["blank", "", ""],
  ["next", r`Next == AliceChecks \/ AliceBuys \/ BobChecks \/ BobBuys`, r`Every step is one of these four: AliceChecks, AliceBuys, BobChecks or BobBuys.`],
  ["blank", "", ""],
  ["invariant", r`NeverOversold == tickets >= 0`, r`The rule NeverOversold says: tickets is 0 or more.`, { rule: "NeverOversold", vars: ["tickets"] }],
  ["footer", r`====`, r`End of the file.`],
];

const starterSpec = defineSpec(
  head("ch02-last-ticket-starter", "LastTicket.tla", "Two buyers each check that a ticket is left and then buy it. Both can get the last one."),
  rows(false),
);

const fixedSpec = defineSpec(
  head("ch02-last-ticket-fixed", "LastTicket.tla (fixed)", "Each Buy step looks at tickets again, so only one buyer gets the last ticket."),
  rows(true),
);

export const CHAPTER_02: LearnChapterDef = {
  index: 2,
  slug: "02-nondeterminism",
  title: "Trying every order",
  subtitle: "When two people can act, the checker tries every order they can act in.",
  description: "Two buyers and one last ticket: the checker tries every order of their steps and finds the one in which both of them get it.",
  estimatedMinutes: 16,
  toyName: "Two buyers, one last ticket",
  prerequisites: ["01-states"],
  conceptsIntroduced: [
    "/\\ means and",
    "\\/ means or",
    "a named step such as AliceBuys",
    "UNCHANGED says what a step leaves alone",
    "INVARIANT names a rule that must always hold",
  ],
  directAnswerLead:
    "One concert ticket is left and two people want it. Each of them checks that a ticket is left and then buys it, and in one order of those steps both of them get it.",
  narrativeSections: [
    {
      heading: "Four small steps",
      paragraphs: [
        "Alice and Bob each do two things: check that a ticket is left, then buy it. The spec writes those as four named steps: `AliceChecks`, `AliceBuys`, `BobChecks` and `BobBuys`. Line 2, `EXTENDS Integers`, brings in whole numbers so the spec can count tickets.",
        "Inside a step, every line starts with `/\\`, which means and. Some lines say when the step may happen: `AliceChecks` needs `alice` to be `\"browsing\"` and `tickets` to be above 0. Lines with a prime say what is true afterwards: `alice' = \"buying\"`.",
        "`Next` joins the four steps with `\\/`, which means or. In any state, any step whose conditions are met may be the next one. Nothing in the spec says who goes first.",
      ],
    },
    {
      heading: "Say what stays the same",
      paragraphs: [
        "A step has to account for every value. `AliceChecks` changes `alice` only, so its last line says the other two stay as they are: `UNCHANGED <<tickets, bob>>`.",
      ],
      callout: {
        kind: "pitfall",
        text: "TLA+ does not assume that a value you leave out stays the same. If a step says nothing about a value, the spec does not say what that value is afterwards. `UNCHANGED` is how you say it.",
      },
    },
    {
      heading: "The rule",
      paragraphs: [
        "Line 34 is a rule: `NeverOversold` says `tickets` is 0 or more. A rule that must hold in every state is what TLA+ calls an invariant.",
        "Beside the spec is a second, smaller file, the config file (`LastTicket.cfg`). It tells the checker where to start, which steps to follow and which rules to test. Its last line is `INVARIANT NeverOversold`.",
      ],
    },
    {
      heading: "The error is the result you want",
      paragraphs: [
        "Press Check. The checker prints an error: `NeverOversold` is violated, which means the rule broke. In these chapters that is the good outcome. Each example has a bug in it, and an error means the checker found it.",
        "With the error comes the trace: the list of steps from the start to the state that breaks the rule. Here it is `AliceChecks`, `BobChecks`, `AliceBuys`, `BobBuys`. Both buyers check while 1 ticket is left. Then both buy, and `tickets` ends at -1.",
        "You did not ask for that order. The checker tried every order the steps can happen in and stopped at the first state that broke the rule. A program that runs a spec through every state it can reach is called a model checker.",
        "Each check was right at the moment it was made. The bug is in the gap between checking and buying.",
      ],
      callout: { kind: "tip", text: "Play the four steps yourself in the order the trace gives. Then try an order where Alice finishes before Bob starts." },
    },
    {
      heading: "Fix the step, not the rule",
      paragraphs: [
        "There are two ways to make an error go away. One is to loosen the rule until it stops noticing, for example by allowing -1. The bug is still there. The other is to change the steps so the bad state cannot be reached. In every chapter, do the second.",
        "When the check passes after your fix, you know this much: with 1 ticket and 2 buyers, no order of these steps breaks `NeverOversold`. You do not know what happens with 3 buyers, because the spec does not describe 3 buyers. And you have learned about this description, not about the code of a real shop. Chapter 8 comes back to that.",
      ],
    },
  ],
  prediction: {
    prompt: "Alice and Bob are both browsing and 1 ticket is left. Which order of steps ends with `tickets` at -1?",
    options: [
      { id: "a", label: "`AliceChecks` → `AliceBuys` → `BobChecks` → `BobBuys`", correct: false, explanation: "After `AliceBuys`, `tickets` is 0. `BobChecks` needs `tickets` above 0, so Bob never starts buying and the count stops at 0." },
      { id: "b", label: "`AliceChecks` → `BobChecks` → `AliceBuys` → `BobBuys`", correct: true, explanation: "Both check while 1 ticket is left, so both start buying. Neither Buy step looks at `tickets` again, so both go through and the count drops to -1." },
      { id: "c", label: "`AliceBuys` → `BobBuys`", correct: false, explanation: "A Buy step needs its buyer to be `\"buying\"`. Both start out `\"browsing\"`, so neither Buy step can be the first step." },
    ],
  },
  starterSpec,
  fixedSpec,
  challenge: {
    goal: "Make it impossible for both buyers to get the ticket. Leave the rule `NeverOversold` as it is, and keep it possible for either of them to buy.",
    hint: "`AliceChecks` looks at `tickets` before it goes ahead. `AliceBuys`, on lines 14 to 18, does not. The same goes for Bob.",
    solutionTla: specTla(fixedSpec),
    solutionCfg: CFG,
    verify: (res, _tla, cfg) => {
      const states = allStates(res);
      const init = res.graph?.init_indices ?? [];
      const reach = [...reachableStates(res)];
      const who = (index: number, name: "alice" | "bob"): string => unquote(states[index]?.[name]);
      const tickets = (index: number): number => intOf(states[index]?.tickets);
      const start = init[0] ?? -1;
      const oversold = states.findIndex((state) => !(intOf(state.tickets) >= 0));
      return verdict(
        [
          !cfgChecksInvariant(cfg, "NeverOversold") && "The config file has to keep the line INVARIANT NeverOversold. Without it the checker is not testing the rule.",
          res.status === "invariant" &&
            `${res.violated_name ?? "A rule"} still breaks. Read the trace: a Buy step goes ahead when no ticket is left.`,
          !hasCompleteGraph(res) && checkerSummary(res),
          (init.length !== 1 || tickets(start) !== 1 || who(start, "alice") !== "browsing" || who(start, "bob") !== "browsing") &&
            "Keep the start as it was: 1 ticket and both buyers browsing.",
          oversold !== -1 && `State ${oversold + 1} has tickets = ${states[oversold]?.tickets ?? "?"}. The count must never go below 0.`,
          reach.some((index) => who(index, "alice") === "done" && who(index, "bob") === "done") &&
            "Both buyers can still end up done, and there was only 1 ticket. Only one of them may get it.",
          !reach.some((index) => who(index, "alice") === "done") && "Alice can no longer buy at all. Either buyer should be able to get the ticket, only not both.",
          !reach.some((index) => who(index, "bob") === "done") && "Bob can no longer buy at all. Either buyer should be able to get the ticket, only not both.",
        ],
        `No order of the steps sells the ticket twice now. NeverOversold holds in all ${reach.length} states the checker reached, and either buyer can still get the ticket.`,
      );
    },
  },
  relatedPresetIds: ["last-ticket", "double-charge", "race"],
  cliBridgeCommand: "ttla --diff-trace -deadlock LastTicket.tla",
};
