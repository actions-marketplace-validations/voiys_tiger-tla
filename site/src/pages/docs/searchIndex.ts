/**
 * Pure search index + ranking for the global ⌘K palette.
 *
 * Four sources, each one item per entity so the counts are checkable:
 *   pages   = 4 (Learn, Docs, Playground, Downloads: the site's own pages, found by their names)
 *   docs    = DOCS_CATALOG.length
 *   learn   = 8 (LEARN_CHAPTER_SLUGS, enriched from LEARN_CHAPTERS when present)
 *   presets = PRESETS.length from /presets.js (54)
 */
import {
  LEARN_CHAPTER_SLUGS,
  type DocEntry,
  type LearnChapterDef,
  type LearnChapterSlug,
} from "../../contracts.ts";
import { QUADRANT_META } from "./catalog.ts";
import { DOCS_COPY } from "./copy.ts";
import { DOWNLOADS } from "../downloads/copy.ts";
import { inlineRuns, stripFrontmatter } from "../../markdown/plainText.ts";

export type SearchCategory = "pages" | "docs" | "learn" | "presets";

/** The categories a reader filters by (the pills). The site's pages are only in "All". */
export const SEARCH_CATEGORIES: ReadonlyArray<Exclude<SearchCategory, "pages">> = ["docs", "learn", "presets"];

/** What a reader sees for each category (the playground calls its presets "examples" everywhere). */
export const CATEGORY_LABEL: Readonly<Record<SearchCategory, string>> = {
  pages: "Pages",
  docs: "Docs",
  learn: "Learn",
  presets: "Examples",
};

/** A run of a subtitle: plain words, or code drawn in mono. Their texts join to `SearchItem.subtitle`. */
export interface SubtitleRun {
  readonly text: string;
  readonly code: boolean;
}

/** A description's runs of text and code (inline Markdown: code spans only, src/markdown/plainText.ts). */
export const subtitleRuns = (markdown: string): ReadonlyArray<SubtitleRun> => inlineRuns(markdown);

export interface SearchItem {
  readonly key: string;
  readonly category: SearchCategory;
  readonly title: string;
  /** Plain text: what is matched and highlighted. */
  readonly subtitle: string;
  /** The subtitle with its code marked (doc descriptions are inline Markdown); absent when it has none. */
  readonly subtitleRuns?: ReadonlyArray<SubtitleRun>;
  /** Short tag shown on the row (`Reference`, `CH 03`, preset group). */
  readonly tag: string;
  readonly href: string;
  /** Lower-cased text, by how strongly a match in it says "this is the item" (see `searchItems`). */
  readonly fields: {
    readonly title: string;
    /** The item's own name in the URL: the doc's or chapter's slug, the example's id, the page's path. */
    readonly name: string;
    /** Its section headings. */
    readonly headings: string;
    readonly keywords: string;
    readonly subtitle: string;
    readonly body: string;
  };
}

const lower = (text: string): string => text.toLowerCase();

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

/** The site's own pages, so "playground" or "downloads" finds the page first. Subtitles: COPY.md. */
export const buildPageItems = (): ReadonlyArray<SearchItem> =>
  [
    { slug: "learn", title: "Learn TLA+", subtitle: "Eight chapters, each a small system with a bug in it.", keywords: "learn course chapters tutorial" },
    { slug: "docs", title: "Docs", subtitle: DOCS_COPY.index.lead, keywords: "docs documentation reference guides" },
    { slug: "playground", title: "Playground", subtitle: "Edit a TLA+ spec and check it in the browser tab.", keywords: "playground editor try check browser" },
    { slug: "downloads", title: "Downloads", subtitle: DOWNLOADS.metaDescription, keywords: "downloads download install homebrew npm" },
  ].map((page): SearchItem => ({
    key: `page:${page.slug}`,
    category: "pages",
    title: page.title,
    subtitle: page.subtitle,
    tag: "Page",
    href: `/${page.slug}`,
    fields: { title: lower(page.title), name: page.slug, headings: "", keywords: page.keywords, subtitle: lower(page.subtitle), body: "" },
  }));

export const buildDocItems = (catalog: ReadonlyArray<DocEntry>): ReadonlyArray<SearchItem> =>
  catalog.map((doc) => {
    const runs = subtitleRuns(doc.description);
    const subtitle = runs.map((run) => run.text).join("");
    return {
    key: `doc:${doc.quadrant}/${doc.slug}`,
    category: "docs",
    title: doc.title,
    subtitle,
    ...(runs.some((run) => run.code) ? { subtitleRuns: runs } : {}),
    tag: QUADRANT_META[doc.quadrant].short,
    href: doc.path,
    fields: {
      title: lower(doc.title),
      name: lower(doc.slug.replace(/-/g, " ")),
      headings: lower(doc.sections.map((section) => section.heading).join(" · ")),
      keywords: lower([doc.slug, doc.quadrant, QUADRANT_META[doc.quadrant].label, ...doc.keywords].join(" ")),
      subtitle: lower(subtitle),
      body: lower(
        [
          doc.directAnswer,
          ...doc.sections.map((section) => `${section.heading} ${section.bodyMarkdown}`),
          doc.sections.length === 0 ? stripFrontmatter(doc.markdown) : "",
        ].join(" "),
      ),
    },
    };
  });

const humanize = (slug: string): string => {
  const text = slug.replace(/^\d+-/, "").replace(/-/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Always exactly the 8 chapters of the closed slug set; titles come from LEARN_CHAPTERS when it has them. */
export const buildLearnItems = (chapters: ReadonlyArray<LearnChapterDef>): ReadonlyArray<SearchItem> =>
  LEARN_CHAPTER_SLUGS.map((slug: LearnChapterSlug, position) => {
    const chapter = chapters.find((entry) => entry.slug === slug);
    const number = String(chapter?.index ?? position + 1).padStart(2, "0");
    const title = chapter?.title ?? humanize(slug);
    const subtitle = chapter?.subtitle ?? "Interactive chapter";
    return {
      key: `learn:${slug}`,
      category: "learn",
      title,
      subtitle,
      tag: `CH ${number}`,
      href: `/learn/${slug}`,
      fields: {
        title: lower(title),
        name: lower(slug.replace(/^\d+-/, "").replace(/-/g, " ")),
        headings: lower((chapter?.narrativeSections ?? []).map((section) => section.heading).join(" · ")),
        keywords: lower([slug, `chapter ${Number(number)}`, `ch ${number}`, ...(chapter?.conceptsIntroduced ?? [])].join(" ")),
        subtitle: lower(subtitle),
        body: lower(chapter === undefined ? "" : [chapter.directAnswerLead, chapter.toyName].join(" ")),
      },
    };
  });

export interface PresetRecord {
  readonly id: string;
  readonly group: string;
  readonly name: string;
  readonly note: string;
}

export interface PresetGroupRecord {
  readonly id: string;
  readonly label: string;
}

export interface PresetCatalog {
  readonly presets: ReadonlyArray<PresetRecord>;
  readonly groups: ReadonlyArray<PresetGroupRecord>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const readString = (record: Record<string, unknown>, key: string, where: string): string => {
  const value = record[key];
  if (typeof value !== "string") throw new Error(`[docs/search] ${where}: "${key}" must be a string`);
  return value;
};

/**
 * Validates the evaluated `/presets.js` ES module (`export const PRESETS`,
 * `export const PRESET_GROUPS`). Throws with a precise message on any shape
 * mismatch instead of silently dropping presets.
 */
export const parsePresetModule = (mod: unknown): PresetCatalog => {
  if (!isRecord(mod)) throw new Error("[docs/search] /presets.js did not evaluate to a module object");
  const rawPresets = mod["PRESETS"];
  if (!Array.isArray(rawPresets)) throw new Error("[docs/search] /presets.js has no PRESETS array export");
  const rawGroups = mod["PRESET_GROUPS"];
  const groups: PresetGroupRecord[] = Array.isArray(rawGroups)
    ? rawGroups.map((group, index) => {
        if (!isRecord(group)) throw new Error(`[docs/search] PRESET_GROUPS[${index}] is not an object`);
        return { id: readString(group, "id", `PRESET_GROUPS[${index}]`), label: readString(group, "label", `PRESET_GROUPS[${index}]`) };
      })
    : [];
  const presets = rawPresets.map((preset, index): PresetRecord => {
    if (!isRecord(preset)) throw new Error(`[docs/search] PRESETS[${index}] is not an object`);
    const where = `PRESETS[${index}]`;
    const note = preset["note"];
    return {
      id: readString(preset, "id", where),
      group: readString(preset, "group", where),
      name: readString(preset, "name", where),
      note: typeof note === "string" ? note : "",
    };
  });
  return { presets, groups };
};

export const buildPresetItems = (catalog: PresetCatalog): ReadonlyArray<SearchItem> => {
  const labels = new Map(catalog.groups.map((group) => [group.id, group.label]));
  return catalog.presets.map((preset) => {
    const groupLabel = labels.get(preset.group) ?? preset.group;
    return {
      key: `preset:${preset.id}`,
      category: "presets",
      title: preset.name,
      subtitle: preset.note,
      tag: groupLabel,
      href: `/playground?preset=${encodeURIComponent(preset.id)}`,
      fields: {
        title: lower(preset.name),
        name: lower(preset.id.replace(/-/g, " ")),
        headings: "",
        keywords: lower(`${preset.id} ${preset.id.replace(/-/g, " ")} ${groupLabel} example preset playground`),
        subtitle: lower(preset.note),
        body: "",
      },
    };
  });
};

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------

export const tokenize = (query: string): ReadonlyArray<string> =>
  query
    .toLowerCase()
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token !== "");

const isWordStart = (haystack: string, at: number): boolean => at === 0 || /[^\p{L}\p{N}]/u.test(haystack[at - 1] ?? " ");

const wordStartIndex = (haystack: string, needle: string): number => {
  let from = haystack.indexOf(needle);
  while (from !== -1) {
    if (isWordStart(haystack, from)) return from;
    from = haystack.indexOf(needle, from + 1);
  }
  return -1;
};

/** Ordered-subsequence match (`dlk` ~ `deadlock`), with a compactness bonus. */
export const fuzzyScore = (haystack: string, needle: string): number => {
  if (needle.length < 2) return 0;
  let position = -1;
  let first = -1;
  for (const ch of needle) {
    position = haystack.indexOf(ch, position + 1);
    if (position === -1) return 0;
    if (first === -1) first = position;
  }
  const span = position - first + 1;
  return Math.max(1, 12 - Math.floor((span - needle.length) / 2));
};

/**
 * One edit apart (an insertion, a deletion, a substitution or two neighbors swapped), for typos:
 * "invarant" is "invariant".
 */
export const withinOneEdit = (a: string, b: string): boolean => {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
};

/**
 * A typed word that is a word of the field, or the start of one, give or take one edit ("invarant" ~
 * "invariants"). Six letters at least: one edit away from a shorter word is too many other words
 * ("lease" would find "leader").
 */
const nearWord = (words: ReadonlyArray<string>, token: string): boolean =>
  token.length >= 6 &&
  words.some((word) => {
    if (word.length + 1 < token.length) return false;
    for (let length = token.length - 1; length <= token.length + 1; length += 1) {
      if (length <= word.length && withinOneEdit(word.slice(0, length), token)) return true;
    }
    return false;
  });

const WORDS = new WeakMap<SearchItem, Readonly<Record<"title" | "name" | "headings" | "keywords" | "subtitle", ReadonlyArray<string>>>>();
const wordsOf = (item: SearchItem) => {
  let words = WORDS.get(item);
  if (words === undefined) {
    const split = (text: string): ReadonlyArray<string> => text.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== "");
    const f = item.fields;
    words = { title: split(f.title), name: split(f.name), headings: split(f.headings), keywords: split(f.keywords), subtitle: split(f.subtitle) };
    WORDS.set(item, words);
  }
  return words;
};

/**
 * How well one typed word matches an item: its best field, by how strongly a match there says "this
 * is the item" (title, the item's own name, a section heading, its keywords, its one-line description,
 * its text), plus a little for each other field it is also in. A word that matches nowhere, but is
 * one edit from a word of a field, counts at a lower weight there.
 */
const scoreToken = (item: SearchItem, token: string): number => {
  const { title, name, headings, keywords, subtitle, body } = item.fields;
  const exact: ReadonlyArray<number> = [
    title === token ? 140 : title.startsWith(token) ? 110 : wordStartIndex(title, token) !== -1 ? 85 : title.includes(token) ? 60 : 0,
    name === token ? 90 : wordStartIndex(name, token) !== -1 ? 80 : name.includes(token) ? 50 : 0,
    wordStartIndex(headings, token) !== -1 ? 70 : headings.includes(token) ? 40 : 0,
    wordStartIndex(keywords, token) !== -1 ? 45 : keywords.includes(token) ? 32 : 0,
    wordStartIndex(subtitle, token) !== -1 ? 24 : subtitle.includes(token) ? 16 : 0,
    body.includes(token) ? 8 : 0,
  ];
  const best = Math.max(...exact);
  if (best > 0) return best + 2 * (exact.filter((score) => score > 0).length - 1);
  const words = wordsOf(item);
  const near = [
    nearWord(words.title, token) ? 50 : 0,
    nearWord(words.name, token) ? 45 : 0,
    nearWord(words.headings, token) ? 35 : 0,
    nearWord(words.keywords, token) ? 25 : 0,
    nearWord(words.subtitle, token) ? 12 : 0,
  ];
  const nearBest = Math.max(...near);
  return nearBest > 0 ? nearBest : fuzzyScore(title, token);
};

export interface SearchResult {
  readonly item: SearchItem;
  readonly score: number;
}

/**
 * Every token must match some field (AND). Empty query returns every item in
 * source order. `category === "all"` searches every source.
 */
export const searchItems = (
  items: ReadonlyArray<SearchItem>,
  query: string,
  category: SearchCategory | "all",
): ReadonlyArray<SearchResult> => {
  const pool = category === "all" ? items : items.filter((item) => item.category === category);
  const tokens = tokenize(query);
  if (tokens.length === 0) return pool.map((item) => ({ item, score: 0 }));
  const results: Array<SearchResult & { readonly order: number }> = [];
  pool.forEach((item, order) => {
    let score = 0;
    for (const token of tokens) {
      const tokenScore = scoreToken(item, token);
      if (tokenScore === 0) return;
      score += tokenScore;
    }
    results.push({ item, score, order });
  });
  results.sort((a, b) => b.score - a.score || a.order - b.order);
  return results.map(({ item, score }) => ({ item, score }));
};

/** First case-insensitive occurrence of any token in `text`, for `<mark>` highlighting. */
export const highlightRange = (text: string, query: string): readonly [number, number] | null => {
  const haystack = text.toLowerCase();
  let best: readonly [number, number] | null = null;
  for (const token of tokenize(query)) {
    const at = haystack.indexOf(token);
    if (at !== -1 && (best === null || at < best[0])) best = [at, at + token.length];
  }
  return best;
};

/**
 * Every case-insensitive occurrence of every query token in `text`, merged and in order, for
 * `<mark>` (DESIGN 3a: an ink underline on --panel-2).
 */
export const highlightRanges = (text: string, query: string): ReadonlyArray<readonly [number, number]> => {
  const haystack = text.toLowerCase();
  const found: Array<readonly [number, number]> = [];
  for (const token of tokenize(query)) {
    if (token === "") continue;
    let at = haystack.indexOf(token);
    while (at !== -1) {
      found.push([at, at + token.length]);
      at = haystack.indexOf(token, at + token.length);
    }
  }
  found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: Array<readonly [number, number]> = [];
  for (const range of found) {
    const last = merged[merged.length - 1];
    if (last !== undefined && range[0] <= last[1]) merged[merged.length - 1] = [last[0], Math.max(last[1], range[1])];
    else merged.push(range);
  }
  return merged;
};
