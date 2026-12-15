import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";

import { forgetPresetCatalog, parsePresetCatalog } from "../content/agent/presets.ts";
import { DOCS_CATALOG } from "../content/docs/index.ts";
import { LEARN_CHAPTER_SLUGS } from "../contracts.ts";
import { plainText } from "../markdown/plainText.ts";
import { DOCS_COPY } from "../pages/docs/copy.ts";
import { DOWNLOADS } from "../pages/downloads/copy.ts";
import { LEARN_META_DESCRIPTION } from "../pages/learn/head.ts";
import { PLAYGROUND_SUMMARY, SHARE_SUMMARY } from "../pages/playground/copy.ts";
import { START_EXAMPLES } from "../pages/playground/examples.ts";
import type { EdgeContext, ShareRecord, WorkerEnv } from "../contracts.ts";

// og.ts statically imports the workerd build (Satori + resvg wasm), which cannot initialise under bun;
// the card builders are plain functions, so stub it.
mock.module("@cf-wasm/og/workerd", () => ({ ImageResponse: { async: async (_element: unknown, options?: { readonly headers?: HeadersInit }) => new Response(null, options?.headers === undefined ? {} : { headers: options.headers }) } }));
const og = () => import("./og.ts");

const SLUGS = [
  "home",
  "learn",
  "docs",
  "playground",
  "downloads",
  ...LEARN_CHAPTER_SLUGS.map((slug) => `learn-${slug}`),
  ...DOCS_CATALOG.map((doc) => `docs-${doc.quadrant}-${doc.slug}`),
];

interface TextLeaf {
  readonly text: string;
  readonly unbreakable: boolean;
}

/** Every text leaf of a Satori element tree in document order; `unbreakable` when its box is `whiteSpace: nowrap`. */
const leavesOf = (node: unknown, nowrap = false): ReadonlyArray<TextLeaf> => {
  if (typeof node === "string") return [{ text: node, unbreakable: nowrap }];
  if (Array.isArray(node)) return node.flatMap((child) => leavesOf(child, nowrap));
  if (typeof node !== "object" || node === null) return [];
  const props: unknown = Reflect.get(node, "props");
  if (typeof props !== "object" || props === null) return [];
  const style: unknown = Reflect.get(props, "style");
  const own = typeof style === "object" && style !== null && Reflect.get(style, "whiteSpace") === "nowrap";
  return leavesOf(Reflect.get(props, "children"), own);
};

describe("OG card text", () => {
  test("a page card's sentence is the page's written description, whole", async () => {
    const { pageCardFor } = await og();
    const subtitle = (slug: string): string => pageCardFor(slug)?.card.subtitle ?? "";
    expect(subtitle("learn")).toBe(LEARN_META_DESCRIPTION);
    expect(subtitle("docs")).toBe(DOCS_COPY.index.lead);
    expect(subtitle("downloads")).toBe(DOWNLOADS.metaDescription);
    for (const doc of DOCS_CATALOG) expect(subtitle(`docs-${doc.quadrant}-${doc.slug}`)).toBe(plainText(doc.description));
  });

  test("no card's title, subtitle or label ends in an ellipsis, and the whole description is drawn", async () => {
    const { buildOgElement, pageCardFor } = await og();
    for (const slug of SLUGS) {
      const page = pageCardFor(slug);
      if (page === null) throw new Error(`expected a ${slug} card`);
      const { codePreviewLines: _code, ...withoutCode } = page.card;
      const texts = leavesOf(buildOgElement(withoutCode)).map((leaf) => leaf.text);
      for (const text of [page.card.eyebrow, page.card.title, page.card.subtitle, ...texts]) {
        expect({ slug, text, ellipsis: /(…|\.\.\.)$/.test(text) }).toEqual({ slug, text, ellipsis: false });
      }
      // The sentence is on the card word for word, in order.
      expect({ slug, drawsSubtitle: texts.join(" ").includes(page.card.subtitle) }).toEqual({ slug, drawsSubtitle: true });
    }
  });

  test("a flag is one unbreakable box, so no line of a card starts or ends inside one", async () => {
    const { buildOgElement, isFlagToken, pageCardFor } = await og();
    let flags = 0;
    for (const slug of SLUGS) {
      const page = pageCardFor(slug);
      if (page === null) throw new Error(`expected a ${slug} card`);
      const { codePreviewLines: _code, ...withoutCode } = page.card;
      for (const leaf of leavesOf(buildOgElement(withoutCode))) {
        const words = leaf.text.split(" ");
        if (leaf.unbreakable) {
          // A box Satori cannot break holds one word.
          expect({ slug, text: leaf.text, oneWord: words.length === 1 }).toEqual({ slug, text: leaf.text, oneWord: true });
        } else {
          // Text Satori wraps itself holds no flag, which it would break after the dashes.
          expect({ slug, text: leaf.text, flags: words.filter(isFlagToken) }).toEqual({ slug, text: leaf.text, flags: [] });
        }
        flags += words.filter(isFlagToken).length;
      }
    }
    // The catalog does carry flags on cards (`-store`, `--trace`): the check above looked at some.
    expect(flags).toBeGreaterThan(0);
  });

  test("isFlagToken: a word that starts with a dash or holds `--`", async () => {
    const { isFlagToken } = await og();
    for (const flag of ["-store", "-json,", "--trace", "--auto-symmetry", "(--por)", "a--b", '"-fpmem']) expect({ flag, is: isFlagToken(flag) }).toEqual({ flag, is: true });
    for (const word of ["state-storage", "opt-in", "TLA+", "ttla", "one-line", "and"]) expect({ word, is: isFlagToken(word) }).toEqual({ word, is: false });
  });
});

// ----------------------------------------------------------------------------
// The playground's cards
// ----------------------------------------------------------------------------

const JAPANESE = "仕様の確認";
const SPEC_WITH_MODULE = "---- MODULE Ledger ----\nVARIABLE balance\nInit == balance = 0\n====\n";
const SPEC_WITHOUT_MODULE = "VARIABLE balance\nInit == balance = 0\n";

const record = (title: string, spec: string): ShareRecord => ({ id: "abcdefgh12", title, spec, cfg: "", flags: { deadlock: false, symbolic: false, symmetry: false }, createdAt: "2026-01-01T00:00:00Z" });

const SITE_DIR = new URL("../../", import.meta.url).pathname;
const PRESETS_JS = readFileSync(`${SITE_DIR}public/presets.js`, "utf8");

const edgeFor = (path: string): EdgeContext => {
  const env = { ASSETS: { fetch: async () => new Response(PRESETS_JS) } } as unknown as WorkerEnv;
  return { request: new Request(`https://tiger-tla.test${path}`), url: new URL(`https://tiger-tla.test${path}`), env, ctx: {} as unknown as EdgeContext["ctx"], origin: "https://tiger-tla.test" };
};

describe("OG card per playground example", () => {
  test("a Start here id gets its title and the first lines of its buggy spec, in the share card's frame", async () => {
    const { presetCardFor, shareCardFor, snippetLines } = await og();
    const example = START_EXAMPLES[1];
    if (example === undefined) throw new Error("expected a second Start here example");
    const preset = presetCardFor(example.id, []);
    if (preset === null) throw new Error(`expected a card for ${example.id}`);
    expect(preset.card.title).toBe(example.title);
    expect(preset.card.codePreviewLines).toEqual(snippetLines(example.buggy.tla));
    expect(preset.card.eyebrow).toContain("Example");
    expect(preset.card.eyebrow).toContain(shareCardFor(record("x", SPEC_WITH_MODULE)).card.eyebrow);
    expect(preset.path).toBe(`/playground?preset=${example.id}`);
  });

  test("a synced preset id gets its name and the first lines of its spec; any other id has no card", async () => {
    const { presetCardFor, snippetLines } = await og();
    const synced = parsePresetCatalog(PRESETS_JS).presets[0];
    if (synced === undefined) throw new Error("expected a synced preset");
    const preset = presetCardFor(synced.id, [synced]);
    if (preset === null) throw new Error(`expected a card for ${synced.id}`);
    expect({ title: preset.card.title, code: preset.card.codePreviewLines }).toEqual({ title: synced.name, code: snippetLines(synced.tla) });
    expect(presetCardFor("no-such-preset", [synced])).toBeNull();
    expect(presetCardFor(synced.id, [])).toBeNull();
  });

  test("/og/preset/<id>.png: a Start here id and a synced id are 200, cached as a page card (a preset changes with a deploy); an unknown id is the plain-text 404", async () => {
    const { handleOgRequest } = await og();
    forgetPresetCatalog();
    const synced = parsePresetCatalog(PRESETS_JS).presets[0];
    if (synced === undefined) throw new Error("expected a synced preset");
    const startId = START_EXAMPLES[0]?.id ?? "";
    const pageCache = (await handleOgRequest(edgeFor("/og/page/playground.png"))).headers.get("cache-control");
    expect(pageCache).not.toContain("immutable");
    for (const id of [startId, synced.id]) {
      const res = await handleOgRequest(edgeFor(`/og/preset/${id}.png`));
      expect({ id, status: res.status, cache: res.headers.get("cache-control") }).toEqual({ id, status: 200, cache: pageCache });
    }
    for (const path of ["/og/preset/no-such-preset.png", "/og/preset/.png", "/og/preset/a/b.png"]) {
      const res = await handleOgRequest(edgeFor(path));
      expect({ path, status: res.status, type: res.headers.get("content-type") }).toEqual({ path, status: 404, type: "text/plain; charset=utf-8" });
    }
    forgetPresetCatalog();
  });

  test("/og/page/playground.png is the playground's own card, not the default example's", async () => {
    const { pageCardFor } = await og();
    const page = pageCardFor("playground");
    expect({ title: page?.card.title, subtitle: page?.card.subtitle }).toEqual({ title: "Playground", subtitle: PLAYGROUND_SUMMARY });
    expect(page?.card.codePreviewLines?.length).toBeGreaterThan(0);
  });
});

/** A share request that finds its record: the handler reads SHARES_KV. */
const edgeForShare = (): EdgeContext => {
  const base = edgeFor("/og/p/abcdefgh12.png");
  const kv = { get: async () => record("Ledger", SPEC_WITH_MODULE) };
  return { ...base, env: { ...base.env, SHARES_KV: kv } as unknown as WorkerEnv };
};

describe("OG share and preset titles", () => {
  test("a title the card's font cannot draw falls back to the spec's MODULE name, then to Untitled", async () => {
    const { buildOgElement, presetCardFor, shareCardFor } = await og();
    expect(shareCardFor(record(JAPANESE, SPEC_WITH_MODULE)).card.title).toBe("Ledger");
    expect(shareCardFor(record("Ledger check", SPEC_WITH_MODULE)).card.title).toBe("Ledger check");
    const bare = shareCardFor(record(JAPANESE, SPEC_WITHOUT_MODULE)).card;
    expect(leavesOf(buildOgElement(bare)).map((leaf) => leaf.text)).toContain("Untitled");
    const preset = presetCardFor("jp", [{ id: "jp", name: JAPANESE, note: "", tla: SPEC_WITH_MODULE }]);
    expect(preset?.card.title).toBe("Ledger");
  });

  test("a share's sentence is the share page's SHARE_SUMMARY, imported, not a second copy of it", async () => {
    const { shareCardFor } = await og();
    expect(shareCardFor(record("Ledger", SPEC_WITH_MODULE)).card.subtitle).toBe(SHARE_SUMMARY);
    const source = readFileSync(new URL("./og.ts", import.meta.url), "utf8");
    expect(source).not.toContain(SHARE_SUMMARY);
  });
});
