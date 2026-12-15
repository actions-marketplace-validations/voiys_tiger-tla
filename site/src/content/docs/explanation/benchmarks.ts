import { CLAIMS, FACTS, fmt } from "../../../facts.ts";
import { defineDoc, md, table } from "../support.ts";

const A = FACTS.arena;
const H = FACTS.history.selfBenchRun17;
const G = FACTS.history.selfBenchGpuRun2;
const C105 = FACTS.history.corpus105;
const B = FACTS.history.batchValidation;
const T = FACTS.traceSession;
const F = FACTS.fuzztla;

/**
 * This is where a reader who doubts "The fastest TLA+ model checker" lands, so
 * the direct answer and the first section say what the claim rests on, who
 * measured it, and what it does not mean.
 *
 * Order of evidence (fact ledger, Part 2 and Part 6 item 8): the independent
 * TLA+ Arena numbers first, with their date, measured version and conditions,
 * then the Arena's own ordering and its conformance counts including the
 * crashes; FuzzTLA second; what the numbers do not say third; everything this
 * project measured itself last, under headings that state the provenance.
 *
 * Every Arena, FuzzTLA and TraceSession number comes from src/facts.ts. The
 * per-checker and per-model self-run rows are copied from bench/PROGRESSION.md
 * run 17 and bench/GPU_PROGRESSION.md run 2 (dates and builds in
 * FACTS.history). They are history, not current results, and facts.ts carries
 * only their headline values.
 */
export const benchmarks = defineDoc({
  quadrant: "explanation",
  slug: "benchmarks",
  title: "Benchmarks and methodology",
  description:
    "What \"the fastest TLA+ model checker\" rests on: the independent TLA+ Arena's CPU times and conformance counts, FuzzTLA findings, and older self-run tables.",
  directAnswer: `${CLAIMS.fastestBasis} On ${fmt.arenaDate()} it timed ttla ${A.measuredVersion} at ${fmt.arenaCpu("ttla")} over ${A.sharedModels} models and TLC at ${fmt.arenaCpu("tlc")}. This project does not run the Arena. It does not rank by speed, and ttla was not lowest on every model.`,
  keywords: ["benchmarks", "fastest", "tla+ arena", "fuzztla", "methodology", "cpu time", "peak memory", "java tlc", "tlaplus/Examples", "metal", "gpu", "tracesession"],
  order: 2,
  relatedPaths: [
    "/docs/explanation/limits",
    "/docs/explanation/architecture",
    "/docs/explanation/por-and-symbolic",
    "/docs/guides/large-state-spaces",
    "/docs/guides/migrate-from-tlc",
    "/docs/guides/embed-sdk",
  ],
  sections: [
    {
      heading: "What is being measured",
      body: md`
"Fastest" rests on one source: the [TLA+ Arena](${A.overviewUrl}), a public benchmark that this project does not run. The Arena runs every checker on the same specs and adds up the processor time each one used. ttla's total was the lowest of the ${fmt.word(A.defaultOrder.timedCheckers)} checkers it timed.

A model checker is a program that runs a spec through every state it can reach. A spec is a short file that lists the steps and the rules. The Arena calls a spec with its settings a model, and so does the rest of this page.

What the claim covers:

- **What.** Total CPU time over the ${A.sharedModels} models from the public tlaplus/Examples repository that every timed checker solves.
- **Who.** The Arena's maintainers, in their own CI. Its code and raw results are [public](${A.sourceRepoUrl}).
- **When.** ${fmt.arenaDate()}, on ttla ${A.measuredVersion}. The current release is ${FACTS.version}.
- **How.** ${A.runner}.

What it does not cover:

- It is a sum. On some models another checker used less CPU than ttla.
- The Arena does not rank checkers by speed. It orders them by confirmed defects, and ttla is not first on that ordering.
- It is not a measurement of your spec on your machine.

Independent results come first on this page. Numbers this project measured itself come last, under headings that say so. The two kinds are not the same kind of evidence.
`,
    },
    {
      heading: "Independent TLA+ Arena run",
      body: md`
${CLAIMS.arena}

${CLAIMS.arenaConditions} Each model had a ${A.timeoutSeconds} s timeout.

${table(
  ["Checker", `Total CPU, ${A.sharedModels} shared models`, "Examples solved", "Median peak memory"],
  A.checkers.map((checker) => [
    checker.id === "ttla" ? `**${checker.name}** (${fmt.arenaMeasuredVersion()})` : checker.name,
    fmt.seconds(checker.cpuSeconds),
    fmt.arenaSolved(checker.id),
    fmt.megabytes(checker.medianPeakMemoryMb),
  ]),
  ["left", "right", "right", "right"],
)}

The rows are sorted by the CPU column. That order is this page's, not the Arena's. TLC is the Java model checker most TLA+ users run.

${CLAIMS.arenaResults}

${CLAIMS.arenaPerModel}

Dividing the Arena's two totals, ttla used ${fmt.arenaTimesLessCpuThanTlc()} less CPU than TLC on those models. That division is this page's. The Arena publishes no ratios. The figure is CPU time with one worker. It is not wall-clock time on your machine with \`-workers auto\`.

### The Arena's own ordering

${CLAIMS.arenaOrdering} It lists ${fmt.word(A.defaultOrder.checkersListed)} checkers and times ${fmt.word(A.defaultOrder.timedCheckers)} of them.

The Arena says it is not a contest. Its stated goal is a checker that is sound first and fast second, so it puts agreement with TLC before speed.

### Conformance

The Arena also generates modules, checks each with TLC and with the other checker, and compares the results.

${CLAIMS.arenaConformance}

That is ${fmt.arenaAgreement()} agreement. A crash here means TLC reported an error in the module and ttla stopped without a verdict. The Arena has judged ${A.conformance.disputesAgainstTtla} of the disagreements against ttla and none in its favour. All ${A.conformance.unresolvedDisputes} are open.

These counts describe ttla ${A.measuredVersion}, revision \`${A.measuredRevision}\`. The Arena has not measured ${fmt.version()} yet. When it reruns, this page changes with it.

Sources: the Arena's [performance page](${A.performanceUrl}), [conformance page](${A.conformanceUrl}), [methodology](${A.methodologyUrl}) and [ttla page](${A.url}).
`,
    },
    {
      heading: "Differential testing with FuzzTLA",
      body: md`
[FuzzTLA](${F.repoUrl}) is the TLA+ Foundation's test harness for model checkers. It generates specs, runs each through TLC and through another checker, and files a finding when the two disagree.

${CLAIMS.fuzztla}

ttla has been in the harness since ${fmt.longDate(F.includedSince)}. Being in it is not an endorsement by the TLA+ Foundation.

- [The findings for ttla](${F.findingsUrl}), one file each.
- [PR #${F.pinPr}](${fmt.fuzztlaPrUrl(F.pinPr)}) pinned ${fmt.version()} in the harness.
- [PR #${F.triagePr}](${fmt.fuzztlaPrUrl(F.triagePr)}) closed the last ${fmt.word(F.lateFixes)} after a recheck against TLC.
- [generic/ttla.toml](${F.harnessConfigUrl}) is the harness configuration.

### The first campaign (v${C105.version})

FuzzTLA's first ttla campaign, \`corpus105-ttla\` ([PR #${C105.pr}](${fmt.fuzztlaPrUrl(C105.pr)})), measured v${C105.version} (\`${C105.revision}\`), not the current release.

${table(
  ["Measure", "Result"],
  [
    ["Modules generated", fmt.count(C105.modules)],
    ["Modules both checkers passed", `${fmt.count(C105.bothPass)}; ttla found the same number of distinct states as TLC on all of them`],
    ["Modules where both found a violation", `${fmt.count(C105.bothCounterexample)}; the two traces had the same length on all of them`],
    ["Deviations not attributed to either checker", String(C105.unattributedDeviations)],
    ["Liveness failures", String(C105.livenessFailures)],
    ["Summed worker time", `ttla ${C105.ttlaWorkerMinutes} minutes, TLC ${fmt.count(C105.tlcWorkerMinutes)} minutes`],
  ],
)}

ttla ran many single-worker processes side by side, so the last row is total work, not wall-clock time.
`,
    },
    {
      heading: "What the numbers do not say",
      body: md`
- **They are not your spec.** A spec dominated by one expensive operator, or by a liveness rule (a rule that says something eventually happens) over a large graph, behaves differently. The benchmark that predicts your CI time is your own spec.
- **The Arena measured an older release.** Its numbers describe ${fmt.arenaMeasuredVersion()} with one worker. It has not measured ${fmt.version()}.
- **Not the lowest on every model.** The Arena total is a sum. tlx and Manyan each used less CPU than ttla on some models.
- **Small models mostly measure start-up.** For TLC that includes starting the JVM. Most of TLC's total still comes from the larger models.
- **The memory figure is a tie.** Three checkers share the lowest median. In the raw results that value looks like the smallest the harness records, which is this project's reading and not the Arena's.
- **Defaults only.** \`--por\`, \`--auto-symmetry\`, \`--symbolic\` and \`--portfolio\` change how much work a check does. None of them is in these numbers.
- **Other checkers change too.** Each was timed at the version and on the date shown.
- **Speed is not correctness.** The conformance and FuzzTLA results are the evidence for correct answers. The timing tables are not.
`,
    },
    {
      heading: "Embedded trace validation cost",
      body: md`
This project measured the numbers in this section itself. No raw log is committed for them.

\`TraceSession.push()\` checks one observed state of your system against the spec while the system runs. Measured with \`zig build dst-demo -Doptimize=safe\`:

${table(
  ["Measure", "Value"],
  [
    ["Pushes", `${fmt.count(T.pushes)}: the initial state plus 10 steps for each of 1,000 simulated seeds`],
    ["Wall time", `${T.wallMs} ms`],
    ["Per push", `${fmt.microseconds(T.microsecondsPerPush)} (${fmt.count(T.pushesPerSecond)} pushes/s)`],
    ["Memory growth", `${T.rssDeltaKiB} KiB resident set size`],
    ["Conditions", `${T.conditions}, median of 3 trials`],
  ],
)}

This is the native Zig API. The WebAssembly SDK is slower per push.

Checking whole recorded traces through a prepared model was measured earlier, on v${B.version} built with Zig ${B.zig}: ${fmt.count(B.traces)} traces in ${B.ms} ms, which is ${fmt.microseconds(B.microsecondsPerTrace)} per trace, with ${B.rssDeltaKiB} KiB of memory growth. The repository states the host for that run two ways, as a 4-vCPU and as an 8-vCPU Linux machine.

[Embed ttla in a test or simulator](/docs/guides/embed-sdk) shows the API.
`,
    },
    {
      heading: `Self-run CPU tables (${H.date}, pre-${H.versionLabel} build, one VM)`,
      body: md`
This project measured every number in this section itself (${H.label}). The raw artifact records build \`${H.buildRevision}\` with uncommitted changes, before the ${H.versionLabel} tag. It is history, not a result for ${fmt.version()}. A later rerun of the same build on a slower VM gave a smaller ratio, so these figures depend on the machine.

${table(
  ["Parameter", "Value"],
  [
    ["Run", `\`${H.runId}\`, ${H.date}`],
    ["Machine", `${H.host}, Linux 6.8, created for the run and deleted afterwards`],
    ["Workers", `${H.workers} for every checker`],
    ["Timing", `Wall-clock time of the whole process, ${H.method}`],
    ["Memory", "Peak resident set size of the process, from `/usr/bin/time`"],
    ["Pass criterion", "Distinct-state count and verdict equal to Java TLC v1.8.0, plus three bug gates (`Store` exit 12, `DeadlockGate` exit 11, `LivenessGate` exit 13)"],
  ],
)}

The ${H.suite2Models} models of the examples suite are \`MCLamportMutex\`, \`Barriers\`, \`MCVoting\`, \`MCBinarySearch\`, \`MCDisruptor_MPMC\`, \`PaxosCommit\`, \`EWD998Small\`, \`MCbtree\`, \`FastPaxos\`, \`SpanTree\`, \`cf1s_folklore\` and \`TLCSailfish1\`, from the public tlaplus/Examples repository. A checker that failed a model or a bug gate is listed apart and not compared on total time.

### Examples suite, cold start

${table(
  ["Checker", "Passed", "Total", "Geomean vs Java TLC", "Peak memory"],
  [
    [`ttla (build \`${H.buildRevision}\`)`, `${H.suite2Models}/${H.suite2Models}`, `${fmt.count(H.suite2Ms)} ms`, `${H.geomeanVsTlc}×`, "227.1 MB"],
    ["tlx", "12/12", "5,995.3 ms", "14.3×", "650.3 MB"],
    ["manyan v0.22.0", "12/12", "20,661.8 ms", "8.4×", "635.8 MB"],
    ["everystate", "12/12", "23,614.9 ms", "5.6×", "1,345.2 MB"],
    ["fasttlc v0.6.1", "12/12", "26,992.1 ms", "5.1×", "1,881.8 MB"],
    ["taehoon-tlc-rs", "12/12", "32,875.0 ms", "5.4×", "1,282.9 MB"],
    ["warpspec (cold)", "12/12", "57,941.4 ms", "4.0×", "1,379.2 MB"],
    ["Java TLC v1.8.0", "11/12, one timeout", "72,284.0 ms", "1.0×", "2,472.8 MB"],
  ],
  ["left", "right", "right", "right", "right"],
)}

Did not qualify: \`tla-next\` (12/12 models, failed the \`Store\` bug gate with exit 1 where 12 was expected), \`tla-mc\` (10/12, failed \`DeadlockGate\` and \`LivenessGate\`), \`diodor\` (7/12).

"Geomean vs Java TLC" is the geometric mean of per-model speedups, so every model counts equally. "Total" is a sum, so the slowest models dominate it.

### Quick suite (5 models plus 3 bug gates)

${table(
  ["Checker", "Total", "Peak memory"],
  [
    ["ttla", `${fmt.count(H.quickSuiteMs)} ms`, `${H.quickSuiteRamMb} MB`],
    ["fasttlc", "63.4 ms", "35.6 MB"],
    ["diodor", "800.7 ms", ""],
    ["everystate", "931.7 ms", ""],
    ["manyan", "1,039.8 ms", ""],
    ["warpspec (cold)", "2,600.4 ms", ""],
    ["taehoon-tlc-rs", "6,135.5 ms", ""],
    ["Java TLC v1.8.0", `${fmt.count(H.quickSuiteTlcMs)} ms`, `${H.quickSuiteTlcRamGb} GB`],
  ],
  ["left", "right", "right"],
)}

Did not qualify: \`tla-next\` (failed \`Store\`), \`tlx\` (4/5, the \`Philosophers\` state count differs), \`tla-mc\` (4/5).

### Warm and ahead-of-time compiled runs

These are kept apart because a compile step runs before the timed run.

${table(
  ["Checker", "Suite", "Passed", "Warm run", "Cold compile + run", "Peak memory"],
  [
    ["warpspec (warm)", "Examples (12)", "12/12", "2,825.1 ms", "57,941.4 ms", "327.7 MB"],
    ["ttla (`--aot`)", "Examples (12)", "12/12", "7,501.1 ms", "14,139.0 ms", "228.9 MB"],
    ["warpspec (warm)", "Quick (5)", "5/5", "149.6 ms", "2,600.4 ms", "29.7 MB"],
    ["ttla (`--aot`)", "Quick (5)", "5/5", "1,061.9 ms", "2,225.2 ms", "19.4 MB"],
  ],
  ["left", "left", "right", "right", "right", "right"],
)}

### Where the CPU time went

Per-model times on the examples suite, in milliseconds, ${H.workers} workers, 8-vCPU AMD EPYC Linux VMs. "Run 17" is the ${H.date} build of the tables before it.

${table(
  ["Model", "v0.4.0", "Run 17", "Speedup"],
  [
    ["`FastPaxos`", "4,899.5", "181.4", "27.0×"],
    ["`TLCSailfish1`", "13,848.6", "636.0", "21.8×"],
    ["`cf1s_folklore`", "8,316.4", "576.6", "14.4×"],
    ["`MCbtree`", "2,965.0", "206.1", "14.4×"],
    ["`SpanTree`", "75.5", "10.7", "7.0×"],
    ["`PaxosCommit`", "2,995.5", "671.6", "4.5×"],
    ["`EWD998Small`", "1,697.3", "567.4", "3.0×"],
    ["`Barriers`", "189.4", "71.8", "2.6×"],
    ["`MCDisruptor_MPMC`", "209.5", "100.6", "2.1×"],
    ["`MCVoting`", "156.3", "78.8", "2.0×"],
    ["`MCLamportMutex`", "435.1", "268.6", "1.6×"],
    ["`MCBinarySearch`", "121.5", "94.0", "1.3×"],
    ["**Total**", "**35,909.6**", `**${fmt.count(H.suite2Ms)}**`, "**10.4×**"],
  ],
  ["left", "right", "right", "right"],
)}

The notes recorded with each run attribute the largest factors to four changes: symmetry canonicalisation, memoised recursive operators, streaming subset filters, and pruning of initial states in the liveness tableau. The smallest factors are on models where the plain search loop already dominated. Peak memory fell from 1,194.7 MB to 227.1 MB over the same period. [How ttla is built, and why](/docs/explanation/architecture#how-states-are-stored) describes the state representation behind that.

The totals did not fall in every run. Between two consecutive recorded runs the suite total rose from 4,420 ms to 5,352 ms. A reference checker timed in the same session rose too, from 10.9 s to 12.3 s. That pattern points at a slower VM, not at the code.

The raw results for every self-run, including the checkers left out of the tables, are in \`bench/PROGRESSION.md\` and \`bench/runs/\` in the [repository](${FACTS.repo.url}). [BENCHMARKS.md](${FACTS.repo.benchmarksUrl}) has the summary.
`,
    },
    {
      heading: `Self-run GPU table (${G.date}, one Apple M4 Max)`,
      body: md`
This project measured this table itself (${G.label}): run \`${G.runId}\`, build \`${G.buildRevision}\`, median of 3 runs. \`--gpu\` is opt-in, runs on Apple Silicon only, and does no liveness checking. Every model here matched the CPU search state for state.

${table(
  ["Model", "Distinct states", "Cold wall", "Warm wall", "Cold throughput"],
  [
    ["`Grid4D (64^4)`", "16,777,216", "69.7 ms", "65.4 ms", "240.8M states/s"],
    ["`Philosophers N=7`", "14,267,241", "150.4 ms", "149.1 ms", "94.8M states/s"],
    ["`Commit (10P)`", "60,526,249", "725.4 ms", "730.0 ms", "83.4M states/s"],
    ["`Commit (9P)`", "10,097,891", "126.7 ms", "123.3 ms", "79.7M states/s"],
    ["`Commit (8P)`", "1,686,433", "49.6 ms", "49.1 ms", "34.0M states/s"],
    ["`Philosophers N=6`", "1,356,113", "62.3 ms", "65.1 ms", "21.8M states/s"],
    ["`PaxosCommit (2RM)`", "1,321,761", "103.9 ms", "99.5 ms", "12.7M states/s"],
    ["`MCLamportMutex`", "724,274", "168.9 ms", "168.6 ms", "4.3M states/s"],
  ],
  ["left", "right", "right", "right", "right"],
)}

A spec with a \`PROPERTIES\` entry, or with a construct the GPU path does not support, runs on the CPU engine. \`--dump-gpu-kernel cuda\` prints the generated kernel as CUDA C++.
`,
    },
  ],
});
