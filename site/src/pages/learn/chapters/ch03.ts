/**
 * Chapter 3 — Safety Invariants (BankVault). DOM-free at module scope: the
 * Edge Worker imports this through LEARN_CHAPTERS.
 */
import type { LearnChapterDef } from "../../../contracts.ts";
import { defineSpec, specTla, type SpecHead, type SpecRow } from "../engine/spec.ts";
import {
  allStates,
  allTransitions,
  cfgChecksInvariant,
  cfgDisablesDeadlock,
  checkerSummary,
  definitionBody,
  hasCompleteGraph,
  intOf,
  reachableStates,
  verdict,
} from "../engine/verify.ts";
import { mountBankVaultToy } from "../toys/ch03-bank-vault.ts";

/** checking, savings and inFlight of one state (inFlight may be dropped by an atomic fix: counts as 0). */
const money = (state: Readonly<Record<string, string>> | undefined): { readonly c: number; readonly s: number; readonly f: number } => ({
  c: intOf(state?.checking),
  s: intOf(state?.savings),
  f: state?.inFlight === undefined ? 0 : intOf(state.inFlight),
});

/** TotalConserved must really constrain checking + savings (+ inFlight when money can be in flight) to 100. */
const conservesTotal = (body: string | null, inFlightUsed: boolean): boolean =>
  body !== null &&
  /\bchecking\b/.test(body) &&
  /\bsavings\b/.test(body) &&
  /\b100\b/.test(body) &&
  /=/.test(body) &&
  (!inFlightUsed || /\binFlight\b/.test(body)) &&
  !/\b(?:TRUE|FALSE)\b|\\\/|\\lor\b|=>|<=>|#|\/=|~/.test(body);

const r = String.raw;
const CFG = "INIT Init\nNEXT Next\nINVARIANT TypeOK\nINVARIANT TotalConserved\n";

const head = (id: string, title: string, summary: string): SpecHead => ({
  id,
  moduleName: "BankVault",
  title,
  summary,
  cfg: CFG,
  checkOptions: { deadlock: true },
});

const prelude: ReadonlyArray<SpecRow> = [
  ["header", r`---- MODULE BankVault ----`, r`This file is called BankVault.`],
  ["extends", r`EXTENDS Integers`, r`Bring in whole numbers and the arithmetic on them.`],
  ["comment", r`\* Moving 40 between checking and savings; non-atomic debit leaks money mid-flight.`, r`Note: 40 moves between checking and savings. Taking it out is a step of its own, so money goes missing halfway.`],
  ["variables", r`VARIABLES checking, savings, inFlight`, r`Three things can change: checking, savings and inFlight.`, { vars: ["checking", "savings", "inFlight"] }],
  ["blank", "", ""],
  ["init", r`Init ==`, r`At the start:`, { action: "Init" }],
  ["init", r`  /\ checking = 100`, r`  checking holds 100.`, { action: "Init", vars: ["checking"] }],
  ["init", r`  /\ savings = 0`, r`  savings holds 0.`, { action: "Init", vars: ["savings"] }],
  ["init", r`  /\ inFlight = 0`, r`  inFlight is 0: no money is on its way.`, { action: "Init", vars: ["inFlight"] }],
  ["blank", "", ""],
];

const splitTransfer: ReadonlyArray<SpecRow> = [
  ["action_header", r`DebitChecking ==`, r`The step DebitChecking:`, { action: "DebitChecking" }],
  ["guard", r`  /\ inFlight = 0`, r`  inFlight has to be 0.`, { action: "DebitChecking", vars: ["inFlight"] }],
  ["guard", r`  /\ checking >= 40`, r`  checking has to hold at least 40.`, { action: "DebitChecking", vars: ["checking"] }],
  ["update", r`  /\ checking' = checking - 40`, r`  Afterwards checking holds 40 less.`, { action: "DebitChecking", vars: ["checking"] }],
  ["update", r`  /\ inFlight' = 40`, r`  Afterwards inFlight is 40.`, { action: "DebitChecking", vars: ["inFlight"] }],
  ["frame", r`  /\ UNCHANGED savings`, r`  savings stays unchanged.`, { action: "DebitChecking", vars: ["savings"] }],
  ["blank", "", ""],
  ["action_header", r`CreditSavings ==`, r`The step CreditSavings:`, { action: "CreditSavings" }],
  ["guard", r`  /\ inFlight = 40`, r`  inFlight has to be 40.`, { action: "CreditSavings", vars: ["inFlight"] }],
  ["update", r`  /\ savings' = savings + 40`, r`  Afterwards savings holds 40 more.`, { action: "CreditSavings", vars: ["savings"] }],
  ["update", r`  /\ inFlight' = 0`, r`  Afterwards inFlight is 0.`, { action: "CreditSavings", vars: ["inFlight"] }],
  ["frame", r`  /\ UNCHANGED checking`, r`  checking stays unchanged.`, { action: "CreditSavings", vars: ["checking"] }],
];

const atomicTransfer: ReadonlyArray<SpecRow> = [
  ["action_header", r`TransferToSavings ==`, r`The step TransferToSavings:`, { action: "TransferToSavings" }],
  ["guard", r`  /\ inFlight = 0`, r`  inFlight has to be 0.`, { action: "TransferToSavings", vars: ["inFlight"] }],
  ["guard", r`  /\ checking >= 40`, r`  checking has to hold at least 40.`, { action: "TransferToSavings", vars: ["checking"] }],
  ["update", r`  /\ checking' = checking - 40`, r`  Afterwards checking holds 40 less.`, { action: "TransferToSavings", vars: ["checking"] }],
  ["update", r`  /\ savings' = savings + 40`, r`  Afterwards savings holds 40 more.`, { action: "TransferToSavings", vars: ["savings"] }],
  ["frame", r`  /\ UNCHANGED inFlight`, r`  inFlight stays unchanged.`, { action: "TransferToSavings", vars: ["inFlight"] }],
];

const tail = (next: SpecRow): ReadonlyArray<SpecRow> => [
  ["blank", "", ""],
  ["action_header", r`TransferBack ==`, r`The step TransferBack:`, { action: "TransferBack" }],
  ["guard", r`  /\ inFlight = 0`, r`  inFlight has to be 0.`, { action: "TransferBack", vars: ["inFlight"] }],
  ["guard", r`  /\ savings >= 40`, r`  savings has to hold at least 40.`, { action: "TransferBack", vars: ["savings"] }],
  ["update", r`  /\ savings' = savings - 40`, r`  Afterwards savings holds 40 less.`, { action: "TransferBack", vars: ["savings"] }],
  ["update", r`  /\ checking' = checking + 40`, r`  Afterwards checking holds 40 more.`, { action: "TransferBack", vars: ["checking"] }],
  ["frame", r`  /\ UNCHANGED inFlight`, r`  inFlight stays unchanged.`, { action: "TransferBack", vars: ["inFlight"] }],
  ["blank", "", ""],
  next,
  ["blank", "", ""],
  ["invariant", r`TypeOK ==`, r`The rule TypeOK says:`, { rule: "TypeOK" }],
  ["invariant", r`  /\ checking \in 0..100`, r`  checking is a whole number from 0 to 100.`, { rule: "TypeOK", vars: ["checking"] }],
  ["invariant", r`  /\ savings \in 0..100`, r`  savings is a whole number from 0 to 100.`, { rule: "TypeOK", vars: ["savings"] }],
  ["invariant", r`  /\ inFlight \in {0, 40}`, r`  inFlight is either 0 or 40.`, { rule: "TypeOK", vars: ["inFlight"] }],
  ["blank", "", ""],
  ["invariant", r`TotalConserved == checking + savings = 100`, r`The rule TotalConserved says: checking and savings add up to 100.`, { rule: "TotalConserved", vars: ["checking", "savings"] }],
  ["footer", r`====`, r`End of the file.`],
];

const starterSpec = defineSpec(
  head("ch03-bank-vault-starter", "BankVault.tla", "A transfer in two steps. Between them, 40 is in neither account."),
  [
    ...prelude,
    ...splitTransfer,
    ...tail(["next", r`Next == DebitChecking \/ CreditSavings \/ TransferBack`, r`Every step is one of these three: DebitChecking, CreditSavings or TransferBack.`]),
  ],
);

const fixedSpec = defineSpec(
  head("ch03-bank-vault-fixed", "BankVault.tla (fixed)", "The transfer is one step, so the 40 is always in one account or the other."),
  [
    ...prelude,
    ...atomicTransfer,
    ...tail(["next", r`Next == TransferToSavings \/ TransferBack`, r`Every step is one of these two: TransferToSavings or TransferBack.`]),
  ],
);

export const CHAPTER_03: LearnChapterDef = {
  index: 3,
  slug: "03-invariants",
  title: "Rules that must always hold",
  subtitle: "A rule is tested in every state, including the ones in the middle of a job.",
  estimatedMinutes: 15,
  toyName: "A bank transfer that loses money halfway",
  prerequisites: ["01-states", "02-nondeterminism"],
  conceptsIntroduced: [
    "\\in means is one of",
    "0..100 is the whole numbers from 0 to 100",
    "{0, 40} is a set of exactly those values",
    "TypeOK says what each value may be",
    "the checker looks at the nearest states first",
  ],
  directAnswerLead:
    "A bank moves 40 from a checking account to a savings account in two steps: take it out, then put it in. Between those two steps the 40 is in neither account.",
  narrativeSections: [
    {
      heading: "Two rules",
      paragraphs: [
        "This spec has two rules, and the config file lists both under INVARIANT.",
        "TotalConserved, on line 38, says checking + savings = 100. Money moves between the accounts. None of it should appear or vanish.",
        "TypeOK, on lines 33 to 36, says what each value may be. \\in means is one of. 0..100 is the whole numbers from 0 to 100, and {0, 40} is a set holding exactly 0 and 40. So line 36 says inFlight is 0 or 40 and nothing else.",
      ],
      callout: {
        kind: "tip",
        text: "Write a rule like TypeOK first in every spec. It takes a few lines, and it catches typing mistakes and sums that run out of range before they turn into a confusing trace.",
      },
    },
    {
      heading: "Every state counts, not only the last one",
      paragraphs: [
        "Press Check. TotalConserved breaks after one step. DebitChecking takes 40 out of checking and parks it in inFlight. Now checking is 60 and savings is 0, and 60 is not 100.",
        "CreditSavings would put the 40 into savings one step later. That does not help. The checker tests every rule in every state it reaches, and this state can be reached.",
      ],
      callout: { kind: "pitfall", text: "A rule has to hold in the middle of a job too, not only once the job is finished." },
    },
    {
      heading: "Nearest states first",
      paragraphs: [
        "The checker looks at the start, then at every state one step away, then at every state two steps away, and so on. So the trace it shows is as short as a trace to a broken rule can be. Here it is one step.",
      ],
    },
    {
      heading: "One step where there were two",
      paragraphs: [
        "If taking the money out and putting it in are one step, there is no state in between for anything to see. A step like that is called atomic: it happens completely or not at all.",
        "Leave TotalConserved alone. It says what the bank promises. The steps are what is wrong.",
        "In real code you get an atomic step from a database transaction or a lock. If your code cannot do both halves at once, a spec that does them in one step describes a program you did not write. Chapter 8 comes back to this.",
      ],
    },
  ],
  prediction: {
    prompt: "Right after DebitChecking, checking is 60, savings is 0 and inFlight is 40. Does the rule TotalConserved (checking + savings = 100) hold in this state?",
    options: [
      { id: "a", label: "Yes. CreditSavings adds the 40 to savings on the next step.", correct: false, explanation: "The next step would bring the total back to 100, but the checker tests the rule in every state. In this one the two accounts add up to 60." },
      { id: "b", label: "No. 60 + 0 is 60, not 100.", correct: true, explanation: "The checker tests the rule in every state it reaches, including this one in the middle of the transfer. It stops here and shows you the trace." },
    ],
  },
  starterSpec,
  fixedSpec,
  challenge: {
    goal: "Make it impossible for the 40 to be in neither account. Leave both rules, TypeOK and TotalConserved, as they are.",
    hint: "Lines 11 to 22 move the money in two steps, DebitChecking and then CreditSavings, and a state sits between them. Next, on line 31, lists the steps by name.",
    solutionTla: specTla(fixedSpec),
    solutionCfg: CFG,
    verify: (res, tla, cfg) => {
      const states = allStates(res);
      const init = res.graph?.init_indices ?? [];
      const reach = reachableStates(res);
      const start = money(states[init[0] ?? -1]);
      const rule = definitionBody(tla, "TotalConserved");
      const badType = states.findIndex((state) => {
        const { c, s, f } = money(state);
        return !(c >= 0 && c <= 100 && s >= 0 && s <= 100 && (f === 0 || f === 40));
      });
      // The promise is about the two accounts: 100 between checking and savings in every state.
      const leak = states.findIndex((state) => {
        const { c, s } = money(state);
        return c + s !== 100;
      });
      const reachesSavings = allTransitions(res).some(([from, to]) => reach.has(from) && money(states[to]).s >= 40);
      return verdict(
        [
          !cfgChecksInvariant(cfg, "TypeOK") && "The config file has to keep the line INVARIANT TypeOK. Without it the checker is not testing that rule.",
          !cfgChecksInvariant(cfg, "TotalConserved") && "The config file has to keep the line INVARIANT TotalConserved. Without it the checker is not testing that rule.",
          cfgDisablesDeadlock(cfg) && "Take CHECK_DEADLOCK FALSE out of the config file. It switches off a test this chapter needs.",
          res.status === "invariant" &&
            `${res.violated_name ?? "A rule"} still breaks. Look at the last state in the trace and ask where the 40 is.`,
          !hasCompleteGraph(res) && `${checkerSummary(res)} Fix that, then press Check again.`,
          rule !== null && /\binFlight\b/.test(rule) &&
            "TotalConserved now counts the money on its way too. That is a different promise: it can be a sensible rule for a bank, but this exercise keeps the one it started with, checking and savings add up to 100 in every state. Change the steps, not the rule.",
          !conservesTotal(rule, false) &&
            "TotalConserved has to keep saying that checking and savings add up to 100. Change the steps, not the rule.",
          (init.length !== 1 || start.c !== 100 || start.s !== 0 || start.f !== 0) && "Keep the start as it was: checking 100, savings 0 and nothing in flight.",
          badType !== -1 && `State ${badType + 1} has a value TypeOK does not allow: ${res.states_text?.[badType]?.replace(/\s*\n\s*/g, " ") ?? "?"}.`,
          leak !== -1 && `In state ${leak + 1} checking and savings hold ${money(states[leak]).c + money(states[leak]).s}, not 100: the 40 is in neither account.`,
          !reachesSavings && "No step moves 40 into savings any more. The transfer still has to be possible.",
        ],
        `Both rules hold in all ${reach.size} states the checker reached. The money adds up to 100 in every one of them.`,
      );
    },
  },
  relatedPresetIds: ["bank-transfer", "atm-withdraw", "two-key-vault"],
  cliBridgeCommand: "ttla -workers auto --diff-trace BankVault.tla",
  mountToy: mountBankVaultToy,
};
