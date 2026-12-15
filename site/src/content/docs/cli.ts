/**
 * The CLI dataset: every flag in the usage text of `src/main.zig` and every
 * exit code the binary can return: the 14 the usage text lists plus 14, 75,
 * 76 and 77, which it omits (`CheckStatus.exit_code` and
 * `CheckResult.exit_code` in `src/types.zig`). The interactive command
 * builder (P-04b), the `/docs/reference/cli` article and the agent skill all
 * read from here.
 *
 * Checked against the release named by FACTS.version: each `example` parses,
 * and every exit code below was produced by a real run or is asserted by a
 * unit test in `src/types.zig`.
 */
import type { CliFlagDef, ExitCodeEntry } from "../../contracts.ts";
import { FACTS } from "../../facts.ts";

export type CliFlagCategory = CliFlagDef["category"];

export const CLI_FLAG_CATEGORIES: ReadonlyArray<{ readonly id: CliFlagCategory; readonly label: string; readonly blurb: string }> = [
  { id: "core", label: "Checking", blurb: "What to check and how the search runs." },
  { id: "output", label: "Output", blurb: "What gets printed and in which format." },
  { id: "storage", label: "Disk store and checkpoints", blurb: "Keep the search on disk, bound RAM, resume later." },
  { id: "proof", label: "Reductions and proofs", blurb: "Opt-in ways to check less, or to prove more." },
  { id: "trace", label: "Trace validation", blurb: "Check a recorded execution against the spec." },
  { id: "compat", label: "TLC compatibility", blurb: "Accepted so existing TLC command lines keep working." },
];

export const CLI_FLAGS: ReadonlyArray<CliFlagDef> = [
  // --- core ---------------------------------------------------------------
  {
    flag: "-config",
    arg: "FILE",
    category: "core",
    summary: "Configuration file. Default: `SPEC.cfg` next to the spec. `.cfg` is appended when the name lacks it.",
    example: "ttla -config Small.cfg Spec.tla",
  },
  {
    flag: "-workers",
    arg: "N|auto",
    category: "core",
    summary: `Number of worker threads, 1 to 1024. \`auto\` uses one per core. Default: 1. A run uses at most ${FACTS.limits.generalWorkersMax}, and at most ${FACTS.limits.bitpackWorkersMax} on the \`bitpack\` tier.`,
    example: "ttla -workers auto Spec.tla",
  },
  {
    flag: "-deadlock",
    category: "core",
    summary: "Do not check for deadlock. Same effect as `CHECK_DEADLOCK FALSE` in the `.cfg`.",
    example: "ttla -deadlock Spec.tla",
  },
  {
    flag: "-simulate",
    arg: "[PARAMS]",
    category: "core",
    summary:
      "Random simulation instead of exhaustive search. Optional comma-separated PARAMS: `num=N`, `file=PREFIX`, `stats=none|basic|full`.",
    example: "ttla -simulate num=1000 -depth 50 Spec.tla",
  },
  {
    flag: "-depth",
    arg: "N",
    category: "core",
    summary: "Maximum length of each simulated behaviour. Default: 100. Used with `-simulate`.",
    example: "ttla -simulate -depth 50 Spec.tla",
  },
  {
    flag: "-seed",
    arg: "N",
    category: "core",
    summary: "PRNG seed for `-simulate`. The same seed reproduces the same run.",
    example: "ttla -simulate num=100 -seed 7 Spec.tla",
  },
  {
    flag: "-aril",
    arg: "N",
    category: "core",
    summary: "PRNG aril for `-simulate`.",
    example: "ttla -simulate -seed 7 -aril 3 Spec.tla",
  },
  {
    flag: "-dfid",
    arg: "N",
    category: "core",
    summary: "Bound the breadth-first search at depth N.",
    example: "ttla -dfid 20 Spec.tla",
  },
  {
    flag: "--tier",
    arg: "auto|general|bitpack|compare",
    category: "core",
    summary:
      "State-storage tier. `auto` (default) picks one, `general` and `bitpack` force one, `compare` runs both and reports a mismatch.",
    example: "ttla --tier general Spec.tla",
  },
  {
    flag: "--cache",
    category: "core",
    summary:
      "Opt-in verification cache. Returns the stored result when nothing changed, and reuses the stored state space when only invariants changed.",
    example: "ttla --cache Spec.tla",
  },
  {
    flag: "--cache-dir",
    arg: "DIR",
    category: "core",
    summary: "Cache directory. Default: `.tgr_cache`. Implies `--cache`.",
    example: "ttla --cache-dir .ci/tgr_cache Spec.tla",
  },
  {
    flag: "-DTLA-Library=",
    arg: "DIRS",
    category: "core",
    summary:
      "Extra directories searched for `EXTENDS` and `INSTANCE` modules, separated by `:` (`;` on Windows). The `TLA_LIBRARY` environment variable adds more.",
    example: "ttla -DTLA-Library=./modules Spec.tla",
  },
  {
    flag: "--exact-keys",
    category: "core",
    summary: "Compare full states on a fingerprint hit instead of trusting the fingerprint alone.",
    example: "ttla --exact-keys Spec.tla",
  },
  {
    flag: "--gpu",
    category: "core",
    summary: "Opt-in breadth-first search on an Apple Silicon GPU through Metal. No liveness checking. Falls back to the CPU engine.",
    example: "ttla --gpu Spec.tla",
  },
  {
    flag: "--gpu-sim",
    category: "core",
    summary: "Run the GPU search kernel in a CPU simulator that produces the same bits.",
    example: "ttla --gpu-sim Spec.tla",
  },
  {
    flag: "--dump-gpu-kernel",
    arg: "msl|cuda [FILE]",
    category: "core",
    summary: "Write the generated GPU search kernel, as MSL 3.1 or CUDA C++, to FILE or stdout.",
    example: "ttla --dump-gpu-kernel msl Spec.tla",
  },
  {
    flag: "--aot",
    category: "core",
    summary:
      "Opt-in: generate C for the spec, compile it with the system C compiler (`cc -O3`) and cache the module by BLAKE3 hash. Falls back to the default engine when it declines. Needs a C compiler.",
    example: "ttla --aot Spec.tla",
  },
  {
    flag: "--aot-cache-dir",
    arg: "DIR",
    category: "core",
    summary: "Cache directory for `--aot` modules. Default: `$XDG_CACHE_HOME/ttla/aot`. Implies `--aot`.",
    example: "ttla --aot-cache-dir .ci/aot Spec.tla",
  },
  {
    flag: "--no-aot-cache",
    category: "core",
    summary: "Recompile the `--aot` module and ignore the cached one. Implies `--aot`.",
    example: "ttla --no-aot-cache Spec.tla",
  },
  {
    flag: "--unicode",
    category: "core",
    summary: "Accept Unicode TLA+ operators such as `∧`, `∨`, `∈`, `∀` and `∃`. They are normalized in memory before checking; the file is not changed.",
    example: "ttla --unicode Spec.tla",
  },
  {
    flag: "--auto-cfg",
    category: "core",
    summary: "Infer a configuration when `SPEC.cfg` is missing.",
    example: "ttla --auto-cfg Spec.tla",
  },
  {
    flag: "--help",
    category: "core",
    summary: "Print the usage text and exit 0. Aliases: `-help`, `-h`.",
    example: "ttla --help",
  },
  {
    flag: "-version",
    category: "core",
    summary: `Print \`ttla ${FACTS.version} (tiger-tla)\` and exit 0. Alias: \`--version\`.`,
    example: "ttla -version",
  },

  // --- output -------------------------------------------------------------
  {
    flag: "-json",
    category: "output",
    summary: "Print one JSON result object on stdout instead of TLC-style text. The verdict is still the exit code.",
    example: "ttla -json Spec.tla",
  },
  {
    flag: "--diff-trace",
    category: "output",
    summary: "In a trace, print only the variables that changed, from state 2 on.",
    example: "ttla --diff-trace Spec.tla",
  },
  {
    flag: "-dump",
    arg: "[dot] FILE",
    category: "output",
    summary: "Write every distinct reachable state as text, or with `dot` the state graph as Graphviz DOT.",
    example: "ttla -dump dot graph.dot Spec.tla",
  },
  {
    flag: "-dumpTrace",
    arg: "FMT FILE",
    category: "output",
    summary: "Write a counterexample trace in `json`, `tla`, `cbor`, `dot`, `tlcaction`, or `tlc` format.",
    example: "ttla -dumpTrace cbor trace.cbor Spec.tla",
  },
  {
    flag: "-loadTrace",
    arg: "FMT FILE",
    category: "output",
    summary: "Restrict the search to the trace in FILE, in `json` or `tlc` format.",
    example: "ttla -loadTrace json trace.json Spec.tla",
  },
  {
    flag: "--dump-itf",
    arg: "FILE",
    category: "output",
    summary: "Write a counterexample trace in Apalache/Quint ADR-015 ITF JSON format.",
    example: "ttla --dump-itf trace.itf.json Spec.tla",
  },
  {
    flag: "--dump-mermaid",
    arg: "FILE",
    category: "output",
    summary: "Export a counterexample trace as a Mermaid `stateDiagram-v2` or `sequenceDiagram`.",
    example: "ttla --dump-mermaid trace.mmd Spec.tla",
  },
  {
    flag: "--mermaid-style",
    arg: "state|sequence",
    category: "output",
    summary: "Mermaid diagram style for `--dump-mermaid`: `state` (default) or `sequence`.",
    example: "ttla --dump-mermaid trace.mmd --mermaid-style sequence Spec.tla",
  },
  {
    flag: "--dump-svg",
    arg: "FILE",
    category: "output",
    summary: "Export a counterexample trace (or `AnimView` / `SVG.tla` frames) as standalone SVG.",
    example: "ttla --dump-svg trace.svg Spec.tla",
  },
  {
    flag: "--svg-theme",
    arg: "dark|light",
    category: "output",
    summary: "Color theme for `--dump-svg`: `dark` (default) or `light`.",
    example: "ttla --dump-svg trace.svg --svg-theme light Spec.tla",
  },
  {
    flag: "-tool",
    category: "output",
    summary: "Wrap each message in TLC's `-tool` framing (`@!@!@STARTMSG` / `@!@!@ENDMSG`) for programs that parse TLC output.",
    example: "ttla -tool Spec.tla",
  },
  {
    flag: "-terse",
    category: "output",
    summary: "Quieter output: no `Print` echo and no `--por`, `--auto-symmetry` or `--symbolic` notice line.",
    example: "ttla -terse Spec.tla",
  },
  {
    flag: "-nowarning",
    category: "output",
    summary: "Suppress warnings.",
    example: "ttla -nowarning Spec.tla",
  },
  {
    flag: "--perf-report",
    category: "output",
    summary: "Print a performance summary of the run and a GitHub issue URL to attach it to. The summary contains no spec source.",
    example: "ttla --perf-report Spec.tla",
  },

  // --- storage ------------------------------------------------------------
  {
    flag: "-store",
    arg: "DIR",
    category: "storage",
    summary: "Keep the queue of unexplored states in DIR, in checksummed 64 KiB chunks, and not in RAM.",
    example: "ttla -workers auto -store /tmp/tla-state Spec.tla",
  },
  {
    flag: "-fpmem",
    arg: "N|F",
    category: "storage",
    summary:
      "Fingerprint RAM cap with `-store`: N in MiB, or a fraction 0 < F < 1 read as F × 4096 MiB. Alias: `--fp-mem`.",
    example: "ttla -store /tmp/tla-state -fpmem 64 Spec.tla",
  },
  {
    flag: "-checkpoint",
    arg: "M",
    category: "storage",
    summary: "Write an atomic checkpoint every M minutes. `0` disables.",
    example: "ttla -store /tmp/tla-state -checkpoint 15 Spec.tla",
  },
  {
    flag: "--checkpoint-levels",
    arg: "N",
    category: "storage",
    summary: "Write an atomic checkpoint every N BFS levels.",
    example: "ttla -store /tmp/tla-state --checkpoint-levels 2 Spec.tla",
  },
  {
    flag: "-recover",
    arg: "DIR",
    category: "storage",
    summary: "Resume checking from the verified checkpoint in DIR.",
    example: "ttla -workers auto -recover /tmp/tla-state Spec.tla",
  },

  // --- proof --------------------------------------------------------------
  {
    flag: "--por",
    category: "proof",
    summary:
      "Opt-in partial-order reduction (Mode B) for invariant and deadlock checks. Prints the reason when it falls back to the full search.",
    example: "ttla --por Spec.tla",
  },
  {
    flag: "--auto-symmetry",
    category: "proof",
    summary:
      "Opt-in symmetry reduction: finds sets of interchangeable model values and stores one state per group of equivalent states. Invariant and deadlock checks only.",
    example: "ttla --auto-symmetry Spec.tla",
  },
  {
    flag: "--symbolic",
    category: "proof",
    summary: "Opt-in symbolic checking: bounded model checking plus k-induction over linear integer arithmetic and Booleans. The solver is part of the binary.",
    example: "ttla --symbolic Spec.tla",
  },
  {
    flag: "--symbolic=ic3",
    category: "proof",
    summary: "Export a finite-domain spec to BTOR2 and check it with an external IC3/PDR solver (`rIC3`, `pono`, `bitwuzla`, `avr` or `btormc`), which you install yourself.",
    example: "ttla --symbolic=ic3 Spec.tla",
  },
  {
    flag: "--symbolic-depth",
    arg: "N",
    category: "proof",
    summary: "Maximum BMC / k-induction unrolling depth for `--symbolic`. Default: 32.",
    example: "ttla --symbolic --symbolic-depth 64 Spec.tla",
  },
  {
    flag: "--export-btor2",
    arg: "FILE",
    category: "proof",
    summary: "Write a finite-domain spec to FILE in BTOR2, a hardware model-checking format.",
    example: "ttla --export-btor2 model.btor2 Spec.tla",
  },
  {
    flag: "--ic3-solver",
    arg: "PATH",
    category: "proof",
    summary: "Path to an external BTOR2/IC3 solver binary. Implies `--symbolic=ic3`.",
    example: "ttla --ic3-solver rIC3 Spec.tla",
  },
  {
    flag: "--portfolio",
    category: "proof",
    summary: "Race guided bug-hunter threads against the exhaustive search, and against IC3 when `--symbolic=ic3` is also given.",
    example: "ttla --portfolio -workers auto Spec.tla",
  },
  {
    flag: "--hunters",
    arg: "N",
    category: "proof",
    summary: "Number of guided bug-hunter threads for `--portfolio` (default: 2 when `-workers >= 2`).",
    example: "ttla --portfolio --hunters 4 -workers 8 Spec.tla",
  },
  {
    flag: "--prove",
    category: "proof",
    summary:
      "Inductive invariant prover: checks `Init => Inv` and `Inv /\\ Next => Inv'`, and classifies a counterexample to induction as reachable or not.",
    example: "ttla --prove Spec.tla",
  },
  {
    flag: "--triage-depth",
    arg: "N",
    category: "proof",
    summary: "Steps from `Init` searched when `--prove` decides whether a counterexample is reachable. Default: 8, maximum 1024.",
    example: "ttla --prove --triage-depth 16 Spec.tla",
  },
  {
    flag: "--vacuity",
    category: "proof",
    summary: "Detect a dead `Init`, vacuous invariants and dead `Next` actions. Exits 24 when any check fails.",
    example: "ttla --vacuity Spec.tla",
  },
  {
    flag: "--observation",
    arg: "OP",
    category: "proof",
    summary: "Check that some reachable state satisfies the predicate `OP`. Repeatable. Exits 24 when none does.",
    example: "ttla --observation ReachedCommit Spec.tla",
  },

  // --- trace --------------------------------------------------------------
  {
    flag: "--trace",
    arg: "FILE|-",
    category: "trace",
    summary: "Validate an NDJSON or ITF execution trace against the spec. `-` reads the trace from stdin.",
    example: "ttla --trace trace.ndjson Spec.tla",
  },
  {
    flag: "--trace-format",
    arg: "auto|ndjson|itf",
    category: "trace",
    summary: "Input trace format for `--trace`: `auto` (default), `ndjson`, or ADR-015 `itf`.",
    example: "ttla --trace trace.itf.json --trace-format itf Spec.tla",
  },
  {
    flag: "--max-hidden-steps",
    arg: "N",
    category: "trace",
    summary: "Allow up to N unlogged spec steps between two trace lines. Default: 0, maximum 1024.",
    example: "ttla --trace trace.ndjson --max-hidden-steps 2 Spec.tla",
  },
  {
    flag: "--require-all-actions",
    category: "trace",
    summary: "Exit 23 when the trace never exercises some action of `Next`.",
    example: "ttla --trace trace.ndjson --require-all-actions Spec.tla",
  },
  {
    flag: "--require-all-fields",
    category: "trace",
    summary: "Exit 23 when some spec variable is never observed anywhere in the trace.",
    example: "ttla --trace trace.ndjson --require-all-fields Spec.tla",
  },
  {
    flag: "--max-stutters",
    arg: "N",
    category: "trace",
    summary: "Exit 23 when the trace has more than N stuttering steps (consecutive lines with no state change).",
    example: "ttla --trace trace.ndjson --max-stutters 0 Spec.tla",
  },

  // --- compat -------------------------------------------------------------
  {
    flag: "-cleanup",
    category: "compat",
    summary: "Accepted for TLC compatibility. No effect.",
    example: "ttla -cleanup Spec.tla",
  },
  {
    flag: "-noGenerateSpecTE",
    category: "compat",
    summary: "Accepted for TLC compatibility. No effect.",
    example: "ttla -noGenerateSpecTE Spec.tla",
  },
  {
    flag: "-metadir",
    arg: "DIR",
    category: "compat",
    summary: "TLC's metadata directory. Checkpoints are written here when `-store` is not given.",
    example: "ttla -metadir states -checkpoint 15 Spec.tla",
  },
  {
    flag: "-fp",
    arg: "N",
    category: "compat",
    summary: "TLC's fingerprint polynomial index, 0 to 130. Accepted; no effect on the result.",
    example: "ttla -fp 7 Spec.tla",
  },
  {
    flag: "-fpbits",
    arg: "N",
    category: "compat",
    summary: "Accepted for TLC compatibility. No effect on the result.",
    example: "ttla -fpbits 1 Spec.tla",
  },
  {
    flag: "-coverage",
    arg: "N",
    category: "compat",
    summary: "Accepted for TLC compatibility. No effect on the result.",
    example: "ttla -coverage 1 Spec.tla",
  },
  {
    flag: "-lncheck",
    arg: "S",
    category: "compat",
    summary: "Accepted for TLC compatibility. No effect on the result.",
    example: "ttla -lncheck final Spec.tla",
  },
];

/**
 * The 13 exit codes of the usage text (`src/main.zig:250-252`), ascending.
 * Meanings follow what the binary does (`CheckStatus.exit_code` in
 * `src/types.zig`, `ConformKind.exit_code` in `src/conform.zig`,
 * `TraceStatus.exit_code` in `src/trace.zig`).
 */
export const EXIT_CODES: ReadonlyArray<ExitCodeEntry> = [
  {
    code: 0,
    name: "success",
    meaning: "The check finished and nothing was violated. Also `--help`, `-version`, a successful `pcal`, and a trace that conforms.",
  },
  {
    code: 1,
    name: "usage error",
    meaning: "The command line could not be parsed: unknown option, missing value, bad number, no spec, or two specs.",
  },
  {
    code: 10,
    name: "assumption",
    meaning: "An `ASSUME` in the spec is false for the configured constants.",
  },
  {
    code: 11,
    name: "deadlock",
    meaning: "A reachable state has no successor and deadlock checking is on.",
  },
  {
    code: 12,
    name: "safety",
    meaning:
      "An `INVARIANT` is violated. Also a `--prove` run that does not prove the invariant, and an invariant violated along a validated trace.",
  },
  {
    code: 13,
    name: "liveness",
    meaning: "A `PROPERTY` is violated, for example a liveness rule (one that says something eventually happens). Its trace is a lasso: a path to a cycle, then the cycle. Action properties such as `[][A]_v` also exit 13.",
  },
  {
    code: 14,
    name: "assertion",
    meaning: "An `Assert(...)` in the spec evaluated to `FALSE`. Not listed in the usage text.",
  },
  {
    code: 20,
    name: "conform/trace divergence",
    meaning: "`conform` or `--trace`: the recorded execution is not a behaviour of the spec.",
  },
  {
    code: 21,
    name: "trace error",
    meaning: "`conform` or `--trace`: the trace file cannot be read or is not valid JSON Lines.",
  },
  {
    code: 22,
    name: "conform limit",
    meaning: "`conform`: more spec states are consistent with the trace than the limit allows (default 100,000).",
  },
  {
    code: 23,
    name: "coverage failed",
    meaning:
      "`--trace`: the trace matched, but a coverage gate failed (`--require-all-actions`, `--require-all-fields` or `--max-stutters`).",
  },
  {
    code: 24,
    name: "quality/mutation/suite gate failed",
    meaning: "`mutate`, `quality`, `suite`, `--vacuity`, or `--observation`: a spec quality or manifest gate failed.",
  },
  {
    code: 75,
    name: "evaluation error",
    meaning:
      "Evaluating the spec, `Init`, `Next`, a property or a constraint failed, or an error was raised inside a nested call (TLC error code 2100). Not listed in the usage text.",
  },
  {
    code: 76,
    name: "invariant evaluation error",
    meaning: "Evaluating an invariant directly failed, for example a type error inside `INVARIANT` (TLC error code 2111). Not listed in the usage text.",
  },
  {
    code: 77,
    name: "tautology",
    meaning: "A `PROPERTY` is a tautology, so it can never fail. Not listed in the usage text.",
  },
  {
    code: 150,
    name: "parse error",
    meaning: "The TLA+ module or a PlusCal algorithm failed to parse or resolve, or the module file was not found.",
  },
  {
    code: 151,
    name: "config error",
    meaning: "The `.cfg` file is missing, malformed, names an undefined operator, or leaves a `CONSTANT` unassigned.",
  },
  {
    code: 255,
    name: "runtime error",
    meaning: "Any other runtime error: an inconclusive `--prove`, a `conform` run whose module fails to load, or a checkpoint that could not be recovered. Evaluation errors in a check exit 75 or 76.",
  },
];

export const flagsInCategory = (category: CliFlagCategory): ReadonlyArray<CliFlagDef> =>
  CLI_FLAGS.filter((entry) => entry.category === category);

/** `-workers N|auto`, `-DTLA-Library=DIRS`, `-json`: the flag as it is typed. */
export const flagSignature = (entry: CliFlagDef): string => {
  if (entry.arg === undefined) return entry.flag;
  return entry.flag.endsWith("=") ? `${entry.flag}${entry.arg}` : `${entry.flag} ${entry.arg}`;
};
