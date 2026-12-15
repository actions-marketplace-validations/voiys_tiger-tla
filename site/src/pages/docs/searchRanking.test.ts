/**
 * The ⌘K ranking over the real index (the site's pages, every doc, the eight chapters, the 54
 * examples): a table of queries and what must come first, or in the first three.
 */
import { describe, expect, test } from "bun:test";

import { DOCS_CATALOG } from "../../content/docs/index.ts";
import { LEARN_CHAPTERS } from "../learn/chapters/index.ts";
import { buildDocItems, buildLearnItems, buildPageItems, buildPresetItems, parsePresetModule, searchItems, withinOneEdit, type SearchItem } from "./searchIndex.ts";

const PRESETS_FILE: string = new URL("../../../public/presets.js", import.meta.url).href;
const items = async (): Promise<ReadonlyArray<SearchItem>> => [
  ...buildPageItems(),
  ...buildDocItems(DOCS_CATALOG),
  ...buildLearnItems(LEARN_CHAPTERS),
  ...buildPresetItems(parsePresetModule(await import(PRESETS_FILE))),
];

/** query, what must rank first (or be in the first three: `top3`). */
const TABLE: ReadonlyArray<{ readonly query: string; readonly first?: string; readonly top3?: string }> = [
  // The site's pages, by their own names.
  { query: "playground", first: "page:playground" },
  { query: "downloads", first: "page:downloads" },
  { query: "learn", first: "page:learn" },
  { query: "docs", first: "page:docs" },
  // A rule that must always hold is chapter 3, by name; a one-edit typo finds it too.
  { query: "invariant", top3: "learn:03-invariants" },
  { query: "invarant", top3: "learn:03-invariants" },
  { query: "deadlock", first: "learn:05-deadlock" },
  { query: "deadlok", first: "learn:05-deadlock" },
  { query: "liveness", first: "learn:06-liveness" },
  // A heading outranks text: the CLI reference has an "Exit codes" section.
  { query: "exit codes", first: "doc:reference/cli" },
  { query: "lease", first: "preset:lease-lock" },
  { query: "light switch", first: "preset:light-switch" },
];

describe("⌘K ranking", () => {
  for (const row of TABLE) {
    test(`"${row.query}" puts ${row.first ?? row.top3} ${row.first !== undefined ? "first" : "in the first three"}`, async () => {
      const keys = searchItems(await items(), row.query, "all").map((hit) => hit.item.key);
      if (row.first !== undefined) expect(keys[0]).toBe(row.first);
      if (row.top3 !== undefined) expect(keys.slice(0, 3)).toContain(row.top3);
    });
  }

  test("a title or heading match outranks a match in the text alone", async () => {
    const hits = searchItems(await items(), "exit codes", "all");
    const cli = hits.find((hit) => hit.item.key === "doc:reference/cli");
    const textOnly = hits.filter((hit) => !hit.item.fields.title.includes("exit") && !hit.item.fields.headings.includes("exit codes"));
    expect(cli).toBeDefined();
    for (const hit of textOnly) expect(hit.score).toBeLessThan(cli?.score ?? 0);
  });

  test("one edit: an insertion, a deletion, a substitution or a swap, never two", () => {
    expect(withinOneEdit("invariant", "invarant")).toBe(true);
    expect(withinOneEdit("invariant", "invariiant")).toBe(true);
    expect(withinOneEdit("invariant", "invarisnt")).toBe(true);
    expect(withinOneEdit("invariant", "inavriant")).toBe(true);
    expect(withinOneEdit("invariant", "invrant")).toBe(false);
    expect(withinOneEdit("deadlock", "dedlok")).toBe(false);
  });

  test("short words do not match by typo, and nothing still finds nothing", async () => {
    const all = await items();
    expect(searchItems(all, "lease", "all").map((hit) => hit.item.key)).not.toContain("preset:leader-election");
    expect(searchItems(all, "zzzzqx", "all")).toHaveLength(0);
  });
});
