import { FACTS, fmt } from "../../../facts.ts";
import { defineDoc, md } from "../support.ts";

/**
 * What ttla does not do (COPY.md v4, cell 7: the limits list that left the
 * home page). Sources: COPY-v3.md "Right half. H2 (v3): Limits." and the fact
 * ledger, Part 5. Plain statements; numbers only where they are the limit
 * itself, from src/facts.ts. Benchmark numbers stay on the benchmarks article.
 */
export const limits = defineDoc({
  quadrant: "explanation",
  slug: "limits",
  title: "What ttla does not do",
  description:
    "The limits of ttla: it checks a spec, not code, and only inside the limits you set. Its proof modes cover part of TLA+, and some builds do less.",
  directAnswer:
    "ttla checks a spec, not your code, and the search is complete only inside the limits you set. It does not check written proofs, and its proof modes cover part of TLA+. Liveness checking has a size cap, some platforms interpret specs instead of compiling them, and the browser build does less.",
  keywords: ["limits", "limitations", "liveness", "symbolic", "prove", "tlaps", "platforms", "wasm", "embedding", "tlc"],
  order: 4,
  relatedPaths: [
    "/docs/explanation/benchmarks",
    "/docs/explanation/por-and-symbolic",
    "/docs/guides/trace-conformance",
    "/docs/guides/migrate-from-tlc",
    "/docs/reference/wasm-api",
    "/docs/guides/embed-sdk",
  ],
  sections: [
    {
      heading: "It checks the spec, not your code",
      body: md`
ttla runs a spec: a short file that lists the steps and the rules. A bug that exists only in the code is invisible to it unless you also check a log of the running system with \`--trace\`. [Check a real execution against a spec](/docs/guides/trace-conformance) shows how.

A rule that is too weak passes. \`ttla mutate\` plants small bugs in the spec and shows which ones your rules miss.
`,
    },
    {
      heading: "Complete only inside the limits you set",
      body: md`
The search is complete only inside the limits you set, such as two nodes and three clock ticks. Passing with two nodes and three clock ticks says nothing about five nodes. The number of states grows quickly as the limits grow.

Like TLC, the Java model checker most TLA+ users run, ttla uses one worker unless you pass \`-workers\`. Pass \`-workers auto\` to use every core.
`,
    },
    {
      heading: "Proofs and symbolic checking",
      body: md`
It does not check written proofs. Proofs for TLAPS, the TLA+ proof system, are ignored; the \`TLAPS\` module is bundled only so that \`EXTENDS TLAPS\` resolves.

\`--prove\` and \`--symbolic\` cover Booleans, integer arithmetic with addition and comparison, and records, tuples and functions of a fixed shape. A spec that multiplies two variables ends in a runtime error. A \`--symbolic\` run can exit 0 after checking only a fixed depth: read its last line to see whether it proved the rule. [Partial-order reduction, symmetry and symbolic checking](/docs/explanation/por-and-symbolic) explains the fragment.
`,
    },
    {
      heading: "Liveness rules have a size cap",
      body: md`
Rules that say something eventually happens (liveness rules) are checked on a graph capped at ${fmt.powerOfTwo(FACTS.limits.livenessProductNodes)} nodes. That graph pairs every reachable state with the states of a tableau built from the rule, so it can be much larger than the state graph itself. A run that reaches the cap stops with an error instead of a verdict.
`,
    },
    {
      heading: "Platforms",
      body: md`
There are no builds for Windows on ARM64 or for BSD. Specs are compiled to machine code on ${fmt.jitPlatforms()}. On Windows and Intel Macs they are interpreted.

\`--gpu\` runs only on Apple Silicon and checks only rules that must hold in every state. \`--aot\` needs a C compiler on the machine. The PowerShell installer installs the x86_64 Windows build only.
`,
    },
    {
      heading: "The browser build",
      body: md`
The browser build runs on one thread and interprets the spec. It has no disk store, no checkpoints, no \`--prove\`, no \`--por\`, no \`-simulate\` and no \`--trace\`. It reads one module: a spec cannot extend a second file of your own. The [WASM API reference](/docs/reference/wasm-api) lists what it exports.
`,
    },
    {
      heading: "Inside your own process",
      body: md`
\`libtiger_tla\` and the WebAssembly SDK run in your process. A bug in the checker can abort that process. Run specs you do not trust in a subprocess or a WebAssembly worker. [Embed libtiger_tla as an online DST oracle](/docs/guides/embed-sdk) covers the budgets and cancellation it does offer.
`,
    },
    {
      heading: "TLC features it leaves out",
      body: md`
ttla does not generate a trace-explorer spec (\`-generateSpecTE\`, \`-noTE\`), does not offer TLC's \`-debugger\` (it has its own, \`ttla debug\`) and has no \`-userFile\`. \`-postCondition\` is not a flag: write \`POSTCONDITION\` in the \`.cfg\` instead. The \`java\` shim runs only the main class \`tlc2.TLC\`. An option ttla does not know stops the run with exit code 1. [Migrate from Java TLC](/docs/guides/migrate-from-tlc) lists every option that differs.
`,
    },
    {
      heading: "Speed and agreement with TLC",
      body: md`
The benchmark total is a sum over many models. On some of them another checker used less CPU than ttla. The Arena's conformance run also recorded crashes on generated modules where TLC reported an error, and a few disagreements it has not resolved. The Arena measured an earlier release than ${fmt.version()}. [Benchmarks and methodology](/docs/explanation/benchmarks#independent-tla-arena-run) has every count, with its date and version.
`,
    },
    {
      heading: "A young project",
      body: md`
The first release was on ${fmt.longDate(FACTS.firstReleaseDate)}, and the project has ${fmt.word(FACTS.repo.maintainers)} maintainer. Command-line flags and the C ABI may still change between releases.
`,
    },
  ],
});
