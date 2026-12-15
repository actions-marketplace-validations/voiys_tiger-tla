/**
 * Learn chapters 5–8 (owned by P-03b).
 *
 * The Edge Worker reaches this module through LEARN_CHAPTERS (llms.txt,
 * /learn/*.md, sitemap, OG cards), so it is plain data: no toy module is
 * imported (the studio takes toys from toys/registry.ts) and no CSS.
 */
import type { LearnChapterDef } from "../../../contracts.ts";
import { CHAPTER_05 } from "./ch05.ts";
import { CHAPTER_06 } from "./ch06.ts";
import { CHAPTER_07 } from "./ch07.ts";
import { CHAPTER_08 } from "./ch08.ts";

export const CHAPTERS_PART2: ReadonlyArray<LearnChapterDef> = [CHAPTER_05, CHAPTER_06, CHAPTER_07, CHAPTER_08];
