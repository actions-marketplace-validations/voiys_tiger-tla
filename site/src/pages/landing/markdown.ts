/**
 * The home page as Markdown: the `/index.md` mirror and its part of `/llms-full.txt`. DOM-free and
 * Worker-safe, built from the same words the page shows (copy.ts, the install tabs' words in
 * src/pages/downloads, FACTS.channels) and from the figures' own words (manifest.gen.ts, via
 * `figureMarkdown`), in page order:
 *
 *   const { title, body } = homeMarkdown((href) => markdownUrlFor(origin, href));
 *
 * What a reader sees becomes Markdown; controls do not (tab rows, copy buttons, prompts, line numbers).
 * Each figure is its label, title, full caption and every step, and the bar chart is each checker with
 * the words a screen reader gets for its bar: an agent cannot see a drawing. Links keep what makes them
 * work: an example's `?preset=` and an anchor go to the HTML page. landing.test.ts holds the result
 * byte-equal to fixtures/index.md (the mirror as reviewed).
 */
import { figureMarkdown } from "../../content/agent/figureMarkdown.ts";
import { fmt } from "../../facts.ts";
import { INSTALL_TABS, nextStepCommand, type Rich as DownloadsRich } from "../downloads/copy.ts";
import { BENCH, BUGS, CLOSE, COMMANDS, FIG, HARDER, HERO, INSTALL, RUN_CELL, SEARCH_CELL, TLC, WRITE, type Rich } from "./copy.ts";

/** Rewrites a link's href for the mirror (a site path to its `.md` twin, an in-page anchor into this mirror). */
type MarkdownLink = (href: string) => string;

/** "TLA⁺" is drawn with the kit's raised plus on the page; in text it is "TLA+". */
const words = (text: string): string => text.replace(/TLA⁺/g, "TLA+");

const fence = (code: string, lang: string): string => {
  const longest = Math.max(2, ...Array.from(code.matchAll(/`+/g), (match) => match[0].length));
  const marks = "`".repeat(longest + 1);
  return `${marks}${lang}\n${code.replace(/\n$/, "")}\n${marks}`;
};

/**
 * Where a link points from the mirror. A plain page path goes to its `.md` twin (the caller's `link`). A
 * path with a query (an example's `?preset=`) or a fragment (an anchor), and an in-page anchor, go to the
 * HTML page: a Markdown file has no anchors, and a twin drops the query. The mirror's origin is the one
 * the caller's `link` writes (`link("/")` is the home twin's absolute URL).
 */
const target = (link: MarkdownLink, href: string): string => {
  if (/^[a-z]+:/i.test(href)) return href;
  const origin = new URL(link("/")).origin;
  if (href.startsWith("#")) return `${origin}/${href}`;
  if (/[?#]/.test(href)) return `${origin}${href}`;
  return link(href);
};

const anchor = (link: MarkdownLink, href: string, label: string): string => `[${label}](${target(link, href)})`;

/** Rich text from either copy module (home's, or the install tabs' with a mono link label). */
const rich = (link: MarkdownLink, parts: Rich | DownloadsRich): string =>
  parts
    .map((part): string => {
      if (typeof part === "string") return words(part);
      if ("code" in part) return `\`${part.code}\``;
      if ("strong" in part) return `**${part.strong}**`;
      const label = part.link.label;
      if (typeof label === "string") return anchor(link, part.link.href, "code" in part.link && part.link.code === true ? `\`${label}\`` : words(label));
      return anchor(link, part.link.href, rich(link, label));
    })
    .join("");

/** A channel note: `code` stays as it is; a `[label](href)` link gets the mirror's href. */
const note = (link: MarkdownLink, text: string): string => text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_whole, label: string, href: string) => anchor(link, href, label));

/** The lines of `source` inside `ranges` (1-based, inclusive), an empty line where the block skips some. */
const excerpt = (source: string, ranges: ReadonlyArray<readonly [number, number]>): string => {
  const lines = source.replace(/\n$/, "").split("\n");
  return ranges.map(([from, to]) => lines.slice(from - 1, to).join("\n")).join("\n\n");
};

/** A ruled list of points: "- **Lead.** Body". */
const points = (link: MarkdownLink, items: ReadonlyArray<{ readonly lead: string; readonly body: Rich | string }>): string =>
  items.map((item) => `- **${item.lead}** ${typeof item.body === "string" ? words(item.body) : rich(link, item.body)}`).join("\n");

/** A row of buttons: one link per line (the page draws them side by side). */
const buttons = (link: MarkdownLink, items: ReadonlyArray<{ readonly label: string; readonly href: string }>): string =>
  items.map((item) => anchor(link, item.href, words(item.label))).join("\n");

const table = (head: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): string =>
  [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((row) => `| ${row.join(" | ")} |`)].join("\n");

const hero = (link: MarkdownLink): ReadonlyArray<string> => [
  HERO.label,
  rich(link, HERO.lead),
  buttons(link, [HERO.primary]),
  rich(link, [HERO.benchmarks]),
  figureMarkdown("oversell", FIG.oversell),
  fence(HERO.command, "sh"),
  rich(link, HERO.files),
];

const write = (link: MarkdownLink): ReadonlyArray<string> => {
  const tla = WRITE.files.tla;
  return [
    `## ${WRITE.h2}`,
    WRITE.lead,
    points(link, WRITE.points),
    `**${WRITE.tabs.tla}**`,
    fence(excerpt(tla, WRITE.excerpt), "tla"),
    `**${WRITE.showAll}**`,
    fence(tla, "tla"),
    `**${WRITE.tabs.cfg}**`,
    fence(WRITE.files.cfg, "cfg"),
    `**${WRITE.tabs.output}**`,
    fence(WRITE.fullOutput.output, ""),
    rich(link, [WRITE.open]),
    WRITE.printedLabel,
    fence(excerpt(WRITE.printed.output, WRITE.printed.ranges), ""),
    rich(link, WRITE.printedNote),
    WRITE.runNote,
  ];
};

const bugs = (link: MarkdownLink): ReadonlyArray<string> => [
  `## ${BUGS.h2}`,
  ...BUGS.cards.flatMap((card) => [
    `### ${card.title}`,
    card.body,
    `\`${card.rule}\` · \`${BUGS.stepsText(card)}\``,
    // The page draws a dot between the two links; here each has its own line.
    [rich(link, [{ link: card.open }]), ...(card.more === undefined ? [] : [rich(link, [card.more])])].join("\n"),
  ]),
];

const harder = (link: MarkdownLink): ReadonlyArray<string> => [`## ${HARDER.h2}`, words(HARDER.lead), figureMarkdown("lease", FIG.lease), rich(link, HARDER.under)];

const search = (link: MarkdownLink): ReadonlyArray<string> => [
  `## ${SEARCH_CELL.h2}`,
  points(link, SEARCH_CELL.points),
  figureMarkdown("checker", FIG.checker),
  rich(link, [SEARCH_CELL.link]),
];

const run = (link: MarkdownLink): ReadonlyArray<string> => [
  `## ${RUN_CELL.h2}`,
  words(RUN_CELL.lead),
  RUN_CELL.setup,
  fence(RUN_CELL.log.code, "json"),
  fence(RUN_CELL.terminal.output, ""),
  rich(link, [{ link: RUN_CELL.open }]),
  points(link, RUN_CELL.points),
  figureMarkdown("oracle", FIG.oracle),
];

/** The bar table: each checker with the words the page gives a screen reader for its bar (no number). */
const bench = (link: MarkdownLink): ReadonlyArray<string> => [
  `## ${BENCH.h2}`,
  words(BENCH.text),
  buttons(link, [BENCH.arena, BENCH.how]),
  table([BENCH.nameHeader, BENCH.valueHeader], BENCH.rows.map((row) => [row.name, row.valueText])),
];

const commands = (link: MarkdownLink): ReadonlyArray<string> => [
  `## ${COMMANDS.h2}`,
  COMMANDS.note,
  table(COMMANDS.head, COMMANDS.rows.map(([command, what]) => [`\`${command}\``, words(what)])),
  rich(link, [COMMANDS.link]),
];

const tlc = (link: MarkdownLink): ReadonlyArray<string> => [`## ${TLC.h2}`, rich(link, TLC.text), buttons(link, [TLC.migrate, TLC.limits])];

/** Every install tab as the page shows it without scripting: its title, its command, its note, its next step. */
const install = (link: MarkdownLink): ReadonlyArray<string> => [
  `## ${INSTALL.h2}`,
  ...fmt.installTabs().flatMap((channel) => {
    const first = channel.commands[0];
    if (first === undefined) throw new Error(`[home] the install tab ${channel.id} has no command`);
    const next = nextStepCommand(channel);
    return [
      `**${channel.tab.label}**`,
      fence(first, "sh"),
      ...(channel.tab.note === undefined ? [] : [note(link, channel.tab.note)]),
      ...(next === null ? [] : [INSTALL_TABS.nextStep, fence(next, "sh"), rich(link, INSTALL_TABS.exampleFiles)]),
    ];
  }),
  anchor(link, INSTALL_TABS.allDownloads.href, INSTALL_TABS.allDownloads.label),
];

const close = (link: MarkdownLink): ReadonlyArray<string> => [`## ${CLOSE.h2}`, ...CLOSE.lines, buttons(link, [CLOSE.playground, CLOSE.learn])];

/** The home page's words: its h1 as `title`, every cell after it as `body` (blocks one blank line apart). */
export const homeMarkdown = (link: MarkdownLink): { readonly title: string; readonly body: string } => ({
  title: `${words(HERO.h1)} ${HERO.h1Second}`,
  body: [...hero(link), ...write(link), ...bugs(link), ...harder(link), ...search(link), ...run(link), ...bench(link), ...commands(link), ...tlc(link), ...install(link), ...close(link)].join("\n\n"),
});
