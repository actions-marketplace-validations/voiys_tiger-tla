/**
 * Every word on the home page (COPY.md v5, "Home"), DOM-free, so the Foldkit view and the Worker's
 * no-JS HTML render the same text from one place (DESIGN.md 6). Values in COPY.md braces come from
 * src/facts.ts, a generated trace module or src/figures/specs.gen.ts, never typed here.
 *
 * Rich text is a list of inline parts: a string, `{ code }` (mono), `{ strong }` (ink 500) or
 * `{ link }`. tree.ts turns it into ui nodes; landing.test.ts reads every string in this module.
 */
import { LEARN_CHAPTER_SLUGS, sitePathFor } from "../../contracts.ts";
import { CLAIMS, FACTS, fmt } from "../../facts.ts";
import { SEARCH as LEASE_SEARCH, TRACES as LEASE } from "../../figures/lease/trace.gen.ts";
import { RUNS } from "../../figures/oracle/session.gen.ts";
import { TRACES as OVERSELL } from "../../figures/oversell/trace.gen.ts";
import { TRACES as RETRY } from "../../figures/retry/trace.gen.ts";
import { TRACES as CACHE } from "../../figures/cache/trace.gen.ts";
import { TRACES as CRASH } from "../../figures/crash/trace.gen.ts";
import { SPECS } from "../../figures/specs.gen.ts";
import type { Trace } from "../../figures/runtime/types.ts";
import { OVERSELL_DIFF_TRACE } from "./fixtures/oversell-diff-trace.ts";
import { RETRY_TRACE_CHECK } from "./fixtures/retry-trace-check.ts";
import { RUN_LOG } from "./fixtures/run-log.gen.ts";

// ---------------------------------------------------------------------------------------------
// Rich text
// ---------------------------------------------------------------------------------------------

export interface InlineLink {
  readonly href: string;
  readonly label: Rich;
  /** A file to save (the `/specs/*` downloads), not a page. */
  readonly download?: boolean;
}

export type Inline = string | { readonly code: string } | { readonly strong: string } | { readonly link: InlineLink };
export type Rich = ReadonlyArray<Inline>;

const c = (code: string): Inline => ({ code });
const b = (strong: string): Inline => ({ strong });
const a = (href: string, label: Rich | string, download?: boolean): Inline => ({
  link: { href, label: typeof label === "string" ? [label] : label, ...(download === true ? { download } : {}) },
});

/** Plain text of rich text (for tests and accessible names). */
export const plain = (rich: Rich): string =>
  rich
    .map((part) =>
      typeof part === "string" ? part : "code" in part ? part.code : "strong" in part ? part.strong : plain(part.link.label),
    )
    .join("");

// ---------------------------------------------------------------------------------------------
// Values from the traces (nothing below is typed twice)
// ---------------------------------------------------------------------------------------------

/** Steps of a counterexample: states minus the starting one. */
export const stepsOf = (trace: Trace): number => {
  if (trace.purpose !== "counterexample" || trace.violated === null) throw new Error(`[home] ${trace.id} is not a counterexample`);
  return trace.states.length - 1;
};
const ruleOf = (trace: Trace): string => {
  if (trace.violated === null) throw new Error(`[home] ${trace.id} breaks no rule`);
  return trace.violated;
};
/** "Checkout(bob)" -> "Checkout". */
const actionName = (trace: Trace, step: number): string => {
  const action = trace.states[step]?.action;
  if (action === undefined || action === null) throw new Error(`[home] ${trace.id} has no action at step ${step}`);
  return action.replace(/\(.*$/, "");
};
const lastAction = (trace: Trace): string => {
  const action = trace.states[trace.states.length - 1]?.action;
  if (action === undefined || action === null) throw new Error(`[home] ${trace.id} has no last action`);
  return action;
};

const OVERSELL_TRACE = OVERSELL.buggy;
const LEASE_TRACE = LEASE.buggy;
const OVERSELL_STEPS = stepsOf(OVERSELL_TRACE);
const LEASE_STEPS = stepsOf(LEASE_TRACE);

/** The search behind the late save (Fig 3), level by level, straight from the checker. */
const LEVELS = LEASE_SEARCH.buggy.levels.map((level) => level.distinct);
const CHAIN = LEASE_SEARCH.buggy.violatingChain;
if (CHAIN === undefined || CHAIN === null) throw new Error("[home] SEARCH.buggy of the lease spec has no violating chain");
const SHELVES = LEVELS.length;
const BACK = CHAIN.length - 1;
const level = (n: number): number => {
  const value = LEVELS[n - 1];
  if (value === undefined) throw new Error(`[home] the lease search has no level ${n}`);
  return value;
};
const FILED = LEVELS.reduce<number[]>((acc, n) => [...acc, (acc[acc.length - 1] ?? 0) + n], []);
const filed = (n: number): number => {
  const value = FILED[n - 1];
  if (value === undefined) throw new Error(`[home] the lease search has no level ${n}`);
  return value;
};
if (BACK !== LEASE_STEPS) throw new Error(`[home] the search found ${BACK} steps back, the lease trace has ${LEASE_STEPS}`);

/** The log check behind Fig 4 (the run with two charges). */
const RUN = RUNS.diverging;
const RUN_LINES = RUN.log.length;
const DIVERGED = RUN.lines.find((line) => line.status === "diverged");
if (DIVERGED === undefined) throw new Error("[home] RUNS.diverging never diverges");
const DIFF = DIVERGED.diffs[0];
if (DIFF === undefined) throw new Error("[home] the diverged line has no variable diff");
if (RUN_LOG.split("\n").length - 1 !== RUN_LINES) throw new Error("[home] run-log.gen.ts and RUNS.diverging disagree on the number of lines");

// ---------------------------------------------------------------------------------------------
// Links and files
// ---------------------------------------------------------------------------------------------

export const SPEC_FILES = {
  oversell: SPECS.oversell.buggy,
  lease: SPECS.lease.buggy,
} as const;
export type SpecFileId = keyof typeof SPEC_FILES;

/** `/specs/Oversell.tla`: written by scripts/sync-assets.ts; the name must match the module. */
export const specHref = (id: SpecFileId, ext: "tla" | "cfg"): string => `/specs/${SPEC_FILES[id].module}.${ext}`;
export const specName = (id: SpecFileId, ext: "tla" | "cfg"): string => `${SPEC_FILES[id].module}.${ext}`;

const preset = (presetId: string): string => sitePathFor({ _tag: "Playground", presetId });

/** In-page anchors (ids of cells). */
export const ANCHORS = { benchmarks: "benchmarks", install: "install", harder: "a-harder-one" } as const;

export const LINKS = {
  tryOversell: preset("oversell"),
  lease: preset("lease"),
  retry: preset("retry"),
  cache: preset("cache"),
  crash: preset("crash"),
  playground: "/playground",
  learn: "/learn",
  cli: "/docs/reference/cli",
  architecture: "/docs/explanation/architecture",
  benchmarks: "/docs/explanation/benchmarks",
  migrate: "/docs/guides/migrate-from-tlc",
  limits: "/docs/explanation/limits",
  arena: FACTS.arena.url,
} as const;

/** The one command on the page: run the example the page explains. */
export const HERO_COMMAND = `npx ${FACTS.sdk.cliNpmPackage} -workers auto --diff-trace ${specName("oversell", "tla")}`;

// ---------------------------------------------------------------------------------------------
// Figures (labels are given by this page: COPY.md "Figures are numbered by their place")
// ---------------------------------------------------------------------------------------------

export type HomeFigureId = "oversell" | "lease" | "checker" | "oracle";

export interface FigureWords {
  readonly id: HomeFigureId;
  readonly fig: string;
  readonly title: string;
  readonly caption: string;
  readonly keys: ReadonlyArray<string>;
  /** The readout of the last step (first paint shows the last step). */
  readonly lastReadout: string;
  /** Every step as "{position}: {sentence}", the same story the figure tells. */
  readonly steps: ReadonlyArray<{ readonly position: string; readonly sentence: string }>;
}

const stepPositions = (count: number): ReadonlyArray<string> =>
  Array.from({ length: count + 1 }, (_, n) => (n === 0 ? "Start" : `Step ${n} of ${count}`));

const withPositions = (positions: ReadonlyArray<string>, sentences: ReadonlyArray<string>): FigureWords["steps"] => {
  if (positions.length !== sentences.length) throw new Error(`[home] ${sentences.length} step sentences for ${positions.length} positions`);
  return sentences.map((sentence, index) => ({ position: positions[index] ?? "", sentence }));
};

/** Figure labels, by place on this page. */
export const FIG: Readonly<Record<HomeFigureId, string>> = { oversell: "Fig 1", lease: "Fig 2", checker: "Fig 3", oracle: "Fig 4" };

export const FIGURES: Readonly<Record<HomeFigureId, FigureWords>> = {
  oversell: {
    id: "oversell",
    fig: FIG.oversell,
    title: "One item, two buyers",
    caption: `Both checkouts looked at the stock before either one paid, so both sold the last item. ttla tried every order and found this one in ${OVERSELL_STEPS} steps.`,
    keys: ["number on a reader: what that checkout last saw", "red receipt: a charge for an item that was already sold"],
    lastReadout: `${lastAction(OVERSELL_TRACE)} · ${ruleOf(OVERSELL_TRACE)} broken`,
    steps: withPositions(stepPositions(OVERSELL_STEPS), [
      "One item is left and nobody has paid yet.",
      "Alice's checkout sees one item left.",
      "Bob's checkout sees one left too, because Alice's order hasn't gone through yet.",
      "Alice's checkout marks the last item sold and charges her card.",
      "Bob's checkout trusts the old count and sells the item again, so both buyers pay for it.",
    ]),
  },
  lease: {
    id: "lease",
    fig: FIG.lease,
    title: "Two servers, one ticket at a time",
    caption: `Server 1 checks its ticket and then freezes. The ticket runs out, server 2 gets a new one and saves, and server 1's old save lands on top. ttla found these ${LEASE_STEPS} steps. No shorter order breaks the rule.`,
    keys: ["lit cartridge: server 1's save, still on its way", "red digit: an older ticket saved after a newer one"],
    lastReadout: `${lastAction(LEASE_TRACE)} · ${ruleOf(LEASE_TRACE)} broken`,
    steps: withPositions(stepPositions(LEASE_STEPS), [
      "Neither server has a ticket yet, and nothing has been saved.",
      "Server 1 gets ticket 1, good until the clock hits 1.",
      "Server 1 checks its ticket, sees the clock is still at 0 and starts saving.",
      "While server 1 is frozen, the clock hits 1 and its ticket expires without it noticing.",
      "Ticket 1 has expired, so the dispenser gives server 2 ticket 2.",
      "Server 2 checks that its ticket is still good and starts saving.",
      "Server 2's changes arrive first and are saved with ticket 2.",
      "Server 1's changes arrive late and are saved after server 2's, so the tickets read 2, then 1.",
    ]),
  },
  checker: {
    id: "checker",
    fig: FIG.checker,
    title: "The search behind the late save",
    caption: `Each card is one snapshot of the two servers in ${FIG.lease}. The top shelf is the start, before either server moves. ttla tries one step, then two, filling a shelf each time. Repeats go in the bin. The first bad save is on shelf ${SHELVES}. The lit line is the shortest way there: ${BACK} steps.`,
    keys: [
      "number on a shelf: new snapshots found after that many steps",
      "bin: steps that led somewhere already on file",
      "lit line: the way from the start to the bad save",
    ],
    lastReadout: `${BACK} steps back to the start`,
    steps: withPositions(
      ["Start", ...Array.from({ length: SHELVES - 1 }, (_, n) => `After ${n + 1} ${n === 0 ? "step" : "steps"}`), "Shortest way found"],
      [
        "The starting snapshot goes on the top shelf: no tickets, nothing saved.",
        `Only ${fmt.word(level(2))} things can happen first: time passes, server 1 gets a ticket, or server 2 does.`,
        `From each of those, ttla tries every next step and files the ${level(3)} snapshots it has not seen before.`,
        `${level(4)} more are new, and anything already on file goes in the bin.`,
        `${level(5)} more, and every snapshot so far follows the rule.`,
        `${level(6)} more, among them one where both servers have started saving.`,
        `${level(7)} more, among them one where server 2's save is in and server 1's is still on its way.`,
        `One of the ${level(8)} new snapshots has ticket 2 saved and then ticket 1, so the rule is broken and the search stops.`,
        `ttla follows the broken snapshot back through one snapshot on each shelf to the start, and those ${BACK} steps are the replay in ${FIG.lease}.`,
      ],
    ),
  },
  oracle: {
    id: "oracle",
    fig: FIG.oracle,
    title: "One payment, checked line by line",
    caption: `The tape is the app's log, one line per frame. Each raised pin is one way things could be right now, given the rules and every line read so far. The log does not record everything, so sometimes two pins are up. Line ${DIVERGED.line} shows a second charge for the same payment. Every pin drops and ttla stops there.`,
    keys: ["raised pins: ways things could be right now", "clamp: the first line the rules do not allow"],
    lastReadout: `${DIFF.variable}: expected ${DIFF.expected}, observed ${DIFF.observed}`,
    steps: withPositions(
      RUN.lines.map((line) => `Line ${line.line} of ${RUN_LINES}`),
      [
        "The app hasn't tried to pay yet and no money has been taken, so one pin is up.",
        "The app asks the service to take payment, and one pin stays up.",
        "The app stops waiting, but the request is still on its way, and one pin stays up.",
        "The app tries again, and the one raised pin now means both requests are on the way.",
        "The service charges once, but either request could have reached it first, so two pins are up.",
        `Line ${DIVERGED.line} shows a second charge for the same payment, so every pin drops and ttla stops here.`,
      ],
    ),
  },
};

/** Sanity: figure numbers are given in page order. */
export const FIGURE_ORDER: ReadonlyArray<HomeFigureId> = ["oversell", "lease", "checker", "oracle"];

// ---------------------------------------------------------------------------------------------
// The cells, in page order
// ---------------------------------------------------------------------------------------------

export const HERO = {
  label: `TLA+ model checker · ${FACTS.version} · ${FACTS.license}`,
  h1: CLAIMS.headline,
  h1Second: CLAIMS.subhead,
  lead: [
    "One item left, two shoppers, and both get charged. ",
    b("ttla"),
    " finds bugs like that. You write down the steps your app can take and a rule that must never break, in a small language called TLA+. ttla tries the steps in every order and shows you the shortest one that breaks the rule.",
  ] as Rich,
  primary: { label: "Try this bug in your browser", href: LINKS.tryOversell },
  benchmarks: a(`#${ANCHORS.benchmarks}`, CLAIMS.benchmarkPointer),
  command: HERO_COMMAND,
  files: [
    "Get ",
    a(specHref("oversell", "tla"), [c(specName("oversell", "tla"))], true),
    " and ",
    a(specHref("oversell", "cfg"), [c(specName("oversell", "cfg"))], true),
    " · ",
    a(`#${ANCHORS.install}`, "Install ttla"),
  ] as Rich,
  tlc: [
    "Coming from TLC: ttla reads the same ",
    c(".tla"),
    " and ",
    c(".cfg"),
    " files and runs your ",
    c("java ... tlc2.TLC"),
    " command line as it is. ",
    a(LINKS.migrate, "Moving from TLC"),
  ] as Rich,
} as const;

/** "State 5: <Checkout(bob) ...>" to the end of the real output. */
const lastStepOutput = (): string => {
  const output = OVERSELL_DIFF_TRACE.output;
  const at = output.lastIndexOf(`State ${OVERSELL_STEPS + 1}: <${lastAction(OVERSELL_TRACE)}`);
  if (at < 0) throw new Error("[home] the oversell output has no last state block");
  return output.slice(at);
};

/** 1-based number of the first output line equal to `text` (throws when it is not there). */
export const lineOf = (output: string, text: string): number => {
  const index = output.split("\n").indexOf(text);
  if (index < 0) throw new Error(`[home] output has no line ${JSON.stringify(text)}`);
  return index + 1;
};

/** 1-based number of the line in a spec that starts with `prefix`. */
export const specLineOf = (source: string, prefix: string): number => {
  const index = source.split("\n").findIndex((line) => line.startsWith(prefix));
  if (index < 0) throw new Error(`[home] spec has no line starting ${JSON.stringify(prefix)}`);
  return index + 1;
};

/**
 * Lines of the definition of `name` in a spec: from the line that starts `name(` or `name ==` to the
 * last line before the next blank line.
 */
export const definitionLines = (source: string, name: string): ReadonlyArray<number> => {
  const lines = source.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`${name}(`) || line.startsWith(`${name} ==`));
  if (start < 0) throw new Error(`[home] spec has no definition of ${name}`);
  let end = start;
  while (end + 1 < lines.length && (lines[end + 1] ?? "").trim() !== "") end += 1;
  return Array.from({ length: end - start + 1 }, (_, n) => start + 1 + n);
};

/** The line of the output that shows the bug: the last value of `charged`, the set the rule counts. */
const BUG_LINE = (() => {
  const charged = OVERSELL_TRACE.states[OVERSELL_STEPS]?.vars.charged;
  if (charged === undefined) throw new Error("[home] the oversell trace has no `charged` at its last step");
  return `/\\ charged = ${charged}`;
})();

export const WRITE = {
  h2: "You write the steps and one rule.",
  points: [
    { lead: "The rule.", body: ["Never charge more people than there are items. In the file it is one line, named ", c(ruleOf(OVERSELL_TRACE)), "."] as Rich },
    { lead: "The start.", body: ["One item in stock. Alice and Bob are browsing. Nobody has paid."] as Rich },
    {
      lead: "The steps.",
      body: [
        "A checkout can look at the stock (",
        c(actionName(OVERSELL_TRACE, 1)),
        "), then pay (",
        c(actionName(OVERSELL_TRACE, 3)),
        "). The file does not say who goes first. ttla tries every order.",
      ] as Rich,
    },
    {
      lead: "The limits.",
      body: ["Two shoppers and one item, set in a second small file. ttla checks everything inside those limits and nothing outside them."] as Rich,
    },
  ],
  /** The rule and the step that breaks it, marked in the spec. */
  rule: ruleOf(OVERSELL_TRACE),
  breakingStep: actionName(OVERSELL_TRACE, OVERSELL_STEPS),
  printedLabel: "What ttla printed",
  printed: {
    command: OVERSELL_DIFF_TRACE.command,
    output: lastStepOutput(),
    bugLine: BUG_LINE,
    bugNote: "Both paid. That is the bug.",
  },
  printedNote: [c("Error:"), " is good news here. It means ttla found the bug this example was built to show."] as Rich,
  tabsLabel: "The two files and the full output",
  tabs: {
    tla: specName("oversell", "tla"),
    cfg: specName("oversell", "cfg"),
    output: "Full output",
  },
  files: SPEC_FILES.oversell,
  fullOutput: OVERSELL_DIFF_TRACE,
  open: a(LINKS.tryOversell, "Open in the playground"),
  runNote: `To run it yourself, save both files in one folder and run the command at the top of the page. The command exits with code ${OVERSELL_DIFF_TRACE.exitCode} when a rule is broken, so an automated check fails on it.`,
} as const;

export interface BugCard {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly rule: string;
  readonly steps: number;
  readonly open: string;
  readonly more?: Inline;
}

const bug = (id: string, title: string, body: string, trace: Trace, open: string, more?: Inline): BugCard => ({
  id,
  title,
  body,
  rule: ruleOf(trace),
  steps: stepsOf(trace),
  open,
  ...(more !== undefined ? { more } : {}),
});

export const BUGS = {
  h2: "More bugs you can try in your browser.",
  open: "Open in the playground",
  cards: [
    bug("double-charge", "Double charge.", "The app didn't get a reply, so it tried again. The payment went through twice.", RETRY.buggy, LINKS.retry),
    bug("stale-price", "Stale price.", "The price is now $20. The shop still shows $10, because a slow request put the old price back.", CACHE.buggy, LINKS.cache),
    bug("lost-transfer", "Lost transfer.", "The app takes 10 from Alice's balance and crashes before adding it to Bob's. When it restarts, the money is missing.", CRASH.buggy, LINKS.crash),
    bug(
      "late-save",
      "Late save.",
      "Two servers take turns saving. One freezes, its turn runs out, and its old save lands on top of a newer one.",
      LEASE.buggy,
      LINKS.lease,
      a(`#${ANCHORS.harder}`, "See it step by step"),
    ),
  ] as ReadonlyArray<BugCard>,
  /** `ChargedAtMostOnce · 5 steps` */
  ruleLine: (card: BugCard): string => `${card.rule} · ${card.steps} steps`,
} as const;

export const HARDER = {
  h2: "A harder one: can a slow save undo a newer one?",
  lead: "Two servers save to the same place. To take turns, each asks for a numbered ticket that is good for a limited time. It works until one server freezes at the wrong moment.",
  under: [
    a(LINKS.lease, ["Open ", c(specName("lease", "tla")), " in the playground"]),
    ". If you know this bug by name: it is a lock with a timeout, and the fix is a fencing token.",
  ] as Rich,
} as const;

export const SEARCH_CELL = {
  h2: "How does it know there is no shorter way?",
  points: [
    {
      lead: "Nearest first.",
      body: "ttla checks everything one step from the start before anything two steps away. So the first broken rule it meets is also the fewest steps from the start.",
    },
    { lead: "Never twice.", body: "Every situation it has seen goes on file. A step that leads somewhere already on file is skipped." },
    {
      lead: "The way back.",
      body: "Each situation remembers the one it came from. From the broken one, ttla follows that trail back to the start. That trail is the replay you get.",
    },
  ],
  link: a(LINKS.architecture, "How the checker works"),
} as const;

export const RUN_CELL = {
  h2: "Check what your app really did.",
  lead: "A check that passes says your description holds up. It says nothing about your code. So record what the app does, one line per step, and ttla tells you the first line the description does not allow.",
  setup: "Here an app asked a payment service to charge twice for the same payment. The service is supposed to charge once.",
  log: { title: "run.ndjson", code: RUN_LOG, violatedLine: DIVERGED.line, note: "a second charge" },
  terminal: {
    command: RETRY_TRACE_CHECK.command,
    /** The real output from its first line to `Candidate actions:` (the matched prefix after it is left out). */
    output: (() => {
      const lines = RETRY_TRACE_CHECK.output.split("\n");
      const end = lines.findIndex((line) => line.startsWith("Candidate actions:"));
      if (end < 0) throw new Error("[home] the trace check output has no `Candidate actions:` line");
      return lines.slice(0, end + 1).join("\n");
    })(),
    markLine: `  - ${DIFF.variable}: expected ${DIFF.expected}, observed ${DIFF.observed}`,
  },
  points: [
    { lead: "From a log.", body: ["One JSON object per line: the values your app saw. Run ", c("ttla --trace run.ndjson Spec.tla"), "."] as Rich },
    { lead: "Inside a test.", body: ["Call ", c("push"), " once per step from C, C++, Zig or JavaScript (", c(FACTS.install.npmSdk), ")."] as Rich },
  ],
} as const;

/** "December 2026" from the Arena's run date (the month only: the home page carries no run dates). */
const arenaMonth = (): string => fmt.longDate(FACTS.arena.runDate).replace(/^\d+ /, "");

export const BENCH = {
  h2: "ttla used the least CPU time.",
  text: "The TLA⁺ Arena is an independent test. It runs every checker on the same examples and adds up the processor time. A shorter bar is less time.",
  // Not in COPY.md (DESIGN 7: listed in the report): the bar table's caption and its two hidden column heads.
  caption: "CPU time per checker",
  nameHeader: "Checker",
  valueHeader: "CPU time",
  rows: FACTS.arena.checkers.map((checker) => ({
    name: checker.name,
    value: checker.cpuSeconds,
    valueText: fmt.seconds(checker.cpuSeconds),
    ours: checker.id === "ttla",
  })),
  source: `Source: TLA⁺ Arena, ${arenaMonth()}.`,
  arena: { label: "See the results on the TLA⁺ Arena", href: LINKS.arena },
  how: { label: "How we benchmark", href: LINKS.benchmarks },
} as const;

export const COMMANDS = {
  h2: "Other commands.",
  note: "You don't need any of these to start.",
  caption: "Other commands",
  head: ["Command", "What it does"],
  rows: [
    ["ttla debug Spec.tla", "A debugger that can step backwards."],
    ["ttla mutate Spec.tla", "Plants small bugs in your file and tells you which ones your rules miss."],
    ["ttla lsp", "Completions, errors and go-to-definition in your editor."],
    ["ttla mcp", "Lets a coding agent check and explain your files."],
    ["ttla pcal Spec.tla", "Already write PlusCal? This turns it into TLA+."],
    ["ttla --prove Spec.tla", "Tries to prove a rule for every step, without listing every snapshot."],
    ["ttla -json Spec.tla", "The result as one JSON object, for scripts."],
  ] as ReadonlyArray<readonly [string, string]>,
  link: a(LINKS.cli, "Every flag and exit code"),
} as const;

export const TLC = {
  h2: "Coming from TLC.",
  text: [
    "Keep your specs and your scripts. ttla reads the same ",
    c(".tla"),
    " and ",
    c(".cfg"),
    " files, returns the same exit codes and prints the same state counts. It runs a ",
    c("java -cp tla2tools.jar tlc2.TLC ..."),
    " command line as it is, so a CI job changes by one word.",
  ] as Rich,
  migrate: { label: "Moving from TLC", href: LINKS.migrate },
  limits: { label: "What ttla does not do", href: LINKS.limits },
} as const;

const installer = (id: "unix" | "windows" | "brew" | "nix" | "mise" | "npmSdk" | "action"): string => {
  const found = fmt.installers().find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`[home] fmt.installers() has no ${id}`);
  return found.command;
};

export interface InstallRow {
  readonly label: string;
  readonly command: string;
}

export const INSTALL = {
  h2: "Install.",
  rows: [
    { label: "No install, needs Node.js", command: HERO_COMMAND },
    { label: "macOS and Linux", command: installer("unix") },
    { label: "Windows (PowerShell)", command: installer("windows") },
  ] as ReadonlyArray<InstallRow>,
  more: "More ways to install",
  moreRows: [
    { label: "Homebrew", command: installer("brew") },
    { label: "Nix", command: installer("nix") },
    { label: "mise", command: installer("mise") },
    { label: "JavaScript and WebAssembly library", command: installer("npmSdk") },
  ] as ReadonlyArray<InstallRow>,
  /** Several lines (it always pins `version:`), so it is a code block, not a command row. */
  action: { label: "GitHub Actions", snippet: installer("action") },
  note: [
    "The command is ",
    c(FACTS.binary),
    ". For your own file, put its name where ",
    c(specName("oversell", "tla")),
    " is. Add ",
    c("-workers auto"),
    " to use every core.",
  ] as Rich,
} as const;

export const CLOSE = {
  h2: "Start with an example that already has a bug in it.",
  lines: [
    "You don't paste in your code. You describe the part you want to check.",
    "The example opens filled in. Change one line and check again.",
    "A pass means this: inside the limits you set, ttla found no way to break the rule.",
  ],
  playground: { label: "Open the playground", href: LINKS.playground },
  learn: { label: `Learn TLA+ in ${LEARN_CHAPTER_SLUGS.length} chapters`, href: LINKS.learn },
} as const;

/** Every cell's heading, in page order (the test checks each renders once, in this order). */
export const HEADINGS: ReadonlyArray<string> = [
  WRITE.h2,
  BUGS.h2,
  HARDER.h2,
  SEARCH_CELL.h2,
  RUN_CELL.h2,
  BENCH.h2,
  COMMANDS.h2,
  TLC.h2,
  INSTALL.h2,
  CLOSE.h2,
];
