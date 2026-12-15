/**
 * The docs' Markdown on Effect UI: `MarkdownParser` reads the articles, `Markdown.viewBlocks` draws them
 * with view overrides that call the site's kit, so an article looks and reads as it did on the site's
 * own parser (MIGRATION.md section 4; parity: 16 of 16 articles identical token for token).
 *
 *   const doc = parseDoc(section.bodyMarkdown);                  // outline.ts keeps one per article
 *   Markdown.viewBlocks(h, doc, docsViews(h, k, render))       // the kit's markup, in reading order
 *   inlineNodes(k, inlineOf(article.directAnswer))             // one line: a lead, a cell, a TOC entry
 *
 * What Effect UI's grammar does not have, and how it is drawn here:
 * - GFM alerts (`> [!NOTE]`) and bold-lead callouts (`> **Tip:**`): blockquotes after parsing; `parseDoc`
 *   turns them into a `Callout` island, drawn as the kit's callout.
 * - Heading ids: none in the AST; the page assigns them (outline.ts) and hands them over by node.
 * - A table cell's column: the cell view gets no index (Markdown.d.ts `TableCell`), so `Table` draws
 *   its rows itself from the node.
 * - Tight lists: no flag in the AST. Every list on the site is tight, so an item's lone paragraph sits
 *   in the `<li>` (no paragraph margins), as before.
 * - The raised plus: `Text` may return one node only (Markdown.d.ts `Views.Text`), so the block views
 *   draw their inline content themselves (`inlineNodes`).
 *
 * Render state (the heading above a table or code block, the page's unique region names) lives in a
 * `DocRender` made fresh for each view call: views run in reading order, so it is deterministic.
 */
import { Option } from "effect";
import { Markdown } from "effect/ui/html";
import type { Html } from "effect/ui/html";

import type { Child, Node, SiteKit } from "../../components/ui/kit.ts";
import type { Kid } from "../../ui/kit.ts";
import { inlineOf, inlineText, parseStrict } from "../../markdown/plainText.ts";
import { langFromFence, type Lang } from "../../ui/highlight.ts";

export { inlineOf, inlineText };

// ---------------------------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------------------------

export type CalloutKind = "note" | "tip" | "important" | "warning";

const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|PITFALL)\]\s*/i;
const LEAD_WORD = /^(Note|Tip|Pitfall|Warning|Caution|Important|Heads up)[:.]?$/i;

const calloutKindOf = (word: string): CalloutKind => {
  const w = word.toLowerCase();
  if (w === "tip") return "tip";
  if (w === "important") return "important";
  if (w === "warning" || w === "caution" || w === "pitfall") return "warning";
  return "note";
};

/** The word the callout prints: the author's own, in sentence case. */
const calloutLabelOf = (word: string): string => {
  const w = word.toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
};

/** A blockquote that opens with `[!KIND]` or `**Kind:**`, as the callout island; any other block unchanged. */
const asCallout = (block: Markdown.Blockquote): Markdown.Block => {
  const [first, ...rest] = block.blocks;
  if (first === undefined || first._tag !== "Paragraph") return block;
  const [lead, ...after] = first.content;
  let word: string | null = null;
  let content: ReadonlyArray<Markdown.Inline> = first.content;
  if (lead !== undefined && lead._tag === "Text") {
    const alert = ALERT.exec(lead.value);
    if (alert !== null) {
      word = alert[1] ?? "note";
      const remainder = lead.value.slice(alert[0].length);
      content = remainder === "" ? after : [{ _tag: "Text", value: remainder }, ...after];
    }
  } else if (lead !== undefined && lead._tag === "Strong") {
    const label = inlineText(lead.content).trim();
    const match = LEAD_WORD.exec(label);
    const next = after[0];
    if (match !== null) {
      word = match[1] ?? "note";
      const tail = next !== undefined && next._tag === "Text" ? next.value.replace(/^[:.]?\s*/, "") : null;
      content = tail === null ? after : tail === "" ? after.slice(1) : [{ _tag: "Text", value: tail }, ...after.slice(1)];
    }
  }
  if (word === null) return block;
  const blocks: ReadonlyArray<Markdown.Block> = content.length > 0 ? [{ _tag: "Paragraph", content }, ...rest] : rest;
  return { _tag: "Island", name: "Callout", attributes: { kind: calloutKindOf(word), label: calloutLabelOf(word) }, blocks };
};

const withCallouts = (blocks: ReadonlyArray<Markdown.Block>): ReadonlyArray<Markdown.Block> =>
  blocks.map((block): Markdown.Block => {
    switch (block._tag) {
      case "Blockquote":
        return asCallout({ ...block, blocks: withCallouts(block.blocks) });
      case "List":
        return { ...block, items: block.items.map((item) => ({ ...item, blocks: withCallouts(item.blocks) })) as unknown as typeof block.items };
      case "Island":
        return { ...block, blocks: withCallouts(block.blocks) };
      default:
        return block;
    }
  });

/**
 * Markdown the docs write, as a document with its callouts recognised. Not cached here: the outline
 * (outline.ts) parses each article once and keeps it, so its heading nodes are the page's own.
 */
export const parseDoc = (source: string): Markdown.Document => ({ blocks: withCallouts(parseStrict(source).blocks) });

// ---------------------------------------------------------------------------------------------
// Ids, region names, sentences (pure helpers the outline and the views share)
// ---------------------------------------------------------------------------------------------

export const slugify = (text: string): string => {
  const slug = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-");
  return slug === "" ? "section" : slug;
};

/** Hands out unique ids (`x`, `x-1`, `x-2`, ...) across one page, never one the page reserves. */
export class SlugRegistry {
  private readonly seen = new Map<string, number>();

  constructor(reserved: Iterable<string> = []) {
    for (const id of reserved) this.seen.set(id, 0);
  }

  next(text: string): string {
    const base = slugify(text);
    const count = this.seen.get(base);
    if (count === undefined) {
      this.seen.set(base, 0);
      return base;
    }
    let n = count + 1;
    while (this.seen.has(`${base}-${n}`)) n += 1;
    this.seen.set(base, n);
    this.seen.set(`${base}-${n}`, 0);
    return `${base}-${n}`;
  }
}

/**
 * Hands out unique accessible names for the page's scroll regions (code blocks, tables), so two "JSON"
 * blocks are two distinct landmarks: the second becomes "JSON, <its heading>".
 */
export class RegionNames {
  private readonly used = new Set<string>();

  /** `first` when it is free, else `nth(2)`, `nth(3)`, ... */
  claim(first: string, nth: (n: number) => string): string {
    let name = first;
    let n = 2;
    while (this.used.has(name)) {
      name = nth(n);
      n += 1;
    }
    this.used.add(name);
    return name;
  }
}

/** Words whose full stop does not end a sentence. */
const ABBREVIATIONS = new Set(["e.g", "i.e", "etc", "vs", "cf", "fig", "no"]);

/**
 * Inline Markdown cut into its sentences, each as written (code spans and links intact). A sentence ends
 * at ".", "!" or "?" followed by white space, outside code spans and link targets, unless the word before
 * it is an abbreviation ("e.g.").
 */
export const splitSentences = (markdown: string): ReadonlyArray<string> => {
  const text = markdown.trim();
  const out: string[] = [];
  let start = 0;
  let code = false;
  let target = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "`") code = !code;
    if (code) continue;
    if (char === "]" && text[index + 1] === "(") target = true;
    else if (target && char === ")") target = false;
    if (target || (char !== "." && char !== "!" && char !== "?")) continue;
    if (!/\s/.test(text[index + 1] ?? "")) continue;
    const word = /([\p{L}.]+)$/u.exec(text.slice(start, index))?.[1]?.toLowerCase() ?? "";
    if (ABBREVIATIONS.has(word)) continue;
    out.push(text.slice(start, index + 1).trim());
    start = index + 1;
  }
  const last = text.slice(start).trim();
  if (last !== "") out.push(last);
  return out;
};

// ---------------------------------------------------------------------------------------------
// Code blocks
// ---------------------------------------------------------------------------------------------

/** Fence languages the highlighter does not know and that are shown as plain text on purpose. */
const PLAIN_LANGS: ReadonlySet<string> = new Set(["nix", "ini", "diff", "makefile", "dockerfile"]);

/** Shell fences: a single command in one of these becomes a command row. */
const SHELL_LANGS: ReadonlySet<string> = new Set(["sh", "bash", "shell", "zsh", "console"]);

/**
 * A block's language as a word. It names the block's scroll region and copy button ("Copy JSON") when the
 * bar has no title; it is never the bar's title (POLISH D3: a bar says a file name or nothing).
 */
const LANG_TITLE: Readonly<Record<string, string>> = {
  tla: "TLA+",
  tlaplus: "TLA+",
  "tla+": "TLA+",
  pluscal: "PlusCal",
  pcal: "PlusCal",
  cfg: "Model config",
  sh: "Shell",
  bash: "Shell",
  shell: "Shell",
  zsh: "Shell",
  console: "Shell",
  powershell: "PowerShell",
  ps1: "PowerShell",
  json: "JSON",
  jsonc: "JSON",
  ndjson: "NDJSON",
  yaml: "YAML",
  yml: "YAML",
  ts: "TypeScript",
  typescript: "TypeScript",
  tsx: "TypeScript",
  js: "JavaScript",
  javascript: "JavaScript",
  mjs: "JavaScript",
  jsx: "JavaScript",
  c: "C",
  h: "C",
  cpp: "C++",
  "c++": "C++",
  cc: "C++",
  hpp: "C++",
  zig: "Zig",
  lua: "Lua",
  toml: "TOML",
  nix: "Nix",
  ini: "INI",
  diff: "Diff",
  makefile: "Makefile",
  dockerfile: "Dockerfile",
  text: "Text",
  txt: "Text",
  plain: "Text",
  output: "Output",
  "": "Text",
};

/** What the copy button of a block without a file name copies, as the word after "Copy". */
const COPY_WHAT: Readonly<Record<string, string>> = {
  sh: "commands",
  bash: "commands",
  shell: "commands",
  zsh: "commands",
  console: "commands",
  powershell: "commands",
  ps1: "commands",
  cfg: "config",
  ndjson: "log",
  text: "text",
  txt: "text",
  plain: "text",
  "": "text",
  output: "output",
  diff: "diff",
};

export const langOf = (fenceLang: string): Lang => (PLAIN_LANGS.has(fenceLang) ? "text" : langFromFence(fenceLang));

/** A code block's fence language (lower case, "" for none) and its `title="…"`, the only thing after the language. */
export const fenceOf = (block: Markdown.CodeBlock): { readonly lang: string; readonly title: string | null } => {
  const lang = Option.getOrElse(block.language, () => "").toLowerCase();
  const meta = Option.getOrElse(block.meta, () => "").trim();
  if (meta === "") return { lang, title: null };
  const title = /^title=(?:"([^"]*)"|'([^']*)')$/.exec(meta);
  if (title === null) throw new Error(`[docs/markdown] fence "${lang} ${meta}": after the language only title="..." is understood`);
  const value = (title[1] ?? title[2] ?? "").trim();
  if (value === "") throw new Error(`[docs/markdown] fence "${lang} ${meta}" has an empty title`);
  return { lang, title: value };
};

/** `---- MODULE Lease ----` names its file `Lease.tla` (TLA+ requires the file name to match). */
const moduleFileName = (text: string): string | null => {
  const first = text.split("\n").find((line) => line.trim() !== "");
  const match = first === undefined ? null : /^\s*-{4,}\s*MODULE\s+([A-Za-z0-9_]+)\s*-{4,}\s*$/.exec(first);
  return match === null ? null : `${match[1] ?? ""}.tla`;
};

/** What a block's bar says: a file name (the fence's `title="…"`, or a TLA+ module's own file), or null. */
export const codeTitle = (lang: string, title: string | null, text: string): string | null => {
  if (title !== null) return title;
  return langOf(lang) === "tla" ? moduleFileName(text) : null;
};

/** The block's language as a word ("JSON", "Shell"): its region's and copy button's name when the bar has no title. */
export const codeLanguageName = (lang: string): string => {
  const word = LANG_TITLE[lang];
  if (word === undefined) throw new Error(`[docs/markdown] no name for fence language "${lang}"`);
  return word;
};

/** A one-line shell fence (no comment, no continuation) is a command, drawn as a command row. */
export const singleCommand = (lang: string, title: string | null, text: string): string | null => {
  if (title !== null || !SHELL_LANGS.has(lang)) return null;
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  if (lines.length !== 1) return null;
  const only = (lines[0] ?? "").trim();
  if (only.startsWith("#") || only.endsWith("\\") || only.startsWith("$")) return null;
  return only;
};

/** A code block's value as Effect UI keeps it (the closing newline of the fence is not part of it). */
const codeText = (block: Markdown.CodeBlock): string => block.value.replace(/\n$/, "");

// ---------------------------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------------------------

/** Numbers as tables print them: `1,234.5`, `12/12`, `27.0×`, `227.1 MB`, `183 ms*`, `-`. */
const NUMBER_CELL = /^(?:[~≈<>]\s?)?[-+−]?(?:\d[\d,]*(?:\.\d+)?|\.\d+)(?:\s?(?:%|×|x|ms|s|min|h|KiB|MiB|GiB|KB|MB|GB|B|k|M|states))?\*?$|^\d+\/\d+$|^[-–—]$/;

/** 0-based columns whose body cells are all numbers (empty and dash cells allowed), or that the source right-aligns. */
export const numericColumns = (table: Markdown.Table): ReadonlyArray<number> =>
  table.headerRow.cells
    .map((_, col) => col)
    .filter((col) => {
      if (table.alignments[col] === "Right") return true;
      const cells = table.bodyRows.map((row) => row.cells[col]?.content ?? []);
      const values = cells.map((cell) => (cell.every((node) => node._tag === "Text") ? inlineText(cell).trim() : null));
      const filled = values.filter((value) => value !== "" && value !== null && !/^[-–—]$/.test(value));
      return filled.length > 0 && values.every((value) => value !== null && (value === "" || NUMBER_CELL.test(value)));
    });

// ---------------------------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------------------------

/** Inline nodes as the kit draws them: text with the raised plus, code in mono, links as the site's links. */
export const inlineNodes = <M>(k: SiteKit<M>, nodes: ReadonlyArray<Markdown.Inline>): ReadonlyArray<Kid<Child<M>>> =>
  nodes.flatMap((node): ReadonlyArray<Kid<Child<M>>> => {
    switch (node._tag) {
      case "Text":
        // Visible text sets TLA+ with the raised plus (POLISH "The plus"); code keeps it as typed.
        return k.withTlaPlus(node.value, { plain: true });
      case "InlineCode":
        return [k.code(node.value)];
      case "Strong":
        return [k.el("strong", {}, inlineNodes(k, node.content))];
      case "Emphasis":
        return [k.el("em", {}, inlineNodes(k, node.content))];
      case "Strikethrough":
        return [k.el("del", {}, inlineNodes(k, node.content))];
      case "Link":
        return [k.link({ href: node.url, label: inlineNodes(k, node.content) })];
      case "HardBreak":
        return [k.el("br")];
      case "Image":
        // The site has no image style: an image is a link to it, named by its description.
        return [k.link({ href: node.url, label: node.alt })];
      case "InlineIsland":
        throw new Error(`[docs/markdown] inline island ":${node.name}" in an article: the docs have none`);
    }
  });

/** One line of inline Markdown, drawn: a lead, a description, a heading, a table cell. */
export const inlineMarkdown = <M>(k: SiteKit<M>, source: string): ReadonlyArray<Kid<Child<M>>> => inlineNodes(k, inlineOf(source));

/** What a page's rendering carries from one block to the next, in reading order. */
export interface DocRender {
  /** Accessible names already used on the page (code blocks, tables). One per page view. */
  readonly names: RegionNames;
  /** Plain text of the nearest heading so far (tables take their caption from it). */
  heading: string;
  /** Ids the page assigned to its headings (outline.ts), by node. */
  readonly ids: ReadonlyMap<Markdown.Heading, string>;
}

/** A code block as the docs draw it: a command row for one shell command, else the kit's code block with its region named once per page. */
export const codeBlockView = <M>(
  k: SiteKit<M>,
  render: DocRender,
  block: { readonly lang: string; readonly title: string | null; readonly text: string; readonly numbered?: boolean; readonly violated?: ReadonlyArray<{ readonly line: number; readonly note?: string }> },
): Node<M> => {
  const command = block.numbered === undefined && block.violated === undefined ? singleCommand(block.lang, block.title, block.text) : null;
  if (command !== null) return k.commandRow({ command });
  // The bar says a file name or nothing (POLISH D3); without one, the language names the region
  // ("JSON, Exit codes") and the copy button says what it copies ("Copy JSON", "Copy commands").
  const file = codeTitle(block.lang, block.title, block.text);
  const name = file ?? codeLanguageName(block.lang);
  const where = render.heading;
  const region = render.names.claim(name, (n) => (where === "" ? `${name} ${n}` : n === 2 ? `${name}, ${where}` : `${name}, ${where} ${n - 1}`));
  const title = file ?? COPY_WHAT[block.lang] ?? name;
  return k.codeBlock({
    title,
    code: block.text,
    lang: langOf(block.lang),
    ...(file === null ? { showTitle: false } : {}),
    ...(region === title ? {} : { regionLabel: region }),
    ...(block.numbered === true ? { numbered: true } : {}),
    ...(block.violated !== undefined ? { violated: block.violated } : {}),
  });
};

/**
 * The view overrides for `Markdown.viewBlocks`: every block drawn with the kit, as the site's own
 * renderer drew it. `render` is the page's, made fresh for each view.
 */
export const docsViews = <M>(h: Html.H<M>, k: SiteKit<M>, render: DocRender): Markdown.ViewConfig<M> => ({
  views: {
    Heading: (_h, heading) => {
      if (heading.level < 2 || heading.level > 4) throw new Error(`[docs/markdown] a level-${heading.level} heading: the page owns h1, and the kit draws h2 to h4`);
      const id = render.ids.get(heading);
      if (id === undefined) throw new Error(`[docs/markdown] heading "${inlineText(heading.content)}" has no id: the outline did not see it`);
      render.heading = inlineText(heading.content);
      return k.heading(heading.level as 2 | 3 | 4, inlineNodes(k, heading.content), { id });
    },
    Paragraph: (_h, paragraph) => k.el("p", {}, inlineNodes(k, paragraph.content)),
    CodeBlock: (_h, block) => {
      const { lang, title } = fenceOf(block);
      return codeBlockView(k, render, { lang, title, text: codeText(block) });
    },
    List: (_h, list, items) => {
      if (list.isOrdered && Option.getOrElse(list.startNumber, () => 1) !== 1) {
        throw new Error("[docs/markdown] an ordered list that does not start at 1: the docs have none, so its first number is not drawn");
      }
      return k.el(list.isOrdered ? "ol" : "ul", {}, items);
    },
    // Every list on the site is tight: an item's lone paragraph sits in the <li> itself.
    ListItem: (_h, item, blocks) => {
      const [first] = item.blocks;
      return first !== undefined && first._tag === "Paragraph" ? k.el("li", {}, [...inlineNodes(k, first.content), ...blocks.slice(1)]) : k.el("li", {}, blocks);
    },
    Blockquote: (_h, _quote, blocks) => k.el("blockquote", {}, blocks),
    ThematicBreak: () => k.el("hr"),
    Table: (_h, table) => {
      if (render.heading === "") throw new Error("[docs/markdown] a table before any heading: its caption comes from the nearest heading");
      const heading = render.heading;
      const caption = render.names.claim(heading, (n) => `${heading}, table ${n}`);
      const numeric = numericColumns(table);
      return k.table({
        caption,
        captionHidden: true,
        head: table.headerRow.cells.map((cell) => inlineNodes(k, cell.content)),
        rows: table.bodyRows.map((row) => row.cells.map((cell) => inlineNodes(k, cell.content))),
        numeric,
        // Rows of numbers are compared across, so they keep their columns and scroll; text rows reflow.
        mobile: numeric.length > 0 ? "scroll" : "stack",
      });
    },
  },
  islands: {
    Callout: (_h, attributes, content) => {
      const kind = attributes["kind"];
      const label = attributes["label"];
      if ((kind !== "note" && kind !== "tip" && kind !== "important" && kind !== "warning") || label === undefined) {
        throw new Error(`[docs/markdown] a callout island with ${JSON.stringify(attributes)}`);
      }
      return k.callout({ label, tone: kind }, [...content]);
    },
  },
});

/** One run of an article's blocks, drawn with the docs' views. */
export const viewDocBlocks = <M>(h: Html.H<M>, k: SiteKit<M>, render: DocRender, blocks: ReadonlyArray<Markdown.Block>): ReadonlyArray<Child<M>> =>
  Markdown.viewBlocks(h, { blocks }, docsViews(h, k, render));
