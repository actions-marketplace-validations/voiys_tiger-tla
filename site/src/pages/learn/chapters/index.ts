/**
 * DOM-free curriculum catalog consumed by both the Cloudflare Worker (seo.ts,
 * markdown.ts, og.ts, agent/index.ts) and the client Learn page.
 *
 * IMPORTANT: Never import UI components, DOM APIs, or CSS here, nor in part1.ts or
 * part2.ts — Cloudflare workerd evaluates this module directly at the edge.
 */
import type { LearnChapterDef } from "../../../contracts.ts";
import { CHAPTERS_PART1 } from "./part1.ts";
import { CHAPTERS_PART2 } from "./part2.ts";

export const LEARN_CHAPTERS: ReadonlyArray<LearnChapterDef> = [...CHAPTERS_PART1, ...CHAPTERS_PART2];

export const chapterOf = (slug: string): LearnChapterDef => {
  const chapter = LEARN_CHAPTERS.find((entry) => entry.slug === slug);
  if (chapter === undefined) throw new Error(`[learn] no chapter "${slug}"`);
  return chapter;
};
