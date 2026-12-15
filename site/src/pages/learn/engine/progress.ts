/**
 * Chapter progress, persisted in localStorage, in three levels (LEARN.md rule 11):
 * "Not started", "Viewed" (watched a lesson's worked example, or reached its last beat without
 * an edit of their own) and "Solved" (their own edit passed). Chapters still on the old exercise
 * only ever reach Solved (the challenge passed); they have no Viewed.
 *
 * Solved reads and writes the key the site has always used ("tiger-tla-learn-progress"), so
 * nobody loses progress. Read/write only at runtime (never at module scope). Storage failures are
 * logged, not hidden: progress then lasts for this page view only.
 */
import { LEARN_CHAPTER_SLUGS } from "../../../contracts.ts";

/** Solved chapters (the key predates the three levels: it held "passed" chapters). */
export const LEARN_PROGRESS_KEY = "tiger-tla-learn-progress" as const;
export const LEARN_VIEWED_KEY = "tiger-tla-learn-viewed" as const;

export type ChapterProgress = "solved" | "viewed" | "none";

const isSlug = (value: unknown): value is string =>
  typeof value === "string" && (LEARN_CHAPTER_SLUGS as ReadonlyArray<string>).includes(value);

const memory: Record<string, ReadonlyArray<string>> = { [LEARN_PROGRESS_KEY]: [], [LEARN_VIEWED_KEY]: [] };

const readList = (key: string): ReadonlyArray<string> => {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return memory[key] ?? [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      console.warn(`[tiger-tla learn] ignoring malformed ${key} value`, raw);
      return memory[key] ?? [];
    }
    const list = parsed.filter(isSlug);
    memory[key] = list;
    return list;
  } catch (error) {
    console.warn(`[tiger-tla learn] could not read ${key} from localStorage:`, error);
    return memory[key] ?? [];
  }
};

const addTo = (key: string, slug: string): ReadonlyArray<string> => {
  const current = readList(key);
  const next = current.includes(slug) ? current : [...current, slug];
  memory[key] = next;
  try {
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch (error) {
    console.warn(`[tiger-tla learn] ${key} kept for this visit only (localStorage unavailable):`, error);
  }
  return next;
};

export const readSolved = (): ReadonlyArray<string> => readList(LEARN_PROGRESS_KEY);
export const markSolved = (slug: string): ReadonlyArray<string> => addTo(LEARN_PROGRESS_KEY, slug);
export const readViewed = (): ReadonlyArray<string> => readList(LEARN_VIEWED_KEY);
export const markViewed = (slug: string): ReadonlyArray<string> => addTo(LEARN_VIEWED_KEY, slug);

/** The old names (Solved used to be called completed). */
export const readCompleted = readSolved;
export const markCompleted = markSolved;

/** Solved wins over Viewed. */
export const progressOf = (slug: string, solved: ReadonlyArray<string>, viewed: ReadonlyArray<string>): ChapterProgress =>
  solved.includes(slug) ? "solved" : viewed.includes(slug) ? "viewed" : "none";
