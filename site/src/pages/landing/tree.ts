/**
 * The home page as one ui tree (DOM-free, Worker-safe): `landingTree()` is the whole content of
 * `main`. The browser renders it with `toFoldkit` (index.ts), the Worker's no-JS page with
 * `toHtml(edgeShellTree(route, [landingTree()]))`. Built only from src/ui/components.ts; every word
 * comes from copy.ts; layout classes (`home-*`) live in landing.css.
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
  platePlaceholder,
  points,
  ruledList,
  small,
  table,
  tabs,
  terminalBlock,
} from "../../ui/components.ts";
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
  type InstallRow,
  type Rich,
} from "./copy.ts";
import { FIGURES_API, FIGURE_VIEWBOX, slot, type FigureStaticApi } from "./figures.ts";

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

const inline = (part: Inline): Child => {
  if (typeof part === "string") return part;
  if ("code" in part) return code(part.code);
  if ("strong" in part) return el("strong", {}, [part.strong]);
  return link({ href: part.link.href, label: rich(part.link.label) });
};

const rich = (parts: Rich): ReadonlyArray<Child> => parts.map(inline);

const para = (parts: Rich | string, className?: string): UiElement =>
  el("p", className === undefined ? {} : { class: className }, typeof parts === "string" ? [parts] : rich(parts));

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

/**
 * The fallback for a figure that is not ready: the plate placeholder (real title, caption and
 * legend, posed like the card at its last step) and, under it, the same story as an ordered list of
 * the step sentences. That list is also what a screen reader gets.
 */
const figureFallback = (id: HomeFigureId): UiElement => {
  const words = FIGURES[id];
  const last = words.steps[words.steps.length - 1];
  if (last === undefined) throw new Error(`[home] figure ${id} has no steps`);
  return flow([
    platePlaceholder({
      fig: words.fig,
      title: words.title,
      viewBox: FIGURE_VIEWBOX[id],
      hint: "",
      readout: words.lastReadout,
      stepText: last.position,
      caption: words.caption,
      keys: words.keys,
    }),
    el(
      "ol",
      { class: "home-steps ui-small", "aria-label": `${words.fig}, ${words.title}` },
      words.steps.map((step) => el("li", {}, [el("span", { class: "home-step-at" }, [`${step.position}: `]), step.sentence])),
    ),
  ]);
};

const figure = (figures: FigureStaticApi, id: HomeFigureId): UiElement =>
  slot(id, figures.isFigureReady(id) ? figures.figureHostTree(id, { fig: FIGURES[id].fig }) : figureFallback(id));

// ---------------------------------------------------------------------------------------------
// 1. Hero
// ---------------------------------------------------------------------------------------------

/**
 * Three cells in one row: the intro (label to the primary button) and Fig 1 side by side, the rest of
 * the copy under the intro. Below 1024 they stack in DOM order, so on a phone the figure comes right
 * after the button (COPY.md v5 "Order on a phone").
 */
const hero = (figures: FigureStaticApi): UiElement =>
  section(ID.hero, "home-hero", [
    cellRow(
      [
        cell({ span: 6, class: "home-hero-intro" }, [
          flow([
            label([HERO.label]),
            heading(1, [HERO.h1], { id: ID.hero, size: "display", second: HERO.h1Second }),
            lead(rich(HERO.lead)),
            actions([button({ label: HERO.primary.label, variant: "solid", href: HERO.primary.href })]),
          ]),
        ]),
        cell({ span: 6, tone: "panel", class: "home-hero-figure" }, [figure(figures, "oversell")]),
        cell({ class: "home-hero-more" }, [
          flow([
            para([HERO.benchmarks]),
            commandRow({ command: HERO.command }),
            para(HERO.files, "ui-small"),
            para(HERO.tlc, "ui-small"),
          ]),
        ]),
      ],
      { class: "home-hero-row" },
    ),
  ]);

// ---------------------------------------------------------------------------------------------
// 2. What you write
// ---------------------------------------------------------------------------------------------

const write = (): UiElement => {
  const printed = WRITE.printed;
  const full = WRITE.fullOutput.output;
  const tla = WRITE.files.tla;
  return cell({ as: "section", labelledBy: ID.write, class: "home-write" }, [
    col(1, 5, [
      heading(2, [WRITE.h2], { id: ID.write }),
      points(WRITE.points.map((point) => ({ lead: point.lead, body: rich(point.body) }))),
      label([WRITE.printedLabel]),
      terminalBlock({
        command: printed.command,
        output: printed.output,
        violated: [{ line: lineOf(printed.output, printed.bugLine), note: printed.bugNote }],
      }),
      para(WRITE.printedNote, "ui-small"),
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
            panel: [
              codeBlock({
                title: WRITE.tabs.tla,
                code: tla,
                lang: "tla",
                numbered: true,
                // The step that breaks the rule, and the rule itself.
                marks: definitionLines(tla, WRITE.breakingStep),
                violated: [{ line: specLineOf(tla, `${WRITE.rule} ==`) }],
              }),
            ],
          },
          { id: "cfg", label: WRITE.tabs.cfg, panel: [codeBlock({ title: WRITE.tabs.cfg, code: WRITE.files.cfg, lang: "cfg", numbered: true })] },
          {
            id: "output",
            label: WRITE.tabs.output,
            panel: [
              terminalBlock({
                command: WRITE.fullOutput.command,
                output: full,
                violated: [{ line: lineOf(full, printed.bugLine), note: printed.bugNote }],
              }),
            ],
          },
        ],
      }),
      para([WRITE.open]),
      small([WRITE.runNote]),
    ], { class: "home-write-files" }),
  ]);
};

// ---------------------------------------------------------------------------------------------
// 3. More bugs
// ---------------------------------------------------------------------------------------------

const bugs = (): UiElement =>
  section(ID.bugs, "home-bugs", [
    cell({ class: "home-bugs-head" }, [flow([heading(2, [BUGS.h2], { id: ID.bugs })])]),
    cellRow(
      BUGS.cards.map((card) =>
        cell({ class: "home-bug" }, [
          flow([
            heading(3, [card.title], { id: `home-bug-${card.id}` }),
            el("p", {}, [card.body]),
            el("p", { class: "home-bug-rule" }, [code(BUGS.ruleLine(card))]),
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

const harder = (figures: FigureStaticApi): UiElement =>
  cell({ as: "section", labelledBy: ID.harder, id: ANCHORS.harder, class: "home-harder" }, [
    col(1, 5, [heading(2, [HARDER.h2], { id: ID.harder }), lead([HARDER.lead])]),
    col(6, 12, [figure(figures, "lease"), para(HARDER.under, "ui-small")]),
  ]);

// ---------------------------------------------------------------------------------------------
// 5. How the search works
// ---------------------------------------------------------------------------------------------

/** Below 1024 the first point comes before the figure: the points are split around it in the DOM. */
const search = (figures: FigureStaticApi): UiElement => {
  const [first, ...rest] = SEARCH_CELL.points;
  if (first === undefined) throw new Error("[home] the search cell has no points");
  return cell({ as: "section", labelledBy: ID.search, class: "home-search" }, [
    col(8, 12, [heading(2, [SEARCH_CELL.h2], { id: ID.search }), points([first])], { class: "home-search-head" }),
    col(1, 7, [figure(figures, "checker")], { class: "home-search-figure" }),
    col(8, 12, [points(rest), para([SEARCH_CELL.link])], { class: "home-search-rest" }),
  ]);
};

// ---------------------------------------------------------------------------------------------
// 6. A real run
// ---------------------------------------------------------------------------------------------

const run = (figures: FigureStaticApi): UiElement => {
  const terminal = RUN_CELL.terminal;
  return cell({ as: "section", labelledBy: ID.run, class: "home-run" }, [
    col(1, 6, [
      heading(2, [RUN_CELL.h2], { id: ID.run }),
      lead([RUN_CELL.lead]),
      el("p", {}, [RUN_CELL.setup]),
      codeBlock({
        title: RUN_CELL.log.title,
        code: RUN_CELL.log.code,
        lang: "json",
        numbered: true,
        violated: [{ line: RUN_CELL.log.violatedLine, note: RUN_CELL.log.note }],
      }),
      terminalBlock({ command: terminal.command, output: terminal.output, marks: [lineOf(terminal.output, terminal.markLine)] }),
    ]),
    col(7, 12, [
      figure(figures, "oracle"),
      points(RUN_CELL.points.map((point) => ({ lead: point.lead, body: rich(point.body) }))),
    ]),
  ]);
};

// ---------------------------------------------------------------------------------------------
// 7. The benchmark (no numeral drawn: the values are visually hidden text in the bar table)
// ---------------------------------------------------------------------------------------------

const bench = (): UiElement =>
  cell({ as: "section", labelledBy: ID.bench, id: ANCHORS.benchmarks, class: "home-bench" }, [
    col(1, 5, [heading(2, [BENCH.h2], { id: ID.bench }), el("p", {}, [BENCH.text])]),
    col(6, 12, [
      barTable({ caption: BENCH.caption, nameHeader: BENCH.nameHeader, valueHeader: BENCH.valueHeader, rows: BENCH.rows }),
      small([BENCH.source]),
      actions([
        button({ label: BENCH.arena.label, variant: "line", href: BENCH.arena.href }),
        button({ label: BENCH.how.label, variant: "line", href: BENCH.how.href }),
      ]),
    ]),
  ]);

// ---------------------------------------------------------------------------------------------
// 8. Other commands | Coming from TLC
// ---------------------------------------------------------------------------------------------

const commandsAndTlc = (): UiElement =>
  cellRow(
    [
      cell({ as: "section", labelledBy: ID.commands, span: 7, class: "home-commands" }, [
        flow([
          heading(2, [COMMANDS.h2], { id: ID.commands }),
          small([COMMANDS.note]),
          table({
            caption: COMMANDS.caption,
            captionHidden: true,
            head: COMMANDS.head,
            rows: COMMANDS.rows.map(([command, what]) => [[code(command)], what]),
            mobile: "stack",
          }),
          para([COMMANDS.link]),
        ]),
      ]),
      cell({ as: "section", labelledBy: ID.tlc, span: 5, class: "home-tlc" }, [
        flow([
          heading(2, [TLC.h2], { id: ID.tlc }),
          para(TLC.text),
          actions([
            button({ label: TLC.migrate.label, variant: "line", href: TLC.migrate.href }),
            button({ label: TLC.limits.label, variant: "line", href: TLC.limits.href }),
          ]),
        ]),
      ]),
    ],
    { class: "home-halves" },
  );

// ---------------------------------------------------------------------------------------------
// 9. Install | the closing ink block
// ---------------------------------------------------------------------------------------------

const installRow = (row: InstallRow): ReadonlyArray<Child> => [small([row.label]), commandRow({ command: row.command })];

const installAndClose = (): UiElement =>
  cellRow(
    [
      cell({ as: "section", labelledBy: ID.install, span: 7, id: ANCHORS.install, class: "home-install" }, [
        flow([
          heading(2, [INSTALL.h2], { id: ID.install }),
          ruledList(INSTALL.rows.map(installRow)),
          details({ summary: INSTALL.more }, [
            ruledList(INSTALL.moreRows.map(installRow)),
            codeBlock({ title: INSTALL.action.label, code: INSTALL.action.snippet, lang: "yaml" }),
          ]),
          para(INSTALL.note, "ui-small"),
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

/** The whole content of `main` on `/`. `figures` is the figures API (tests pass a fallback or a fake). */
export function landingTree(figures: FigureStaticApi = FIGURES_API): UiElement {
  return el("div", { class: "home" }, [
    hero(figures),
    write(),
    bugs(),
    harder(figures),
    search(figures),
    run(figures),
    bench(),
    commandsAndTlc(),
    installAndClose(),
  ]);
}
