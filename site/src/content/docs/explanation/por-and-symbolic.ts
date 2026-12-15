import { defineDoc, md, table } from "../support.ts";

/**
 * Every output line is real output that was already in this article. Limits
 * of the symbolic modes follow the fact ledger, Part 5 item 4; `--prove` exit
 * codes follow Part 3 ("Inductive proof") and the CLI reference.
 */
export const porAndSymbolic = defineDoc({
  quadrant: "explanation",
  slug: "por-and-symbolic",
  title: "Partial-order reduction, symmetry and symbolic checking",
  description:
    "What ttla's four opt-in modes skip, and what each promises: `--por` and `--auto-symmetry` miss no bug; `--symbolic` and `--prove` can stop short of a proof.",
  directAnswer:
    "ttla has four ways to do less than visit every state: `--por`, `--auto-symmetry`, `--symbolic` and `--prove`. Each one applies or says why it did not. `--por` skips orders of independent steps with the same result. `--auto-symmetry` stores one state per group of equivalent states. `--symbolic` reasons about integers and Booleans with a solver. `--prove` checks that an invariant is inductive.",
  keywords: ["partial-order reduction", "por", "ample set", "symmetry", "symbolic", "bmc", "k-induction", "qf_lia", "smt", "inductive invariant", "cti"],
  order: 3,
  relatedPaths: ["/docs/guides/large-state-spaces", "/docs/explanation/architecture", "/docs/explanation/limits", "/docs/reference/cli"],
  sections: [
    {
      heading: "Why states explode, and three different reasons",
      body: md`
By default ttla visits every state the spec can reach. A state is one snapshot of every variable in the spec. The number of states multiplies with almost everything in a spec. It has three separate causes, and each has its own remedy.

${table(
  ["Cause", "Example", "What multiplies", "Remedy"],
  [
    ["Every order the steps can happen in (interleaving)", "Three processes each take three local steps", "Each order of independent steps is a different path through different states", "Partial-order reduction"],
    ["Symmetry", "Eight interchangeable nodes", "Each renaming of the nodes is a different state", "Symmetry reduction"],
    ["Data", "A balance between 1 and 1,000,000,000", "One state per value", "Symbolic checking"],
  ],
)}

A reduction that skips a state with a bug in it turns "no error found" into a false statement, and the output would not show it. So each reduction follows one rule. It is applied only when ttla can establish, from the spec, that the reduced search finds a violation whenever the full search would. Otherwise ttla runs the full search and prints the reason.

All of them are opt-in, and each prints a line that says whether it was active.
`,
    },
    {
      heading: "Partial-order reduction: Mode A and Mode B",
      body: md`
Take three counters. Each is incremented by its own action up to 3. The invariant, a rule that must hold in every state, mentions the first counter only. The full search visits all 4 × 4 × 4 = 64 combinations. The order in which independent counters tick cannot matter to a rule that reads one of them, so one order is enough.

ttla calls the full search Mode A and the reduced one Mode B. Mode B builds a dependence graph before the search. Two actions are connected when one writes a variable the other reads or writes. A connected component of that graph is a group of actions that cannot affect an action outside the group. At a state, the search may expand one component (an ample set) and not every enabled action, if four conditions hold:

${table(
  ["Condition", "Requirement", "What goes wrong without it"],
  [
    ["C0", "The component has at least one enabled action in this state.", "Expanding no action would invent a deadlock."],
    ["C1", "The component is a complete connected component of the dependence graph.", "An outside action could enable or disable an inside one, so skipped orders could reach different states."],
    ["C2", "No action in the component writes a variable that an invariant reads.", "A skipped order could pass through a state where the invariant is false."],
    ["C3", "Every successor produced is new: none is among the states already visited up to the current depth.", "The search could go around a cycle and postpone the other components forever."],
  ],
)}

C1 and C2 are decided before the search, from the read and write sets the bytecode compiler computes. C0 and C3 are checked at each state. On the three-counter spec this reduces 64 distinct states to 10:

\`\`\`text
Mode B (--por): active (3 components, 2 invisible, 6 ample commits).
\`\`\`

Mode B stops working when the analysis cannot see through the spec. It then runs Mode A and prints a line such as:

\`\`\`text
Mode B (--por): falling back to Mode A (all action components are visible to invariants).
\`\`\`

It falls back for liveness rules (rules that say something eventually happens), \`SYMMETRY\`, \`VIEW\`, state or action constraints, \`ENABLED\` inside an action or invariant, and actions that all share variables.

Two limits follow from the conditions:

- The reduction preserves invariants and deadlocks. It does not preserve liveness rules, which is why they force a fallback.
- A spec in which every action touches one shared record has a single component. Mode B has no order to skip there. It helps specs whose processes keep mostly private state.
`,
    },
    {
      heading: "Symmetry, detected automatically",
      body: md`
Suppose a spec treats the nodes \`n1\` to \`n8\` identically. A state where \`n1\` voted yes and the rest are idle is then, for every rule the spec can state, the same as the state where \`n5\` did. The reachable states fall into groups, called orbits, whose members differ by renaming only. Checking one member of each orbit is enough.

Take eight nodes that are each idle, or have voted yes or no. The full search finds 3^8 = 6,561 states. Up to renaming, a state is described by how many nodes are in each of the three conditions. There are 45 ways to split eight nodes three ways:

\`\`\`text
Auto-symmetry (--auto-symmetry): active (1 block(s), 8 model values).
286 states generated, 45 distinct states found, 0 states left on queue.
\`\`\`

TLC, the Java model checker most TLA+ users run, supports this through a \`SYMMETRY\` entry in the \`.cfg\`. It leaves the proof that the set is symmetric to you. Declare symmetry for a set the spec does not treat symmetrically, and states are hidden with no warning.

\`--auto-symmetry\` does the proof. It looks for constants that are sets of model values and inspects every use of them in the spec. A set qualifies only if no use distinguishes its elements: no ordering, no arithmetic, no indexing into sequences by them, no \`CHOOSE\` over them, no element named individually. A set with one such use is left alone.

Two more checks sit behind the static one:

- Every trace found in the reduced search is replayed against the unreduced semantics before it is reported. A trace is the list of steps from the start to the state that breaks the rule.
- If that replay disagrees, the run is repeated without reduction.

Symmetry reduction preserves invariants and deadlocks. It falls back when a liveness rule or fairness is checked, and alongside \`--por\`, checkpoints and a hand-written \`SYMMETRY\`.
`,
    },
    {
      heading: "Symbolic checking: BMC and k-induction",
      body: md`
Some specs are large for a reason no reduction of the search can fix. A transfer between two accounts whose balances sum to a billion has around a billion states that all behave alike.

\`--symbolic\` does not list states. It translates \`Init\`, \`Next\` and the invariants into formulas over integer and Boolean unknowns and hands questions about them to a solver. It asks two questions, at increasing depth k.

**Bounded model checking (BMC)** asks: is there a sequence of k steps from an initial state to a state that breaks the invariant? A yes comes with concrete values. They are replayed through the ordinary evaluator and reported as a normal trace:

\`\`\`text
Symbolic mode (--symbolic): counterexample found and verified via BMC at k=3.
\`\`\`

**k-induction** asks the converse: can k consecutive states that all satisfy the invariant, and are all different, be followed by one that does not? If no such sequence exists and no violation was found within k steps, the invariant holds at every depth:

\`\`\`text
Symbolic mode (--symbolic): Proved safe for all depths via k-induction (k=0).
\`\`\`

That line is the result for the bank spec. No state was generated.

The solver is part of the binary. It decides linear integer arithmetic with Booleans (the SMT-LIB logic QF_LIA). Integer ranges of any size, \`Nat\` and \`Int\` are handled as bounds and never listed. Records, tuples and functions over finite domains are flattened into scalars.

Where it stops:

- Non-linear arithmetic, such as the product of two variables, is outside the fragment.
- So are data structures without a fixed shape.
- When the translation meets something it cannot express, the run ends with a runtime error. It does not answer "no error" for a spec it could not fully encode.
- Apalache, a symbolic checker for TLA+, covers a wider fragment.

\`--symbolic=ic3\` is a separate path. It exports a finite-domain spec to BTOR2 and runs an IC3 solver that you install.

### A bounded result is not a proof

k-induction can fail to conclude when the invariant is true. Consider a counter that starts at 0 and adds 2, with the invariant \`x # 5\`. No reachable state breaks it. But the induction step asks about any state that satisfies the invariant, and \`x = 3\` does. It is followed by \`x = 5\`. The state 3 is unreachable, and the invariant alone does not say so.

The run then stops at the depth limit and prints what it established:

\`\`\`text
Symbolic mode (--symbolic): Proved bounded-safe up to k=32; unbounded proof open.
\`\`\`

The exit code is 0, because no violation exists within 32 steps. The JSON field \`symbolic_proved\` is \`false\`. A script that needs a full proof must read that field or the message, not the exit code. \`--symbolic-depth N\` changes the limit.
`,
    },
    {
      heading: "Inductive invariants and CTI triage",
      body: md`
\`--prove\` asks the induction question for one step and then explains the answer. An invariant is inductive when two things hold:

- **Initiation:** every initial state satisfies it (\`Init => Inv\`).
- **Consecution:** every step from a state that satisfies it leads to a state that satisfies it (\`Inv /\ Next => Inv'\`).

An inductive invariant holds in every reachable state, with no limit on depth and no listing of states. Many invariants are true and not inductive. They describe the reachable states without excluding the unreachable states that could step into a violation.

When consecution fails, the solver produces a counterexample to induction, a CTI: a state that satisfies the invariant, and a step from it to one that does not. For the counter in the previous section:

\`\`\`text
Inductive Proof (--prove): UNREACHABLE CTI
CTI Pre-State (s0):
x = 3
CTI Post-State (s1) via <Next>:
x = 5
Triage: UNREACHABLE within depth 8; strengthen invariant to exclude s0.
\`\`\`

A CTI alone is ambiguous. If the pre-state can be reached, it is a bug. If it cannot, the invariant is too weak. \`--prove\` tells them apart: it searches from \`Init\` for the pre-state, up to \`--triage-depth\` steps.

${table(
  ["Outcome", "Meaning", "What it tells you", "Exit code"],
  [
    ["`proved`", "Initiation and consecution both hold.", "The invariant holds in every reachable state.", "0"],
    ["`init_violated`", "Some initial state violates the invariant.", "The invariant or `Init` is wrong.", "12"],
    ["`reachable_bug`", "The CTI pre-state is reachable from `Init`.", "A real violation. The trace to it is printed.", "12"],
    ["`unreachable_strengthen_inv`", "The pre-state was not reached within the triage depth.", "The invariant is probably true and not inductive. Exclude the pre-state.", "12"],
    ["`unknown`", "The solver could not decide.", "No result.", "255"],
  ],
)}

For the counter, the CTI points at the missing fact: reachable values are even. Add it to the invariant, \`x % 2 = 0 /\ x # 5\`, and the same command reports \`PROVED\`.

\`--prove\` covers the same fragment as \`--symbolic\`. \`unreachable_strengthen_inv\` exits 12, the code for a violated invariant, although the search found no reachable state that breaks the rule.
`,
    },
    {
      heading: "How the four relate",
      body: md`
${table(
  ["Property", "`--por`", "`--auto-symmetry`", "`--symbolic`", "`--prove`"],
  [
    ["Still visits states", "yes", "yes", "no", "no"],
    ["Removes", "orders of independent steps", "renamings", "data ranges", "the depth limit"],
    ["Checks", "invariants, deadlock", "invariants, deadlock", "invariants, deadlock", "invariants"],
    ["Spec restrictions", "none; falls back", "none; falls back", "integers, Booleans, finite structures", "same as `--symbolic`"],
    ["When it cannot apply", "full search, with a reason", "full search, with a reason", "runtime error", "`unknown`"],
    ["A positive answer means", "same as the full search", "same as the full search", "proof, or bounded-safe up to k", "proof for all depths"],
  ],
)}

\`--por\` and \`--auto-symmetry\` return the full search's verdict or become the full search. \`--symbolic\` and \`--prove\` answer a different question, work on a fragment of TLA+, and state in their output when they have not answered it.

None of them is on by default. The default search visits the states TLC visits. [Benchmarks and methodology](/docs/explanation/benchmarks#independent-tla-arena-run) has the measured agreement. [Check large state spaces](/docs/guides/large-state-spaces) has the commands for each mode.
`,
    },
  ],
});
