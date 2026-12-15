/**
 * Home page: the page as the Worker serves it (`HomePage`, server-rendered with every child: the file
 * tabs, the install tabs, every copy button), its parts (`FileTabs`), the words (copy.ts), the captured
 * CLI output it shows (fixtures/) and its Markdown mirror (markdown.ts). Pins DESIGN.md 4-7 and
 * design/COPY.md "Home":
 *  - one h1, the nine cells' headings in order, no skipped level, every section labelled;
 *  - no Arena numeral, run date or measured version anywhere a reader can see (the bar values are
 *    visually hidden words inside the bar table, as design/COPY.md "The benchmark" asks);
 *  - none of DESIGN.md 7's banned words in any string of copy.ts or on the page;
 *  - the terminal output agrees with the generated traces, and the log with its source file;
 *  - every link points at a route the router knows, a docs page that exists, an id on the page or a
 *    spec file sync-assets publishes;
 *  - the phone order of the hero, the write cell and the late-save pair; a figure that is not ready
 *    keeps its story; the page keeps no copy of a figure's words;
 *  - `/index.md` is byte-equal to fixtures/index.md (the mirror as reviewed);
 *  - the regression fixes, each pinned below ("regression fixes").
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { Effect, Option, type Scope } from "effect";
import { HtmlServer } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Tabs as KitTabs, TabsEvents } from "effect/ui/kit";
import { Locator, Story } from "effect/ui/testing";

import { renderView } from "../../../test/support/render.ts";
import { kitFor } from "../../components/ui/kit.ts";
import { TrackOverflow } from "../../components/ui/TrackOverflow.ts";
import { SITE_TITLES, parseSitePath } from "../../contracts.ts";
import { markdownUrlFor } from "../../content/agent/pages.ts";
import { DOCS_CATALOG } from "../../content/docs/index.ts";
import { FACTS, fmt } from "../../facts.ts";
import { TRACES as LEASE } from "../../figures/lease/trace.gen.ts";
import { MANIFEST } from "../../figures/manifest.gen.ts";
import { RUNS } from "../../figures/oracle/session.gen.ts";
import { TRACES as OVERSELL } from "../../figures/oversell/trace.gen.ts";
import { SPECS } from "../../figures/specs.gen.ts";
import { AppRoute } from "../../routes.ts";
import { figureFallback } from "./content.ts";
import * as COPY from "./copy.ts";
import { FIGURES, HEADINGS, HERO, SPEC_FILES, WRITE, specHref, specName } from "./copy.ts";
import { FileTabs, FileTabsMessage } from "./FileTabs.ts";
import { RUN_LOG_SOURCE, RUN_LOG_TARGET, runLogModule } from "./fixtures/run-log.build.ts";
import { OVERSELL_DIFF_TRACE } from "./fixtures/oversell-diff-trace.ts";
import { RETRY_TRACE_CHECK } from "./fixtures/retry-trace-check.ts";
import { homeMarkdown } from "./markdown.ts";
import { Page } from "./page.ts";
import { homeFigureArgs } from "./figures.ts";
import { fillHosts } from "../../server/hosts.ts";

// ---------------------------------------------------------------------------------------------
// The served markup as a tree (tag, attributes, text), the shape every test below walks
// ---------------------------------------------------------------------------------------------

interface TextNode {
  readonly kind: "text";
  readonly text: string;
}
interface ElementNode {
  readonly kind: "el";
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: Array<MarkupNode>;
}
type MarkupNode = TextNode | ElementNode;

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const decode = (text: string): string =>
  text.replace(/&(?:lt|gt|quot|#39|amp);/g, (entity) => ({ "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&amp;": "&" })[entity] ?? entity);

/** The server's markup (well formed, no comments) as a tree under a `#root` element. */
const parseMarkup = (html: string): ElementNode => {
  const root: ElementNode = { kind: "el", tag: "#root", attrs: {}, children: [] };
  const open: Array<ElementNode> = [root];
  const token = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'>/=]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g;
  for (const match of html.matchAll(token)) {
    const parent = open[open.length - 1]!;
    if (match[5] !== undefined) parent.children.push({ kind: "text", text: decode(match[5]) });
    else if (match[1] !== undefined) {
      const closed = open.pop();
      if (closed?.tag !== match[1]) throw new Error(`[test] </${match[1]}> closes <${closed?.tag}>`);
    } else if (match[2] !== undefined) {
      const attrs: Record<string, string> = {};
      for (const attribute of (match[3] ?? "").matchAll(/([^\s"'>/=]+)(?:="([^"]*)")?/g)) attrs[attribute[1]!] = decode(attribute[2] ?? "");
      const node: ElementNode = { kind: "el", tag: match[2], attrs, children: [] };
      parent.children.push(node);
      if (match[4] !== "/" && !VOID.has(match[2])) open.push(node);
    }
  }
  if (open.length !== 1) throw new Error(`[test] <${open[open.length - 1]!.tag}> is never closed`);
  return root;
};

const elements = (root: MarkupNode): ElementNode[] => {
  const out: ElementNode[] = [];
  const visit = (node: MarkupNode): void => {
    if (node.kind === "text") return;
    out.push(node);
    node.children.forEach(visit);
  };
  visit(root);
  return out;
};
const textOf = (node: MarkupNode): string => (node.kind === "text" ? node.text : node.children.map(textOf).join(""));
const classes = (node: ElementNode): ReadonlyArray<string> => (node.attrs.class ?? "").split(/\s+/);
const hasClass = (node: ElementNode, name: string): boolean => classes(node).includes(name);

const HOME_ROUTE = Option.getOrThrow(AppRoute.parse("/"));
const RENDERED = await Effect.runPromise(HtmlServer.renderToHtml(Page, { route: HOME_ROUTE, origin: "https://tiger-tla.test" }));
if (RENDERED.failures.length > 0) throw new Error(`[test] the home page failed on the server: ${JSON.stringify(RENDERED.failures)}`);
const HTML = RENDERED.html.replace(/<!--[\s\S]*?-->/g, "");
const tree = parseMarkup(HTML);
const ALL = elements(tree).slice(1);
const headings = ALL.filter((node) => /^h[1-4]$/.test(node.tag));
const byId = new Map(ALL.filter((node) => node.attrs.id !== undefined).map((node) => [node.attrs.id, node] as const));

const run = <A>(effect: Effect.Effect<A, never, Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));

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

  test("the head is the page's own: the title SITE_TITLES builds first, then its description and canonical", () => {
    expect(SITE_TITLES.home).toBe("tiger-tla: the fastest TLA+ model checker");
    expect(RENDERED.head).toMatch(new RegExp(`^<title[^>]*>${SITE_TITLES.home.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</title>`));
    expect(RENDERED.head).toMatch(/<meta name="description" content="[^"]+"/);
    expect(RENDERED.head).toMatch(/<link rel="canonical" href="https:\/\/tiger-tla\.test\/"/);
  });
});

// ============================================================================
// Phone order (DOM order is the order below 1024)
// ============================================================================

const order = (predicate: (node: ElementNode) => boolean): number => {
  const index = ALL.findIndex(predicate);
  if (index < 0) throw new Error("element not found");
  return index;
};

describe("phone order", () => {
  test("hero: label, H1, lead, the button with the benchmarks line under it, Fig 1, then the command and the two files", () => {
    const h1 = order((node) => node.tag === "h1");
    const button = order((node) => node.tag === "a" && node.attrs.href === HERO.primary.href && hasClass(node, "ui-btn"));
    const figure = order((node) => node.attrs["data-figure-slot"] === "oversell");
    const benchmarks = order((node) => node.tag === "a" && node.attrs.href === "#benchmarks");
    const command = order((node) => hasClass(node, "ui-cmd"));
    expect([h1 < button, button < benchmarks, benchmarks < figure, figure < command]).toEqual([true, true, true, true]);
    // Five things: no TLC line and no "Install ttla" in the hero any more.
    const hero = elements(ALL.find((node) => node.tag === "section" && hasClass(node, "home-hero"))!);
    expect(hero.filter((node) => node.tag === "a").map((node) => node.attrs.href)).toEqual([
      HERO.primary.href,
      "#benchmarks",
      COPY.specHref("oversell", "tla"),
      COPY.specHref("oversell", "cfg"),
    ]);
    expect(textOf(ALL.find((node) => hasClass(node, "home-hero"))!)).not.toContain("Coming from TLC");
  });

  test("what you write: the code tab opens on the breaking step and the rule at their real numbers; Show all opens the file", () => {
    const write = ALL.find((node) => hasClass(node, "home-write"))!;
    const excerpt = elements(write).find((node) => hasClass(node, "home-code-excerpt"))!;
    const numbers = elements(excerpt).filter((node) => hasClass(node, "ui-code-ln")).map((node) => textOf(node));
    const tla = COPY.WRITE.files.tla;
    const step = COPY.definitionLines(tla, COPY.WRITE.breakingStep).map(String);
    expect(numbers).toEqual([...step, "⋯", String(COPY.specLineOf(tla, `${COPY.WRITE.rule} ==`))]);
    expect(numbers.length).toBeLessThanOrEqual(14);
    const all = elements(write).find((node) => node.tag === "details" && hasClass(node, "home-code-all"))!;
    expect(textOf(elements(all).find((node) => node.tag === "summary")!)).toBe(`Show all ${tla.split("\n").length - 1} lines`);
    expect(elements(all).filter((node) => hasClass(node, "ui-code-ln")).length).toBe(tla.split("\n").length - 1);
    // The tab names the file, so the code bars carry no title (the copy button stays).
    expect(elements(write).filter((node) => hasClass(node, "ui-code-title") && textOf(node) === COPY.WRITE.tabs.tla)).toEqual([]);
  });

  test("what ttla printed starts with the Error: line, then the last state block, real lines only", () => {
    const printed = elements(ALL.find((node) => hasClass(node, "home-write-printed"))!);
    const lines = printed.filter((node) => hasClass(node, "ui-code-line")).map((node) => textOf(node).replace(/\n$/, ""));
    expect(lines[0]).toBe(OVERSELL_DIFF_TRACE.output.split("\n")[0]!);
    expect(lines[1]).toBe("⋯");
    expect(lines.some((line) => line.startsWith(COPY.WRITE.printed.bugLine))).toBe(true);
    expect(textOf(ALL.find((node) => hasClass(node, "home-write-notes"))!)).toContain(`The starting snapshot counts as state 1, so step ${OVERSELL.buggy.states.length - 1} is State ${OVERSELL.buggy.states.length}.`);
  });

  test("what you write: the points come before the files", () => {
    const points = order((node) => hasClass(node, "home-write-points"));
    const files = order((node) => hasClass(node, "home-write-files"));
    expect(points).toBeLessThan(files);
  });

  test("the late save and its search share a row; on a phone the three points come before Fig 3", () => {
    const harder = order((node) => node.attrs.id === COPY.ANCHORS.harder);
    const lease = order((node) => node.attrs["data-figure-slot"] === "lease");
    const search = order((node) => hasClass(node, "home-search"));
    const pointsAt = order((node) => hasClass(node, "ui-points") && textOf(node).includes(COPY.SEARCH_CELL.points[0].lead));
    const checker = order((node) => node.attrs["data-figure-slot"] === "checker");
    expect([harder < lease, lease < search, search < pointsAt, pointsAt < checker]).toEqual([true, true, true, true]);
    const row = ALL.find((node) => hasClass(node, "home-pair"))!;
    expect(row.children.filter((child): child is ElementNode => child.kind === "el").map((child) => child.attrs["aria-labelledby"])).toEqual(["home-harder", "home-search"]);
  });
});

// ============================================================================
// Figures
// ============================================================================

/** The page with its figure hosts filled, as the Worker serves it (src/server/hosts.ts). */
const FILLED = parseMarkup(fillHosts(HTML));
const hosts = (root: ElementNode): ElementNode[] => elements(root).filter((node) => node.tag === "tiger-figure");

describe("figures", () => {
  test("the four figure cells sit in page order, each the shared figure host, empty until the Worker fills it", () => {
    expect(ALL.filter((node) => node.attrs["data-figure-slot"] !== undefined).map((node) => node.attrs["data-figure-slot"])).toEqual([...COPY.FIGURE_ORDER]);
    const served = hosts(tree);
    expect(served.map((host) => host.attrs["data-figure"])).toEqual([...COPY.FIGURE_ORDER]);
    for (const host of served) expect(host.children).toEqual([]);
  });

  test("Fig 1 is eager, Figs 2 to 4 load near the viewport, each labelled by its place, 2 to 4 with home's caption", () => {
    expect(COPY.FIGURE_ORDER.map((id) => homeFigureArgs(id))).toEqual([
      { id: "oversell", fig: "Fig 1", load: "eager" },
      { id: "lease", fig: "Fig 2", load: "near", caption: FIGURES.lease.pageCaption },
      { id: "checker", fig: "Fig 3", load: "near", caption: FIGURES.checker.pageCaption },
      { id: "oracle", fig: "Fig 4", load: "near", caption: FIGURES.oracle.pageCaption },
    ]);
    expect(hosts(tree).map((host) => `${host.attrs["data-fig"]} ${host.attrs["data-load"]}`)).toEqual(["Fig 1 eager", "Fig 2 near", "Fig 3 near", "Fig 4 near"]);
  });

  test("served: only Fig 1's drawing ships with the page; Figs 2 to 4 reserve the drawing's box and carry every word", () => {
    for (const host of hosts(FILLED)) {
      const id = host.attrs["data-figure"] as COPY.HomeFigureId;
      const entry = MANIFEST[id]!;
      const text = textOf(host);
      const drawn = elements(host).some((node) => node.tag === "g" && node.attrs["data-part"] !== undefined);
      expect({ id, drawn }).toEqual({ id, drawn: id === "oversell" });
      if (id !== "oversell") expect(elements(host).some((node) => node.tag === "svg" && node.attrs["data-reserve"] !== undefined && node.attrs.viewBox === entry.viewBox)).toBe(true);
      expect(text).toContain(entry.card.title);
      expect(text).toContain(FIGURES[id].fig);
      expect(text).toContain(FIGURES[id].pageCaption ?? entry.card.caption);
      if (FIGURES[id].pageCaption !== undefined) expect(text).not.toContain(entry.card.caption);
    }
  });

  test("no step list beside any figure: each card says its step; Fig 2 carries this page's short caption", () => {
    expect(ALL.filter((node) => hasClass(node, "fig-steps-host") || hasClass(node, "home-figure-steps")).length).toBe(0);
    expect(FIGURES.lease.pageCaption).toBe(`ttla found these ${LEASE.buggy.states.length - 1} steps. No shorter order breaks the rule.`);
  });

  test("no figure is a plate placeholder any more", () => {
    expect(ALL.some((node) => hasClass(node, "ui-plate-placeholder"))).toBe(false);
    expect(readFileSync(new URL("./content.ts", import.meta.url), "utf8")).not.toContain("platePlaceholder");
  });

  test("a figure that is not ready keeps its story, in its model's words: the step sentences as an ordered list", async () => {
    const expected: Record<string, number> = {
      oversell: OVERSELL.buggy.states.length,
      lease: LEASE.buggy.states.length,
      checker: MANIFEST.checker!.steps.default.length,
      oracle: RUNS.diverging.lines.length,
    };
    for (const id of COPY.FIGURE_ORDER) {
      const fallback = parseMarkup(await renderView((h) => figureFallback(kitFor(h), id)));
      const list = elements(fallback).find((node) => node.tag === "ol");
      expect({ id, items: list?.children.length }).toEqual({ id, items: expected[id] });
      expect(textOf(list!)).toContain(MANIFEST[id]!.steps.default.at(-1)!.spoken);
      expect(textOf(fallback)).toContain(FIGURES[id].pageCaption ?? MANIFEST[id]!.card.caption);
      expect(textOf(fallback)).toContain(FIGURES[id].fig);
    }
  });

  test("figure labels follow the page order", () => {
    expect(COPY.FIGURE_ORDER.map((id) => FIGURES[id].fig)).toEqual(["Fig 1", "Fig 2", "Fig 3", "Fig 4"]);
  });

  test("the page keeps no copy of a figure's words: its own are the label and the short captions", () => {
    expect(Object.values(FIGURES).map((words) => Object.keys(words).sort())).toEqual([["fig", "id"], ["fig", "id", "pageCaption"], ["fig", "id", "pageCaption"], ["fig", "id", "pageCaption"]]);
    // A page caption that opens the card's own caption is checked against it, so the two cannot drift.
    for (const id of ["checker", "oracle"] as const) expect(MANIFEST[id]!.card.caption.startsWith(FIGURES[id].pageCaption!)).toBe(true);
    const source = readFileSync(new URL("./copy.ts", import.meta.url), "utf8");
    for (const id of COPY.FIGURE_ORDER) for (const step of MANIFEST[id]!.steps.default) expect({ id, copied: source.includes(step.spoken) }).toEqual({ id, copied: false });
  });

  test("step counts and rule names come from the traces", () => {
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

describe("no benchmark numerals on the home page", () => {
  const needles = arenaNeedles();
  // Drawings are geometry: their coordinates are not text a reader sees. The whole page is checked,
  // the bar table's visually hidden text included.
  // The run cell's `#spec=` link carries the spec as base64url: an opaque payload, not text (it can hold any digits).
  const visible = HTML.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/#spec=[A-Za-z0-9_-]+/g, "#spec=");

  test("the needles cover the Arena run", () => {
    for (const text of ["83.7", "2,379.1", fmt.arenaDate(), FACTS.arena.runDate, fmt.arenaMeasuredVersion(), FACTS.arena.measuredRevision])
      expect(needles).toContain(text);
  });

  test("no Arena numeral, run date or measured version appears anywhere on the page", () => {
    expect(needles.filter((text) => containsNeedle(visible, text))).toEqual([]);
  });

  test("the bar table's hidden text describes the chart as drawn: shortest first, ttla's the shortest, no number", () => {
    const bars = ALL.find((node) => hasClass(node, "ui-bars"));
    expect(bars).toBeDefined();
    const names = elements(bars!).filter((node) => node.tag === "th" && node.attrs.scope === "row").map((node) => textOf(node));
    const hidden = elements(bars!).filter((node) => hasClass(node, "sr-only") && node.tag === "span").map((node) => textOf(node));
    const byTime = [...FACTS.arena.checkers].sort((p, q) => p.cpuSeconds - q.cpuSeconds).map((checker) => checker.name);
    expect(names).toEqual(byTime);
    expect(names[0]).toBe("ttla");
    expect(hidden).toEqual(["Shortest bar", "Second shortest bar", "Third shortest bar", "Fourth shortest bar", "Fifth shortest bar", "Longest bar"]);
    expect(hidden.filter((text) => /\d/.test(text))).toEqual([]);
    expect(HTML).not.toContain(fmt.arenaCpu("ttla"));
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
  // design/COPY.md "House rules": nothing about networking or telemetry; the Arena does not rank.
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

  test("a heading that is not a full sentence carries no full stop", () => {
    const h = headings.filter((node) => node.tag === "h2" || node.tag === "h3").map((node) => textOf(node));
    const bare = ["More bugs you can try in your browser", "Other commands", "Coming from TLC", "Install", "Double charge", "Stale price", "Lost transfer", "Late save"];
    for (const text of bare) expect(h).toContain(text);
    expect(h.filter((text) => text.endsWith(".") && bare.includes(text.slice(0, -1)))).toEqual([]);
  });

  test("TLA+ in visible text is set with the kit's raised plus (headings, leads, paragraphs, table cells, buttons); code aside", () => {
    const plainPlus: string[] = [];
    const visit = (node: MarkupNode, inCode: boolean): void => {
      if (node.kind === "text") {
        if (/TLA[+⁺]/.test(node.text) && !inCode) plainPlus.push(node.text);
        return;
      }
      const next = inCode || node.tag === "code" || node.tag === "pre" || hasClass(node, "ui-tlaplus");
      for (const child of node.children) visit(child, next);
    };
    visit(tree, false);
    expect(plainPlus).toEqual([]);
    expect(ALL.filter((node) => hasClass(node, "ui-tlaplus")).length).toBeGreaterThanOrEqual(4);
  });

  test("no banned word in copy.ts or on the page", () => {
    const hits = BANNED.flatMap((word) => {
      const re = new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\#]/g, "\\$&")}($|[^a-z0-9])`, "i");
      return [...strings, page].filter((text) => re.test(text)).map((text) => `${word}: ${text.slice(0, 80)}`);
    });
    expect(hits).toEqual([]);
  });

  test("no exclamation marks; questions only where design/COPY.md lets the reader ask", () => {
    const prose = (node: MarkupNode): string =>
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
    const lines = OVERSELL_DIFF_TRACE.output.split("\n");
    const [first, last] = WRITE.printed.ranges;
    expect(first).toEqual([1, 1]);
    expect(lines[0]).toStartWith("Error: Invariant");
    expect(lines[last![0] - 1]).toStartWith(`State ${OVERSELL.buggy.states.length}: <${OVERSELL.buggy.states.at(-1)!.action}`);
    expect(last![1]).toBe(lines.length);
    expect(lines.slice(last![0] - 1)).toContain(WRITE.printed.bugLine);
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

  test("the hero command comes from facts.ts and the spec", () => {
    expect(HERO.command).toBe(`npx ${FACTS.sdk.cliNpmPackage} -workers auto --diff-trace ${SPECS.oversell.buggy.module}.tla`);
  });

  test("the install half is the shared install tabs (live channels only), each with its next step, and the link to /downloads", () => {
    const cell = byId.get(COPY.ANCHORS.install);
    if (cell === undefined) throw new Error("no install cell");
    const inside = elements(cell);
    const tabs = inside.filter((node) => node.attrs.role === "tab");
    expect(tabs.map((tab) => textOf(tab))).toEqual(fmt.installTabs().map((channel) => channel.tab.label));
    expect(inside.find((node) => node.attrs.role === "tablist")?.attrs["aria-label"]).toBe("Install method");
    expect(inside.some((node) => node.tag === "details")).toBe(false);
    expect(inside.some((node) => node.tag === "a" && node.attrs.href === "/downloads" && textOf(node) === "All downloads")).toBe(true);
    // Each install tab ends with its next step, not a line about Spec.tla.
    expect(textOf(cell)).toContain("Then run the example:");
    expect(textOf(cell)).not.toContain("where Spec.tla is");
    // The server selects Shell (it knows no visitor); the browser then selects the visitor's tab
    // (InstallMethodTabs.test.ts). Without scripting every panel shows, so none is inert.
    expect(tabs.filter((tab) => tab.attrs["aria-selected"] === "true").map((tab) => textOf(tab))).toEqual(["Shell"]);
    expect(inside.filter((node) => node.attrs.role === "tabpanel" && node.attrs.inert !== undefined)).toEqual([]);
  });
});

// ============================================================================
// The file tabs (FileTabs): which file the write cell shows
// ============================================================================

describe("file tabs", () => {
  test("Oversell.tla is shown first; a selection is the Model's", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(FileTabs, {});
        expect(story.model.tab).toBe("tla");
        story.send(FileTabsMessage.SelectedFileTab({ tab: "output" }));
        expect(story.model.tab).toBe("output");
      }),
    ));

  test("the kit's Selected shows that panel and hides the others, none inert (no-JS readers get every panel)", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(FileTabs, {});
        // The tab row and the four code regions (excerpt, whole file, config, output) track their overflow.
        scene.expectMount(TrackOverflow({ region: false }));
        for (const region of [WRITE.excerptRegion, WRITE.tabs.tla, WRITE.tabs.cfg, WRITE.fullOutputRegion]) {
          scene.expectMount(Locator.attr("aria-label", region), TrackOverflow({ region: true }));
        }
        scene.expect(Locator.attr("role", "tabpanel")).toHaveCount(3);
        scene.childEmit(KitTabs, "home-files", TabsEvents.Selected({ value: "cfg", activationDirection: "none" }));
        const panels = scene.all(Locator.attr("role", "tabpanel"));
        const shown = panels.filter((panel) => panel.attrs?.hidden === undefined).map((panel) => Locator.textOf(panel));
        expect(shown.length).toBe(1);
        expect(shown[0]).toContain("InitialStock = 1");
        expect(panels.filter((panel) => panel.attrs?.inert !== undefined)).toEqual([]);
      }),
    ));
});

// ============================================================================
// The Markdown mirror (/index.md, llms-full.txt)
// ============================================================================

/** The mirror as content/agent/pages.ts builds it (its `linkFor`): site paths to their `.md` twin. */
const MIRROR_ORIGIN = "https://tiger-tla.dev";
const mirrorLink = (href: string): string => (href.startsWith("#") ? markdownUrlFor(MIRROR_ORIGIN, `/${href}`) : href.startsWith("/") ? markdownUrlFor(MIRROR_ORIGIN, href) : href);
const MIRROR = homeMarkdown(mirrorLink);
const mirrorLinks = (): ReadonlyArray<{ readonly label: string; readonly url: string }> =>
  [...MIRROR.body.matchAll(/\[((?:[^\]`]|`[^`]*`)+)\]\(([^)\s]+)\)/g)].map((match) => ({ label: match[1]!, url: match[2]! }));

describe("markdown mirror", () => {
  test("/index.md is fixtures/index.md byte for byte (as reviewed), full figure captions included", () => {
    expect(`# ${MIRROR.title}\n\n${MIRROR.body}`).toBe(readFileSync(new URL("./fixtures/index.md", import.meta.url), "utf8"));
    // An agent cannot see a drawing: the mirror keeps each card's whole caption where the page shortens it.
    for (const id of ["lease", "checker", "oracle"] as const) expect(MIRROR.body).toContain(MANIFEST[id]!.card.caption);
  });
});

// ============================================================================
// Regression fixes, each pinned
// ============================================================================

const BENCH_NAMES = COPY.BENCH.rows.map((row) => row.name);

describe("regression fixes", () => {
  test("[P1] the mirror's bar table carries, per checker, the words the page gives a screen reader", () => {
    const rows = MIRROR.body.split("\n").filter((line) => /^\| /.test(line) && BENCH_NAMES.some((name) => line.startsWith(`| ${name} |`)));
    expect(rows).toEqual(COPY.BENCH.rows.map((row) => `| ${row.name} | ${row.valueText} |`));
    expect(rows.filter((row) => /\|\s*\|$/.test(row))).toEqual([]);
  });

  test("[P1] every example link in the mirror keeps its preset: the HTML URL with its query, as on the page", () => {
    const pagePresets = ALL.filter((node) => node.tag === "a" && (node.attrs.href ?? "").startsWith("/playground?preset=")).map((node) => `${MIRROR_ORIGIN}${node.attrs.href}`);
    const mirrorPresets = mirrorLinks().filter((link) => link.url.includes("/playground?preset=")).map((link) => link.url);
    expect(new Set(mirrorPresets)).toEqual(new Set(pagePresets));
    expect(mirrorPresets.length).toBe(7);
    // The page's example links all carry a preset; none of them lands on the bare playground twin. The run
    // cell's link is the one exception: it opens the spec its command checks (`#spec=`, not a preset).
    const runSpec = `${MIRROR_ORIGIN}${COPY.RUN_CELL.open.href}`;
    const examples = mirrorLinks().filter((link) => /^Try this bug|^Open `/.test(link.label));
    expect(examples.filter((link) => !link.url.includes("?preset=")).map((link) => link.url)).toEqual([runSpec]);
  });

  test("[P1] Oversell.tla has one copy button, on the whole file: copying and the refused-clipboard selection act on the 37 lines", () => {
    const buttons = ALL.filter((node) => node.attrs["aria-label"] === `Copy ${WRITE.tabs.tla}`);
    expect(buttons.length).toBe(1);
    const code = ALL.find((node) => hasClass(node, "home-code"))!;
    const excerpt = elements(code).find((node) => hasClass(node, "home-code-excerpt"))!;
    const whole = elements(code).find((node) => hasClass(node, "home-code-all"))!;
    expect(elements(excerpt).some((node) => hasClass(node, "ui-copy"))).toBe(false);
    expect(elements(whole).some((node) => node.attrs["aria-label"] === `Copy ${WRITE.tabs.tla}`)).toBe(true);
    // The button sits in the block whose body is the whole file (what the kit selects when the clipboard refuses).
    const body = elements(whole).find((node) => hasClass(node, "ui-code-body"))!;
    expect(elements(body).filter((node) => hasClass(node, "ui-code-line")).length).toBe(WRITE.files.tla.split("\n").length - 1);
  });

  test("[P2] \"Show all 37 lines\" sits above the code (it never moves under the pointer) and says \"Show fewer lines\" when open", () =>
    run(
      Effect.gen(function* () {
        const code = ALL.find((node) => hasClass(node, "home-code"))!;
        const kids = code.children.filter((child): child is ElementNode => child.kind === "el");
        expect(kids.map((kid) => (hasClass(kid, "home-code-all") ? "toggle" : hasClass(kid, "home-code-excerpt") ? "excerpt" : kid.tag))).toEqual(["toggle", "excerpt"]);
        const story = yield* Story.make(FileTabs, {});
        expect(story.model.showAll).toBe(false);
        story.send(FileTabsMessage.ToggledShowAll({ open: true }));
        expect(story.model.showAll).toBe(true);
        const scene = yield* HtmlScene.make(FileTabs, {});
        scene.expectMount(TrackOverflow({ region: false }));
        for (const region of [WRITE.excerptRegion, WRITE.tabs.tla, WRITE.tabs.cfg, WRITE.fullOutputRegion]) scene.expectMount(Locator.attr("aria-label", region), TrackOverflow({ region: true }));
        scene.expect(Locator.tag("summary")).toHaveText(WRITE.showAll);
        scene.fire(Locator.tag("details"), "toggle", { open: true });
        scene.expect(Locator.tag("summary")).toHaveText(WRITE.showFewer);
        scene.fire(Locator.tag("details"), "toggle", { open: false });
        scene.expect(Locator.tag("summary")).toHaveText(WRITE.showAll);
      }),
    ));

  test("[P2] every playground link names its example's spec file; no two links to different places share a name", () => {
    const links = ALL.filter((node) => node.tag === "a");
    const examples = links.filter((node) => (node.attrs.href ?? "").startsWith("/playground?preset="));
    for (const link of examples) {
      const id = new URL(link.attrs.href!, MIRROR_ORIGIN).searchParams.get("preset")!;
      const module = (SPECS as Record<string, { readonly buggy?: { readonly module: string } }>)[id]?.buggy?.module;
      if (link.attrs.href === HERO.primary.href && hasClass(link, "ui-btn")) continue; // "Try this bug in your browser": the hero's call to act
      expect({ id, text: textOf(link) }).toEqual({ id, text: `Open ${module}.tla in the playground` });
    }
    const byText = new Map<string, Set<string>>();
    for (const link of links) byText.set(textOf(link), (byText.get(textOf(link)) ?? new Set()).add(link.attrs.href ?? ""));
    expect([...byText].filter(([, hrefs]) => hrefs.size > 1).map(([text]) => text)).toEqual([]);
  });

  test("[P2] the Arena sentence counts nothing: \"It runs the checkers on the same examples.\"", () => {
    expect(COPY.BENCH.text).toContain("It runs the checkers on the same examples");
    expect(COPY.BENCH.text).not.toMatch(/every checker/);
  });

  test("[P2] the TLC sentence claims no more than the migrate guide: the files, the common options and the exit codes", () => {
    const sentence = COPY.plain(COPY.TLC.text);
    expect(sentence).not.toMatch(/as it is|by one word|your scripts/);
    // What the guide itself says, which the sentence must not go beyond.
    const guide = readFileSync(new URL("../../content/docs/guides/migrate-from-tlc.ts", import.meta.url), "utf8");
    for (const claim of ["keep your `.tla` files, `.cfg` files and exit-code checks", "Most TLC options are accepted as written"]) expect(guide).toContain(claim);
    expect(sentence).toContain("the common TLC options");
    expect(COPY.TLC.migrate.href).toBe(`/docs/guides/migrate-from-tlc`);
  });

  test("[P2] no mirror link points at an anchor of a Markdown file: anchors go to the HTML page", () => {
    expect(mirrorLinks().filter((link) => /\.md#/.test(link.url))).toEqual([]);
    // A `#spec=` link carries a spec, not an anchor (the run cell's, to the HTML playground).
    const anchors = mirrorLinks().filter((link) => link.url.includes("#") && !link.url.includes("#spec=")).map((link) => link.url);
    expect(anchors).toEqual([`${MIRROR_ORIGIN}/#benchmarks`, `${MIRROR_ORIGIN}/#a-harder-one`, `${MIRROR_ORIGIN}/downloads#channel-mcp`]);
  });

  test("[P2] no two mirror links run together: each has its own line", () => {
    expect(MIRROR.body).not.toMatch(/\)\[/);
  });
});
