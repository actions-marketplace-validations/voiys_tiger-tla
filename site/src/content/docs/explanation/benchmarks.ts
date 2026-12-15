import { CLAIMS, FACTS, fmt } from "../../../facts.ts";
import { defineDoc, md, table } from "../support.ts";

const A = FACTS.arena;
const H = FACTS.history.selfBenchRun17;
const G = FACTS.history.selfBenchGpuRun2;
const C105 = FACTS.history.corpus105;
const T = FACTS.traceSession;

/**
 * Order of evidence (fact ledger, Part 2 and Part 6 item 8): the independent
 * TLA+ Arena numbers first, with their date, measured version and conditions;
 * FuzzTLA second; the embedded TraceSession cost third; the self-run CPU and
 * GPU tables last, under a heading that states their provenance. Every
 * headline number comes from src/facts.ts. The per-model self-run rows are
 * copied from bench/PROGRESSION.md run 17 and bench/GPU_PROGRESSION.md run 2
 * (dates and builds in FACTS.history) and are history, not current results.
 */
export const benchmarks = defineDoc({
  quadrant: "explanation",
  slug: "benchmarks",
  title: "Benchmarks and methodology",
  description:
    "Independent TLA+ Arena CPU and memory results with their conditions, FuzzTLA findings, the TraceSession cost, and older self-run CPU and GPU tables.",
  directAnswer: `The independent TLA+ Arena run of ${fmt.arenaDate()} measured ttla ${A.measuredVersion} at ${fmt.arenaCpu("ttla")} of total CPU over ${A.sharedModels} shared tlaplus/Examples models, the lowest of six timed checkers; TLC used ${fmt.arenaCpu("tlc")}. All ${FACTS.fuzztla.filed} FuzzTLA findings filed against ttla are closed. Older self-run tables are kept with their provenance.`,
  keywords: ["benchmarks", "tla+ arena", "fuzztla", "methodology", "cpu time", "peak memory", "java tlc", "tlaplus/Examples", "metal", "gpu", "tracesession"],
  order: 2,
  relatedPaths: [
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
A benchmark number for a model checker answers a narrow question: how much time does this binary need to check this model, with this configuration, on this machine? Everything outside that sentence is not in the number.

This page keeps two kinds of evidence apart. Independent results come first: the [TLA+ Arena](${A.overviewUrl}) times every checker on the same public models, and the TLA+ Foundation's [FuzzTLA](${FACTS.fuzztla.repoUrl}) compares verdicts with TLC on generated specs. Results this project measured itself come last, each with its date, build and machine. Never read the two kinds as the same thing.
`,
    },
    {
      heading: "Independent TLA+ Arena run",
      body: md`
${CLAIMS.arena}

${CLAIMS.arenaConditions} Each model has a ${A.timeoutSeconds} s timeout. The Arena orders checkers by confirmed defects first, so this table is one column of its results, not a rank.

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

${CLAIMS.arenaResults} ${CLAIMS.arenaPerModel}

${CLAIMS.arenaRatio} It measures single-worker CPU time, not end-to-end speed on your machine.

${CLAIMS.arenaConformance}

Sources: the Arena's [performance page](${A.performanceUrl}), its [methodology](${A.methodologyUrl}) and the [ttla page](${A.url}). The run measured revision \`${A.measuredRevision}\`. A later Arena run picks up newer releases; until then these numbers describe ${fmt.arenaMeasuredVersion()}, not ${fmt.version()}.
`,
    },
    {
      heading: "Differential testing with FuzzTLA",
      body: md`
${CLAIMS.fuzztla} The [findings for ttla](${FACTS.fuzztla.findingsUrl}) list each one; [PR #${FACTS.fuzztla.pinPr}](${fmt.fuzztlaPrUrl(FACTS.fuzztla.pinPr)}) pinned ${fmt.version()} and [PR #${FACTS.fuzztla.triagePr}](${fmt.fuzztlaPrUrl(FACTS.fuzztla.triagePr)}) closed the last seven after a recheck against TLC. The harness configuration is [generic/ttla.toml](${FACTS.fuzztla.harnessConfigUrl}).

FuzzTLA's first ttla campaign, \`corpus105-ttla\` ([PR #${C105.pr}](${fmt.fuzztlaPrUrl(C105.pr)})), measured **v${C105.version}** (\`${C105.revision}\`), not the current release. It generated ${fmt.count(C105.modules)} modules. On the ${fmt.count(C105.bothPass)} modules both checkers passed, ttla found the same number of distinct states as TLC. On the ${fmt.count(C105.bothCounterexample)} modules where both found a counterexample, the traces had the same length. That campaign also left ${C105.unattributedDeviations} unattributed deviations and ${C105.livenessFailures} liveness failures. Its summed worker time was ${C105.ttlaWorkerMinutes} minutes for ttla and ${fmt.count(C105.tlcWorkerMinutes)} for TLC; ttla ran many single-worker invocations side by side, so that is total work, not wall time.
`,
    },
    {
      heading: "Embedded trace validation cost",
      body: md`
\`TraceSession.push()\` checks one observed state of your system against the spec while it runs. Measured with \`zig build dst-demo -Doptimize=safe\`: ${fmt.count(T.pushes)} pushes (10 steps plus the initial state for each of 1,000 simulated seeds) took ${T.wallMs} ms, which is ${fmt.traceSessionPush()} and ${fmt.count(T.pushesPerSecond)} pushes/s, with ${T.rssDeltaKiB} KiB RSS growth. Conditions: ${T.conditions}, median of 3 trials. This is a self-reported number for the native Zig API; the WebAssembly SDK is slower per push. See [Embed libtiger_tla as an online DST oracle](/docs/guides/embed-sdk).
`,
    },
    {
      heading: `Self-run CPU tables (${H.date}, pre-${H.versionLabel} build, one VM)`,
      body: md`
The project measured everything in this section itself (${H.label}). The raw artifact records build \`${H.buildRevision}\` with uncommitted changes, before the ${H.versionLabel} tag. It is history, not a result for ${fmt.version()}. Numbers from one cloud VM cannot be compared with numbers from another.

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

The ${H.suite2Models} models of the examples suite are \`MCLamportMutex\`, \`Barriers\`, \`MCVoting\`, \`MCBinarySearch\`, \`MCDisruptor_MPMC\`, \`PaxosCommit\`, \`EWD998Small\`, \`MCbtree\`, \`FastPaxos\`, \`SpanTree\`, \`cf1s_folklore\` and \`TLCSailfish1\`, from the public tlaplus/Examples repository. Checkers that failed a model or a bug gate are listed apart and not compared on total time.

### Examples suite, cold start

${table(
  ["Checker", "Passed", "Total", "Geomean vs Java TLC", "Peak memory"],
  [
    [`tiger-tla (build \`${H.buildRevision}\`)`, `${H.suite2Models}/${H.suite2Models}`, `${fmt.count(H.suite2Ms)} ms`, `${H.geomeanVsTlc}×`, "227.1 MB"],
    ["tlx", "12/12", "5,995.3 ms", "14.3×", "650.3 MB"],
    ["manyan v0.22.0", "12/12", "20,661.8 ms", "8.4×", "635.8 MB"],
    ["everystate", "12/12", "23,614.9 ms", "5.6×", "1,345.2 MB"],
    ["fasttlc v0.6.1", "12/12", "26,992.1 ms", "5.1×", "1,881.8 MB"],
    ["taehoon-tlc-rs", "12/12", "32,875.0 ms", "5.4×", "1,282.9 MB"],
    ["warpspec (cold)", "12/12", "57,941.4 ms", "4.0×", "1,379.2 MB"],
    ["Java TLC v1.8.0 (reference)", "11/12", "72,284.0 ms*", "1.0×", "2,472.8 MB"],
  ],
  ["left", "right", "right", "right", "right"],
)}

Did not qualify: \`tla-next\` (12/12 models, failed the \`Store\` bug gate with exit 1 instead of 12), \`tla-mc\` (10/12, failed \`DeadlockGate\` and \`LivenessGate\`), \`diodor\` (7/12). "Geomean vs Java TLC" is the geometric mean of per-model speedups, so every model counts equally. "Total" is a sum, so the slowest models dominate it.

### Quick suite (5 models plus 3 bug gates)

tiger-tla ${fmt.count(H.quickSuiteMs)} ms (${H.quickSuiteRamMb} MB), fasttlc 63.4 ms (35.6 MB), diodor 800.7 ms, everystate 931.7 ms, manyan 1,039.8 ms, warpspec (cold) 2,600.4 ms, taehoon-tlc-rs 6,135.5 ms; Java TLC v1.8.0 ${fmt.count(H.quickSuiteTlcMs)} ms (${H.quickSuiteTlcRamGb} GB). Did not qualify: \`tla-next\` (failed \`Store\`), \`tlx\` (4/5, \`Philosophers\` state count differs), \`tla-mc\` (4/5).

### Warm and ahead-of-time compiled runs

These are kept apart because a compile step runs before the timed run.

${table(
  ["Checker", "Suite", "Passed", "Warm run", "Cold compile + run", "Peak memory"],
  [
    ["warpspec (warm)", "Examples (12)", "12/12", "2,825.1 ms", "57,941.4 ms", "327.7 MB"],
    ["tiger-tla (--aot)", "Examples (12)", "12/12", "7,501.1 ms", "14,139.0 ms", "228.9 MB"],
    ["warpspec (warm)", "Quick (5)", "5/5", "149.6 ms", "2,600.4 ms", "29.7 MB"],
    ["tiger-tla (--aot)", "Quick (5)", "5/5", "1,061.9 ms", "2,225.2 ms", "19.4 MB"],
  ],
  ["left", "left", "right", "right", "right", "right"],
)}

### Where the CPU time went

Per-model times on the examples suite, in milliseconds, ${H.workers} workers, 8-vCPU AMD EPYC Linux VMs. "Run 17" is the same ${H.date} build as the tables before it.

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

Going by the notes recorded with each run, the largest factors came from replacing repeated work with a better algorithm: symmetry canonicalisation, memoised recursive operators, streaming subset filters, and initial-state tableau pruning for liveness. The smallest are on models already dominated by the plain inner loop. Peak memory fell from 1,194.7 MB to 227.1 MB over the same period, largely through the state representation described in [How tiger-tla is built](/docs/explanation/architecture).

Progress was not monotonic. Between two consecutive recorded runs the suite total moved from 4,420 ms to 5,352 ms while an anchor checker timed in the same session moved the same way, from 10.9 s to 12.3 s. A step like that is what a slower VM looks like.
`,
    },
    {
      heading: `Self-run GPU table (${G.date}, one Apple M4 Max)`,
      body: md`
The project measured this table itself too (${G.label}), run \`${G.runId}\`, build \`${G.buildRevision}\`, median of 3 runs. GPU mode (\`--gpu\`) is opt-in, runs only on Apple Silicon, and checks safety properties only; every model here matched the CPU search state for state.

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

Specs with temporal \`PROPERTIES\` or unsupported constructs fall back to the CPU engine. CUDA C++ kernels can be inspected with \`--dump-gpu-kernel cuda\`.
`,
    },
    {
      heading: "What the numbers do not say",
      body: md`
- **They are not your model.** A spec dominated by one expensive operator, or by liveness over a large graph, can behave very differently. The only benchmark that predicts your CI time is your spec.
- **The Arena measured an older release.** Its numbers describe ${fmt.arenaMeasuredVersion()} on one worker; ${fmt.version()} has not been re-measured there yet.
- **Not the lowest on every model.** The Arena total is a sum; tlx and Manyan each used less CPU than ttla on some models.
- **They compare default behaviour.** \`--por\`, \`--auto-symmetry\`, \`--symbolic\` and \`--portfolio\` can change a problem by orders of magnitude and are not in these numbers.
- **Competitors move.** The other checkers were timed at the versions shown, on the dates shown.
- **Speed is not correctness.** The independent conformance and FuzzTLA results are the evidence for correct answers; the timing tables are not.

The raw results for every self-run, including the checkers left out of the tables, are in \`bench/PROGRESSION.md\` and \`bench/runs/\` in the [repository](${FACTS.repo.url}), and the summary is in [BENCHMARKS.md](${FACTS.repo.benchmarksUrl}).
`,
    },
  ],
});
