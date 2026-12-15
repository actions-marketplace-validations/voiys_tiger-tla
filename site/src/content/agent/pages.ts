/**
 * Markdown bodies for every negotiable route (DESIGN_SPEC §1.4), shared by the
 * `.md` mirrors / `Accept: text/markdown` responses (src/server/markdown.ts)
 * and /llms-full.txt. Composed from LEARN_CHAPTERS, DOCS_CATALOG, the preset
 * catalog and the verified fact ledger, so nothing here can drift from the
 * site. Plain data in, strings out: Worker-safe, no DOM.
 */
import { DOC_QUADRANTS, LEARN_CHAPTER_SLUGS, markdownPathFor, parseSitePath, type DocQuadrant, type LearnChapterDef } from "../../contracts.ts";
import { DOCS_CATALOG, type DocArticle } from "../docs/index.ts";
import { LEARN_CHAPTERS } from "../../pages/learn/chapters/index.ts";
import { LEARN_INDEX_COPY } from "../../pages/learn/copy.ts";
import { FACTS, fmt, type Channel } from "../../facts.ts";
import { articleBodyMarkdown } from "../../pages/docs/articleFigures.ts";
import { docsIndexTree } from "../../pages/docs/tree.ts";
import { DOWNLOADS, plain, type Rich } from "../../pages/downloads/copy.ts";
import { landingTree } from "../../pages/landing/tree.ts";
import { START_EXAMPLES } from "../../pages/playground/examples.ts";
import { playgroundTree } from "../../pages/playground/tree.ts";
import type { PresetCatalog } from "./presets.ts";
import { figureMarkdown, treeMarkdown } from "./treeMarkdown.ts";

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

export const AGENT_CALLOUT =
  "> For agents: every page is Markdown at its URL + `.md` (or send `Accept: text/markdown`). Index: /llms.txt · everything in one file: /llms-full.txt · cold-start skill: /skill.md";

// ----------------------------------------------------------------------------
// Page bodies (no H1 and no frontmatter: markdown.ts adds both)
// ----------------------------------------------------------------------------

const chapterList = (origin: string): string =>
  LEARN_CHAPTER_SLUGS.map((slug, index) => {
    const chapter = findChapter(slug);
    const detail = chapter === undefined ? "" : `: ${chapter.subtitle} (about ${chapter.estimatedMinutes} min)`;
    return `${index + 1}. [${chapterTitle(slug)}](${origin}/learn/${slug}.md)${detail}`;
  }).join("\n");

/** A site link in a mirror: its `.md` twin (fragment kept); in-page anchors point into the same mirror. */
const linkFor = (origin: string, page: string) => (href: string): string =>
  href.startsWith("#") ? markdownUrlFor(origin, `${page}${href}`) : href.startsWith("/") ? markdownUrlFor(origin, href) : href;

/** The home page's own words (its tree, src/pages/landing/tree.ts): its H1 as `title`, the rest as `body`. */
export const homePage = (origin: string): { readonly title: string; readonly body: string } => {
  // The tree the Worker serves (server/seo.ts); its figures become their words (treeMarkdown).
  const { title, body } = treeMarkdown(landingTree({ target: "client" }), { link: linkFor(origin, "/") });
  if (title === null) throw new Error("[markdown] the home page's tree has no h1");
  return { title, body };
};

export const homeMarkdown = (origin: string): string => homePage(origin).body;

/** /learn's lead (src/pages/learn/copy.ts) and its chapters, each linked to its Markdown mirror. */
export const learnIndexMarkdown = (origin: string): string =>
  [LEARN_INDEX_COPY.lead, "", `## ${LEARN_INDEX_COPY.caption}`, "", chapterList(origin)].join("\n");

export const chapterMarkdown = (origin: string, slug: string): string => {
  const chapter = findChapter(slug);
  const position = LEARN_CHAPTER_SLUGS.indexOf(slug as (typeof LEARN_CHAPTER_SLUGS)[number]);
  const previous = position > 0 ? LEARN_CHAPTER_SLUGS[position - 1] : undefined;
  const next = position >= 0 && position < LEARN_CHAPTER_SLUGS.length - 1 ? LEARN_CHAPTER_SLUGS[position + 1] : undefined;
  const pager = [
    ...(previous === undefined ? [] : [`- Previous: [${chapterTitle(previous)}](${origin}/learn/${previous}.md)`]),
    ...(next === undefined ? [] : [`- Next: [${chapterTitle(next)}](${origin}/learn/${next}.md)`]),
    `- All chapters: ${origin}/learn.md`,
  ].join("\n");
  if (chapter === undefined) {
    return [`Chapter ${position + 1} of ${LEARN_CHAPTER_SLUGS.length}. The interactive version lives at ${origin}/learn/${slug}.`, "", pager].join("\n");
  }
  const tla = chapter.starterSpec.lines.map((line) => line.tla).join("\n");
  const fixed = chapter.fixedSpec.lines.map((line) => line.tla).join("\n");
  const english = chapter.starterSpec.lines.filter((line) => line.en.trim() !== "").map((line) => `| ${line.line} | \`${cell(line.tla.trim() || " ")}\` | ${cell(line.en)} |`);
  return [
    `*Chapter ${chapter.index} of ${LEARN_CHAPTER_SLUGS.length} · about ${chapter.estimatedMinutes} min · ${chapter.subtitle}*`,
    "",
    chapter.directAnswerLead,
    "",
    ...(chapter.conceptsIntroduced.length === 0 ? [] : [`Concepts: ${chapter.conceptsIntroduced.join(", ")}.`, ""]),
    ...(chapter.prerequisites.length === 0 ? [] : [`Before this: ${chapter.prerequisites.map((prerequisite) => `[${chapterTitle(prerequisite)}](${origin}/learn/${prerequisite}.md)`).join(", ")}.`, ""]),
    ...chapter.narrativeSections.flatMap((part) => [
      `## ${part.heading}`,
      "",
      ...part.paragraphs.flatMap((paragraph) => [paragraph, ""]),
      ...(part.callout === undefined ? [] : [`> **${part.callout.kind}:** ${part.callout.text}`, ""]),
    ]),
    "## Predict",
    "",
    chapter.prediction.prompt,
    "",
    ...chapter.prediction.options.map((option) => `- ${option.label}${option.correct ? " (correct)" : ""}: ${option.explanation}`),
    "",
    `## The spec: ${chapter.starterSpec.title}`,
    "",
    chapter.starterSpec.summary,
    "",
    fence(tla, "tla"),
    "",
    fence(chapter.starterSpec.cfg, "text"),
    "",
    ...(english.length === 0 ? [] : ["### Line by line in plain English", "", "| Line | TLA+ | Plain English |", "|---:|---|---|", ...english, ""]),
    "## Your challenge",
    "",
    chapter.challenge.goal,
    "",
    `Hint: ${chapter.challenge.hint}`,
    "",
    `### The fix: ${chapter.fixedSpec.title}`,
    "",
    fence(fixed, "tla"),
    "",
    "## Run it locally",
    "",
    fence(chapter.cliBridgeCommand, "sh"),
    "",
    ...(chapter.relatedPresetIds.length === 0
      ? []
      : ["## Try next in the playground", "", ...chapter.relatedPresetIds.map((id) => `- ${origin}/playground?preset=${encodeURIComponent(id)}`), ""]),
    pager,
  ].join("\n");
};

/** /docs as its page shows it (src/pages/docs/tree.ts): the lead and the catalog table, links to the mirrors. */
export const docsIndexPage = (origin: string): { readonly title: string; readonly body: string } => {
  const { title, body } = treeMarkdown(docsIndexTree(), { link: linkFor(origin, "/docs") });
  if (title === null) throw new Error("[markdown] the docs index tree has no h1");
  return { title, body };
};

export const docsIndexMarkdown = (origin: string): string => docsIndexPage(origin).body;

/**
 * The Markdown mirror URL for a site-relative link (`/docs`, `/playground?preset=x`,
 * `/learn/01-states#toy`), keeping the fragment; links without a mirror stay as they are.
 */
export const markdownUrlFor = (origin: string, path: string): string => {
  const hashAt = path.indexOf("#");
  const fragment = hashAt === -1 ? "" : path.slice(hashAt);
  const beforeHash = hashAt === -1 ? path : path.slice(0, hashAt);
  const queryAt = beforeHash.indexOf("?");
  const pathname = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);
  const search = queryAt === -1 ? "" : beforeHash.slice(queryAt);
  const mirror = markdownPathFor(parseSitePath(pathname, search));
  return mirror === null ? `${origin}${path}` : `${origin}${mirror}${fragment}`;
};

/**
 * A doc as its page reads (title and direct answer, then every section with its figure blocks in
 * place); a figure is its label, title, caption and step sentences, from the figures manifest.
 */
export const docMarkdown = (origin: string, doc: DocArticle): string => {
  const body = articleBodyMarkdown(doc, (figure) => figureMarkdown(figure.figure, null).replace(/^\*\*([^*]+)\*\* /, "$1 "));
  const related = (doc.relatedPaths ?? []).filter((path) => path.startsWith("/") && !path.startsWith("//"));
  return [
    `**${doc.directAnswer}**`,
    "",
    body.trimEnd(),
    ...(related.length === 0 ? [] : ["", "## Related", "", ...related.map((path) => `- ${markdownUrlFor(origin, path)}`)]),
  ].join("\n");
};

/** The playground as its page opens (the first Start here example and its files), then every example it can open. */
export const playgroundMarkdown = (origin: string, catalog: PresetCatalog): string =>
  [
    treeMarkdown(playgroundTree(START_EXAMPLES[0] ?? (() => { throw new Error("[markdown] the playground has no Start here example"); })()), { link: linkFor(origin, "/playground") }).body,
    "",
    "## Start here",
    "",
    ...START_EXAMPLES.map((example) => `- [${cell(example.title)}](${origin}/playground?preset=${example.id}): ${example.description}`),
    "",
    `## All ${catalog.presets.length} examples`,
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
