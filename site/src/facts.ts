/**
 * The ONE place a product fact may be typed (DESIGN.md §6). Every page, docs
 * article, the Worker's HTML, `/index.md`, `/llms*.txt`, `/skill.md` and the OG
 * cards import from here; `test/facts.test.ts` fails on a fact literal anywhere
 * else and cross-checks these values against the repo (`../src/main.zig`,
 * `../build.zig.zon`, `../mise.toml`, `../README.md`, `../BENCHMARKS.md`,
 * `../src/mcp.zig`).
 *
 * Rules: DOM-free, no imports from the rest of the site. Numbers are numbers;
 * formatting lives in `fmt`. Each value names its source and the date it was
 * checked (all rows from the fact ledger,
 * /tmp/tiger-site-redesign/research/facts-and-product.md, checked 2026-12-15).
 * When the TLA+ Arena reruns, edit `FACTS.arena` once and every output follows.
 */

/** `pub const version` in ../src/main.zig:15 and `.version` in ../build.zig.zon:3 (checked 2026-12-15). */
const VERSION = "0.12.1";
/** github.com/voiys/tiger-tla (`gh api repos/voiys/tiger-tla`, checked 2026-12-15). */
const REPO_SLUG = "voiys/tiger-tla";
const REPO_URL = `https://github.com/${REPO_SLUG}`;
const RAW_MAIN = `https://raw.githubusercontent.com/${REPO_SLUG}/main`;
/** TLA+ Arena site root (footer: "Built on 2026-12-14 from f9a893e by workflow run 49196705092"; fetched 2026-12-15). */
const ARENA_ROOT = "https://tlaplus-arena.julin.ai";
/** TLA+ Foundation FuzzTLA repo (`gh api repos/tlaplus/model-checker-hardening`, checked 2026-12-15). */
const FUZZTLA_REPO = "https://github.com/tlaplus/model-checker-hardening";

export const FACTS = {
  /** ../src/main.zig:15 `pub const version = "0.12.1";`; ../build.zig.zon:3; GitHub release v0.12.1 published 2026-12-14; npm `latest` (checked 2026-12-15). */
  version: VERSION,
  /** ../mise.toml `zig = "0.17.1"`; ../build.zig.zon `.minimum_zig_version`; README "Build from source" (checked 2026-12-15). */
  zig: "0.17.1",
  /** ../LICENSE:1-3; GitHub API `license: MIT` (checked 2026-12-15). */
  license: "MIT",
  /** First GitHub release v0.1.0 (`gh api …/releases`, checked 2026-12-15). */
  firstReleaseDate: "2026-12-03",
  /** README "The command is `ttla`"; install.sh:78-79 also links `tiger-tla` (checked 2026-12-15). */
  binary: "ttla",
  /** LSP 3.17 server on stdio (`src/lsp.zig:1`; live `initialize` response, checked 2026-12-15). */
  lspVersion: "3.17",
  repo: {
    /** `gh api repos/voiys/tiger-tla/contributors`: one human contributor plus a bot (ledger row 4, checked 2026-12-15). */
    maintainers: 1,
    slug: REPO_SLUG,
    url: REPO_URL,
    releasesUrl: `${REPO_URL}/releases`,
    latestReleaseUrl: `${REPO_URL}/releases/latest`,
    tagUrl: `${REPO_URL}/releases/tag/v${VERSION}`,
    benchmarksUrl: `${REPO_URL}/blob/main/BENCHMARKS.md`,
    issuesUrl: `${REPO_URL}/issues`,
    embeddingDocUrl: `${REPO_URL}/blob/main/docs/EMBEDDING.md`,
    licenseUrl: `${REPO_URL}/blob/main/LICENSE`,
  },
  /** ../README.md "Install" (lines 25-61), verified by test/facts.test.ts; behaviour per ledger rows 46-54 (checked 2026-12-15). */
  install: {
    /** install.sh: latest release, SHA-256 verified, ~/.local/bin, macOS + Linux. */
    unix: `curl -fsSL ${RAW_MAIN}/install.sh | sh`,
    /** install.ps1: x86_64 Windows only. */
    windows: `irm ${RAW_MAIN}/install.ps1 | iex`,
    /** npm `tiger-tla`: downloads the release archive on first run, checks pinned SHA-256; 5 OS/CPU pairs; Node >= 20. */
    npx: "npx tiger-tla -workers auto Spec.tla",
    /** npm `@tiger-tla/core` (zero-import WebAssembly SDK). */
    npmSdk: "npm i @tiger-tla/core",
    /** Formula/tiger-tla.rb in the main repo (single-repo tap). */
    brew: `brew tap ${REPO_SLUG} ${REPO_URL}.git && brew install ${REPO_SLUG}/tiger-tla`,
    /** flake.nix (aarch64/x86_64 darwin and linux). */
    nix: `nix run github:${REPO_SLUG} -- -workers auto Spec.tla`,
    /** mise github backend (verified on macOS arm64 only). */
    mise: `mise use github:${REPO_SLUG}`,
    /** skills/tiger-tla/SKILL.md via skills.sh. */
    agentSkill: `npx skills add ${REPO_SLUG}`,
    /** README "Build from source" (needs Zig 0.17.1). */
    source: `git clone ${REPO_URL}.git && cd tiger-tla && zig build -Doptimize=safe`,
    /** GitHub Action at the release tag. */
    actionUses: `${REPO_SLUG}@v${VERSION}`,
    /**
     * action.yml at tag v0.12.1 has `version: default: 'v0.12.0'` (ledger row 53,
     * `gh api …/contents/action.yml?ref=v0.12.1`, checked 2026-12-15), so a snippet
     * must always set `with: version:` or it installs 0.12.0.
     */
    actionVersionInput: `v${VERSION}`,
  },
  /**
   * Independent TLA+ Arena run of 2026-12-14 (ledger rows 12-23). Pages
   * fetched 2026-12-15: overview, /checkers/ttla/, /performance/, /methodology/,
   * plus raw results/examples/*.json from soasme/tlaplus-arena@gh-pages.
   * ../BENCHMARKS.md:103-115 repeats the CPU, memory and results columns.
   */
  arena: {
    url: `${ARENA_ROOT}/checkers/ttla/index.html`,
    overviewUrl: `${ARENA_ROOT}/`,
    performanceUrl: `${ARENA_ROOT}/performance/`,
    methodologyUrl: `${ARENA_ROOT}/methodology/`,
    conformanceUrl: `${ARENA_ROOT}/conformance/`,
    sourceRepoUrl: "https://github.com/soasme/tlaplus-arena",
    /** Footer "Built on 2026-12-14"; raw JSON `'date': '2026-12-14'`. */
    runDate: "2026-12-14",
    /** Revision 26669a81f0df: build.zig.zon says 0.11.0, two commits before the v0.11.0 tag. NOT the current version. */
    measuredVersion: "0.11.0",
    measuredRevision: "26669a8",
    /** "CPU seconds for the 154 models every timed checker solves" (/performance/). */
    sharedModels: 154,
    /** tlaplus/Examples models in the run ("158 of 158"). */
    examplesTotal: 158,
    /** /performance/: "a GitHub-hosted runner (Linux x86_64, 4 CPUs), with one worker". */
    runner: "GitHub-hosted Linux x86_64 runner, 4 CPUs, one worker per checker",
    /** /methodology/: "treat differences of less than about 20% as noise". */
    noisePercent: 20,
    /** Raw JSON: `'timeout': 300.0, 'memory_mb': 8192`. */
    timeoutSeconds: 300,
    /**
     * The six timed checkers, in the order of total CPU time (/performance/:
     * "ttla 83.7 s tlx 140.5 s Manyan 277.1 s everystate 483.8 s WarpSpec 944.4 s
     * TLC 2379.1 s"; overview "N of 158"; /performance/ "Median peak memory").
     * CPU recomputed from raw `cpu_seconds` in the ledger. Order is by this one
     * column only; the Arena itself is "not a leaderboard" and sorts by defects.
     */
    checkers: [
      { id: "ttla", name: "ttla", cpuSeconds: 83.7, solved: 158, medianPeakMemoryMb: 25 },
      { id: "tlx", name: "tlx", cpuSeconds: 140.5, solved: 157, medianPeakMemoryMb: 76 },
      { id: "manyan", name: "Manyan", cpuSeconds: 277.1, solved: 158, medianPeakMemoryMb: 25 },
      { id: "everystate", name: "everystate", cpuSeconds: 483.8, solved: 158, medianPeakMemoryMb: 25 },
      { id: "warpspec", name: "WarpSpec", cpuSeconds: 944.4, solved: 156, medianPeakMemoryMb: 38 },
      { id: "tlc", name: "TLC", cpuSeconds: 2379.1, solved: 157, medianPeakMemoryMb: 219 },
    ],
    /**
     * Derived by the ledger from the Arena's raw results/examples/*.json (not an
     * Arena figure): on the 154 shared models, tlx used less CPU than ttla on 19
     * models and Manyan on 14 (margin > 0.05 s). "Lowest total", never "fastest
     * on every model".
     */
    modelsWhereRivalUsedLessCpu: { tlx: 19, manyan: 14 },
    /**
     * /conformance/ and results/conformance/ttla.json `counts` (rev 26669a8):
     * 9,301 modules, 9,259 agree (99.5%), 39 crash, 3 error-disputed, all
     * unresolved, 0 judged against ttla.
     */
    conformance: { modules: 9301, agreed: 9259, agreePercent: 99.5, crashes: 39, unresolvedDisputes: 3, disputesAgainstTtla: 0 },
    /**
     * Arena overview, default row order ("Rows are ordered by defects, then unresolved disputes"),
     * checked 2026-12-15: Manyan, tlx, WarpSpec, everystate, ttla, TLC, tla-rs. Seven checkers are
     * listed; six are timed (tla-rs is not). Stated on the site so the CPU table is never read as
     * the Arena's own ordering.
     */
    defaultOrder: { position: 5, checkersListed: 7, timedCheckers: 6 },
  },
  /**
   * TLA+ Foundation FuzzTLA (tlaplus/model-checker-hardening), ledger rows 24-30,
   * `gh api …/contents/findings/ttla/ttla-00N.md` on main and `gh pr view`,
   * checked 2026-12-15.
   */
  fuzztla: {
    repoUrl: FUZZTLA_REPO,
    findingsUrl: `${FUZZTLA_REPO}/tree/main/findings/ttla`,
    harnessConfigUrl: `${FUZZTLA_REPO}/blob/main/generic/ttla.toml`,
    /** generic/ttla.toml added in PR #479, merged 2026-12-10. */
    harnessPr: 479,
    includedSince: "2026-12-10",
    /** ttla-001 … ttla-010, every file `state: closed`. */
    filed: 10,
    closed: 10,
    /** ttla-001, -007, -009 closed 2026-12-11 (commit 9a10684, "fixed in ttla v0.11.0"). */
    earlyFixes: 3,
    earlyFixVersion: "0.11.0",
    /** ttla-002…006, -008, -010 closed 2026-12-15 by the FuzzTLA maintainer after a recheck with v0.12.1 (commit 3dfe05e, PR #547). */
    lateFixes: 7,
    /** The release the last seven fixes shipped in. A literal on purpose: it must not move when FACTS.version does. */
    closedAsOfVersion: "0.12.1",
    /** PR #542 "build: pin ttla 21b9ac6f0030 (v0.12.1) and Zig 0.17.1", merged 2026-12-15. */
    pinPr: 542,
    /** PR #547 "Triage findings against the newer versions", merged 2026-12-15. */
    triagePr: 547,
    closedDate: "2026-12-15",
  },
  /**
   * Online TraceSession.push(): ../BENCHMARKS.md:119-124 and tools/dst_sim_demo.zig
   * (ledger row 41, checked 2026-12-15). Self-reported, native Zig API, no raw log
   * committed. Does NOT apply to WASM.
   */
  traceSession: {
    microsecondsPerPush: 9.13,
    pushes: 11000,
    wallMs: 100.44,
    pushesPerSecond: 109518,
    rssDeltaKiB: 0,
    conditions: "native Zig, 8-vCPU Linux VM, 2026-12-13",
  },
  /** docs/EMBEDDING.md:21-215, include/, npm `@tiger-tla/core` (ledger row 40, checked 2026-12-15). */
  sdk: {
    npmPackage: "@tiger-tla/core",
    cliNpmPackage: "tiger-tla",
    /** Shipped bindings. */
    languages: ["C11", "C++17", "Zig", "JavaScript (WebAssembly)"],
    /** Docs recipes through the C ABI, not shipped bindings (README:138). */
    ffiRecipes: ["Rust", "Go"],
    cAbiVersion: 1,
    /** `engines.node` of both npm packages. */
    nodeMin: 20,
  },
  /** WebAssembly modules (ledger rows 39, 45; illustration README "Contradictions" 6; checked 2026-12-15). */
  wasm: {
    /** Playground `tiger-tla.wasm`: `memory`, `__stack_pointer` and 7 functions, 0 imports. */
    playgroundExports: 9,
    /** `@tiger-tla/core`: `memory`, `__stack_pointer` and 12 functions, 0 imports. */
    coreExports: 14,
    coreFunctionExports: 12,
    imports: 0,
  },
  /** ../src/mcp.zig:311-372 `tools_list_json`; live `tools/list` (checked 2026-12-15). */
  mcp: {
    tools: 7,
    toolNames: ["sany_parse", "sany_symbol", "tlc_smoke", "tlc_explore", "tlc_check", "ttla_conform", "ttla_explain"],
  },
  /** ../src/dap.zig:42,63,2414-2426: `ttla debug` listens on TCP 127.0.0.1:4712 unless `--stdio` (checked 2026-12-15). */
  debugger: { host: "127.0.0.1", port: 4712 },
  platforms: {
    /** src/jit_x64.zig:27 (x86_64 and linux); src/jit_a64.zig:25-26 (aarch64 and macos or linux). Elsewhere bytecode is interpreted. */
    jit: ["x86_64 Linux", "ARM64 macOS", "ARM64 Linux"],
    /** v0.12.1 release assets (`gh api …/releases`, ledger row 8, checked 2026-12-15). No Windows ARM64, no BSD. */
    releases: [
      { label: "macOS ARM64", asset: "tiger-tla-aarch64-macos.tar.gz" },
      { label: "macOS x86_64", asset: "tiger-tla-x86_64-macos.tar.gz" },
      { label: "Linux x86_64 (musl, static)", asset: "tiger-tla-x86_64-linux-musl.tar.gz" },
      { label: "Linux ARM64 (musl)", asset: "tiger-tla-aarch64-linux-musl.tar.gz" },
      { label: "Windows x86_64", asset: "tiger-tla-x86_64-windows.zip" },
      { label: "WebAssembly (wasm32)", asset: "tiger-tla-wasm32.tar.gz" },
    ],
  },
  limits: {
    /** src/liveness.zig:31 `const product_max: u64 = 1 << 31;` (ledger Part 5 item 5). */
    livenessProductNodes: 2 ** 31,
    /** src/bitpack_bfs.zig:16 `workers_max: u32 = 8`; general tier up to 16 (illustration README item 3). */
    bitpackWorkersMax: 8,
    generalWorkersMax: 16,
  },
  /**
   * Old evidence, kept only for the benchmarks article, always under its own
   * provenance label. Never present these next to the Arena numbers as the same
   * kind of evidence, and never as a current-version result.
   */
  history: {
    /**
     * bench/PROGRESSION.md run 17 `w29-full-gates-aot`; raw artifact
     * bench/runs/2026-12-09_202004_w29-full-gates-aot.json records
     * `"git_sha": "1b071db", "git_dirty": true`, i.e. a dirty tree before the
     * v0.10.1 tag (ledger Part 6 item 8). ../BENCHMARKS.md:19-30 labels it v0.10.1.
     */
    selfBenchRun17: {
      label: "self-run, 2026-12-09, pre-v0.10.1 build, one 8-vCPU VM, 8 workers",
      date: "2026-12-09",
      runId: "w29-full-gates-aot",
      buildRevision: "1b071db",
      versionLabel: "v0.10.1",
      host: "8-vCPU AMD EPYC Linux VM, 16 GB RAM",
      method: "median of 3 runs, 8 workers, identical configs",
      workers: 8,
      suite2Models: 12,
      quickSuiteMs: 51.2,
      quickSuiteRamMb: 17.2,
      quickSuiteTlcMs: 8461.8,
      quickSuiteTlcRamGb: 1.26,
      suite2Seconds: 3.46,
      suite2Ms: 3463.7,
      suite2RamMb: 227,
      geomeanVsTlc: 27.5,
      warpspecWarmSeconds: 2.83,
      warpspecWarmRamMb: 328,
      warpspecColdSeconds: 57.9,
    },
    /**
     * bench/GPU_PROGRESSION.md run 2 `w29-metal-opt` (2026-12-09T20:18:56Z), same
     * build 1b071db as run 17, median of 3, 10/10 exact parity with CPU BFS.
     */
    selfBenchGpuRun2: {
      label: "self-run, 2026-12-09, pre-v0.10.1 build, one Apple M4 Max (40 GPU cores), Metal 3.1",
      date: "2026-12-09",
      runId: "w29-metal-opt",
      buildRevision: "1b071db",
      host: "Apple M4 Max (40 GPU cores), macOS ARM64, Metal 3.1",
    },
    /**
     * FuzzTLA docs/reports/corpus105-ttla-pbt.md (PR #516, merged 2026-12-11):
     * ttla a4fd43b = v0.10.1 vs TLC 308bdb6 (ledger row 29).
     */
    corpus105: {
      version: "0.10.1",
      revision: "a4fd43b",
      pr: 516,
      modules: 256751,
      bothPass: 62110,
      bothCounterexample: 58371,
      ttlaWorkerMinutes: 472,
      tlcWorkerMinutes: 4327,
      unattributedDeviations: 94,
      livenessFailures: 19,
    },
    /** docs/EMBEDDING.md:8, ../BENCHMARKS.md:124: batch validation measured on v0.12.0 with Zig 0.16.0 (host stated as 4-vCPU and 8-vCPU in two places). */
    batchValidation: {
      version: "0.12.0",
      zig: "0.16.0",
      traces: 10000,
      ms: 434,
      microsecondsPerTrace: 43.4,
      rssDeltaKiB: 0,
    },
  },
} as const;

export type ArenaCheckerId = (typeof FACTS.arena.checkers)[number]["id"];

const en = (n: number): string => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

function arenaChecker(id: ArenaCheckerId): (typeof FACTS.arena.checkers)[number] {
  const found = FACTS.arena.checkers.find((c) => c.id === id);
  if (found === undefined) throw new Error(`facts: unknown Arena checker ${id}`);
  return found;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function longDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m === null) throw new Error(`facts: not an ISO date: ${iso}`);
  const month = MONTHS[Number(m[2]) - 1];
  if (month === undefined) throw new Error(`facts: bad month in ${iso}`);
  return `${Number(m[3])} ${month} ${m[1]}`;
}

export interface Installer {
  readonly id: "unix" | "windows" | "npx" | "npmSdk" | "brew" | "nix" | "mise" | "agentSkill" | "action" | "source";
  readonly label: string;
  readonly command: string;
  readonly note?: string;
}

export const fmt = {
  /** "v0.12.1" */
  version: (): string => `v${FACTS.version}`,
  /** "0.11.0" with a v: "v0.11.0" */
  arenaMeasuredVersion: (): string => `v${FACTS.arena.measuredVersion}`,
  /** "83.7 s" for ttla; "2,379.1 s" for TLC. */
  arenaCpu: (id: ArenaCheckerId = "ttla"): string => fmt.seconds(arenaChecker(id).cpuSeconds),
  /** "25 MB" */
  arenaMemory: (id: ArenaCheckerId = "ttla"): string => fmt.megabytes(arenaChecker(id).medianPeakMemoryMb),
  /** "158/158" */
  arenaSolved: (id: ArenaCheckerId = "ttla"): string => `${arenaChecker(id).solved}/${FACTS.arena.examplesTotal}`,
  /** "14 December 2026" */
  arenaDate: (): string => longDate(FACTS.arena.runDate),
  /** "28×": TLC total CPU / ttla total CPU, rounded down. Our division, not an Arena figure: always label it so. */
  arenaTimesLessCpuThanTlc: (): string =>
    `${Math.floor(arenaChecker("tlc").cpuSeconds / arenaChecker("ttla").cpuSeconds)}×`,
  /** "99.5%" */
  arenaAgreement: (): string => `${FACTS.arena.conformance.agreePercent}%`,
  /** "2,379.1 s" */
  seconds: (n: number): string => `${en(n)} s`,
  /** "25 MB" */
  megabytes: (n: number): string => `${en(n)} MB`,
  /** "9.13 µs" */
  microseconds: (n: number): string => `${en(n)} µs`,
  /** "11,000" */
  count: (n: number): string => en(n),
  /** "9.13 µs per push" */
  traceSessionPush: (): string => `${fmt.microseconds(FACTS.traceSession.microsecondsPerPush)} per push`,
  /** "C11, C++17, Zig and JavaScript (WebAssembly)" */
  sdkLanguages: (): string => {
    const l = FACTS.sdk.languages;
    return `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`;
  },
  /** "x86_64 Linux, ARM64 macOS and ARM64 Linux" */
  jitPlatforms: (): string => {
    const p = FACTS.platforms.jit;
    return `${p.slice(0, -1).join(", ")} and ${p[p.length - 1]}`;
  },
  /** "127.0.0.1:4712" */
  debuggerAddress: (): string => `${FACTS.debugger.host}:${FACTS.debugger.port}`,
  /** "https://github.com/tlaplus/model-checker-hardening/pull/542" */
  fuzztlaPrUrl: (pr: number): string => `${FACTS.fuzztla.repoUrl}/pull/${pr}`,
  /** Every install path, in display order. The action entry always pins `version:`. */
  installers: (): ReadonlyArray<Installer> => [
    { id: "unix", label: "macOS and Linux", command: FACTS.install.unix, note: "Installs the latest release to ~/.local/bin after a SHA-256 check." },
    { id: "windows", label: "Windows (PowerShell)", command: FACTS.install.windows, note: "x86_64 only." },
    { id: "npx", label: "npx (no install)", command: FACTS.install.npx, note: `Downloads the release archive on first run and checks its SHA-256. Node ${FACTS.sdk.nodeMin} or later.` },
    { id: "npmSdk", label: "JS / WASM SDK", command: FACTS.install.npmSdk },
    { id: "brew", label: "Homebrew", command: FACTS.install.brew },
    { id: "nix", label: "Nix", command: FACTS.install.nix },
    { id: "mise", label: "mise", command: FACTS.install.mise },
    { id: "agentSkill", label: "Coding agent skill", command: FACTS.install.agentSkill },
    { id: "action", label: "GitHub Actions", command: fmt.actionSnippet(), note: "The step pins version explicitly, because the action's own default installs an older release." },
    { id: "source", label: "Build from source", command: FACTS.install.source, note: `Needs Zig ${FACTS.zig}.` },
  ],
  /** GitHub Actions step with `with: version:` set (the action's default installs an older release). */
  actionSnippet: (spec = "specs/MyProtocol.tla", args = "-workers auto --diff-trace"): string =>
    [
      `- uses: ${FACTS.install.actionUses}`,
      `  with:`,
      `    version: ${FACTS.install.actionVersionInput}`,
      `    spec: ${spec}`,
      `    args: ${args}`,
    ].join("\n"),
  /** "All 10 findings FuzzTLA filed against ttla are closed (as of v0.12.1)." */
  fuzztlaLine: (): string =>
    `All ${FACTS.fuzztla.filed} findings FuzzTLA filed against ttla are closed (as of v${FACTS.fuzztla.closedAsOfVersion}).`,
  /** "3 December 2026" */
  longDate: (iso: string): string => longDate(iso),
  /** "six" for 6: small counts in prose. Throws above twelve so a large number is never spelled. */
  word: (n: number): string => {
    const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"] as const;
    const w = words[n];
    if (!Number.isInteger(n) || w === undefined) throw new Error(`facts: no word for ${n}`);
    return w;
  },
  /** "2³¹" for 2 ** 31. Throws when n is not a power of two. */
  powerOfTwo: (n: number): string => {
    const exp = Math.log2(n);
    if (!Number.isInteger(exp)) throw new Error(`facts: ${n} is not a power of two`);
    const sup = "⁰¹²³⁴⁵⁶⁷⁸⁹";
    return `2${[...String(exp)].map((d) => sup[Number(d)]).join("")}`;
  },
} as const;

/**
 * Ready-made sentences that are literally true, built from FACTS, so the Worker
 * HTML, /index.md, /llms*.txt, /skill.md and the OG cards say the same thing in
 * the same words (DESIGN.md §7; ledger Part 2 for what may be claimed).
 */
const ttlaArena = arenaChecker("ttla");
const tlcArena = arenaChecker("tlc");
const tlxArena = arenaChecker("tlx");

const HEADLINE = "The fastest TLA+ model checker.";
/** COPY.md v4, Home, Hero, Lead (the bold `ttla` is markup, not text). */
const LEAD =
  "One item left, two shoppers, and both get charged. ttla finds bugs like that. You write down the steps your app can take and a rule that must never break, in a small language called TLA+. ttla tries the steps in every order and shows you the shortest one that breaks the rule.";

export const CLAIMS = {
  /**
   * COPY.md v4 H1. The headline claim, in the project's own voice. It always
   * sits near a link to the benchmarks (`benchmarkPointer`). Never "#1 on the
   * Arena" or "ranked first": the Arena does not rank. Summaries (home, cards,
   * meta, /llms.txt, /skill.md) carry no Arena numerals; the numbers live on
   * /docs/explanation/benchmarks.
   */
  headline: HEADLINE,
  /** COPY.md v4, second line of the H1. */
  subhead: "One binary, no Java.",
  /** COPY.md v4 hero lead, verbatim. */
  lead: LEAD,
  /** COPY.md v4 link under the lead; it goes to the benchmarks. */
  benchmarkPointer: "Don't take our word for it. Check the benchmarks.",
  /** The headline plus the lead: the top of /llms.txt, /index.md and the Worker HTML. */
  description: `${HEADLINE} ${LEAD}`,
  /** COPY.md v4 home meta description, verbatim (143 characters). */
  metaDescription:
    "The fastest TLA+ model checker. One binary, no Java. It tries your app's steps in every order and shows the shortest one that breaks your rule.",
  /** The plain answer to "is it really the fastest", without numerals. Opens the benchmarks article. */
  fastestBasis: `On the TLA+ Arena, an independent benchmark, ttla used the lowest total CPU time of the ${fmt.word(FACTS.arena.checkers.length)} checkers it timed.`,
  /** The Arena result, with its date, measured version and conditions. Never a rank. */
  arena: `On the independent TLA+ Arena run of ${fmt.arenaDate()}, ttla used the lowest total CPU time of the six timed checkers: ${fmt.seconds(ttlaArena.cpuSeconds)} over the ${FACTS.arena.sharedModels} tlaplus/Examples models every timed checker solves (TLC: ${fmt.seconds(tlcArena.cpuSeconds)}; tlx: ${fmt.seconds(tlxArena.cpuSeconds)}). The run measured ttla ${FACTS.arena.measuredVersion}, not the current ${FACTS.version}.`,
  /** Conditions that must travel with any Arena number. */
  arenaConditions: `Conditions: ${FACTS.arena.runner}. The Arena treats differences under about ${FACTS.arena.noisePercent}% as noise.`,
  /** Results and memory, with the ties stated. */
  arenaResults: `ttla reached the recorded result on ${ttlaArena.solved} of ${FACTS.arena.examplesTotal} tlaplus/Examples models, as did Manyan and everystate. Its median peak memory was ${fmt.megabytes(ttlaArena.medianPeakMemoryMb)}, tied lowest with Manyan and everystate.`,
  /** Not fastest everywhere. */
  arenaPerModel: `It was not the lowest on every model: tlx used less CPU on ${FACTS.arena.modelsWhereRivalUsedLessCpu.tlx} of the ${FACTS.arena.sharedModels} models and Manyan on ${FACTS.arena.modelsWhereRivalUsedLessCpu.manyan}.`,
  /** The derived ratio, always attributed. */
  arenaRatio: `Dividing the Arena's two totals, ttla used ${fmt.arenaTimesLessCpuThanTlc()} less CPU than TLC on those models; the Arena itself publishes no ratios.`,
  /** Arena conformance. */
  arenaConformance: `In the same run ttla ${FACTS.arena.measuredVersion} gave TLC's result on ${fmt.count(FACTS.arena.conformance.agreed)} of ${fmt.count(FACTS.arena.conformance.modules)} generated modules. It crashed on ${FACTS.arena.conformance.crashes} where TLC reported an error, and ${FACTS.arena.conformance.unresolvedDisputes} disagreements are unresolved.`,
  /** How the Arena itself orders checkers, and where ttla sits on that ordering. */
  arenaOrdering: `The Arena orders checkers by confirmed defects, then by unresolved disputes. On that ordering ttla is ${FACTS.arena.defaultOrder.position}th of ${FACTS.arena.defaultOrder.checkersListed}.`,
  /** FuzzTLA status. */
  fuzztla: `ttla runs in the TLA+ Foundation's FuzzTLA differential-testing harness as a generic checker. All ${FACTS.fuzztla.filed} findings FuzzTLA filed against it are closed: ${FACTS.fuzztla.earlyFixes} fixed in v${FACTS.fuzztla.earlyFixVersion}, ${FACTS.fuzztla.lateFixes} fixed in v${FACTS.fuzztla.closedAsOfVersion} and closed by the FuzzTLA maintainer on ${longDate(FACTS.fuzztla.closedDate)}.`,
  /** Single binary, static only where true. */
  binary: `One file with no runtime to install (static on Linux).`,
  /** JIT, qualified by platform. */
  jit: `On ${fmt.jitPlatforms()}, the general tier compiles actions to machine code; elsewhere it interprets bytecode.`,
  /** TraceSession throughput with its conditions. */
  traceSession: `TraceSession.push() took ${fmt.microseconds(FACTS.traceSession.microsecondsPerPush)} per step (${fmt.count(FACTS.traceSession.pushesPerSecond)} pushes/s, ${FACTS.traceSession.rssDeltaKiB} KiB RSS growth over ${fmt.count(FACTS.traceSession.pushes)} pushes; ${FACTS.traceSession.conditions}, self-reported).`,
  /** SDK languages, with Rust and Go stated as FFI recipes. */
  sdk: `Embed it from ${fmt.sdkLanguages()}; Rust and Go work through the C ABI.`,
} as const;

/** Kept for contracts.ts and the many existing importers. */
export const SITE_VERSION = FACTS.version;
export const GITHUB_REPO_URL = FACTS.repo.url;
