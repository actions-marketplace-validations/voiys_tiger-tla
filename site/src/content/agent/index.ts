/**
 * Agent-facing text: /skill.md, /llms.txt, /llms-full.txt. Owned by P-06.
 * Exports (contracts.ts §10): SKILL_MD, buildLlmsTxt(origin), buildLlmsFullTxt(origin, presets).
 *
 * Both indexes are composed per request from SKILL_MD, LEARN_CHAPTERS and
 * DOCS_CATALOG (via ./pages.ts), so they can never drift from the site.
 */
import { LEARN_CHAPTER_SLUGS, type BuildAgentText } from "../../contracts.ts";
import { LEARN_INDEX_COPY } from "../../pages/learn/copy.ts";
import { CLAIMS, FACTS } from "../../facts.ts";
import { BENCHMARK_POINTER, BENCHMARKS_PATH } from "./facts.ts";
import {
  QUADRANT_TITLES,
  chapterMarkdown,
  chapterTitle,
  docMarkdown,
  docsInOrder,
  downloadsMarkdown,
  downloadsSummary,
  docsIndexPage,
  findChapter,
  homePage,
  learnIndexMarkdown,
  playgroundMarkdown,
} from "./pages.ts";
import type { PresetCatalog } from "./presets.ts";
import { DOWNLOADS } from "../../pages/downloads/copy.ts";
import { SKILL_DESCRIPTION, SKILL_MD, SKILL_NAME } from "./skill.ts";

export { SKILL_MD } from "./skill.ts";

export const AGENT_SKILLS_SCHEMA = "https://schemas.agentskills.io/discovery/0.2.0/schema.json";

let skillDigestPromise: Promise<string> | undefined;

const computeSkillDigest = (): Promise<string> => {
  if (skillDigestPromise === undefined) {
    const bytes = new TextEncoder().encode(SKILL_MD);
    skillDigestPromise = crypto.subtle.digest("SHA-256", bytes).then((buf) => {
      const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
      return `sha256:${hex}`;
    });
  }
  return skillDigestPromise;
};

/** RFC 8615 Agent Skills Discovery catalog (/.well-known/agent-skills/index.json); name and description are the skill's own front matter. */
export const buildAgentSkillsIndex = async (origin: string): Promise<string> => {
  const digest = await computeSkillDigest();
  return `${JSON.stringify(
    {
      $schema: AGENT_SKILLS_SCHEMA,
      skills: [
        {
          name: SKILL_NAME,
          type: "skill-md",
          description: SKILL_DESCRIPTION,
          url: `${origin}/skill.md`,
          digest,
        },
      ],
    },
    null,
    2,
  )}\n`;
};

const DOC_ORDER = ["tutorials", "guides", "reference", "explanation"] as const;

/** Svelte-style curated index: one line per page, Markdown links only. */
export const buildLlmsTxt: BuildAgentText = (origin) =>
  [
    "# tiger-tla",
    "",
    `> ${CLAIMS.headline} ${CLAIMS.subhead} ${CLAIMS.lead} Version ${FACTS.version}, ${FACTS.license} licensed. Every page below is Markdown; every HTML page also answers \`Accept: text/markdown\`.`,
    "",
    `${BENCHMARK_POINTER.before} [${BENCHMARK_POINTER.linkText}](${origin}${BENCHMARKS_PATH}.md). Results on the [TLA+ Arena](${FACTS.arena.url}).`,
    "",
    "## Start here",
    "",
    `- [skill.md](${origin}/skill.md): cold-start skill for coding agents (install, commands, flags, -json contract, exit codes, check loop, pitfalls)`,
    `- [Agent Skills index](${origin}/.well-known/agent-skills/index.json): RFC 8615 discovery catalog with SHA-256 digest`,
    `- [llms-full.txt](${origin}/llms-full.txt): this whole site in one file`,
    `- [Home](${origin}/index.md): what ttla is, bugs it finds, benchmark pointer, other commands, coming from TLC, install`,
    `- [Downloads](${origin}/downloads.md): ${downloadsSummary()}`,
    "",
    "## Learn TLA+ (interactive course)",
    "",
    `- [Course overview](${origin}/learn.md)`,
    ...LEARN_CHAPTER_SLUGS.map((slug) => {
      const chapter = findChapter(slug);
      return `- [${chapterTitle(slug)}](${origin}/learn/${slug}.md)${chapter === undefined ? "" : `: ${chapter.subtitle}`}`;
    }),
    "",
    "## Docs",
    "",
    `- [Docs overview](${origin}/docs.md)`,
    ...DOC_ORDER.flatMap((quadrant) =>
      docsInOrder(quadrant).map((doc) => `- [${doc.title}](${origin}${doc.path}.md) (${QUADRANT_TITLES[quadrant]}): ${doc.description}`),
    ),
    "",
    "## Optional",
    "",
    `- [Playground guide and all examples](${origin}/playground.md)`,
    `- [Source code](${FACTS.repo.url})`,
    `- [Sitemap](${origin}/sitemap.xml)`,
    "",
  ].join("\n");

const part = (origin: string, path: string, title: string, body: string): string =>
  [`<!-- source: ${origin}${path} -->`, "", `# ${title}`, "", body.trim(), ""].join("\n");

/**
 * The whole corpus for single-fetch RAG: skill, home, downloads, the learn index and chapters, the docs
 * index and articles, the playground and its examples (each part the same body its `.md` mirror serves).
 */
export const buildLlmsFullTxt = (origin: string, presets: PresetCatalog): string => {
  const docs = DOC_ORDER.flatMap((quadrant) => docsInOrder(quadrant));
  return [
    `# tiger-tla: complete documentation (v${FACTS.version})`,
    "",
    `> ${CLAIMS.headline} ${CLAIMS.subhead} Generated from the live site at ${origin}. Sections are separated by \`<!-- source: URL -->\` comments. Index: ${origin}/llms.txt. Every benchmark number, with its date, version and conditions: ${origin}${BENCHMARKS_PATH}.md`,
    "",
    // Drop the skill's frontmatter and its own `# tiger-tla` H1: part() supplies the heading.
    part(origin, "/skill.md", "Agent skill (skill.md)", SKILL_MD.replace(/^---\n[\s\S]*?\n---\n+/, "").replace(/^# tiger-tla\n+/, "")),
    ((home) => part(origin, "/", home.title, home.body))(homePage(origin)),
    part(origin, "/downloads", DOWNLOADS.h1.replace(/\.$/, ""), downloadsMarkdown(origin)),
    part(origin, "/learn", LEARN_INDEX_COPY.h1, learnIndexMarkdown(origin)),
    ...LEARN_CHAPTER_SLUGS.map((slug) => part(origin, `/learn/${slug}`, `Learn TLA+: ${chapterTitle(slug)}`, chapterMarkdown(origin, slug))),
    ((index) => part(origin, "/docs", index.title, index.body))(docsIndexPage(origin)),
    ...docs.map((doc) => part(origin, doc.path, `${doc.title} (${QUADRANT_TITLES[doc.quadrant]})`, docMarkdown(origin, doc))),
    part(origin, "/playground", "Playground", playgroundMarkdown(origin, presets)),
  ].join("\n");
};
