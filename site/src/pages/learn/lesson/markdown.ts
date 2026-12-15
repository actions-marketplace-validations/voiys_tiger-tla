/**
 * A lesson chapter's Markdown twin, from the lesson itself: the story as the reader walks it (each press of
 * the one button, each change of the run it plays, the words it rests on), the question the reader
 * answers, and the answer under "Solution". Every sentence is a string the component rendered on the
 * real checker's runs (WALK, recorded at build time by gen.ts); the twin adds only its headings and
 * punctuation. src/content/agent/pages.ts puts the chapter's read-through and pager around it.
 */
import { WALK as CH02 } from "./ch02.gen.ts";
import { initialState } from "./engine.ts";
import { scriptFor } from "./lessons.ts";
import { panelView } from "./panel.ts";
import { LESSON_COPY, type ShownLine } from "./script.ts";
import { startRun } from "./start.ts";
import { MARK_WORD, type SeenView, type Walk } from "./walk.ts";

const WALKS: ReadonlyMap<string, Walk> = new Map([["02-nondeterminism", CH02]]);

/** The reader's blank in a code block (the page shows an empty field there). */
const BLANK = "____";

const lineText = (line: ShownLine): string => {
  const word = line.mark === undefined ? null : MARK_WORD[line.mark];
  return word === null ? line.text : `${line.text}  \\* ${word}`;
};

const code = (view: SeenView, answer: string | null = null): ReadonlyArray<string> => {
  if (view.before.length === 0 && view.blank === null && view.after.length === 0) return [];
  const blank = view.blank === null ? [] : [answer === null ? `${view.blank}${BLANK}` : `${view.blank}${answer}  \\* ${MARK_WORD.mine}`];
  return ["```tla", ...view.before.map(lineText), ...blank, ...view.after.map(lineText), "```", ""];
};

const said = (view: SeenView): string | null => (view.say === null ? null : view.tags.length === 0 ? view.say : `**${view.tags.join(" · ")}** ${view.say}`);

const paragraphs = (...texts: ReadonlyArray<string | null>): ReadonlyArray<string> => texts.flatMap((text) => (text === null ? [] : [text, ""]));

/** The words a view rests on: what ttla found, the question, the lines, the task. */
const rest = (view: SeenView): ReadonlyArray<string> => [...paragraphs(said(view), view.ask), ...code(view), ...paragraphs(view.task, view.note, view.why)];

/** One change of a run: where it is, what happened, the spec line that did it, the values after it. */
const change = (view: SeenView): string => {
  const line = view.before[0];
  return `- ${view.counter}${view.tags.length === 0 ? "" : ` (${view.tags.join(" · ")})`}: ${view.say ?? ""}${line === undefined ? "" : ` \`${line.text.trim()}\``} (${view.values})`;
};

interface LessonTwin {
  /** The lesson: its heading, the start, each press and what it shows, the reader's question. */
  readonly lesson: string;
  /** The answer, under its own heading, for the end of the twin. */
  readonly solution: string;
  /** Last: Full spec as the page's own disclosure has it (the spec and config ttla runs, the playground link). */
  readonly full: string;
}

/** The page's "Full spec" at the start (panel.ts `full`, as view.ts draws it), with the playground link made absolute. */
const fullSpec = (slug: string, origin: string): string => {
  const script = scriptFor(slug);
  const full = panelView(script, initialState(script, startRun())).full;
  return [
    `## ${LESSON_COPY.full}`,
    "",
    full.heading,
    "",
    "```tla",
    full.tla.trimEnd(),
    "```",
    "",
    "```text",
    full.cfg.trimEnd(),
    "```",
    "",
    full.options,
    "",
    `[${LESSON_COPY.playground}](${origin}${full.playground})`,
  ].join("\n");
};

export const lessonTwin = (slug: string, origin: string): LessonTwin => {
  const walk = WALKS.get(slug);
  if (walk === undefined) throw new Error(`[lesson] no recorded walk for "${slug}": the lesson generator has not recorded one`);
  const question = walk.presses.at(-1)?.rest ?? walk.start;
  // The "Pick a condition" button, when the question offers it.
  const pick = question.secondary.includes(scriptFor(slug).pick) ? scriptFor(slug).pick : null;
  const lesson = [
    `## ${walk.title}`,
    "",
    ...code(walk.start),
    ...paragraphs(walk.start.task, `${walk.start.counter}: ${walk.start.values}`),
    ...walk.presses.flatMap((press, index) => [`### ${index + 1}. ${press.label}`, "", ...press.changes.map(change), "", ...rest(press.rest)]),
    ...(pick === null ? [] : [`${pick}: ${walk.candidates.map((candidate) => `\`${candidate.text}\``).join(" · ")}`, ""]),
  ];
  const answer = walk.answer.rest;
  const solution = [
    "## Solution",
    "",
    ...code(question, walk.answer.line),
    ...walk.candidates.map((candidate) => `- \`${candidate.text}\`: ${candidate.outcome.say ?? ""}`),
    "",
    ...paragraphs(said(answer)),
    ...answer.claims.flatMap((claim) => [`**${claim.tag}** ${claim.text}`, ""]),
    ...paragraphs(answer.limits),
  ];
  return { lesson: lesson.join("\n").trimEnd(), solution: solution.join("\n").trimEnd(), full: fullSpec(slug, origin) };
};
