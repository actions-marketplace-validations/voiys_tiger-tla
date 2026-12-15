import { FACTS } from "../../../facts.ts";
import { defineDoc, md, table } from "../support.ts";

const L = FACTS.limits;

export const largeStateSpaces = defineDoc({
  quadrant: "guides",
  slug: "large-state-spaces",
  title: "Check large state spaces",
  description:
    "Finish a check that is too slow or too big for RAM: workers, the `-store` disk frontier, `-fpmem`, checkpoints and `-recover`, `--auto-symmetry` and `--por`.",
  directAnswer:
    "When a check is too slow, add `-workers auto`. When it runs out of memory, add `-store DIR` to keep the queue of unexplored states on disk, and `-fpmem` to cap fingerprint RAM. For a run that takes hours, add `-checkpoint` and resume with `-recover`. To explore fewer states, try `--auto-symmetry` or `--por`.",
  keywords: ["large", "state space", "memory", "out of memory", "store", "fpmem", "checkpoint", "recover", "symmetry", "por", "workers", "disk"],
  order: 5,
  relatedPaths: ["/docs/explanation/por-and-symbolic", "/docs/reference/cli", "/docs/explanation/architecture", "/docs/tutorials/ci-verification"],
  sections: [
    {
      heading: "Pick the fix for your symptom",
      body: md`
A state is one snapshot of every variable in the spec, and the state space is every state the spec can reach. ttla visits each one, so a large state space costs time and memory. Find your symptom:

${table(
  ["Symptom", "Do this"],
  [
    ["One core busy, the rest idle", "[Use every core](#use-every-core)"],
    ["Memory grows until the process is killed", "[Move the frontier to disk](#move-the-frontier-to-disk)"],
    ["The run takes hours and the machine may restart", "[Checkpoint and resume](#checkpoint-and-resume)"],
    ["The spec has interchangeable nodes or independent processes", "[Explore fewer states](#explore-fewer-states)"],
    ["An integer range is too large to list", "[Prove it without enumerating](#prove-it-without-enumerating)"],
    ["You need an answer now and a partial one will do", "[Bound or sample the search](#bound-or-sample-the-search)"],
    ["CI repeats the same long check", "[Skip work that is already done](#skip-work-that-is-already-done)"],
  ],
)}

Try a smaller spec first. The state count multiplies with each constant, such as the number of nodes, so lowering one constant removes most of the states.
`,
    },
    {
      heading: "Use every core",
      body: md`
The default is one worker. Ask for one per core:

\`\`\`sh
ttla -workers auto Spec.tla
\`\`\`

Or give a number, for example \`-workers 6\` to leave cores free on a shared machine. The flag accepts 1 to 1024. A run uses at most ${L.generalWorkersMax} worker threads, and at most ${L.bitpackWorkersMax} on the \`bitpack\` tier. A finished run reports the same verdict and the same distinct-state count for any worker count.
`,
    },
    {
      heading: "Move the frontier to disk",
      body: md`
The frontier is the queue of states found and not yet explored. Point \`-store\` at a directory on a fast disk with free space:

\`\`\`sh
ttla -workers auto -store /mnt/scratch/spec-state Spec.tla
\`\`\`

The frontier is written there in checksummed 64 KiB chunks and no longer held in RAM.

ttla remembers each visited state by a 128-bit hash of the state, called its fingerprint. The set of fingerprints stays in memory. Cap it with \`-fpmem\`:

\`\`\`sh
# at most 8192 MiB of fingerprint RAM
ttla -workers auto -store /mnt/scratch/spec-state -fpmem 8192 Spec.tla
\`\`\`

A value between 0 and 1 is read as a fraction of 4096 MiB, so \`-fpmem 0.25\` means 1024 MiB. \`-fpmem\` has an effect only together with \`-store\`.
`,
    },
    {
      heading: "Checkpoint and resume",
      body: md`
Write a checkpoint on a timer, in minutes:

\`\`\`sh
ttla -workers auto -store /mnt/scratch/spec-state -checkpoint 15 Spec.tla
\`\`\`

Or every N levels of the breadth-first search:

\`\`\`sh
ttla -workers auto -store /mnt/scratch/spec-state --checkpoint-levels 2 Spec.tla
\`\`\`

A checkpoint is written atomically as \`checkpoint.tgrd\` and \`ckpt_trace.tgrd\` in the \`-store\` directory. Without \`-store\` it goes to the \`-metadir\` directory, and without that to \`./states\`.

After an interruption, resume from the same directory with the same spec and \`.cfg\`:

\`\`\`sh
ttla -workers auto -recover /mnt/scratch/spec-state Spec.tla
\`\`\`

The resumed run reports the same totals as an uninterrupted one. If the directory holds no usable checkpoint, the run stops with \`Checkpoint recovery failed\` and exit code 255. It does not start over.
`,
    },
    {
      heading: "Explore fewer states",
      body: md`
Two reductions skip states that cannot change the verdict. Both are opt-in. Both apply to invariants (rules that must hold in every state) and to deadlock checks. Each prints one line that says whether it took effect.

**Interchangeable values.** When a constant is a set of model values that the spec treats alike (nodes, clients, processes), add \`--auto-symmetry\`:

\`\`\`sh
ttla --auto-symmetry Votes.tla
\`\`\`

\`\`\`text
Auto-symmetry (--auto-symmetry): active (1 block(s), 8 model values).
286 states generated, 45 distinct states found, 0 states left on queue.
\`\`\`

The same spec without the flag has 6,561 distinct states. No \`SYMMETRY\` entry or \`Permutations\` definition is needed.

**Independent actions.** When processes mostly touch their own variables, add \`--por\`:

\`\`\`sh
ttla --por Indep.tla
\`\`\`

\`\`\`text
Mode B (--por): active (3 components, 2 invisible, 6 ample commits).
10 states generated, 10 distinct states found, 0 states left on queue.
\`\`\`

Without the flag that spec has 64 distinct states.

When ttla cannot show that a reduction is safe for the spec, it runs the full search and prints the reason:

\`\`\`text
Mode B (--por): falling back to Mode A (all action components are visible to invariants).
Auto-symmetry (--auto-symmetry): falling back to unreduced (checkpoint/recover active).
\`\`\`

A fallback is not an error. The exit code and the verdict are those of the full search.

\`--auto-symmetry\` falls back when:

- \`-checkpoint\`, \`--checkpoint-levels\` or \`-recover\` is in use;
- a liveness rule (a rule that says something eventually happens) or fairness is checked;
- the \`.cfg\` has \`SYMMETRY\`, \`ALIAS\` or \`POSTCONDITION\`;
- \`-continue\` or \`--por\` is also given.

\`--por\` falls back when:

- a liveness rule is checked;
- the \`.cfg\` has \`SYMMETRY\`, \`VIEW\`, \`CONSTRAINT\`, \`ACTION_CONSTRAINT\` or \`POSTCONDITION\`;
- \`-dump\` or \`-continue\` is given;
- every group of actions writes a variable that an invariant reads;
- all actions are connected through shared variables.

Use one reduction per run. With \`-json\`, read \`auto_sym_active\` and \`por_active\` to confirm from a script that the reduction applied. [Partial-order reduction, symmetry and symbolic checking](/docs/explanation/por-and-symbolic) explains how each one works.
`,
    },
    {
      heading: "Prove it without enumerating",
      body: md`
A spec whose size comes from integer ranges, such as balances up to a billion, can be checked without visiting states:

\`\`\`sh
ttla --symbolic Bank.tla
\`\`\`

\`\`\`text
Symbolic mode (--symbolic): Proved safe for all depths via k-induction (k=0).
\`\`\`

This works for specs built from integers and Booleans with addition and comparison. A spec that multiplies two variables ends in a runtime error.

Read the message, not only the exit code. A run that ends with \`Proved bounded-safe up to k=32; unbounded proof open.\` also exits 0, and it covers the first 32 steps only. [Partial-order reduction, symmetry and symbolic checking](/docs/explanation/por-and-symbolic#symbolic-checking-bmc-and-k-induction) explains when that happens.
`,
    },
    {
      heading: "Bound or sample the search",
      body: md`
When the search cannot finish, choose the partial answer you want.

Stop the breadth-first search at a depth. Every run of the spec up to that many steps is checked:

\`\`\`sh
ttla -workers auto -dfid 20 Spec.tla
\`\`\`

The summary line then shows a non-zero \`states left on queue\`. That is the sign that the search was cut off.

Or follow random runs:

\`\`\`sh
ttla -simulate num=10000 -depth 200 -seed 7 Spec.tla
\`\`\`

This follows 10,000 random runs of up to 200 steps each. A violation it finds is real. Finding none proves nothing. Keep the \`-seed\` so that a failure can be reproduced.

To cut the state space in the spec itself, add a \`CONSTRAINT\` entry to the \`.cfg\` that names a state predicate. ttla does not explore past a state that fails it.
`,
    },
    {
      heading: "Skip work that is already done",
      body: md`
\`\`\`sh
ttla -workers auto --cache Spec.tla
\`\`\`

The first run stores two files in \`.tgr_cache\`. A second run with nothing changed returns the stored result. A run where only \`INVARIANT\` or \`PROPERTY\` entries changed reuses the stored states and evaluates those entries.

Use \`--cache-dir DIR\` to put the cache where your CI system preserves it. [Check specs in CI](/docs/tutorials/ci-verification) has the GitHub Actions setup.
`,
    },
    {
      heading: "Double-check a very large run",
      body: md`
Two different states can share a fingerprint. ttla would then treat the second as already visited and skip it. Every run that passes prints an estimate of that chance:

\`\`\`text
  calculated (optimistic):  val = 1.2E-11
\`\`\`

If that number is too large for you, make ttla compare full states whenever fingerprints match. It uses more memory:

\`\`\`sh
ttla -workers auto --exact-keys Spec.tla
\`\`\`
`,
    },
  ],
});
