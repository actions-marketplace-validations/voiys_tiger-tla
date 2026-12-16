/**
 * /learn and each exercise chapter as Markdown: the `.md` twins and their part of `/llms-full.txt`. Built
 * from the same data and copy the page draws (content.ts, chapter.ts, BilingualSpec.ts), in page order, so
 * the twin says what the page says and nothing else:
 *
 *   learnIndexMarkdown(link)               the lead and the chapter table
 *   exerciseChapterMarkdown(chapter, link) the subtitle, the prediction, the example, the spec, the
 *                                          read-through, the challenge, the command, the playground link
 *   chapterPagerMarkdown(slug, link)       previous and next, as the page's pager (a lesson chapter too)
 *
 * What a reader sees becomes Markdown; controls do not (the options' buttons, Check, the trace controls).
 * What a control reveals is written out where the page puts it: the prediction's answer ("Show the
 * answer", as the page without scripting shows it), the hint, and the fixed spec under "Apply fix". The
 * toy and the graph are drawings; the twin gives their words. markdown.test.ts holds every chapter's twin
 * to its served page. DOM-free and Worker-safe.
 */
import type { LearnChapterDef } from "../../contracts.ts";
import { LEARN_CHAPTERS } from "./chapters/index.ts";
import { LEARN_CHAPTER_COPY as C, LEARN_INDEX_COPY as I } from "./copy.ts";

/** Rewrites a site link for the mirror (a page path to its `.md` twin). */
export type MarkdownLink = (href: string) => string;

const fence = (code: string, lang: string): string => {
  const longest = Math.max(2, ...Array.from(code.matchAll(/`+/g), (match) => match[0].length));
  const marks = "`".repeat(longest + 1);
  return `${marks}${lang}\n${code.replace(/\n$/, "")}\n${marks}`;
};

/** A table cell: one line, pipes escaped. */
const cell = (value: string): string => value.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();

/** Code in a table cell: backticks long enough for what it holds; an empty line stays empty. */
const codeCell = (value: string): string => {
  const text = cell(value);
  if (text === "") return "";
  const marks = text.includes("`") ? "``" : "`";
  return `${marks}${marks.length === 2 ? " " : ""}${text}${marks.length === 2 ? " " : ""}${marks}`;
};

/**
 * Where a link points from the mirror: a page path to its twin (the caller's `link`); a path with a query
 * (a playground preset) to the HTML page, since a twin drops the query.
 */
const target = (link: MarkdownLink, href: string): string => (/[?#]/.test(href) ? `${new URL(link("/")).origin}${href}` : link(href));

const chapterLabel = (chapter: Pick<LearnChapterDef, "index" | "title">): string => `${C.crumbChapter(chapter.index)}: ${chapter.title}`;

/** /learn: its lead and the chapter table (the reader's progress is the browser's, never in a twin). */
export const learnIndexMarkdown = (link: MarkdownLink): string => {
  const [number, name, system, minutes] = I.head;
  return [
    I.lead,
    "",
    `| ${number} | ${name} | ${system} | ${minutes} |`,
    "|---:|---|---|---:|",
    ...LEARN_CHAPTERS.map((chapter) => `| ${chapter.index} | [${cell(chapter.title)}](${target(link, `/learn/${chapter.slug}`)}) | ${cell(chapter.toyName)} | ${chapter.estimatedMinutes} |`),
  ].join("\n");
};

/** Previous and next, as the pager says them; past either end the pager's link is "All chapters". */
export const chapterPagerMarkdown = (slug: string, link: MarkdownLink): string => {
  const position = LEARN_CHAPTERS.findIndex((chapter) => chapter.slug === slug);
  if (position === -1) throw new Error(`[learn] ${slug} is not in the chapter list`);
  const side = (label: string, chapter: LearnChapterDef | undefined): string =>
    chapter === undefined ? `- ${label}: [${C.allChapters}](${target(link, "/learn")})` : `- ${label}: [${chapterLabel(chapter)}](${target(link, `/learn/${chapter.slug}`)})`;
  return [side(C.previous, LEARN_CHAPTERS[position - 1]), side(C.next, LEARN_CHAPTERS[position + 1])].join("\n");
};

/** The read-through: the lead, then each section under its heading, the callouts as the page labels them. */
export const readThroughMarkdown = (chapter: LearnChapterDef, level: 2 | 3): ReadonlyArray<string> => [
  chapter.directAnswerLead,
  "",
  ...chapter.narrativeSections.flatMap((section) => [
    `${"#".repeat(level)} ${section.heading}`,
    "",
    ...section.paragraphs.flatMap((paragraph) => [paragraph, ""]),
    ...(section.callout === undefined ? [] : [`> **${C.callout[section.callout.kind]}** ${section.callout.text}`, ""]),
  ]),
];

/** An exercise chapter, in page order (content.ts `learnExerciseChapterContent`). */
export const exerciseChapterMarkdown = (chapter: LearnChapterDef, link: MarkdownLink): string => {
  const prediction = chapter.prediction;
  const correct = prediction.options.find((option) => option.correct);
  const spec = chapter.starterSpec;
  const rows = spec.lines.filter((line) => line.tla.trim() !== "" || line.en.trim() !== "");
  const preset = chapter.relatedPresetIds[0];
  return [
    chapter.subtitle,
    "",
    `## ${C.predictHeading}`,
    "",
    prediction.prompt,
    "",
    ...prediction.options.map((option) => `- ${option.label}`),
    "",
    ...(correct === undefined ? [] : [`**${C.predictShow}**`, "", `**${correct.label}** ${correct.explanation}`, ""]),
    `## ${chapter.toyName}`,
    "",
    spec.summary,
    "",
    C.exampleStatic,
    "",
    `## ${C.specHeading}`,
    "",
    `\`${spec.moduleName}.tla\``,
    "",
    `| | ${C.specModes.en} | ${C.specModes.tla} |`,
    "|---:|---|---|",
    // The English layer as the page draws it: its indent and bullet are drawing, the words are the text.
    ...rows.map((line) => `| ${line.line} | ${cell(line.en.replace(/^\s*(?:•\s+)?/, ""))} | ${codeCell(line.tla)} |`),
    "",
    `## ${C.graphHeading}`,
    "",
    C.graphStatic,
    "",
    ...readThroughMarkdown(chapter, 2),
    `## ${C.challengeHeading}`,
    "",
    chapter.challenge.goal,
    "",
    `**${C.hint}**`,
    "",
    chapter.challenge.hint,
    "",
    `### ${C.applyFix}`,
    "",
    fence(chapter.fixedSpec.lines.map((line) => line.tla).join("\n"), "tla"),
    "",
    `### ${C.runLocally}`,
    "",
    fence(chapter.cliBridgeCommand, "sh"),
    "",
    ...(preset === undefined ? [] : [`[${C.playground}](${target(link, `/playground?preset=${encodeURIComponent(preset)}`)})`, ""]),
    chapterPagerMarkdown(chapter.slug, link),
  ].join("\n");
};
