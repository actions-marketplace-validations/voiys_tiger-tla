/**
 * Chapter 8 — Closing the Loop: PlusCal, Traces & CI (`BankATM` + conform). Owned by P-03b.
 * Specs transcribed verbatim from refs/motion-and-curriculum-blueprint.md §4.
 * Module scope is DOM-free (the Edge Worker imports it via chapters/index.ts).
 */
import type { LearnChapterDef } from "../../../contracts.ts";
import { FACTS } from "../../../facts.ts";
import {
  BLANK,
  cfgHas,
  checkerProblem,
  defineSpec,
  definitionBody,
  specSource,
  parseTuple,
  splitPlusCal,
  type SpecRow,
} from "../engine/source.ts";
import { outgoingEdges, unquote } from "../engine/spec.ts";
import { allStates, intOf, reachableStates } from "../engine/verify.ts";

const CFG = "SPECIFICATION Spec\nINVARIANT NoOverdraft\nCHECK_DEADLOCK FALSE\n";

const head: ReadonlyArray<SpecRow> = [
  ["header", "---- MODULE BankATM ----", "This file is called BankATM."],
  ["extends", "EXTENDS Integers", "Bring in whole numbers and the arithmetic on them."],
  BLANK,
  ["pluscal", "(* --algorithm BankATM {", "The PlusCal part starts here. It is called BankATM."],
  ["variables", "  variable balance = 10;", "  The account, balance, starts at 10.", { vars: ["balance"] }],
  ["pluscal", "  process (ATM \\in {1, 2})", "  Run the code below twice: as cash machine 1 and as cash machine 2.", { action: "ATM" }],
  ["variables", "  variable amt = 7;", "  Each machine has its own amt, which is 7.", { vars: ["amt"] }],
  ["pluscal", "  {", "  Each machine does this:"],
];

const starterSteps: ReadonlyArray<SpecRow> = [
  ["action_header", "    check:", "    A step called check:", { action: "check" }],
  ["guard", "      if (balance >= amt) {", "      If balance is at least amt,", { action: "check", vars: ["balance", "amt"] }],
  [
    "update",
    "        deduct: balance := balance - amt;",
    "        then, in a new step called deduct, take amt off balance.",
    { action: "deduct", vars: ["balance"] },
  ],
];

const fixedSteps: ReadonlyArray<SpecRow> = [
  ["action_header", "    withdraw:", "    A step called withdraw:", { action: "withdraw" }],
  ["guard", "      if (balance >= amt) {", "      If balance is at least amt,", { action: "withdraw", vars: ["balance", "amt"] }],
  [
    "update",
    "        balance := balance - amt;",
    "        then, in the same step, take amt off balance.",
    { action: "withdraw", vars: ["balance"] },
  ],
];

const tail: ReadonlyArray<SpecRow> = [
  ["pluscal", "      }", "      That is the end of the if."],
  ["pluscal", "  }", "  That is all a machine does."],
  ["pluscal", "} *)", "The PlusCal part ends here. ttla translates it to TLA+."],
  BLANK,
  [
    "invariant",
    "NoOverdraft == balance >= 0",
    "The rule NoOverdraft says: balance is 0 or more.",
    { rule: "NoOverdraft", vars: ["balance"] },
  ],
  ["footer", "====", "End of the file."],
];

export const ATM_STARTER_SPEC = defineSpec(
  {
    id: "ch08-bank-atm-starter",
    moduleName: "BankATM",
    title: "BankATM.tla",
    summary: "Each cash machine checks the balance in one step and takes the money in the next, so both can pass the check before either takes anything.",
    cfg: CFG,
    checkOptions: { deadlock: false },
  },
  [...head, ...starterSteps, ...tail],
);

export const ATM_FIXED_SPEC = defineSpec(
  {
    id: "ch08-bank-atm-fixed",
    moduleName: "BankATM",
    title: "BankATM.tla (fixed)",
    summary: "Checking the balance and taking the money are one step, so the balance never goes below 0.",
    cfg: CFG,
    checkOptions: { deadlock: false },
  },
  [...head, ...fixedSteps, ...tail],
);

export const CHAPTER_08: LearnChapterDef = {
  index: 8,
  slug: "08-closing-the-loop",
  title: "Back to your code",
  subtitle: "Write the steps so they look like code, then check a log from the real program against them.",
  description: "Write two cash machines in PlusCal, find the overdraft, then check a log recorded from the real program against the spec.",
  estimatedMinutes: 22,
  toyName: "Two cash machines, one account",
  prerequisites: [
    "01-states",
    "02-nondeterminism",
    "03-invariants",
    "04-sets-functions",
    "05-deadlock",
    "06-liveness",
    "07-protocols",
  ],
  conceptsIntroduced: [
    "PlusCal writes the steps so they look like code",
    "a label marks where one step ends and the next begins",
    ":= sets a value",
    "process runs the same code more than once",
    "ttla conform checks a recorded run against the spec",
  ],
  directAnswerLead:
    "Two cash machines each take 7 from an account that holds 10. Each one checks the balance and then takes the money, and the other machine can act between those two things, so the account ends at -4.",
  narrativeSections: [
    {
      heading: "The same steps, written like code",
      paragraphs: [
        "Everything so far was plain TLA+: `Init`, `Next`, conditions and primes. This example is written in PlusCal, a way to write the same steps so they look like ordinary code. ttla translates it to TLA+ before it checks anything.",
        "The PlusCal sits inside a comment, from `(* --algorithm BankATM {` on line 4 to `} *)` on line 14. `variable balance = 10` is the account. `process (ATM \\in {1, 2})` runs the code below it twice, as machine 1 and machine 2, and each has its own `amt` of 7.",
        "`:=` sets a value, the way `=` does in Python or JavaScript. `if` works the way you expect.",
        "This page translates the PlusCal each time you press Check. On your own machine the command is `ttla pcal BankATM.tla`.",
      ],
    },
    {
      heading: "A label is where the other machine can cut in",
      paragraphs: [
        "`check:` on line 9 and `deduct:` on line 11 are labels. Everything from one label to the next is one step. Between two labels, the other machine may take a step of its own.",
        "Press Check. `NoOverdraft` breaks. Machine 1 checks and sees 10, which is at least 7. Machine 2 checks and sees 10 as well. Then both deduct, and the balance is -4.",
        "This is the last ticket from chapter 2 again: checking and acting are two steps, and somebody gets in between. Written as code it is harder to spot, which is a good reason to check it.",
      ],
      callout: {
        kind: "pitfall",
        text: "Putting the check and the deduct into one step fixes the spec. It is an honest fix only if the real code also does both in one go, with a lock or a database transaction. Otherwise the spec describes a program you did not write.",
      },
    },
    {
      heading: "Does the real program do what the spec says?",
      paragraphs: [
        "A passing check tells you about the spec. To learn something about the real program, record what it does and compare the two.",
        "`ttla conform BankATM.tla trace.ndjson` reads a log with one line for each thing that happened (`.ndjson` is the usual ending for such a file). Every line is a JSON object holding the values the program saw, such as `{\"balance\": 3, \"pc\": {\"1\": \"Done\", \"2\": \"Done\"}}`. `pc` is the name PlusCal gives to the label each process has reached, and `Done` means it has finished.",
        "The checker goes through the log line by line and asks whether the spec allows a step from the line before to this one. If a line shows something the spec does not allow, it stops there and tells you which line. A value that a line leaves out may be anything.",
        "Try the logs in the example: one that fits the spec, and one in which the balance reaches -4.",
      ],
      callout: {
        kind: "note",
        text: "The checker in this page can check specs and translate PlusCal. The `conform` command itself runs on your own machine. The logs in this page are replayed by a small JavaScript copy of the same matching rule, and it gives the same results for these files.",
      },
    },
    {
      heading: "Keeping it checked",
      paragraphs: [
        "`conform` ends with a number a script can read (its exit code). 0 means the spec allows the recorded run. 20 means the log did something the spec does not allow. 21 means the log is missing or a line could not be read. 22 means the log leaves out so much that too many states fit it. 12 still means a rule broke. A stricter way to run the same check, `ttla --trace` with `--require-all-fields`, ends with 23 when a line leaves out a value.",
        "The command at the end of this chapter does three things. It translates the PlusCal. It checks a log. Then it runs the checker with two options: `--prove` tries to show that a rule holds in every state by reasoning about one step at a time, without visiting the states, and `--por` skips orders that differ only in steps that cannot affect each other.",
        `Teams run these commands automatically each time the code changes. The usual name for that is CI. On GitHub there is a ready-made step for it: \`${FACTS.install.actionUses}\`. A change that breaks the spec fails the check, and a change that makes the program drift away from the spec fails \`conform\`.`,
        "That is the whole loop. Describe the part you care about. State the rule. Let the checker try every order. Fix the step. Then hold the real program to the description.",
      ],
      callout: {
        kind: "tip",
        text: "Record logs from your tests as well as from the live program. A test gives you the same file every time, so you can check it on every change.",
      },
    },
  ],
  prediction: {
    prompt:
      "Machine 1 has checked the balance and has not taken the money yet. The balance still shows 10. What can machine 2 do now?",
    options: [
      {
        id: "a",
        label: "Nothing. It has to wait until machine 1 has finished.",
        correct: false,
        explanation:
          "It would have to wait if the check and the deduct were one step. Here `deduct:` is a label of its own, so a step ends right before it and machine 2 may go next.",
      },
      {
        id: "b",
        label: "Check the balance, see 10, and go on to take 7 as well.",
        correct: true,
        explanation:
          "The label `deduct:` ends the step after the check. Machine 2 can run its own check before machine 1 deducts, and it still sees 10. Both take 7 and the balance ends at -4.",
      },
      {
        id: "c",
        label: "Take its 7 at the same moment as machine 1.",
        correct: false,
        explanation:
          "Steps in a spec never happen at the same moment. They happen one after another, in some order. The trouble here is the order: both checks come before both deducts.",
      },
    ],
  },
  starterSpec: ATM_STARTER_SPEC,
  fixedSpec: ATM_FIXED_SPEC,
  challenge: {
    goal: "Make it impossible for the balance to go below 0. Leave the rule `NoOverdraft`, the starting balance of 10 and the amount of 7 as they are.",
    hint: "Line 11 starts with the label `deduct:`, and a label is where the other machine can cut in. Think about what happens if the check and the deduct sit under one label.",
    solutionTla: specSource(ATM_FIXED_SPEC),
    solutionCfg: CFG,
    verify: (res, tla, cfg) => {
      const problem = checkerProblem(res);
      if (problem !== null) return { passed: false, feedback: problem };
      if (res.status === "invariant") {
        return {
          passed: false,
          feedback: `The balance still goes below 0: ${res.violated_name ?? "NoOverdraft"} breaks. Read the trace and find where the other machine gets in between the check and the deduct.`,
        };
      }
      const { algorithm, outside } = splitPlusCal(tla);
      if (algorithm === null) {
        return { passed: false, feedback: "Keep the example in PlusCal. The (* --algorithm BankATM { ... } *) block is missing." };
      }
      const invariant = definitionBody(outside, "NoOverdraft");
      if (invariant === null || !/^(?:balance\s*>=\s*0|0\s*<=\s*balance)$/.test(invariant) || !cfgHas(cfg, "INVARIANT", "NoOverdraft")) {
        return { passed: false, feedback: "Leave NoOverdraft == balance >= 0 as it was, and keep INVARIANT NoOverdraft in the config file. Changing the rule hides the bug. Change the steps." };
      }
      const intact =
        /\bbalance\s*=\s*10\s*;/.test(algorithm) &&
        /\bamt\s*=\s*7\s*;/.test(algorithm) &&
        /\bbalance\s*:=\s*balance\s*-\s*amt\b/.test(algorithm);
      if (!intact) {
        return {
          passed: false,
          feedback: "Keep balance = 10, amt = 7 and balance := balance - amt. Only the labels should change.",
        };
      }
      if (res.status !== "ok" || res.exit_code !== 0 || res.graph === undefined) {
        return { passed: false, feedback: `The checker stopped with ${res.status} (exit code ${res.exit_code}).` };
      }
      // Judge the goal, not one answer (learn tests pin the supplied solution's 4 states): a machine
      // can still pay out, and every run ends with both machines done.
      const reach = [...reachableStates(res)];
      const states = allStates(res);
      const done = (index: number): boolean => (parseTuple(states[index]?.pc) ?? []).every((pc) => unquote(pc) === "Done");
      if (!reach.some((index) => intOf(states[index]?.balance) === 3)) {
        return { passed: false, feedback: "NoOverdraft holds, but no machine can pay out any more. One of them still has to be able to take 7 when the balance is 10." };
      }
      const stuck = reach.find((index) => !done(index) && outgoingEdges(res, index).every((edge) => edge.to === index));
      if (stuck !== undefined) {
        return { passed: false, feedback: `State ${stuck + 1} is stuck with a machine that never finishes. Every run has to end with both machines done.` };
      }
      return {
        passed: true,
        feedback: `The balance can no longer go below 0. NoOverdraft holds in all ${reach.length} states the checker reached, and each machine always finishes.`,
      };
    },
  },
  relatedPresetIds: ["pluscal-bank", "atm-withdraw", "pluscal-naive-lock"],
  cliBridgeCommand:
    "ttla pcal BankATM.tla && ttla conform BankATM.tla trace.ndjson && ttla --prove --por BankATM.tla",
};
