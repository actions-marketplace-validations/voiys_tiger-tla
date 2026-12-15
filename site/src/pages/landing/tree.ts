/**
 * The home page as one ui tree (DOM-free, Worker-safe): `landingTree({ target })` is the whole content
 * of `main`. The browser renders `landingTree()` (target "client") with `toFoldkit` (index.ts); the
 * Worker's no-JS page is `toHtml(edgeShellTree(route, [landingTree({ target: "edge" })]))` and needs
 * src/figures/static.ts imported (it provides every drawing for the full static cards). Built only from
 * src/ui/components.ts; every word comes from copy.ts; layout classes (`home-*`) live in landing.css.
 *
 * Nine cells (DESIGN.md 4 "Home", v4): hero with Fig 1 · what you write · more bugs · a harder one
 * with Fig 2 · how the search works with Fig 3 · a real run with Fig 4 · the benchmark · other
 * commands | coming from TLC · install | the closing ink block.
 */
import {
  actions,
  barTable,
  button,
  cell,
  cellRow,
  code,
  codeBlock,
  col,
  commandRow,
  details,
  flow,
  heading,
  inkCell,
  label,
  lead,
  link,
  points,
  small,
  table,
  tabs,
  terminalBlock,
  withTlaPlus,
} from "../../ui/components.ts";
import { MANIFEST } from "../../figures/manifest.gen.ts";
import { el, type Child, type UiElement } from "../../ui/tree.ts";
import {
  ANCHORS,
  BENCH,
  BUGS,
  CLOSE,
  COMMANDS,
  FIGURES,
  HARDER,
  HERO,
  INSTALL,
  RUN_CELL,
  SEARCH_CELL,
  TLC,
  WRITE,
  definitionLines,
  lineOf,
  specLineOf,
  type HomeFigureId,
  type Inline,
  type Rich,
} from "./copy.ts";
import { EAGER, FIGURES_API, slot, type FigureStaticApi, type LandingTarget } from "./figures.ts";
import type { ChannelId } from "../../facts.ts";
import { NEUTRAL_INSTALL_TAB, installTabsBlock } from "../downloads/installTabs.ts";

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/** Visible text with the raised plus (site-wide: "TLA+" in page text is set with the kit's tlaPlus()). */
const t = (text: string): ReadonlyArray<Child> => withTlaPlus(text, { plain: true });

const inline = (part: Inline): Child => {
  if (typeof part === "string") return t(part);
  if ("code" in part) return code(part.code);
  if ("strong" in part) return el("strong", {}, [part.strong]);
  return link({ href: part.link.href, label: rich(part.link.label) });
};

const rich = (parts: Rich): ReadonlyArray<Child> => parts.map(inline);

const para = (parts: Rich | string, className?: string): UiElement =>
  el("p", className === undefined ? {} : { class: className }, typeof parts === "string" ? t(parts) : rich(parts));

/** Heading ids: every section is labelled by its heading. */
const ID = {
  hero: "home-title",
  write: "home-write",
  bugs: "home-bugs",
  harder: "home-harder",
  search: "home-search",
  run: "home-run",
  bench: "home-bench",
  commands: "home-commands",
  tlc: "home-tlc",
  install: "home-install",
  close: "home-close",
} as const;

/** A page section made of a cell row (cellRow is a div; the section carries the landmark name). */
const section = (labelledBy: string, className: string, children: ReadonlyArray<Child>, id?: string): UiElement =>
  el("section", { class: className, "aria-labelledby": labelledBy, ...(id !== undefined ? { id } : {}) }, children);

// ---------------------------------------------------------------------------------------------
// Figures: the real host when the figure is ready, else its fallback
// ---------------------------------------------------------------------------------------------

/** What the figure cells need: the figures API and where the page is rendered. */
interface Figures {
  readonly api: FigureStaticApi;
  readonly target: LandingTarget;
}

/**
 * The fallback when the figures API says a figure is not ready: no plate, just its story as text from
 * the figure's own words (src/figures/manifest.gen.ts): label and title, the step sentences as an ordered
 * list, and the caption. A figure with no manifest entry has no words in the tree at all, so the page
 * refuses to render rather than ship an empty cell.
 */
const figureFallback = (id: HomeFigureId): UiElement => {
  const entry = MANIFEST[id];
  if (entry === undefined) throw new Error(`[home] figure ${id} has no words: it is not in src/figures/manifest.gen.ts (run \`bun run figures\`)`);
  const fig = FIGURES[id].fig;
  return flow([
    label([`${fig} · ${entry.card.title}`]),
    el(
      "ol",
      { class: "home-steps ui-small", "aria-label": `${fig}, ${entry.card.title}` },
      entry.steps.default.map((step) => el("li", {}, [el("span", { class: "home-step-at" }, [`${step.position}: `]), step.spoken])),
    ),
    para(FIGURES[id].pageCaption ?? entry.card.caption, "ui-small"),
  ]);
};

const figure = (figures: Figures, id: HomeFigureId): UiElement => {
  if (!figures.api.isFigureReady(id)) return slot(id, figureFallback(id));
  const caption = FIGURES[id].pageCaption;
  return slot(
    id,
    figures.api.figureHostTree(id, { fig: FIGURES[id].fig, eager: EAGER.has(id), target: figures.target, ...(caption === undefined ? {} : { caption }) }),
  );
};

// ---------------------------------------------------------------------------------------------
// 1. Hero
// ---------------------------------------------------------------------------------------------

/**
 * Five things (POLISH H1): label, headline, lead, the button with the benchmarks line under it, then
 * the command row with the two file links. Three cells in one row: the intro and Fig 1 side by side,
 * the command under the intro. Below 1024 they stack in DOM order, so on a phone the figure comes right
 * after the button and its line (COPY.md v5 "Order on a phone").
 */
const hero = (figures: Figures): UiElement =>
  section(ID.hero, "home-hero", [
    cellRow(
      [
        cell({ span: 6, class: "home-hero-intro" }, [
          flow([
            label([HERO.label]),
            heading(1, t(HERO.h1), { id: ID.hero, size: "display", second: HERO.h1Second }),
            lead(rich(HERO.lead)),
            actions([button({ label: HERO.primary.label, variant: "solid", href: HERO.primary.href })]),
            para([HERO.benchmarks], "home-bench-link"),
          ]),
        ]),
        cell({ span: 6, tone: "panel", class: "home-hero-figure" }, [figure(figures, "oversell")]),
        cell({ class: "home-hero-more" }, [flow([commandRow({ command: HERO.command }), para(HERO.files, "ui-small")])]),
      ],
      { class: "home-hero-row" },
    ),
  ]);

// ---------------------------------------------------------------------------------------------
// 2. What you write
// ---------------------------------------------------------------------------------------------

/** Oversell.tla as the code tab shows it: numbered, the breaking step and the rule marked, no title (the tab names it). */
const specBlock = (tla: string) =>
  ({
    title: WRITE.tabs.tla,
    code: tla,
    lang: "tla",
    numbered: true,
    showTitle: false,
    marks: definitionLines(tla, WRITE.breakingStep),
    violated: [{ line: specLineOf(tla, `${WRITE.rule} ==`) }],
  }) as const;

/**
 * Row 1: the heading, lead and four points left (cols 1-5), the files right (cols 6-12): the tabs sit on
 * the code. Row 2: "What ttla printed" with the width its lines need (cols 1-7) and what it means beside
 * it (cols 8-12). Below 1024 the points come first, then the files, the output and the notes.
 */
const write = (): UiElement => {
  const printed = WRITE.printed;
  const full = WRITE.fullOutput.output;
  const tla = WRITE.files.tla;
  return cell({ as: "section", labelledBy: ID.write, class: "home-write" }, [
    col(1, 5, [
      heading(2, [WRITE.h2], { id: ID.write }),
      lead([WRITE.lead]),
      points(WRITE.points.map((point) => ({ lead: point.lead, body: rich(point.body) }))),
    ], { class: "home-write-points" }),
    col(6, 12, [
      tabs({
        id: "home-files",
        label: WRITE.tabsLabel,
        selected: "tla",
        items: [
          {
            id: "tla",
            label: WRITE.tabs.tla,
            // POLISH H2: the tab opens on the step that breaks the rule and the rule's line, at their real
            // numbers; "Show all 37 lines" opens the whole file in place (landing.css swaps them, no script).
            panel: [
              el("div", { class: "home-code" }, [
                codeBlock({ ...specBlock(tla), ranges: WRITE.excerpt, regionLabel: WRITE.excerptRegion, class: "home-code-excerpt" }),
                details({ summary: WRITE.showAll, class: "home-code-all" }, [codeBlock(specBlock(tla))]),
              ]),
            ],
          },
          { id: "cfg", label: WRITE.tabs.cfg, panel: [codeBlock({ title: WRITE.tabs.cfg, code: WRITE.files.cfg, lang: "cfg", numbered: true, showTitle: false })] },
          {
            id: "output",
            label: WRITE.tabs.output,
            panel: [
              terminalBlock({
                command: WRITE.fullOutput.command,
                output: full,
                regionLabel: WRITE.fullOutputRegion,
                violated: [{ line: lineOf(full, printed.bugLine), note: printed.bugNote }],
              }),
            ],
          },
        ],
      }),
      para([WRITE.open]),
    ], { class: "home-write-files" }),
    col(1, 7, [
      label([WRITE.printedLabel]),
      // POLISH H3: the Error: line, then the last state block to the end, real lines only.
      terminalBlock({
        command: printed.command,
        output: printed.output,
        ranges: printed.ranges,
        regionLabel: WRITE.printedLabel,
        violated: [{ line: lineOf(printed.output, printed.bugLine), note: printed.bugNote }],
      }),
    ], { class: "home-write-printed" }),
    col(8, 12, [para(WRITE.printedNote, "ui-small"), small([WRITE.runNote])], { class: "home-write-notes" }),
  ]);
};

// ---------------------------------------------------------------------------------------------
// 3. More bugs
// ---------------------------------------------------------------------------------------------

const bugs = (): UiElement =>
  section(ID.bugs, "home-bugs", [
    cell({ class: "home-bugs-head" }, [flow([heading(2, t(BUGS.h2), { id: ID.bugs })])]),
    cellRow(
      BUGS.cards.map((card) =>
        cell({ class: "home-bug" }, [
          flow([
            heading(3, [card.title], { id: `home-bug-${card.id}` }),
            el("p", { class: "home-bug-body" }, [card.body]),
            // Two pieces of code with a breakable " · " between, so the line wraps there in a narrow cell.
            el("p", { class: "home-bug-rule" }, [code(card.rule), " · ", code(BUGS.stepsText(card))]),
            el("p", { class: "home-bug-links" }, [
              link({ href: card.open, label: BUGS.open }),
              card.more !== undefined ? [el("span", { "aria-hidden": "true" }, [" · "]), inline(card.more)] : null,
            ]),
          ]),
        ]),
      ),
      { quad: true },
    ),
  ]);

// ---------------------------------------------------------------------------------------------
// 4. A harder one
// ---------------------------------------------------------------------------------------------

/**
 * Cells 4 and 5 share one row (POLISH H5, no holes): the late save (heading, lead, Fig 2, its link)
 * beside the search that found it (heading, the three points, Fig 3, its link). The two halves share
 * their rows (landing.css: subgrid), so the plates start on one line. Below 1024 they stack: on a phone
 * the points still come before Fig 3.
 */
const lateSave = (figures: Figures): UiElement =>
  cellRow(
    [
      cell({ as: "section", labelledBy: ID.harder, id: ANCHORS.harder, span: 6, class: "home-harder home-pair-half" }, [
        heading(2, [HARDER.h2], { id: ID.harder }),
        lead(t(HARDER.lead)),
        figure(figures, "lease"),
        para(HARDER.under, "ui-small"),
      ]),
      cell({ as: "section", labelledBy: ID.search, span: 6, class: "home-search home-pair-half" }, [
        heading(2, [SEARCH_CELL.h2], { id: ID.search }),
        points(SEARCH_CELL.points.map((point) => ({ lead: point.lead, body: point.body }))),
        figure(figures, "checker"),
        para([SEARCH_CELL.link], "ui-small"),
      ]),
    ],
    { class: "home-pair" },
  );

// ---------------------------------------------------------------------------------------------
// 6. A real run
// ---------------------------------------------------------------------------------------------

const run = (figures: Figures): UiElement => {
  const terminal = RUN_CELL.terminal;
  return cell({ as: "section", labelledBy: ID.run, class: "home-run" }, [
    col(1, 5, [
      heading(2, [RUN_CELL.h2], { id: ID.run }),
      lead(t(RUN_CELL.lead)),
      // The body follows the lead's tone (POLISH H7): never darker than the lead above it.
      el("p", { class: "ui-muted" }, [RUN_CELL.setup]),
      codeBlock({
        title: RUN_CELL.log.title,
        code: RUN_CELL.log.code,
        lang: "json",
        numbered: true,
        violated: [{ line: RUN_CELL.log.violatedLine, note: RUN_CELL.log.note }],
      }),
      // One marker for one meaning: the line that does not fit gets the signal bar and the same word as the log line.
      terminalBlock({ command: terminal.command, output: terminal.output, violated: [{ line: lineOf(terminal.output, terminal.markLine), note: RUN_CELL.log.note }] }),
      points(RUN_CELL.points.map((point) => ({ lead: point.lead, body: rich(point.body) }))),
    ]),
    // Fig 4 takes seven columns so the plate is about as tall as the copy beside it (POLISH H5).
    col(6, 12, [figure(figures, "oracle")]),
  ]);
};

// ---------------------------------------------------------------------------------------------
// 7. The benchmark (no numeral drawn: the values are visually hidden text in the bar table)
// ---------------------------------------------------------------------------------------------

const bench = (): UiElement =>
  cell({ as: "section", labelledBy: ID.bench, id: ANCHORS.benchmarks, class: "home-bench" }, [
    col(1, 5, [
      heading(2, [BENCH.h2], { id: ID.bench }),
      el("p", {}, t(BENCH.text)),
      actions([
        button({ label: BENCH.arena.label, variant: "line", href: BENCH.arena.href }),
        button({ label: BENCH.how.label, variant: "line", href: BENCH.how.href }),
      ]),
    ]),
    col(6, 12, [barTable({ caption: BENCH.caption, nameHeader: BENCH.nameHeader, valueHeader: BENCH.valueHeader, rows: BENCH.rows })]),
  ]);

// ---------------------------------------------------------------------------------------------
// 8. Other commands | Coming from TLC
// ---------------------------------------------------------------------------------------------

/**
 * Two full-width rows (POLISH H5): "Other commands" (the heading, its note and the table across the
 * cell), then "Coming from TLC" (heading left, text and buttons right). No half runs empty beside the other.
 */
const commandsAndTlc = (): ReadonlyArray<UiElement> => [
  cell({ as: "section", labelledBy: ID.commands, class: "home-commands" }, [
    col(1, 12, [
      heading(2, [COMMANDS.h2], { id: ID.commands }),
      small([COMMANDS.note]),
      table({
        caption: COMMANDS.caption,
        captionHidden: true,
        head: COMMANDS.head,
        rows: COMMANDS.rows.map(([command, what]) => [[code(command)], t(what)]),
        mobile: "stack",
      }),
      para([COMMANDS.link]),
    ]),
  ]),
  cell({ as: "section", labelledBy: ID.tlc, class: "home-tlc" }, [
    col(1, 5, [heading(2, [TLC.h2], { id: ID.tlc })]),
    col(6, 12, [
      para(TLC.text),
      actions(
        [
          button({ label: TLC.migrate.label, variant: "line", href: TLC.migrate.href }),
          button({ label: TLC.limits.label, variant: "line", href: TLC.limits.href }),
        ],
        { class: "home-tlc-actions" },
      ),
    ]),
  ]),
];

// ---------------------------------------------------------------------------------------------
// 9. Install | the closing ink block
// ---------------------------------------------------------------------------------------------

/** Left: the install tabs (the visitor's system selected; Shell in the Worker's HTML), "All downloads" and the line under them. */
const installAndClose = (installTab: ChannelId): UiElement =>
  cellRow(
    [
      cell({ as: "section", labelledBy: ID.install, span: 7, id: ANCHORS.install, class: "home-install" }, [
        flow([
          heading(2, [INSTALL.h2], { id: ID.install }),
          installTabsBlock({ selected: installTab, allDownloads: true }),
        ]),
      ]),
      inkCell({ as: "section", labelledBy: ID.close, span: 5, class: "home-close" }, [
        flow([
          heading(2, [CLOSE.h2], { id: ID.close }),
          ...CLOSE.lines.map((line) => el("p", {}, [line])),
          actions([
            button({ label: CLOSE.playground.label, variant: "solid", href: CLOSE.playground.href }),
            button({ label: CLOSE.learn.label, variant: "line", href: CLOSE.learn.href }),
          ]),
        ]),
      ]),
    ],
    { class: "home-halves" },
  );

// ---------------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------------

export interface LandingTreeOptions {
  /** "client" (default): the browser. "edge": the Worker's no-JS HTML (import src/figures/static.ts first). */
  readonly target?: LandingTarget;
  /** The figures API (tests pass a fallback or a fake). */
  readonly figures?: FigureStaticApi;
  /** The install tab to select (client only: the visitor's, from downloads/installChoice.ts). The Worker's HTML selects Shell. */
  readonly installTab?: ChannelId;
}

/** The whole content of `main` on `/`. */
export function landingTree(options: LandingTreeOptions = {}): UiElement {
  const figures: Figures = { api: options.figures ?? FIGURES_API, target: options.target ?? "client" };
  return el("div", { class: "home" }, [
    hero(figures),
    write(),
    bugs(),
    lateSave(figures),
    run(figures),
    bench(),
    ...commandsAndTlc(),
    installAndClose(figures.target === "edge" ? NEUTRAL_INSTALL_TAB : (options.installTab ?? NEUTRAL_INSTALL_TAB)),
  ]);
}
