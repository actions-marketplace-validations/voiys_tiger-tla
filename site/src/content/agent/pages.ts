/**
 * Markdown bodies for every negotiable route (DESIGN_SPEC §1.4), shared by the
 * `.md` mirrors / `Accept: text/markdown` responses (src/server/markdown.ts)
 * and /llms-full.txt. Composed from LEARN_CHAPTERS, DOCS_CATALOG, the preset
 * catalog and the verified fact ledger, so nothing here can drift from the
 * site. Plain data in, strings out: Worker-safe, no DOM.
 */
import { LEARN_CHAPTER_SLUGS, type DocQuadrant, type LearnChapterDef } from "../../contracts.ts";
import { DOCS_CATALOG, type DocArticle } from "../docs/index.ts";
import { LEARN_CHAPTERS } from "../../pages/learn/chapters/index.ts";
import { LEARN_CHAPTER_COPY } from "../../pages/learn/copy.ts";
import { hasLesson } from "../../pages/learn/lesson/lessons.ts";
import { lessonTwin } from "../../pages/learn/lesson/markdown.ts";
import { chapterPagerMarkdown, exerciseChapterMarkdown, learnIndexMarkdown as learnIndexPageMarkdown, readThroughMarkdown } from "../../pages/learn/markdown.ts";
import { FACTS, fmt, type Channel } from "../../facts.ts";
import { docsIndexMarkdown as docsIndexPageMarkdown } from "../../pages/docs/indexMarkdown.ts";
import { DOWNLOADS, plain, type Rich } from "../../pages/downloads/copy.ts";
import { homeMarkdown as homePageMarkdown } from "../../pages/landing/markdown.ts";
import { START_EXAMPLES } from "../../pages/playground/examples.ts";
import { playgroundIntroMarkdown } from "../../pages/playground/markdown.ts";
import type { PresetCatalog } from "./presets.ts";
import { AGENT_CALLOUT, markdownUrlFor } from "../../markdown/document.ts";
import { docMarkdown } from "../../pages/docs/twin.ts";

// Moved: the twin's front matter and links (src/markdown/document.ts) and a doc's body (src/pages/docs/twin.ts),
// so the docs page's "Copy page as Markdown" builds the same string the Worker serves.
export { AGENT_CALLOUT, docMarkdown, markdownUrlFor };

export const QUADRANT_TITLES: Readonly<Record<DocQuadrant, string>> = {
  tutorials: "Tutorials",
  guides: "How-to guides",
  reference: "Reference",
  explanation: "Explanation",
};

const humanizeSlug = (slug: string): string => {
  const text = slug.replace(/^\d+-/, "").split("-").filter((word) => word !== "").join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Markdown table cell: no newlines, escaped pipes. */
const cell = (value: string): string => value.replace(/\r?\n/g, " ").replace(/\|/g, "\\|");

const fence = (code: string, language = ""): string => {
  // Use a fence longer than any backtick run inside the code.
  const longest = Math.max(2, ...Array.from(code.matchAll(/`+/g), (match) => match[0].length));
  const marks = "`".repeat(longest + 1);
  return `${marks}${language}\n${code}\n${marks}`;
};

export const findChapter = (slug: string): LearnChapterDef | undefined => LEARN_CHAPTERS.find((chapter) => chapter.slug === slug);

export const chapterTitle = (slug: string): string => {
  const chapter = findChapter(slug);
  return chapter === undefined ? `Chapter ${Number.parseInt(slug, 10)}: ${humanizeSlug(slug)}` : `Chapter ${chapter.index}: ${chapter.title}`;
};

export const docsInOrder = (quadrant: DocQuadrant): ReadonlyArray<DocArticle> =>
  DOCS_CATALOG.filter((doc) => doc.quadrant === quadrant).slice().sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));


// ----------------------------------------------------------------------------
// Page bodies (no H1 and no frontmatter: markdown.ts adds both)
// ----------------------------------------------------------------------------

/** A site link in a mirror: its `.md` twin (fragment kept); in-page anchors point into the same mirror. */
const linkFor = (origin: string, page: string) => (href: string): string =>
  href.startsWith("#") ? markdownUrlFor(origin, `${page}${href}`) : href.startsWith("/") ? markdownUrlFor(origin, href) : href;

/** The home page's own words (src/pages/landing/markdown.ts): its H1 as `title`, the rest as `body`. */
export const homePage = (origin: string): { readonly title: string; readonly body: string } => homePageMarkdown(linkFor(origin, "/"));

export const homeMarkdown = (origin: string): string => homePage(origin).body;

/** /learn as its page shows it (src/pages/learn/markdown.ts): the lead and the chapter table. */
export const learnIndexMarkdown = (origin: string): string => learnIndexPageMarkdown(linkFor(origin, "/learn"));

/**
 * A chapter as its page shows it: an exercise chapter from src/pages/learn/markdown.ts, a lesson chapter
 * from the lesson's own walk (src/pages/learn/lesson/markdown.ts) in the same frame (subtitle, read-through,
 * pager).
 */
export const chapterMarkdown = (origin: string, slug: string): string => {
  const chapter = findChapter(slug);
  // The route grammar only accepts the eight slugs; a slug without chapter data is a build bug.
  if (chapter === undefined) throw new Error(`[markdown] no chapter data for ${slug}`);
  const link = linkFor(origin, `/learn/${slug}`);
  if (hasLesson(slug)) {
    // A lesson chapter as its page shows it: the lesson (from the lesson's own walk), the read-through under it,
    // and the answer last, under "Solution" (src/pages/learn/lesson/markdown.ts).
    const twin = lessonTwin(slug);
    return [
      chapter.subtitle,
      "",
      twin.lesson,
      "",
      `## ${LEARN_CHAPTER_COPY.readThrough}`,
      "",
      ...readThroughMarkdown(chapter, 3),
      twin.solution,
      "",
      chapterPagerMarkdown(slug, link),
    ].join("\n");
  }
  return exerciseChapterMarkdown(chapter, link);
};

/** /docs as its page shows it (src/pages/docs/indexMarkdown.ts): the lead and the catalog table, links to the mirrors. */
export const docsIndexPage = (origin: string): { readonly title: string; readonly body: string } => docsIndexPageMarkdown(linkFor(origin, "/docs"));

export const docsIndexMarkdown = (origin: string): string => docsIndexPage(origin).body;



/** The playground as its page opens (the first Start here example and its files), then every example it can open. */
export const playgroundMarkdown = (origin: string, catalog: PresetCatalog): string =>
  [
    playgroundIntroMarkdown(),
    "",
    "## Start here",
    "",
    ...START_EXAMPLES.map((example) => `- [${cell(example.title)}](${origin}/playground?preset=${example.id}): ${example.description}`),
    "",
    // The Start here examples are listed above: this heading counts the list under it (QA: "All 54" over 59).
    `## ${catalog.presets.length} more examples`,
    "",
    ...catalog.groups.flatMap((group) => {
      const presets = catalog.presets.filter((preset) => preset.group === group.id);
      if (presets.length === 0) return [];
      return [
        `### ${group.label}`,
        "",
        "| Example | Flags | What it shows |",
        "|---|---|---|",
        ...presets.map((preset) => {
          const flags = [preset.deadlock ? "deadlock check" : "", preset.symbolic ? "symbolic" : "", preset.symmetry ? "symmetry" : ""].filter((flag) => flag !== "").join(", ");
          return `| [${cell(preset.name)}](${origin}/playground?preset=${encodeURIComponent(preset.id)}) | ${flags === "" ? "-" : flags} | ${cell(preset.note)} |`;
        }),
        "",
      ];
    }),
  ].join("\n");

// ----------------------------------------------------------------------------
// /downloads.md: from FACTS.channels, the same list the page renders (live channels only)
// ----------------------------------------------------------------------------

/** Rich copy (pages/downloads/copy.ts) as Markdown. */
const richMarkdown = (origin: string, parts: Rich): string =>
  parts
    .map((part) => {
      if (typeof part === "string") return part;
      if ("code" in part) return `\`${part.code}\``;
      if ("strong" in part) return `**${part.strong}**`;
      return `[${part.link.label}](${part.link.href.startsWith("/") ? markdownUrlFor(origin, part.link.href) : part.link.href})`;
    })
    .join("");

/** A channel note with its site-relative links made absolute (their Markdown mirrors). */
const noteMarkdown = (origin: string, note: string): string =>
  note.replace(/\[([^\]]+)\]\((\/[^)\s]*)\)/g, (_match, label: string, href: string) => `[${label}](${markdownUrlFor(origin, href)})`);

const channelMarkdown = (origin: string, channel: Channel): ReadonlyArray<string> => [
  `### ${channel.label}`,
  "",
  ...channel.commands.flatMap((command) => [fence(command, "sh"), ""]),
  ...(channel.note === undefined ? [] : [noteMarkdown(origin, channel.note), ""]),
  ...(channel.snippet === undefined ? [] : [fence(channel.snippet.code, channel.snippet.lang), ""]),
  ...(channel.links.length === 0
    ? []
    : [channel.links.map((link) => `[${link.label}](${link.url.startsWith("/") ? markdownUrlFor(origin, link.url) : link.url})`).join(" · "), ""]),
  ...(channel.id !== "release"
    ? []
    : [
        `| ${DOWNLOADS.releaseTable.head.join(" | ")} |`,
        "|---|---|",
        ...FACTS.platforms.releases.map((release) => `| ${cell(release.label)} | [\`${release.asset}\`](${fmt.releaseAssetUrl(release.asset)}) |`),
        "",
      ]),
];

export const downloadsMarkdown = (origin: string): string =>
  [
    richMarkdown(origin, DOWNLOADS.lead),
    "",
    ...DOWNLOADS.groupOrder.flatMap((group) => {
      const channels = fmt.liveChannels(group);
      if (channels.length === 0) return [];
      return [`## ${DOWNLOADS.groups[group].h2}`, "", ...channels.flatMap((channel) => channelMarkdown(origin, channel))];
    }),
    richMarkdown(origin, DOWNLOADS.missing),
  ].join("\n");

/** One line for /llms.txt. */
export const downloadsSummary = (): string => plain(DOWNLOADS.lead);
