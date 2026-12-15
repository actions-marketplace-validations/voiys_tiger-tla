/**
 * Home page: the tree both renderers share (tree.ts), the words (copy.ts) and the captured CLI output
 * it shows (fixtures/). Pins DESIGN.md 4-7 and COPY.md v5 "Home":
 *  - one h1, the nine cells' headings in order, no skipped level, every section labelled;
 *  - no Arena numeral, run date or measured version anywhere a reader can see (the bar values are
 *    visually hidden text inside the bar table, as COPY.md asks);
 *  - none of DESIGN.md 7's banned words in any string of copy.ts;
 *  - the terminal output agrees with the generated traces, and the log with its source file;
 *  - every link points at a route the router knows, a docs page that exists, an id on the page or a
 *    spec file sync-assets publishes;
 *  - the phone order of the hero and the search cell; a figure that is not ready keeps its story.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { SITE_TITLES, parseSitePath } from "../../contracts.ts";
import { DOCS_CATALOG } from "../../content/docs/index.ts";
import { FACTS, fmt } from "../../facts.ts";
import { TRACES as LEASE } from "../../figures/lease/trace.gen.ts";
import { RUNS } from "../../figures/oracle/session.gen.ts";
import { TRACES as OVERSELL } from "../../figures/oversell/trace.gen.ts";
import { SPECS } from "../../figures/specs.gen.ts";
import { el, textOf, toHtml, walk, type UiElement, type UiNode } from "../../ui/tree.ts";
import * as COPY from "./copy.ts";
import { FIGURES, HEADINGS, HERO, SPEC_FILES, WRITE, specHref, specName } from "./copy.ts";
import { RUN_LOG_SOURCE, RUN_LOG_TARGET, runLogModule } from "./fixtures/run-log.build.ts";
import { OVERSELL_DIFF_TRACE } from "./fixtures/oversell-diff-trace.ts";
import { RETRY_TRACE_CHECK } from "./fixtures/retry-trace-check.ts";
import { FIGURE_FALLBACK, type FigureStaticApi } from "./figures.ts";
import { landingTree } from "./tree.ts";

const tree = landingTree();

const elements = (root: UiNode): UiElement[] => {
  const out: UiElement[] = [];
  walk(root, (node) => {
    if (node.kind === "el") out.push(node);
  });
  return out;
};
const ALL = elements(tree);
const classes = (node: UiElement): ReadonlyArray<string> => (node.attrs.class ?? "").split(/\s+/);
const hasClass = (node: UiElement, name: string): boolean => classes(node).includes(name);
const headings = ALL.filter((node) => /^h[1-4]$/.test(node.tag));
const byId = new Map(ALL.filter((node) => node.attrs.id !== undefined).map((node) => [node.attrs.id, node] as const));

// ============================================================================
// Structure
// ============================================================================

describe("home structure", () => {
  test("exactly one h1: the headline, with the second line inside it", () => {
    const h1 = headings.filter((node) => node.tag === "h1");
    expect(h1.length).toBe(1);
    expect(textOf(h1[0]!)).toBe(`${HERO.h1} ${HERO.h1Second}`);
  });

  test("every cell heading renders once, in page order", () => {
    const texts = headings.filter((node) => node.tag === "h2").map((node) => textOf(node));
    expect(texts).toEqual([...HEADINGS]);
  });

  test("no skipped heading level", () => {
    let previous = 0;
    for (const node of headings) {
      const level = Number(node.tag.slice(1));
      expect({ heading: textOf(node), ok: level <= previous + 1 }).toEqual({ heading: textOf(node), ok: true });
      previous = level;
    }
  });

  test("every section is labelled by a heading on the page", () => {
    const sections = ALL.filter((node) => node.tag === "section");
    expect(sections.length).toBeGreaterThanOrEqual(10);
    for (const section of sections) {
      const ref = section.attrs["aria-labelledby"];
      expect(ref).toBeDefined();
      const target = byId.get(ref!);
      expect({ ref, heading: target !== undefined && /^h[1-4]$/.test(target.tag) }).toEqual({ ref, heading: true });
    }
  });

  test("ids are unique", () => {
    const ids = ALL.map((node) => node.attrs.id).filter((id): id is string => id !== undefined);
    expect(ids.length).toBe(new Set(ids).size);
  });

  test("the document title is the one SITE_TITLES builds", () => {
    expect(SITE_TITLES.home).toBe("tiger-tla: the fastest TLA+ model checker");
  });
});

// ============================================================================
// Phone order (DOM order is the order below 1024)
// ============================================================================

const order = (predicate: (node: UiElement) => boolean): number => {
  const index = ALL.findIndex(predicate);
  if (index < 0) throw new Error("element not found");
  return index;
};

describe("phone order", () => {
  test("hero: label, H1, lead, primary button, Fig 1, then the benchmarks link and the command", () => {
    const h1 = order((node) => node.tag === "h1");
    const button = order((node) => node.tag === "a" && node.attrs.href === HERO.primary.href && hasClass(node, "ui-btn"));
    const figure = order((node) => node.attrs["data-figure-slot"] === "oversell");
    const benchmarks = order((node) => node.tag === "a" && node.attrs.href === "#benchmarks");
    const command = order((node) => hasClass(node, "ui-cmd"));
    expect([h1 < button, button < figure, figure < benchmarks, benchmarks < command]).toEqual([true, true, true, true]);
  });

  test("what you write: the points come before the files", () => {
    const points = order((node) => hasClass(node, "home-write-points"));
    const files = order((node) => hasClass(node, "home-write-files"));
    expect(points).toBeLessThan(files);
  });

  test("how the search works: the first point comes before Fig 3, the others after it", () => {
    const head = order((node) => hasClass(node, "home-search-head"));
    const figure = order((node) => node.attrs["data-figure-slot"] === "checker");
    const rest = order((node) => hasClass(node, "home-search-rest"));
    expect([head < figure, figure < rest]).toEqual([true, true]);
    expect(textOf(ALL[head]!)).toContain(COPY.SEARCH_CELL.points[0].lead);
  });
});

// ============================================================================
// Figures
// ============================================================================

describe("figures", () => {
  test("every figure on the page is the figures API's host, labelled by its place", () => {
    const hosts = ALL.filter((node) => node.attrs["data-mount"] !== undefined);
    expect(hosts.map((node) => node.attrs["data-mount"])).toEqual(COPY.FIGURE_ORDER.map((id) => `figure:${id}`));
    hosts.forEach((host, index) => {
      const id = COPY.FIGURE_ORDER[index]!;
      expect(host.attrs.inner?.html).toContain(`<span class="fig-label">${FIGURES[id].fig}</span>`);
    });
  });

  test("a figure that is not ready keeps its story: the step sentences as an ordered list", () => {
    const FALLBACK = elements(landingTree(FIGURE_FALLBACK));
    const expected: Record<string, number> = {
      oversell: OVERSELL.buggy.states.length,
      lease: LEASE.buggy.states.length,
      checker: FIGURES.checker.steps.length,
      oracle: RUNS.diverging.lines.length,
    };
    for (const id of COPY.FIGURE_ORDER) {
      const slot = FALLBACK.find((node) => node.attrs["data-figure-slot"] === id);
      expect(slot).toBeDefined();
      const list = elements(slot!).find((node) => node.tag === "ol");
      expect({ id, items: list?.children.length }).toEqual({ id, items: expected[id] });
      expect(textOf(slot!)).toContain(FIGURES[id].caption);
      expect(textOf(slot!)).toContain(FIGURES[id].fig);
    }
  });

  test("figure labels follow the page order", () => {
    expect(COPY.FIGURE_ORDER.map((id) => FIGURES[id].fig)).toEqual(["Fig 1", "Fig 2", "Fig 3", "Fig 4"]);
  });

  test("a ready figure renders the figures API's host with the page's label, nothing else", () => {
    const calls: string[] = [];
    const ready: FigureStaticApi = {
      isFigureReady: () => true,
      figureHostTree: (id, { fig }) => {
        calls.push(`${id}:${fig}`);
        return el("div", { "data-mount": `figure:${id}`, key: id }, [fig]);
      },
    };
    const withFigures = elements(landingTree(ready));
    expect(calls).toEqual(["oversell:Fig 1", "lease:Fig 2", "checker:Fig 3", "oracle:Fig 4"]);
    expect(withFigures.filter((node) => node.attrs["data-mount"] !== undefined).length).toBe(4);
    expect(withFigures.some((node) => hasClass(node, "home-steps"))).toBe(false);
  });

  test("step counts and rule names come from the traces", () => {
    expect(FIGURES.oversell.steps.length - 1).toBe(OVERSELL.buggy.states.length - 1);
    expect(FIGURES.oversell.lastReadout).toBe(`${OVERSELL.buggy.states.at(-1)!.action} · ${OVERSELL.buggy.violated} broken`);
    expect(COPY.BUGS.cards.at(-1)!.rule).toBe(LEASE.buggy.violated!);
    expect(COPY.BUGS.cards.at(-1)!.steps).toBe(LEASE.buggy.states.length - 1);
  });
});

// ============================================================================
// No numerals from the benchmark (DESIGN.md 6, v3)
// ============================================================================

/** FACTS.arena as needles, the way test/facts.test.ts builds them: decimals, large integers, dates, versions. */
const arenaNeedles = (): ReadonlyArray<string> => {
  const out = new Set<string>();
  const add = (value: string | number): void => {
    if (typeof value === "number") {
      if (!Number.isInteger(value)) {
        out.add(String(value));
        out.add(value.toLocaleString("en-US", { maximumFractionDigits: 6 }));
      } else if (Math.abs(value) >= 100) {
        out.add(String(value));
        out.add(value.toLocaleString("en-US"));
      }
      return;
    }
    if (/^https?:\/\//.test(value) || value.length < 5) return; // links to the Arena are wanted; names are not numerals
    out.add(value);
  };
  const leaves = (value: unknown): void => {
    if (typeof value === "string" || typeof value === "number") add(value);
    else if (Array.isArray(value)) value.forEach(leaves);
    else if (typeof value === "object" && value !== null) Object.values(value).forEach(leaves);
  };
  const { checkers, ...rest } = FACTS.arena;
  leaves(rest);
  for (const checker of checkers) {
    add(checker.cpuSeconds);
    add(checker.medianPeakMemoryMb >= 100 ? checker.medianPeakMemoryMb : fmt.megabytes(checker.medianPeakMemoryMb));
    out.add(fmt.arenaCpu(checker.id));
    out.add(fmt.arenaSolved(checker.id));
    out.add(fmt.arenaMemory(checker.id));
  }
  for (const text of [fmt.arenaDate(), fmt.arenaMeasuredVersion(), fmt.arenaTimesLessCpuThanTlc(), fmt.arenaAgreement(), `${FACTS.arena.defaultOrder.position}th`])
    out.add(text);
  // Names of checkers are not numerals.
  for (const checker of checkers) out.delete(checker.name);
  return [...out];
};

const containsNeedle = (haystack: string, text: string): boolean => {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const head = /^\d/.test(text) ? "(?<![\\d.,])" : "";
  const tail = /\d$/.test(text) ? "(?!\\d|[.,]\\d)" : "";
  return new RegExp(`${head}${escaped}${tail}`).test(haystack);
};

/** The page minus the bar table's visually hidden values (COPY.md: values only as hidden text). */
const withoutHiddenBarValues = (node: UiNode): UiNode | null => {
  if (node.kind === "text") return node;
  if (hasClass(node, "sr-only") && node.children.some((child) => child.kind === "text" && /\d/.test(child.text))) {
    return null;
  }
  const children = node.children.map(withoutHiddenBarValues).filter((child): child is UiNode => child !== null);
  return { ...node, children };
};

describe("no benchmark numerals on the home page", () => {
  const needles = arenaNeedles();
  // Drawings are geometry: their coordinates are not text a reader sees.
  const visible = toHtml(withoutHiddenBarValues(tree)!).replace(/<svg[\s\S]*?<\/svg>/g, "");

  test("the needles cover the Arena run", () => {
    for (const text of ["83.7", "2,379.1", fmt.arenaDate(), FACTS.arena.runDate, fmt.arenaMeasuredVersion(), FACTS.arena.measuredRevision])
      expect(needles).toContain(text);
  });

  test("no Arena numeral, run date or measured version appears outside the hidden bar values", () => {
    expect(needles.filter((text) => containsNeedle(visible, text))).toEqual([]);
  });

  test("the bar values exist only as visually hidden text inside the bar table", () => {
    const bars = ALL.find((node) => hasClass(node, "ui-bars"));
    expect(bars).toBeDefined();
    const hidden = elements(bars!).filter((node) => hasClass(node, "sr-only")).map((node) => textOf(node));
    expect(hidden).toEqual(FACTS.arena.checkers.map((checker) => fmt.seconds(checker.cpuSeconds)));
    expect(toHtml(tree).split(fmt.arenaCpu("ttla")).length - 1).toBe(1);
  });
});

// ============================================================================
// Words (DESIGN.md 7)
// ============================================================================

const BANNED: ReadonlyArray<string> = [
  "blazing", "lightning", "powerful", "seamless", "simple", "easy", "robust", "modern", "next-generation",
  "cutting-edge", "best-in-class", "world-class", "revolutionary", "game-changing", "supercharge", "unlock",
  "unleash", "elevate", "empower", "leverage", "delve", "effortless", "magic", "beautiful", "elegant", "rich",
  "comprehensive", "state of the art", "at scale", "production-ready", "battle-tested", "developer experience",
  "built for", "designed to", "to the next level", "say goodbye to", "not just", "whether you are",
  // COPY.md v4/v5: nothing about networking or telemetry; the Arena does not rank.
  "telemetry", "outbound", "phone home", "phones home", "#1", "ranked first",
];

/** Every string reachable from copy.ts's exports (functions are called with their own data). */
const copyStrings = (): string[] => {
  const out: string[] = [];
  const seen = new Set<unknown>();
  const visit = (value: unknown): void => {
    if (typeof value === "string") out.push(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (typeof value === "object" && value !== null && !seen.has(value)) {
      seen.add(value);
      Object.values(value).forEach(visit);
    }
  };
  visit(Object.fromEntries(Object.entries(COPY).filter(([, value]) => typeof value !== "function")));
  for (const card of COPY.BUGS.cards) out.push(COPY.BUGS.ruleLine(card));
  return out;
};

describe("words", () => {
  const strings = copyStrings();
  const page = textOf(tree);

  test("copy.ts holds the page's words", () => {
    expect(strings.length).toBeGreaterThan(150);
    for (const heading of HEADINGS) expect(page).toContain(heading);
  });

  test("no banned word in copy.ts or on the page", () => {
    const hits = BANNED.flatMap((word) => {
      const re = new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\#]/g, "\\$&")}($|[^a-z0-9])`, "i");
      return [...strings, page].filter((text) => re.test(text)).map((text) => `${word}: ${text.slice(0, 80)}`);
    });
    expect(hits).toEqual([]);
  });

  test("no exclamation marks; questions only where COPY.md lets the reader ask", () => {
    const prose = (node: UiNode): string =>
      node.kind === "text" ? node.text : node.tag === "code" || node.tag === "pre" ? " " : node.children.map(prose).join("");
    expect(prose(tree).includes("!")).toBe(false);
    const questions = [...new Set(strings.flatMap((text) => text.split(/(?<=[.?:])\s+/).filter((part) => part.endsWith("?"))))];
    expect(questions.sort()).toEqual(["Already write PlusCal?", "How does it know there is no shorter way?", "can a slow save undo a newer one?"]);
  });

  test("the product is ttla in prose; tiger-tla only as a package name", () => {
    // Commands name the package (npx tiger-tla, brew install voiys/tap/tiger-tla): that is the package name, not prose.
    const prose = strings.filter((text) => !text.startsWith("npx ") && !text.startsWith("brew install ") && !text.includes("voiys/tiger-tla") && !text.includes("tiger-tla/core"));
    expect(prose.filter((text) => /tiger-tla/.test(text))).toEqual([]);
  });
});

// ============================================================================
// Captured output agrees with the generated traces
// ============================================================================

interface PrintedState {
  readonly n: number;
  readonly action: string | null;
  readonly changed: Record<string, string>;
}

/** States of TLC-style output (`--diff-trace` prints only what changed; a lone var has no `/\`). */
const printedStates = (output: string): PrintedState[] => {
  const states: PrintedState[] = [];
  let current: { n: number; action: string | null; changed: Record<string, string> } | null = null;
  for (const line of output.split("\n")) {
    const head = /^State (\d+): <(.+?)(?: line \d+, col \d+ to line \d+, col \d+ of module \w+)?>/.exec(line);
    if (head !== null) {
      current = { n: Number(head[1]), action: head[2] === "Initial predicate" ? null : head[2]!, changed: {} };
      states.push(current);
      continue;
    }
    const assignment = /^(?:\/\\ )?(\w+) = (.*)$/.exec(line);
    if (current !== null && assignment !== null) current.changed[assignment[1]!] = assignment[2]!;
    else if (line.trim() === "") current = null;
  }
  return states;
};

describe("fixtures", () => {
  test("the oversell output is what the spec produces: every printed state agrees with TRACES.buggy", () => {
    const trace = OVERSELL.buggy;
    const output = OVERSELL_DIFF_TRACE.output;
    expect(output.split("\n")[0]).toBe(`Error: Invariant ${trace.violated} is violated.`);
    const printed = printedStates(output);
    expect(printed.length).toBe(trace.states.length);
    let vars: Record<string, string> = {};
    printed.forEach((state, index) => {
      const expected = trace.states[index]!;
      expect(state.n).toBe(index + 1);
      expect(state.action).toBe(expected.action);
      vars = index === 0 ? { ...state.changed } : { ...vars, ...state.changed };
      expect(vars).toEqual({ ...expected.vars });
      if (index > 0) expect(Object.keys(state.changed).sort()).toEqual([...expected.changed].sort());
    });
    expect(output).toContain(`${trace.totals.generated} states generated, ${trace.totals.distinct} distinct states found`);
    expect(output).toContain(`The depth of the complete state graph search is ${trace.totals.depth}.`);
    expect(OVERSELL_DIFF_TRACE.exitCode).toBe(12);
  });

  test("the trace check excerpt on the page is the start of the real output", () => {
    expect(RETRY_TRACE_CHECK.output.startsWith(`${COPY.RUN_CELL.terminal.output}\n`)).toBe(true);
    expect(COPY.RUN_CELL.terminal.output.split("\n").at(-1)).toStartWith("Candidate actions:");
  });

  test("the printed excerpt and the marked line are real lines of that output", () => {
    expect(OVERSELL_DIFF_TRACE.output.endsWith(WRITE.printed.output)).toBe(true);
    expect(WRITE.printed.output.split("\n")).toContain(WRITE.printed.bugLine);
    expect(WRITE.printed.output.startsWith(`State ${OVERSELL.buggy.states.length}: <${OVERSELL.buggy.states.at(-1)!.action}`)).toBe(true);
  });

  test("the trace check output agrees with the real TraceSession run", () => {
    const run = RUNS.diverging;
    const diverged = run.lines.find((line) => line.status === "diverged")!;
    const diff = diverged.diffs[0]!;
    const out = RETRY_TRACE_CHECK.output;
    expect(out.split("\n")[0]).toBe(`Trace validation: diverged (exit ${diverged.exitCode})`);
    expect(out).toContain(`Lines: ${run.log.length}, matched: ${diverged.line - 1},`);
    expect(out).toContain(`Diverged at line: ${diverged.line}`);
    expect(out.split("\n")).toContain(`  - ${diff.variable}: expected ${diff.expected}, observed ${diff.observed}`);
    const prefix = printedStates(out.slice(out.indexOf("Matched prefix:")).replace(/ \[line \d+\]/g, "").replace(/^ {2}/gm, ""));
    expect(prefix.map((state) => state.action?.replace(/\(.*\)$/, "") ?? null)).toEqual(run.log.slice(0, diverged.line - 1).map((line) => line.action));
    expect(RETRY_TRACE_CHECK.exitCode as number).toBe(diverged.exitCode);
  });

  test("run-log.gen.ts is the oracle's diverging.ndjson, byte for byte", () => {
    expect(readFileSync(RUN_LOG_TARGET, "utf8")).toBe(runLogModule(readFileSync(RUN_LOG_SOURCE, "utf8")));
  });
});

// ============================================================================
// Links
// ============================================================================

describe("links", () => {
  const links = ALL.filter((node) => node.tag === "a").map((node) => node.attrs.href ?? "");

  test("every link has an href", () => {
    expect(links.filter((href) => href === "")).toEqual([]);
  });

  test("every internal link is a route the router knows, a docs page that exists, an id here or a published spec", () => {
    const docs = new Set(DOCS_CATALOG.map((doc) => `/docs/${doc.quadrant}/${doc.slug}`));
    const specFiles = new Set((Object.keys(SPEC_FILES) as Array<keyof typeof SPEC_FILES>).flatMap((id) => [specHref(id, "tla"), specHref(id, "cfg")]));
    const bad: string[] = [];
    for (const href of links) {
      if (/^https:\/\//.test(href)) continue;
      if (href.startsWith("#")) {
        if (!byId.has(href.slice(1))) bad.push(href);
        continue;
      }
      if (href.startsWith("/specs/")) {
        if (!specFiles.has(href)) bad.push(href);
        continue;
      }
      const url = new URL(href, "https://tiger-tla.dev");
      const route = parseSitePath(url.pathname, url.search);
      if (route._tag === "NotFound") bad.push(href);
      if (route._tag === "DocsArticle" && !docs.has(url.pathname)) bad.push(href);
    }
    expect(bad).toEqual([]);
  });

  test("the playground links name the example each cell explains", () => {
    const presets = links.filter((href) => href.startsWith("/playground?preset="));
    expect(new Set(presets)).toEqual(new Set(["oversell", "lease", "retry", "cache", "crash"].map((id) => `/playground?preset=${id}`)));
  });

  test("the spec downloads carry the module name (the CLI requires File.tla for MODULE File)", () => {
    for (const id of Object.keys(SPEC_FILES) as Array<keyof typeof SPEC_FILES>) {
      const file = SPEC_FILES[id];
      expect(file.tla.split("\n")[0]).toBe(`---- MODULE ${file.module} ----`);
      expect(specName(id, "tla")).toBe(`${file.module}.tla`);
    }
    expect(SPEC_FILES.oversell).toBe(SPECS.oversell.buggy);
    expect(SPEC_FILES.lease).toBe(SPECS.lease.buggy);
    expect(links).toContain(specHref("oversell", "tla"));
    expect(links).toContain(specHref("oversell", "cfg"));
  });

  test("the install rows and the hero command come from facts.ts and the spec", () => {
    expect(HERO.command).toBe(`npx ${FACTS.sdk.cliNpmPackage} -workers auto --diff-trace ${SPECS.oversell.buggy.module}.tla`);
    const commands = [...COPY.INSTALL.rows, ...COPY.INSTALL.moreRows].map((row) => row.command);
    for (const id of ["unix", "windows", "brew", "nix", "npmSdk"] as const) {
      expect(commands).toContain(fmt.installers().find((entry) => entry.id === id)!.command);
    }
    expect(COPY.INSTALL.action.snippet).toBe(fmt.actionSnippet());
    expect(COPY.INSTALL.action.snippet).toContain(`version: ${FACTS.install.actionVersionInput}`);
  });
});
