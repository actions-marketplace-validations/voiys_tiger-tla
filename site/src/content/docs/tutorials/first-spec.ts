import { FACTS } from "../../../facts.ts";
import { defineDoc, md } from "../support.ts";

/**
 * Every output block was reproduced with the release in FACTS.version
 * (one worker, the default). The spec is 29 lines; the trace's
 * line numbers point into it, so do not reflow it.
 */
export const firstSpec = defineDoc({
  quadrant: "tutorials",
  slug: "first-spec",
  title: "Your first spec: find a bug, fix it, check it again",
  description:
    "Install ttla, write a two-worker counter in TLA+, read the trace that shows a lost update, change one line and check that the rule now holds.",
  directAnswer:
    "Install ttla, write a 29-line TLA+ spec of two workers that each add one to a shared counter, and run `ttla --diff-trace LostUpdate.tla`. It prints a five-state trace in which one update is lost and exits with code 12. Change one line, run it again, and it exits 0 after checking 13 states.",
  keywords: ["tutorial", "getting started", "install", "first spec", "invariant", "counterexample", "diff-trace", "lost update"],
  order: 1,
  relatedPaths: ["/learn/01-states", "/docs/tutorials/ci-verification", "/docs/reference/cli", "/docs/reference/tla-syntax"],
  sections: [
    {
      heading: "What you will do",
      body: md`
You will write a spec: a short file that lists the steps a system can take and the rules it must keep. The language is TLA+, a small language for saying what each part of a system may do in one step. ttla is a model checker: a program that runs a spec through every state it can reach. A state is one snapshot of every variable in the spec.

The system here is two workers. Each reads a shared counter, adds one, and writes the result back. The rule is "when both are done, the counter is 2". ttla finds an order of steps that breaks the rule. Then you change the design and check again.

You need a terminal and a text editor. You do not need Java.
`,
    },
    {
      heading: "1. Install",
      body: md`
On macOS or Linux:

\`\`\`sh
${FACTS.install.unix}
\`\`\`

On Windows, in PowerShell:

\`\`\`powershell
${FACTS.install.windows}
\`\`\`

Check that it runs:

\`\`\`sh
ttla -version
\`\`\`

\`\`\`text
ttla ${FACTS.version} (tiger-tla)
\`\`\`

The macOS and Linux installer puts \`ttla\` in \`~/.local/bin\`. If that directory is not on your \`PATH\`, the installer prints the line to add. Add it and run the check again.
`,
    },
    {
      heading: "2. Write the spec",
      body: md`
Make an empty folder. In it, create \`LostUpdate.tla\` with exactly this text:

\`\`\`tla
---- MODULE LostUpdate ----
EXTENDS Naturals

Workers == {"w1", "w2"}

VARIABLES counter, pc, local

Init ==
  /\ counter = 0
  /\ pc = [w \in Workers |-> "read"]
  /\ local = [w \in Workers |-> 0]

Read(w) ==
  /\ pc[w] = "read"
  /\ local' = [local EXCEPT ![w] = counter]
  /\ pc' = [pc EXCEPT ![w] = "write"]
  /\ UNCHANGED counter

Write(w) ==
  /\ pc[w] = "write"
  /\ counter' = local[w] + 1
  /\ pc' = [pc EXCEPT ![w] = "done"]
  /\ UNCHANGED local

Next == \E w \in Workers : Read(w) \/ Write(w)

NoLostUpdate ==
  (\A w \in Workers : pc[w] = "done") => counter = 2
====
\`\`\`

What each part says:

- \`Init\` is the start: the counter is 0 and both workers are about to read.
- \`Read(w)\` copies the counter into the worker's own \`local\`.
- \`Write(w)\` stores \`local + 1\` back into the counter.
- \`Next\` lets either worker take its next step. It does not say who goes first.
- \`NoLostUpdate\` is the rule. It must hold in every state ttla reaches. TLA+ calls such a rule an invariant.

Next to it, create \`LostUpdate.cfg\`. This file tells ttla what to check:

\`\`\`cfg title="LostUpdate.cfg"
INIT Init
NEXT Next
INVARIANT NoLostUpdate
CHECK_DEADLOCK FALSE
\`\`\`

\`CHECK_DEADLOCK FALSE\` is there because this system stops on purpose once both workers are done. Without it, ttla reports a state with no next step as a deadlock.
`,
    },
    {
      heading: "3. Run it and watch it fail",
      body: md`
\`\`\`sh
ttla --diff-trace LostUpdate.tla
\`\`\`

After three header lines it prints:

\`\`\`text
Error: Invariant NoLostUpdate is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\ counter = 0
/\ pc = [w1 |-> "read", w2 |-> "read"]
/\ local = [w1 |-> 0, w2 |-> 0]

State 2: <Read("w1") line 14, col 3 to line 17, col 22 of module LostUpdate>
pc = [w1 |-> "write", w2 |-> "read"]

State 3: <Read("w2") line 14, col 3 to line 17, col 22 of module LostUpdate>
pc = [w1 |-> "write", w2 |-> "write"]

State 4: <Write("w1") line 20, col 3 to line 23, col 20 of module LostUpdate>
/\ counter = 1
/\ pc = [w1 |-> "done", w2 |-> "write"]

State 5: <Write("w2") line 20, col 3 to line 23, col 20 of module LostUpdate>
pc = [w1 |-> "done", w2 |-> "done"]
13 states generated, 12 distinct states found, 3 states left on queue.
The depth of the complete state graph search is 5.
\`\`\`

\`Error:\` is the expected result here. The spec has a bug and ttla found it. The five states are the trace: the list of steps from the start to the state that breaks the rule.

Ask the shell for the exit code:

\`\`\`sh
echo $?
\`\`\`

\`\`\`text
12
\`\`\`

Exit code 12 means an invariant was violated. In PowerShell, read \`$LASTEXITCODE\` instead.

ttla checks the states nearest the start first, so no shorter trace breaks this rule. It stopped at the first violation. \`3 states left on queue\` counts the states it had found and not yet expanded.
`,
    },
    {
      heading: "4. Read the counterexample",
      body: md`
TLC and ttla call a trace that breaks a rule a counterexample. \`--diff-trace\` prints State 1 in full. From State 2 on it prints only the variables that changed. Follow the trace:

1. **States 2 and 3.** Both workers read. Each now holds \`local = 0\`.
2. **State 4.** \`w1\` writes \`0 + 1\`. The counter is 1.
3. **State 5.** \`w2\` writes \`0 + 1\`. The counter is still 1, and both workers are done.

Two increments ran and the counter is 1. One update was lost. The faulty line is the one \`w2\` ran to reach State 5: \`counter' = local[w] + 1\` uses a value read before \`w1\` wrote.
`,
    },
    {
      heading: "5. Fix it",
      body: md`
Make the write use the counter as it is at the moment of writing. In \`Write(w)\`, change one line from

\`\`\`tla
  /\ counter' = local[w] + 1
\`\`\`

to

\`\`\`tla
  /\ counter' = counter + 1
\`\`\`

Save the file.
`,
    },
    {
      heading: "6. Check it again",
      body: md`
Run the same command again:

\`\`\`sh
ttla --diff-trace LostUpdate.tla
\`\`\`

\`\`\`text
Model checking completed. No error has been found.
  Estimates of the probability that TLC did not check all reachable states
  because two distinct states had the same fingerprint:
  calculated (optimistic):  val = 1.4E-18
15 states generated, 13 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 5.
\`\`\`

\`\`\`sh
echo $?
\`\`\`

\`\`\`text
0
\`\`\`

All 13 reachable states satisfy \`NoLostUpdate\`. \`0 states left on queue\` means the search finished, so 13 is every state and not a sample.

The \`calculated (optimistic)\` line is a side effect of how ttla remembers states. It stores a 128-bit hash of each state, called its fingerprint, and not the state. The number is the estimated chance that two different states got the same fingerprint.
`,
    },
    {
      heading: "What you did",
      body: md`
You wrote a spec, stated a rule, read a five-state trace that breaks it, changed one line, and checked all 13 reachable states.

The result covers two workers, because \`Workers\` has two members. It says nothing about three. ttla ran on one worker thread, its default. Pass \`-workers auto\` to use every core on a larger spec.

Where to go next:

- Run the same check on every push: [Check specs in CI](/docs/tutorials/ci-verification).
- Learn TLA+ one concept at a time, in the browser: [Learn TLA+](/learn/01-states).
- Look up a symbol used in the spec: [TLA+ and .cfg quick reference](/docs/reference/tla-syntax).
- See every flag and exit code: [CLI reference](/docs/reference/cli).
- Read what a passing check does not cover: [What ttla does not do](/docs/explanation/limits).
`,
    },
  ],
});
