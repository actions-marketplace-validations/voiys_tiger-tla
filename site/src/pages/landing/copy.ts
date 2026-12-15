/**
 * Every word on the home page (design/COPY.md "Home"), DOM-free, so the page view and the Worker's
 * no-JS HTML render the same text from one place (DESIGN.md 6). Every value comes from src/facts.ts,
 * a generated trace module or src/figures/specs.gen.ts, never typed here.
 *
 * Rich text is a list of inline parts: a string, `{ code }` (mono), `{ strong }` (ink 500) or
 * `{ link }`. content.ts turns it into ui nodes; landing.test.ts reads every string in this module.
 */
import { LEARN_CHAPTER_SLUGS, sitePathFor } from "../../contracts.ts";
import { CLAIMS, FACTS, fmt } from "../../facts.ts";
import { TRACES as LEASE } from "../../figures/lease/trace.gen.ts";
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
import { encodeHashSpec } from "../playground/source.ts";

// ---------------------------------------------------------------------------------------------
// Rich text
// ---------------------------------------------------------------------------------------------

interface InlineLink {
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
const stepsOf = (trace: Trace): number => {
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

/** The log check behind Fig 4 (the run with two charges). */
const RUN = RUNS.diverging;
const RUN_LINES = RUN.log.length;
const DIVERGED = RUN.lines.find((line) => line.status === "diverged");
if (DIVERGED === undefined) throw new Error("[home] RUNS.diverging never diverges");
const DIFF = DIVERGED.diffs[0];
if (DIFF === undefined) throw new Error("[home] the diverged line has no variable diff");
if (RUN_LOG.split("\n").length - 1 !== RUN_LINES) throw new Error("[home] the generated run log and RUNS.diverging disagree on the number of lines");

// ---------------------------------------------------------------------------------------------
// Links and files
// ---------------------------------------------------------------------------------------------

export const SPEC_FILES = {
  oversell: SPECS.oversell.buggy,
  lease: SPECS.lease.buggy,
} as const;
type SpecFileId = keyof typeof SPEC_FILES;

/** `/specs/Oversell.tla`: written by scripts/sync-assets.ts; the name must match the module. */
export const specHref = (id: SpecFileId, ext: "tla" | "cfg"): string => `/specs/${SPEC_FILES[id].module}.${ext}`;
export const specName = (id: SpecFileId, ext: "tla" | "cfg"): string => `${SPEC_FILES[id].module}.${ext}`;

const preset = (presetId: string): string => sitePathFor({ _tag: "Playground", presetId });

/** In-page anchors (ids of cells). */
export const ANCHORS = { benchmarks: "benchmarks", install: "install", harder: "a-harder-one" } as const;

const LINKS = {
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
const HERO_COMMAND = `npx ${FACTS.sdk.cliNpmPackage} -workers auto --diff-trace ${specName("oversell", "tla")}`;

// ---------------------------------------------------------------------------------------------
// Figures (labels are given by this page: design/COPY.md "Figures are numbered by their place")
// ---------------------------------------------------------------------------------------------

export type HomeFigureId = "oversell" | "lease" | "checker" | "oracle";

/**
 * What this page says about a figure. Every other word on a card (title, step sentences, legend,
 * caption) lives in the figure's own model and reaches the page through src/figures/manifest.gen.ts:
 * one copy, read wherever the page needs a sentence.
 */
interface FigureWords {
  readonly id: HomeFigureId;
  /** The page's label for the figure (`Fig 1`), by its place on the page. */
  readonly fig: string;
  /** This page's caption for the card, in place of the figure's own. */
  readonly pageCaption?: string;
}

/** Figure labels, by place on this page. */
export const FIG: Readonly<Record<HomeFigureId, string>> = { oversell: "Fig 1", lease: "Fig 2", checker: "Fig 3", oracle: "Fig 4" };

export const FIGURES: Readonly<Record<HomeFigureId, FigureWords>> = {
  oversell: { id: "oversell", fig: FIG.oversell },
  // The card's own caption retells what the lead and the card's step line already say: here it keeps its last two sentences.
  lease: { id: "lease", fig: FIG.lease, pageCaption: `ttla found these ${LEASE_STEPS} steps. No shorter order breaks the rule.` },
  // The next two keep the opening of the card's own caption (landing.test.ts checks each is a prefix of it):
  // what the caption says after that, the card's last step line and the points beside it already say.
  checker: { id: "checker", fig: FIG.checker, pageCaption: "Each card is one snapshot of the two servers in the late save. The top shelf is the start, and each shelf below it is one more step." },
  oracle: {
    id: "oracle",
    fig: FIG.oracle,
    pageCaption:
      "The tape is the app's log, one line per frame. Each raised pin is one way things could be right now, after every line read so far. The log does not record everything, so sometimes two pins are up.",
  },
};

/** Sanity: figure numbers are given in page order. */
export const FIGURE_ORDER: ReadonlyArray<HomeFigureId> = ["oversell", "lease", "checker", "oracle"];

// ---------------------------------------------------------------------------------------------
// The cells, in page order
// ---------------------------------------------------------------------------------------------

export const HERO = {
  label: `Version ${FACTS.version} · ${FACTS.license} license`,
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
  // The hero carries five things. "Install ttla" and the TLC line left it (cells 8 and 9 say them).
  files: [
    "Get ",
    a(specHref("oversell", "tla"), [c(specName("oversell", "tla"))], true),
    " and ",
    a(specHref("oversell", "cfg"), [c(specName("oversell", "cfg"))], true),
  ] as Rich,
} as const;

/**
 * "What ttla printed": the real output's first line (`Error: ...`), then the last state
 * block ("State 5: <Checkout(bob) ...>") to the end. Ranges of real lines, 1-based and inclusive.
 */
const printedRanges = (): ReadonlyArray<readonly [number, number]> => {
  const lines = OVERSELL_DIFF_TRACE.output.split("\n");
  const at = lines.findIndex((line) => line.startsWith(`State ${OVERSELL_STEPS + 1}: <${lastAction(OVERSELL_TRACE)}`));
  if (at < 0) throw new Error("[home] the oversell output has no last state block");
  if (!(lines[0] ?? "").startsWith("Error:")) throw new Error("[home] the oversell output does not start with its Error: line");
  return [
    [1, 1],
    [at + 1, lines.length],
  ];
};

/** The code tab's excerpt: the step that breaks the rule and the rule's line, at their real line numbers. */
const specExcerpt = (source: string, step: string, rule: string): ReadonlyArray<readonly [number, number]> => {
  const stepLines = definitionLines(source, step);
  const first = stepLines[0];
  const last = stepLines[stepLines.length - 1];
  if (first === undefined || last === undefined) throw new Error(`[home] no lines for ${step}`);
  const ruleLine = specLineOf(source, `${rule} ==`);
  if (ruleLine <= last) throw new Error(`[home] the rule ${rule} is not after the step ${step}`);
  return [
    [first, last],
    [ruleLine, ruleLine],
  ];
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
  /** Here, not in the closing block: where the reader needs it. */
  lead: "You don't paste in your code. You describe the part you want to check.",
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
    output: OVERSELL_DIFF_TRACE.output,
    ranges: printedRanges(),
    bugLine: BUG_LINE,
    bugNote: "Both paid. That is the bug.",
  },
  printedNote: [
    c("Error:"),
    ` is good news here: ttla found the bug this example was built to show. The starting snapshot counts as state 1, so step ${OVERSELL_STEPS} is State ${OVERSELL_STEPS + 1}.`,
  ] as Rich,
  tabsLabel: "The two files and the full output",
  /** The full output's region name: the short excerpt above is "What ttla printed" (two regions, two names). */
  fullOutputRegion: `Full output of ${OVERSELL_DIFF_TRACE.command}`,
  tabs: {
    tla: specName("oversell", "tla"),
    cfg: specName("oversell", "cfg"),
    output: "Full output",
  },
  files: SPEC_FILES.oversell,
  excerpt: specExcerpt(SPEC_FILES.oversell.tla, actionName(OVERSELL_TRACE, OVERSELL_STEPS), ruleOf(OVERSELL_TRACE)),
  /** The excerpt's region name (the whole file's is the file name). */
  excerptRegion: `Part of ${specName("oversell", "tla")}`,
  /** The control that opens the whole file in place. */
  showAll: `Show all ${SPEC_FILES.oversell.tla.split("\n").length - 1} lines`,
  /** The same control while the whole file is open (the label follows the state). */
  showFewer: "Show fewer lines",
  fullOutput: OVERSELL_DIFF_TRACE,
  /** Names the example, as every playground link on the page does (five links, one name). */
  open: a(LINKS.tryOversell, ["Open ", c(specName("oversell", "tla")), " in the playground"]),
  runNote: `To run it yourself, save both files in one folder and run the command at the top of the page. The command exits with code ${OVERSELL_DIFF_TRACE.exitCode} when a rule is broken, so an automated check fails on it.`,
} as const;

interface BugCard {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly rule: string;
  readonly steps: number;
  /** The example in the playground, named by its spec file ("Open `Retry.tla` in the playground"). */
  readonly open: InlineLink;
  readonly more?: Inline;
}

/** The examples this page links to (each a playground preset with a buggy spec). */
type ExampleId = "oversell" | "retry" | "cache" | "crash" | "lease";

/** The playground link of an example: its preset, labelled with the spec file it opens. */
const openExample = (presetId: ExampleId): InlineLink => ({ href: preset(presetId), label: ["Open ", c(`${SPECS[presetId].buggy.module}.tla`), " in the playground"] });

const bug = (id: string, title: string, body: string, trace: Trace, presetId: ExampleId, more?: Inline): BugCard => ({
  id,
  title,
  body,
  rule: ruleOf(trace),
  steps: stepsOf(trace),
  open: openExample(presetId),
  ...(more !== undefined ? { more } : {}),
});

export const BUGS = {
  h2: "More bugs you can try in your browser",
  cards: [
    bug("double-charge", "Double charge", "The app didn't get a reply, so it tried again. The payment went through twice.", RETRY.buggy, "retry"),
    bug("stale-price", "Stale price", "The price is now $20. The shop still shows $10, because a slow request put the old price back.", CACHE.buggy, "cache"),
    bug("lost-transfer", "Lost transfer", "The app takes 10 from Alice's balance and crashes before adding it to Bob's. When it restarts, the money is missing.", CRASH.buggy, "crash"),
    bug(
      "late-save",
      "Late save",
      "Two servers take turns saving. One freezes, its turn runs out, and its old save lands on top of a newer one.",
      LEASE.buggy,
      "lease",
      a(`#${ANCHORS.harder}`, "See it step by step"),
    ),
  ] as ReadonlyArray<BugCard>,
  /** `ChargedAtMostOnce · 5 steps` */
  ruleLine: (card: BugCard): string => `${card.rule} · ${BUGS.stepsText(card)}`,
  /** `5 steps` */
  stepsText: (card: BugCard): string => `${card.steps} steps`,
} as const;

export const HARDER = {
  h2: "A harder one: can a slow save undo a newer one?",
  lead: "Two servers save to the same place. To take turns, each asks for a numbered ticket that is good for a limited time. It works until one server freezes at the wrong moment.",
  under: [
    { link: openExample("lease") },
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
    { lead: "Never twice.", body: "Every snapshot it has seen goes on file. A step that leads somewhere already on file is skipped." },
    {
      lead: "The way back.",
      body: "Each snapshot remembers the one it came from. From the broken one, ttla follows that trail back to the start. That trail is the replay you get.",
    },
  ],
  link: a(LINKS.architecture, "How the checker works"),
} as const;

export const RUN_CELL = {
  h2: "Check what your app really did.",
  lead: "A check that passes says your description holds up. It says nothing about your code. So record what the app does, one line per step, and ttla tells you the first line the description does not allow.",
  setup: "Here an app asked a payment service to charge twice for the same payment. The service is supposed to charge once.",
  log: { title: "run.ndjson", code: RUN_LOG, violatedLine: DIVERGED.line, note: "a second charge" },
  /**
   * The spec the command checks, opened in the playground as it is (a `#spec=` link): the retry with an
   * Idempotency-Key (src/figures/oracle/spec/fixed.tla), not the buggy `Retry` preset the double-charge card
   * opens. The command, this link and the output all name and use the same file.
   */
  open: {
    href: `/playground#spec=${encodeHashSpec({ tla: SPECS.oracle.fixed.tla, cfg: SPECS.oracle.fixed.cfg, flags: { deadlock: false, symbolic: false, symmetry: false } })}`,
    label: ["Open ", c(`${SPECS.oracle.fixed.module}.tla`), " in the playground"],
  } satisfies InlineLink,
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

// The command names the file the run cell's link opens (and the captured output is that file's).
if (!RETRY_TRACE_CHECK.command.endsWith(` ${SPECS.oracle.fixed.module}.tla`)) throw new Error(`[home] the trace check runs "${RETRY_TRACE_CHECK.command}", not the oracle's spec ${SPECS.oracle.fixed.module}.tla`);

/**
 * The bars, shortest first, as the chart draws them. A sighted reader sees lengths and no numbers, so
 * the hidden text says the same thing in words: which bar is shortest, which is longest,
 * and the order between them. The rule (design/COPY.md "House rules") is no benchmark numbers on this page.
 */
const BAR_ORDER = ["Shortest bar", "Second shortest bar", "Third shortest bar", "Fourth shortest bar", "Fifth shortest bar"] as const;
const benchRows = (): ReadonlyArray<{ readonly name: string; readonly value: number; readonly valueText: string; readonly ours: boolean }> => {
  const checkers = [...FACTS.arena.checkers].sort((p, q) => p.cpuSeconds - q.cpuSeconds);
  if (checkers[0]?.id !== "ttla") throw new Error("[home] the benchmark cell says ttla used the least CPU time, but its bar is not the shortest");
  return checkers.map((checker, index) => {
    const valueText = index === checkers.length - 1 ? "Longest bar" : BAR_ORDER[index];
    if (valueText === undefined) throw new Error(`[home] no words for bar ${index + 1} of ${checkers.length}`);
    return { name: checker.name, value: checker.cpuSeconds, valueText, ours: checker.id === "ttla" };
  });
};

export const BENCH = {
  h2: "ttla used the least CPU time.",
  text: "The TLA⁺ Arena is an independent test. It runs the checkers on the same examples and adds up the CPU time. A shorter bar is less time.",
  // The bar table's caption and its two hidden column heads.
  caption: "CPU time per checker",
  nameHeader: "Checker",
  valueHeader: "CPU time",
  rows: benchRows(),
  arena: { label: "See the results on the TLA⁺ Arena", href: LINKS.arena },
  how: { label: "How we benchmark", href: LINKS.benchmarks },
} as const;

export const COMMANDS = {
  h2: "Other commands",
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
  h2: "Coming from TLC",
  // One sentence the migrate guide backs word for word: it keeps the .tla, .cfg and exit-code checks, and
  // most TLC options run as written (an unknown one stops the run, so "the common options", not "all").
  text: [
    "Your ",
    c(".tla"),
    " and ",
    c(".cfg"),
    " files, the common TLC options and your exit-code checks work unchanged: swap ",
    c("java -cp tla2tools.jar tlc2.TLC"),
    " for ",
    c("ttla"),
    ".",
  ] as Rich,
  migrate: { label: "Moving from TLC", href: LINKS.migrate },
  limits: { label: "What ttla does not do", href: LINKS.limits },
} as const;

/**
 * The install half of cell 9 (design/COPY.md "Install"): the heading here; the tabs, the "All downloads" link and the
 * line under them are the shared install block (src/pages/downloads/installTabs.ts, words in
 * src/pages/downloads/copy.ts), built from FACTS.channels.
 */
export const INSTALL = {
  h2: "Install",
} as const;

export const CLOSE = {
  h2: "Start with an example that already has a bug in it.",
  lines: [
    "The example opens filled in. Change one line and check again.",
    "A pass means ttla found no way to break the rule inside the limits you set.",
  ],
  playground: { label: "Open the playground", href: LINKS.playground },
  learn: { label: `Learn TLA+ in ${fmt.word(LEARN_CHAPTER_SLUGS.length)} chapters`, href: LINKS.learn },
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
