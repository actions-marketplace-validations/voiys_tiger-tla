/**
 * The home page's content, the whole of `main` on `/`, as Effect UI view functions over the site's kit
 * (`kitFor(h)`, src/components/ui/kit.ts): the same markup and classes the page has always had. Every
 * word comes from copy.ts; layout classes (`home-*`) live in landing.css. page.ts draws it:
 *
 *   view: (h) => homeContent(h, kitFor(h), { figure: (id) => ... })
 *
 * Nine cells (DESIGN.md 4 "Home", v4): hero with Fig 1 · what you write · more bugs · a harder one
 * with Fig 2 beside how the search works with Fig 3 · a real run with Fig 4 · the benchmark · other
 * commands · coming from TLC · install | the closing ink block.
 *
 * The interactive parts are components of their own: the file tabs (`FileTabs`), the install tabs
 * (`InstallMethodTabs`), a `CopyButton` for every command and code block (the kit draws them), and
 * `TrackOverflow` on every scroll region. A figure is whatever the page hands in for it
 * (`HomeSlots.figure`): the figure host, or the fallback below when the figure is not ready.
 */
import type { Html } from "effect/ui/html";

import { MANIFEST } from "../../figures/manifest.gen.ts";
import type { Child, SiteKit } from "../../components/ui/kit.ts";
import type { Kid } from "../../ui/kit.ts";
import { INSTALL_TABS } from "../downloads/copy.ts";
import { InstallMethodTabs } from "../downloads/InstallMethodTabs.ts";
import { NEUTRAL_INSTALL_TAB } from "../downloads/installTabs.ts";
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
  lineOf,
  type HomeFigureId,
  type Inline,
  type Rich,
} from "./copy.ts";
import { FileTabs } from "./FileTabs.ts";

/** What the content needs from its page. */
export interface HomeSlots<M> {
  /** The figure for a figure cell: its host, or `figureFallback` when the figure is not ready. */
  readonly figure: (id: HomeFigureId) => Child<M>;
}

/** Heading ids: every section is labelled by its heading. */
export const HOME_IDS = {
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

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/** Visible text with the raised plus (site-wide: "TLA+" in page text is set with the kit's tlaPlus()). */
const t = <M>(k: SiteKit<M>, text: string): ReadonlyArray<Kid<Child<M>>> => k.withTlaPlus(text, { plain: true });

const inline = <M>(k: SiteKit<M>, part: Inline): Kid<Child<M>> => {
  if (typeof part === "string") return t(k, part);
  if ("code" in part) return k.code(part.code);
  if ("strong" in part) return k.el("strong", {}, [part.strong]);
  return k.link({ href: part.link.href, label: rich(k, part.link.label) });
};

const rich = <M>(k: SiteKit<M>, parts: Rich): ReadonlyArray<Kid<Child<M>>> => parts.map((part) => inline(k, part));

const para = <M>(k: SiteKit<M>, parts: Rich | string, className?: string) =>
  k.el("p", className === undefined ? {} : { class: className }, typeof parts === "string" ? t(k, parts) : rich(k, parts));

/** A page section made of a cell row (cellRow is a div; the section carries the landmark name). */
const section = <M>(k: SiteKit<M>, labelledBy: string, className: string, children: ReadonlyArray<Kid<Child<M>>>, id?: string) =>
  k.el("section", { class: className, "aria-labelledby": labelledBy, ...(id !== undefined ? { id } : {}) }, children);

// ---------------------------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------------------------

/** Marks an element as a figure slot for the page's CSS (layout only) and for the Markdown mirror. */
const slot = <M>(k: SiteKit<M>, id: HomeFigureId, child: Child<M>) => k.el("div", { class: "home-figure", "data-figure-slot": id }, [child]);

/**
 * A figure that is not ready (no entry in src/figures/manifest.gen.ts yet would make the page refuse to
 * render): no plate, just its story in its own words, label and title, the step sentences as an
 * ordered list, and the caption the page gives it.
 */
export const figureFallback = <M>(k: SiteKit<M>, id: HomeFigureId): Child<M> => {
  const entry = MANIFEST[id];
  if (entry === undefined) throw new Error(`[home] figure ${id} has no words: it is not in src/figures/manifest.gen.ts (run \`bun run figures\`)`);
  const fig = FIGURES[id].fig;
  return k.flow([
    k.label([`${fig} · ${entry.card.title}`]),
    k.el(
      "ol",
      { class: "home-steps ui-small", "aria-label": `${fig}, ${entry.card.title}` },
      entry.steps.default.map((step) => k.el("li", {}, [k.el("span", { class: "home-step-at" }, [`${step.position}: `]), step.spoken])),
    ),
    para(k, FIGURES[id].pageCaption ?? entry.card.caption, "ui-small"),
  ]);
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
const hero = <M>(k: SiteKit<M>, slots: HomeSlots<M>) =>
  section(k, HOME_IDS.hero, "home-hero", [
    k.cellRow(
      [
        k.cell({ span: 6, class: "home-hero-intro" }, [
          k.flow([
            k.label([HERO.label]),
            k.heading(1, t(k, HERO.h1), { id: HOME_IDS.hero, size: "display", second: HERO.h1Second }),
            k.lead(rich(k, HERO.lead)),
            k.actions([k.button({ label: HERO.primary.label, variant: "solid", href: HERO.primary.href })]),
            para(k, [HERO.benchmarks], "home-bench-link"),
          ]),
        ]),
        k.cell({ span: 6, tone: "panel", class: "home-hero-figure" }, [slot(k, "oversell", slots.figure("oversell"))]),
        k.cell({ class: "home-hero-more" }, [k.flow([k.commandRow({ command: HERO.command }), para(k, HERO.files, "ui-small")])]),
      ],
      { class: "home-hero-row" },
    ),
  ]);

// ---------------------------------------------------------------------------------------------
// 2. What you write
// ---------------------------------------------------------------------------------------------

/**
 * Row 1: the heading, lead and four points left (cols 1-5), the files right (cols 6-12): the tabs sit on
 * the code. Row 2: "What ttla printed" with the width its lines need (cols 1-7) and what it means beside
 * it (cols 8-12). Below 1024 the points come first, then the files, the output and the notes.
 */
const write = <M>(h: Html.H<M>, k: SiteKit<M>) => {
  const printed = WRITE.printed;
  return k.cell({ as: "section", labelledBy: HOME_IDS.write, class: "home-write" }, [
    k.col(1, 5, [k.heading(2, [WRITE.h2], { id: HOME_IDS.write }), k.lead([WRITE.lead]), k.points(WRITE.points.map((point) => ({ lead: point.lead, body: rich(k, point.body) })))], {
      class: "home-write-points",
    }),
    k.col(
      6,
      12,
      [
        FileTabs(h, { key: "home-files" }),
        para(k, [WRITE.open]),
      ],
      { class: "home-write-files" },
    ),
    k.col(
      1,
      7,
      [
        k.label([WRITE.printedLabel]),
        // POLISH H3: the Error: line, then the last state block to the end, real lines only.
        k.terminalBlock({
          command: printed.command,
          output: printed.output,
          ranges: printed.ranges,
          regionLabel: WRITE.printedLabel,
          violated: [{ line: lineOf(printed.output, printed.bugLine), note: printed.bugNote }],
        }),
      ],
      { class: "home-write-printed" },
    ),
    k.col(8, 12, [para(k, WRITE.printedNote, "ui-small"), k.small([WRITE.runNote])], { class: "home-write-notes" }),
  ]);
};

// ---------------------------------------------------------------------------------------------
// 3. More bugs
// ---------------------------------------------------------------------------------------------

const bugs = <M>(k: SiteKit<M>) =>
  section(k, HOME_IDS.bugs, "home-bugs", [
    k.cell({ class: "home-bugs-head" }, [k.flow([k.heading(2, t(k, BUGS.h2), { id: HOME_IDS.bugs })])]),
    k.cellRow(
      BUGS.cards.map((card) =>
        k.cell({ class: "home-bug" }, [
          k.flow([
            k.heading(3, [card.title], { id: `home-bug-${card.id}` }),
            k.el("p", { class: "home-bug-body" }, [card.body]),
            // Two pieces of code with a breakable " · " between, so the line wraps there in a narrow cell.
            k.el("p", { class: "home-bug-rule" }, [k.code(card.rule), " · ", k.code(BUGS.stepsText(card))]),
            k.el("p", { class: "home-bug-links" }, [
              k.link({ href: card.open, label: BUGS.open }),
              card.more !== undefined ? [k.el("span", { "aria-hidden": "true" }, [" · "]), inline(k, card.more)] : null,
            ]),
          ]),
        ]),
      ),
      { quad: true },
    ),
  ]);

// ---------------------------------------------------------------------------------------------
// 4 and 5. A harder one, beside how the search found it
// ---------------------------------------------------------------------------------------------

/**
 * Cells 4 and 5 share one row (POLISH H5, no holes): the late save (heading, lead, Fig 2, its link)
 * beside the search that found it (heading, the three points, Fig 3, its link). The two halves share
 * their rows (landing.css: subgrid), so the plates start on one line. Below 1024 they stack: on a phone
 * the points still come before Fig 3.
 */
const lateSave = <M>(k: SiteKit<M>, slots: HomeSlots<M>) =>
  k.cellRow(
    [
      k.cell({ as: "section", labelledBy: HOME_IDS.harder, id: ANCHORS.harder, span: 6, class: "home-harder home-pair-half" }, [
        k.heading(2, [HARDER.h2], { id: HOME_IDS.harder }),
        k.lead(t(k, HARDER.lead)),
        slot(k, "lease", slots.figure("lease")),
        para(k, HARDER.under, "ui-small"),
      ]),
      k.cell({ as: "section", labelledBy: HOME_IDS.search, span: 6, class: "home-search home-pair-half" }, [
        k.heading(2, [SEARCH_CELL.h2], { id: HOME_IDS.search }),
        k.points(SEARCH_CELL.points.map((point) => ({ lead: point.lead, body: point.body }))),
        slot(k, "checker", slots.figure("checker")),
        para(k, [SEARCH_CELL.link], "ui-small"),
      ]),
    ],
    { class: "home-pair" },
  );

// ---------------------------------------------------------------------------------------------
// 6. A real run
// ---------------------------------------------------------------------------------------------

const run = <M>(k: SiteKit<M>, slots: HomeSlots<M>) => {
  const terminal = RUN_CELL.terminal;
  return k.cell({ as: "section", labelledBy: HOME_IDS.run, class: "home-run" }, [
    k.col(1, 5, [
      k.heading(2, [RUN_CELL.h2], { id: HOME_IDS.run }),
      k.lead(t(k, RUN_CELL.lead)),
      // The body follows the lead's tone (POLISH H7): never darker than the lead above it.
      k.el("p", { class: "ui-muted" }, [RUN_CELL.setup]),
      k.codeBlock({
        title: RUN_CELL.log.title,
        code: RUN_CELL.log.code,
        lang: "json",
        numbered: true,
        violated: [{ line: RUN_CELL.log.violatedLine, note: RUN_CELL.log.note }],
      }),
      // One marker for one meaning: the line that does not fit gets the signal bar and the same word as the log line.
      k.terminalBlock({ command: terminal.command, output: terminal.output, violated: [{ line: lineOf(terminal.output, terminal.markLine), note: RUN_CELL.log.note }] }),
      k.points(RUN_CELL.points.map((point) => ({ lead: point.lead, body: rich(k, point.body) }))),
    ]),
    // Fig 4 takes seven columns so the plate is about as tall as the copy beside it (POLISH H5).
    k.col(6, 12, [slot(k, "oracle", slots.figure("oracle"))]),
  ]);
};

// ---------------------------------------------------------------------------------------------
// 7. The benchmark (no numeral drawn: the values are visually hidden words in the bar table)
// ---------------------------------------------------------------------------------------------

const bench = <M>(k: SiteKit<M>) =>
  k.cell({ as: "section", labelledBy: HOME_IDS.bench, id: ANCHORS.benchmarks, class: "home-bench" }, [
    k.col(1, 5, [
      k.heading(2, [BENCH.h2], { id: HOME_IDS.bench }),
      k.el("p", {}, t(k, BENCH.text)),
      k.actions([k.button({ label: BENCH.arena.label, variant: "line", href: BENCH.arena.href }), k.button({ label: BENCH.how.label, variant: "line", href: BENCH.how.href })]),
    ]),
    k.col(6, 12, [k.barTable({ caption: BENCH.caption, nameHeader: BENCH.nameHeader, valueHeader: BENCH.valueHeader, rows: BENCH.rows })]),
  ]);

// ---------------------------------------------------------------------------------------------
// 8. Other commands | Coming from TLC
// ---------------------------------------------------------------------------------------------

/**
 * Two full-width rows (POLISH H5): "Other commands" (the heading, its note and the table across the
 * cell), then "Coming from TLC" (heading left, text and buttons right). No half runs empty beside the other.
 */
const commandsAndTlc = <M>(k: SiteKit<M>) => [
  k.cell({ as: "section", labelledBy: HOME_IDS.commands, class: "home-commands" }, [
    k.col(1, 12, [
      k.heading(2, [COMMANDS.h2], { id: HOME_IDS.commands }),
      k.small([COMMANDS.note]),
      k.table({
        caption: COMMANDS.caption,
        captionHidden: true,
        head: COMMANDS.head,
        rows: COMMANDS.rows.map(([command, what]) => [[k.code(command)], t(k, what)]),
        mobile: "stack",
      }),
      para(k, [COMMANDS.link]),
    ]),
  ]),
  k.cell({ as: "section", labelledBy: HOME_IDS.tlc, class: "home-tlc" }, [
    k.col(1, 5, [k.heading(2, [TLC.h2], { id: HOME_IDS.tlc })]),
    k.col(6, 12, [
      para(k, TLC.text),
      k.actions([k.button({ label: TLC.migrate.label, variant: "line", href: TLC.migrate.href }), k.button({ label: TLC.limits.label, variant: "line", href: TLC.limits.href })], {
        class: "home-tlc-actions",
      }),
    ]),
  ]),
];

// ---------------------------------------------------------------------------------------------
// 9. Install | the closing ink block
// ---------------------------------------------------------------------------------------------

/**
 * Left: the install tabs (`InstallMethodTabs`: the server selects Shell, the browser then the visitor's
 * tab; equal-height panels, so nothing moves) and "All downloads" under them. Right: the ink block.
 */
const installAndClose = <M>(h: Html.H<M>, k: SiteKit<M>) =>
  k.cellRow(
    [
      k.cell({ as: "section", labelledBy: HOME_IDS.install, span: 7, id: ANCHORS.install, class: "home-install" }, [
        k.flow([
          k.heading(2, [INSTALL.h2], { id: HOME_IDS.install }),
          k.el("div", { class: "dl-install" }, [
            InstallMethodTabs(h, { key: "install", props: { initialTab: NEUTRAL_INSTALL_TAB } }),
            k.el("p", { class: "dl-install-more" }, [k.link({ href: INSTALL_TABS.allDownloads.href, label: INSTALL_TABS.allDownloads.label })]),
          ]),
        ]),
      ]),
      k.inkCell({ as: "section", labelledBy: HOME_IDS.close, span: 5, class: "home-close" }, [
        k.flow([
          k.heading(2, [CLOSE.h2], { id: HOME_IDS.close }),
          ...CLOSE.lines.map((line) => k.el("p", {}, [line])),
          k.actions([k.button({ label: CLOSE.playground.label, variant: "solid", href: CLOSE.playground.href }), k.button({ label: CLOSE.learn.label, variant: "line", href: CLOSE.learn.href })]),
        ]),
      ]),
    ],
    { class: "home-halves" },
  );

// ---------------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------------

/** The whole content of `main` on `/`. Call `kitFor(h)` once in the view and pass it here. */
export const homeContent = <M>(h: Html.H<M>, k: SiteKit<M>, slots: HomeSlots<M>) =>
  k.el("div", { class: "home" }, [
    hero(k, slots),
    write(h, k),
    bugs(k),
    lateSave(k, slots),
    run(k, slots),
    bench(k),
    ...commandsAndTlc(k),
    installAndClose(h, k),
  ]);
