/**
 * The site's one Markdown renderer: source -> AST -> ui trees (tree.ts) built
 * from the kit's components (components.ts). DOM-free, no CSS, no Foldkit:
 * the browser renders the result with `toFoldkit`, the Worker with `toHtml`.
 *
 *   renderMarkdown(source, { topLevel: 2, heading: "Options" })   // -> UiNode[]
 *   const blocks = parseMarkdown(source, { slugs });              // AST, for a table of contents
 *   collectHeadings(blocks); renderBlocks(blocks, { heading });
 *
 * Safety: the AST holds text, never markup. Raw HTML in the source stays
 * literal text (toHtml escapes it), link targets go through `safeHref`
 * (http, https, mailto, same-site paths and fragments only), and `el()`
 * re-checks every attribute. Every construct below is drawn with the kit;
 * a heading above `topLevel` throws with its line.
 *
 * Grammar (ported from the docs page's parser): ATX headings, paragraphs,
 * fenced code (``` and ~~~, info string `lang title="file.ext"`), indented
 * code, GFM tables with alignment, GFM alerts (`> [!NOTE]`, TIP, IMPORTANT,
 * WARNING, CAUTION, PITFALL) and bold-lead callouts (`> **Tip:** ...`),
 * ordered / unordered / nested lists (tight and loose), block quotes, thematic
 * breaks, YAML frontmatter stripping. Inline: code spans, strong, em,
 * strikethrough, links, autolinks, images (drawn as a link to the image), hard
 * line breaks, escapes.
 */
import { callout, code, codeBlock, commandRow, heading, link, table, withTlaPlus } from "./components.ts";
import { langFromFence, type Lang } from "./highlight.ts";
import { el, type Child, type UiElement, type UiNode } from "./tree.ts";

// ============================================================================
// AST
// ============================================================================

export type Inline =
  | { readonly t: "text"; readonly v: string }
  | { readonly t: "code"; readonly v: string }
  | { readonly t: "strong"; readonly c: ReadonlyArray<Inline> }
  | { readonly t: "em"; readonly c: ReadonlyArray<Inline> }
  | { readonly t: "del"; readonly c: ReadonlyArray<Inline> }
  | { readonly t: "link"; readonly href: string; readonly c: ReadonlyArray<Inline> }
  | { readonly t: "br" };

export type CalloutKind = "note" | "tip" | "important" | "warning";
export type TableAlign = "left" | "center" | "right" | null;

/** Source lines a block came from: [first, end) as 0-based indexes into the lines its parser saw. */
export type Span = readonly [from: number, to: number];

export type Block = (
  | { readonly t: "heading"; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly id: string; readonly c: ReadonlyArray<Inline>; readonly text: string; readonly source: string }
  | { readonly t: "paragraph"; readonly c: ReadonlyArray<Inline> }
  | {
      readonly t: "code";
      /** First word of the info string, lowercased ("" when absent). */
      readonly lang: string;
      /** `title="..."` from the info string, or null. */
      readonly title: string | null;
      readonly text: string;
    }
  | { readonly t: "list"; readonly ordered: boolean; readonly start: number; readonly tight: boolean; readonly items: ReadonlyArray<ReadonlyArray<Block>> }
  | { readonly t: "quote"; readonly c: ReadonlyArray<Block> }
  | { readonly t: "callout"; readonly kind: CalloutKind; readonly label: string; readonly c: ReadonlyArray<Block> }
  | {
      readonly t: "table";
      readonly align: ReadonlyArray<TableAlign>;
      readonly head: ReadonlyArray<ReadonlyArray<Inline>>;
      readonly rows: ReadonlyArray<ReadonlyArray<ReadonlyArray<Inline>>>;
    }
  | { readonly t: "hr" }
) & { readonly span: Span };

export interface HeadingRef {
  readonly level: number;
  readonly id: string;
  /** Plain text. */
  readonly text: string;
  /** As written (inline Markdown), for a list that draws it again (code in mono). */
  readonly source: string;
}

// ============================================================================
// Helpers
// ============================================================================

/** `---\nkey: value\n---\n` at the very top. */
export const stripFrontmatter = (source: string): string => {
  const normalized = source.replace(/\r\n?/g, "\n");
  if (!normalized.startsWith("---\n")) return normalized;
  const end = normalized.indexOf("\n---", 4);
  if (end === -1) return normalized;
  const after = normalized.indexOf("\n", end + 4);
  return after === -1 ? "" : normalized.slice(after + 1);
};

/** GitHub-style heading slug: lowercase, punctuation dropped, spaces -> dashes (same as content/docs headingId). */
export const slugify = (text: string): string => {
  const slug = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-");
  return slug === "" ? "section" : slug;
};

/** Hands out unique ids (`x`, `x-1`, `x-2`, ...) across one rendered document. */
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
 * Only http(s), mailto, same-site absolute/relative paths and fragments.
 * Control characters, tabs, newlines and other whitespace are rejected outright:
 * the URL parser strips tab/LF/CR, so `java\tscript:` would otherwise slip past
 * the scheme check as a "relative path" and come back as `javascript:`.
 */
const UNSAFE_HREF_CHAR = /[\u0000-\u0020\u007f-\u009f\u00a0\u1680\u2000-\u200f\u2028\u2029\u202f\u205f\u3000\ufeff\\]/;
export const safeHref = (raw: string): string | null => {
  const href = raw.trim();
  if (href === "") return null;
  if (UNSAFE_HREF_CHAR.test(href)) return null;
  if (href.startsWith("#") || href.startsWith("/") || href.startsWith("./") || href.startsWith("../")) {
    return href.startsWith("//") ? null : href;
  }
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(href);
  if (scheme === null) return href; // relative path like `cli.md`
  const name = (scheme[1] ?? "").toLowerCase();
  return name === "http" || name === "https" || name === "mailto" ? href : null;
};

export const inlineText = (nodes: ReadonlyArray<Inline>): string =>
  nodes
    .map((node) => {
      switch (node.t) {
        case "text":
        case "code":
          return node.v;
        case "br":
          return " ";
        default:
          return inlineText(node.c);
      }
    })
    .join("");

// ============================================================================
// Inline parsing
// ============================================================================

const ESCAPABLE = new Set("\\`*_{}[]()#+-.!|~<>\"'");

const findClosingBracket = (text: string, open: number): number => {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === "`") {
      let run = 1;
      while (text[i + run] === "`") run += 1;
      const close = text.indexOf("`".repeat(run), i + run);
      if (close !== -1) i = close + run - 1;
      continue;
    }
    if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
};

/** `(url "title")` right after `]`. Returns [href, endIndexExclusive]. */
const readLinkTarget = (text: string, start: number): readonly [string, number] | null => {
  if (text[start] !== "(") return null;
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) {
        const inner = text.slice(start + 1, i).trim();
        const close = inner.indexOf(">");
        const urlPart = inner.startsWith("<") ? inner.slice(1, close === -1 ? undefined : close) : (inner.split(/\s+/)[0] ?? "");
        return [urlPart, i + 1];
      }
    } else if (ch === "\n" && depth === 1 && text[i + 1] === "\n") return null;
  }
  return null;
};

const isWordChar = (ch: string | undefined): boolean => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);

/** Finds the closing delimiter run for emphasis, skipping code spans and escapes. */
const findEmphasisClose = (text: string, from: number, delim: string): number => {
  for (let i = from; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === "`") {
      let run = 1;
      while (text[i + run] === "`") run += 1;
      const close = text.indexOf("`".repeat(run), i + run);
      if (close !== -1) {
        i = close + run - 1;
        continue;
      }
    }
    if (text.startsWith(delim, i)) {
      const before = text[i - 1];
      if (before === undefined || /\s/.test(before)) continue; // a closer never follows whitespace
      if (delim.length === 1 && text[i + 1] === delim[0]) {
        i += 1; // `**` inside `*...*`: skip the pair
        continue;
      }
      if (delim[0] === "_" && isWordChar(text[i + delim.length])) continue; // intraword underscore
      return i;
    }
  }
  return -1;
};

export const parseInline = (source: string): ReadonlyArray<Inline> => {
  const out: Inline[] = [];
  let buffer = "";
  const flush = (): void => {
    if (buffer === "") return;
    const last = out[out.length - 1];
    if (last !== undefined && last.t === "text") out[out.length - 1] = { t: "text", v: last.v + buffer };
    else out.push({ t: "text", v: buffer });
    buffer = "";
  };
  const push = (node: Inline): void => {
    flush();
    out.push(node);
  };

  const text = source;
  let i = 0;
  while (i < text.length) {
    const ch = text[i] ?? "";

    // escapes + backslash hard break
    if (ch === "\\") {
      const next = text[i + 1];
      if (next === "\n") {
        push({ t: "br" });
        i += 2;
        continue;
      }
      if (next !== undefined && ESCAPABLE.has(next)) {
        buffer += next;
        i += 2;
        continue;
      }
      buffer += ch;
      i += 1;
      continue;
    }

    // hard break: two or more spaces before a newline; otherwise a soft break is one space
    if (ch === "\n") {
      if (/ {2,}$/.test(buffer)) {
        buffer = buffer.replace(/ +$/, "");
        push({ t: "br" });
      } else {
        buffer = buffer.replace(/ +$/, "");
        buffer += " ";
      }
      i += 1;
      while (text[i] === " ") i += 1;
      continue;
    }

    // code span
    if (ch === "`") {
      let run = 1;
      while (text[i + run] === "`") run += 1;
      const fence = "`".repeat(run);
      const close = text.indexOf(fence, i + run);
      if (close !== -1 && text[close + run] !== "`") {
        let value = text.slice(i + run, close).replace(/\n/g, " ");
        if (value.length > 2 && value.startsWith(" ") && value.endsWith(" ") && value.trim() !== "") value = value.slice(1, -1);
        push({ t: "code", v: value });
        i = close + run;
        continue;
      }
      buffer += fence;
      i += run;
      continue;
    }

    // autolink <https://...>
    if (ch === "<") {
      const close = text.indexOf(">", i + 1);
      if (close !== -1) {
        const inner = text.slice(i + 1, close);
        if (/^(https?:\/\/|mailto:)[^\s<>]+$/i.test(inner)) {
          const href = safeHref(inner);
          if (href !== null) {
            push({ t: "link", href, c: [{ t: "text", v: inner.replace(/^mailto:/i, "") }] });
            i = close + 1;
            continue;
          }
        }
      }
      buffer += ch;
      i += 1;
      continue;
    }

    // links and images
    if (ch === "[" || (ch === "!" && text[i + 1] === "[")) {
      const isImage = ch === "!";
      const open = isImage ? i + 1 : i;
      const close = findClosingBracket(text, open);
      if (close !== -1) {
        const target = readLinkTarget(text, close + 1);
        if (target !== null) {
          const [rawHref, end] = target;
          const linkLabel = parseInline(text.slice(open + 1, close));
          const href = safeHref(rawHref);
          if (href === null) {
            for (const node of linkLabel) push(node);
          } else if (isImage) {
            const alt = inlineText(linkLabel);
            push({ t: "link", href, c: [{ t: "text", v: alt === "" ? "image" : alt }] });
          } else {
            push({ t: "link", href, c: linkLabel });
          }
          i = end;
          continue;
        }
      }
      buffer += ch;
      i += 1;
      continue;
    }

    // strikethrough
    if (ch === "~" && text[i + 1] === "~") {
      const close = findEmphasisClose(text, i + 2, "~~");
      if (close !== -1 && !/\s/.test(text[i + 2] ?? " ")) {
        push({ t: "del", c: parseInline(text.slice(i + 2, close)) });
        i = close + 2;
        continue;
      }
    }

    // strong / em
    if (ch === "*" || ch === "_") {
      const double = text[i + 1] === ch;
      const delim = double ? ch + ch : ch;
      const after = text[i + delim.length];
      const before = text[i - 1];
      const canOpen = after !== undefined && !/\s/.test(after) && !(ch === "_" && isWordChar(before));
      if (canOpen) {
        const close = findEmphasisClose(text, i + delim.length, delim);
        if (close !== -1 && close > i + delim.length) {
          const inner = parseInline(text.slice(i + delim.length, close));
          push(double ? { t: "strong", c: inner } : { t: "em", c: inner });
          i = close + delim.length;
          continue;
        }
      }
      buffer += delim;
      i += delim.length;
      continue;
    }

    buffer += ch;
    i += 1;
  }
  flush();
  // trim a trailing soft-break space
  const last = out[out.length - 1];
  if (last !== undefined && last.t === "text" && last.v.endsWith(" ")) {
    const trimmed = last.v.replace(/\s+$/, "");
    if (trimmed === "") out.pop();
    else out[out.length - 1] = { t: "text", v: trimmed };
  }
  return out;
};

// ============================================================================
// Block parsing
// ============================================================================

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`]*)$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const BULLET = /^( {0,3})([-*+])([ \t]+)(.*)$/;
const ORDERED = /^( {0,3})(\d{1,9})([.)])([ \t]+)(.*)$/;
const TABLE_DELIM = /^ {0,3}\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

const isBlank = (line: string): boolean => line.trim() === "";

/** `lang title="Spec.tla"` (or `title='...'`) -> lang and title. Anything else after the language throws. */
export const parseFenceInfo = (info: string): { readonly lang: string; readonly title: string | null } => {
  const trimmed = info.trim();
  const lang = (trimmed.split(/\s+/)[0] ?? "").toLowerCase();
  const rest = trimmed.slice(lang.length).trim();
  if (rest === "") return { lang, title: null };
  const title = /^title=(?:"([^"]*)"|'([^']*)')$/.exec(rest);
  if (title === null) throw new Error(`[ui/markdown] fence info "${trimmed}": after the language only title="..." is understood`);
  const value = (title[1] ?? title[2] ?? "").trim();
  if (value === "") throw new Error(`[ui/markdown] fence info "${trimmed}" has an empty title`);
  return { lang, title: value };
};

/** Splits a table row on `|`, honouring `\|` escapes and code spans. */
export const splitTableRow = (line: string): string[] => {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  let inCode = 0;
  for (let i = 0; i < row.length; i += 1) {
    const ch = row[i] ?? "";
    if (ch === "\\" && row[i + 1] === "|") {
      cell += "|";
      i += 1;
      continue;
    }
    if (ch === "`") {
      let run = 1;
      while (row[i + run] === "`") run += 1;
      if (inCode === 0) {
        if (row.indexOf("`".repeat(run), i + run) !== -1) inCode = run;
      } else if (inCode === run) inCode = 0;
      cell += "`".repeat(run);
      i += run - 1;
      continue;
    }
    if (ch === "|" && inCode === 0) {
      cells.push(cell.trim());
      cell = "";
      continue;
    }
    cell += ch;
  }
  cells.push(cell.trim());
  return cells;
};

const parseAlign = (cell: string): TableAlign => {
  const c = cell.trim();
  const left = c.startsWith(":");
  const right = c.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
};

const CALLOUT_ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|PITFALL)\]\s*(.*)$/i;
const CALLOUT_LEAD = /^\*\*(Note|Tip|Pitfall|Warning|Caution|Important|Heads up)[:.]?\*\*[:.]?\s*/i;

const calloutKindOf = (word: string): CalloutKind => {
  const w = word.toLowerCase();
  if (w === "tip") return "tip";
  if (w === "important") return "important";
  if (w === "warning" || w === "caution" || w === "pitfall") return "warning";
  return "note";
};

/** The word printed on the callout: the author's own word, in sentence case. */
const calloutLabelOf = (word: string): string => {
  const w = word.toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
};

/** Removes up to `n` columns of leading indentation. Tabs were expanded to 4 spaces before parsing. */
const dedent = (line: string, n: number): string => {
  let col = 0;
  let i = 0;
  while (i < line.length && col < n && line[i] === " ") {
    col += 1;
    i += 1;
  }
  return line.slice(i);
};

const indentOf = (line: string): number => {
  let col = 0;
  for (const ch of line) {
    if (ch === " ") col += 1;
    else break;
  }
  return col;
};

interface ParseState {
  readonly slugs: SlugRegistry;
}

const startsBlock = (line: string): boolean =>
  FENCE.test(line) || HEADING.test(line) || HR.test(line) || /^ {0,3}>/.test(line) || BULLET.test(line) || ORDERED.test(line);

const isTableStart = (line: string, next: string | undefined): boolean =>
  line.includes("|") && next !== undefined && TABLE_DELIM.test(next) && next.includes("-");

const parseBlocks = (lines: ReadonlyArray<string>, state: ParseState): Block[] => {
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (isBlank(line)) {
      i += 1;
      continue;
    }
    const from = i;

    // fenced code
    const fence = FENCE.exec(line);
    if (fence !== null) {
      const marker = fence[1] ?? "```";
      const { lang, title } = parseFenceInfo(fence[2] ?? "");
      const indent = indentOf(line);
      const closer = new RegExp(`^ {0,3}${marker[0] === "`" ? "`" : "~"}{${marker.length},}\\s*$`);
      const body: string[] = [];
      let closed = false;
      i += 1;
      while (i < lines.length) {
        const current = lines[i] ?? "";
        if (closer.test(current)) {
          i += 1;
          closed = true;
          break;
        }
        body.push(dedent(current, indent));
        i += 1;
      }
      if (!closed) throw new Error(`[ui/markdown] line ${from + 1}: the code fence ${marker}${lang} is never closed`);
      blocks.push({ t: "code", lang, title, text: body.join("\n"), span: [from, i] });
      continue;
    }

    // indented code (4+ spaces); never continues a paragraph
    if (indentOf(line) >= 4) {
      const body: string[] = [];
      while (i < lines.length) {
        const current = lines[i] ?? "";
        if (isBlank(current)) {
          body.push("");
          i += 1;
          continue;
        }
        if (indentOf(current) < 4) break;
        body.push(dedent(current, 4));
        i += 1;
      }
      while (body.length > 0 && body[body.length - 1] === "") body.pop();
      blocks.push({ t: "code", lang: "", title: null, text: body.join("\n"), span: [from, i] });
      continue;
    }

    // heading
    const head = HEADING.exec(line);
    if (head !== null) {
      const level = (head[1] ?? "#").length as 1 | 2 | 3 | 4 | 5 | 6;
      const source = (head[2] ?? "").trim();
      const c = parseInline(source);
      const text = inlineText(c);
      i += 1;
      blocks.push({ t: "heading", level, id: state.slugs.next(text), c, text, source, span: [from, i] });
      continue;
    }

    // thematic break
    if (HR.test(line)) {
      i += 1;
      blocks.push({ t: "hr", span: [from, i] });
      continue;
    }

    // block quote / callout
    if (/^ {0,3}>/.test(line)) {
      const inner: string[] = [];
      while (i < lines.length) {
        const current = lines[i] ?? "";
        if (/^ {0,3}>/.test(current)) {
          inner.push(current.replace(/^ {0,3}> ?/, ""));
          i += 1;
        } else if (!isBlank(current) && inner.length > 0 && !isBlank(inner[inner.length - 1] ?? "") && !startsBlock(current)) {
          inner.push(current); // lazy continuation
          i += 1;
        } else break;
      }
      const first = (inner[0] ?? "").trim();
      const alert = CALLOUT_ALERT.exec(first);
      if (alert !== null) {
        const word = alert[1] ?? "note";
        const rest = [alert[2] ?? "", ...inner.slice(1)];
        blocks.push({ t: "callout", kind: calloutKindOf(word), label: calloutLabelOf(word), c: parseBlocks(rest, state), span: [from, i] });
        continue;
      }
      const lead = CALLOUT_LEAD.exec(first);
      if (lead !== null) {
        const word = lead[1] ?? "note";
        const rest = [first.slice(lead[0].length), ...inner.slice(1)];
        blocks.push({ t: "callout", kind: calloutKindOf(word), label: calloutLabelOf(word), c: parseBlocks(rest, state), span: [from, i] });
        continue;
      }
      blocks.push({ t: "quote", c: parseBlocks(inner, state), span: [from, i] });
      continue;
    }

    // lists
    const bullet = BULLET.exec(line);
    const ordered = bullet === null ? ORDERED.exec(line) : null;
    if (bullet !== null || ordered !== null) {
      const isOrdered = ordered !== null;
      const marker = isOrdered ? (ordered?.[3] ?? ".") : (bullet?.[2] ?? "-");
      const start = isOrdered ? Number.parseInt(ordered?.[2] ?? "1", 10) : 1;
      const items: Block[][] = [];
      let tight = true;
      let sawBlankBetween = false;
      while (i < lines.length) {
        const current = lines[i] ?? "";
        const b = BULLET.exec(current);
        const o = ORDERED.exec(current);
        const match = isOrdered ? (o !== null && o[3] === marker ? o : null) : b !== null && b[2] === marker ? b : null;
        if (match === null) break;
        if (sawBlankBetween) tight = false;
        const markerWidth = isOrdered
          ? (o?.[1] ?? "").length + (o?.[2] ?? "").length + 1 + Math.min((o?.[4] ?? " ").length, 4)
          : (b?.[1] ?? "").length + 1 + Math.min((b?.[3] ?? " ").length, 4);
        const itemLines: string[] = [isOrdered ? (o?.[5] ?? "") : (b?.[4] ?? "")];
        i += 1;
        let blankRun = 0;
        while (i < lines.length) {
          const next = lines[i] ?? "";
          if (isBlank(next)) {
            blankRun += 1;
            itemLines.push("");
            i += 1;
            continue;
          }
          if (indentOf(next) >= markerWidth) {
            if (blankRun > 0) tight = false;
            blankRun = 0;
            itemLines.push(dedent(next, markerWidth));
            i += 1;
            continue;
          }
          if (blankRun === 0 && !startsBlock(next) && !isBlank(itemLines[itemLines.length - 1] ?? "")) {
            itemLines.push(next.trimStart()); // lazy paragraph continuation
            i += 1;
            continue;
          }
          break;
        }
        while (itemLines.length > 0 && isBlank(itemLines[itemLines.length - 1] ?? "")) itemLines.pop();
        sawBlankBetween = blankRun > 0;
        items.push(parseBlocks(itemLines, state));
      }
      // The blank lines after the last item are the gap to the next block, not part of the list.
      let end = i;
      while (end > from && isBlank(lines[end - 1] ?? "")) end -= 1;
      blocks.push({ t: "list", ordered: isOrdered, start, tight, items, span: [from, end] });
      continue;
    }

    // table: header row + delimiter row
    const delimLine = lines[i + 1];
    if (isTableStart(line, delimLine) && delimLine !== undefined) {
      const headCells = splitTableRow(line);
      const align = splitTableRow(delimLine).map(parseAlign);
      if (align.length === headCells.length) {
        i += 2;
        const rows: Array<ReadonlyArray<ReadonlyArray<Inline>>> = [];
        while (i < lines.length) {
          const current = lines[i] ?? "";
          if (isBlank(current) || !current.includes("|") || startsBlock(current)) break;
          const cells = splitTableRow(current);
          if (cells.length > headCells.length) {
            throw new Error(`[ui/markdown] line ${i + 1}: table row has ${cells.length} cells, the header has ${headCells.length}`);
          }
          rows.push(headCells.map((_, col) => parseInline(cells[col] ?? "")));
          i += 1;
        }
        blocks.push({ t: "table", align, head: headCells.map((cell) => parseInline(cell)), rows, span: [from, i] });
        continue;
      }
    }

    // paragraph
    const para: string[] = [line.trimStart()];
    i += 1;
    while (i < lines.length) {
      const current = lines[i] ?? "";
      if (isBlank(current) || startsBlock(current) || isTableStart(current, lines[i + 1])) break;
      para.push(current.trimStart());
      i += 1;
    }
    blocks.push({ t: "paragraph", c: parseInline(para.join("\n")), span: [from, i] });
  }
  return blocks;
};

export interface ParseOptions {
  /** Ids already used on the page (section anchors), so headings never collide. */
  readonly reservedIds?: Iterable<string>;
  /** Shared registry when several bodies render into one page. */
  readonly slugs?: SlugRegistry;
}

/** The lines the parser reads: frontmatter stripped, CRLF normalised, tabs expanded to 4 spaces. */
export const sourceLines = (source: string): ReadonlyArray<string> => stripFrontmatter(source).replace(/\t/g, "    ").split("\n");

export const parseMarkdown = (source: string, options: ParseOptions = {}): ReadonlyArray<Block> => {
  const slugs = options.slugs ?? new SlugRegistry(options.reservedIds ?? []);
  return parseBlocks(sourceLines(source), { slugs });
};

/** Headings in document order (for "On this page"). */
export const collectHeadings = (blocks: ReadonlyArray<Block>, maxLevel = 3): HeadingRef[] => {
  const out: HeadingRef[] = [];
  for (const block of blocks) {
    if (block.t === "heading" && block.level <= maxLevel) out.push({ level: block.level, id: block.id, text: block.text, source: block.source });
  }
  return out;
};

/** Words whose full stop does not end a sentence. */
const ABBREVIATIONS = new Set(["e.g", "i.e", "etc", "vs", "cf", "fig", "no"]);

/**
 * Inline Markdown cut into its sentences, each as written (code spans and links intact). A
 * sentence ends at ".", "!" or "?" followed by white space, outside code spans and link targets,
 * unless the word before it is an abbreviation ("e.g.").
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

/** Plain-text word count of Markdown (frontmatter, fenced code and syntax stripped roughly). */
export const countWords = (source: string): number => {
  const text = stripFrontmatter(source)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`|[\]()~-]/g, " ");
  const words = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’.]*/gu);
  return words === null ? 0 : words.length;
};

// ============================================================================
// Rendering: AST -> ui trees
// ============================================================================

export interface RenderOptions {
  /**
   * The shallowest heading level the source may use. Default 2: the page owns the one `<h1>`,
   * so a `#` heading in the body throws.
   */
  readonly topLevel?: 1 | 2 | 3;
  /**
   * The heading the body sits under (a section's H2). Tables take their caption from the nearest
   * heading before them; this is the one before the first heading of the body.
   */
  readonly heading?: string;
  /** Accessible names already used on the page. Share one across every body of a page. */
  readonly names?: RegionNames;
}

/**
 * Hands out unique accessible names for the page's scroll regions (code blocks, tables), so two
 * "JSON" blocks are two distinct landmarks: the second becomes "JSON, <its heading>".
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

/** Fence languages the highlighter does not know and that are shown as plain text on purpose. */
const PLAIN_LANGS: ReadonlySet<string> = new Set(["nix", "ini", "diff", "makefile", "dockerfile"]);

/** Shell fences: a single command in one of these becomes a command row. */
const SHELL_LANGS: ReadonlySet<string> = new Set(["sh", "bash", "shell", "zsh", "console"]);

/**
 * A block's language as a word. It names the block's scroll region and copy button ("Copy JSON")
 * when the bar has no title; it is never the bar's title (POLISH D3: a bar says a file name or
 * nothing).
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

/**
 * What the copy button of a block without a file name copies, as the word after "Copy" ("Copy
 * commands", "Copy JSON"). Any language not listed copies its name (codeLanguageName).
 */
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

const langOf = (fenceLang: string): Lang => (PLAIN_LANGS.has(fenceLang) ? "text" : langFromFence(fenceLang));

/** `---- MODULE Lease ----` names its file `Lease.tla` (TLA+ requires the file name to match). */
const moduleFileName = (text: string): string | null => {
  const first = text.split("\n").find((line) => line.trim() !== "");
  const match = first === undefined ? null : /^\s*-{4,}\s*MODULE\s+([A-Za-z0-9_]+)\s*-{4,}\s*$/.exec(first);
  return match === null ? null : `${match[1] ?? ""}.tla`;
};

type CodeSource = { readonly lang: string; readonly title: string | null; readonly text: string };

/** What a block's bar says: a file name (the fence's `title="…"`, or a TLA+ module's own file), or null. */
export const codeTitle = (block: CodeSource): string | null => {
  if (block.title !== null) return block.title;
  return langOf(block.lang) === "tla" ? moduleFileName(block.text) : null;
};

/** The block's language as a word ("JSON", "Shell"): its region's and copy button's name when the bar has no title. */
export const codeLanguageName = (block: Pick<CodeSource, "lang">): string => {
  const word = LANG_TITLE[block.lang];
  if (word === undefined) throw new Error(`[ui/markdown] no name for fence language "${block.lang}"`);
  return word;
};

/** A one-line shell fence (no comment, no continuation) is a command, drawn as a command row. */
const singleCommand = (block: { readonly lang: string; readonly title: string | null; readonly text: string }): string | null => {
  if (block.title !== null || !SHELL_LANGS.has(block.lang)) return null;
  const lines = block.text.split("\n").filter((line) => line.trim() !== "");
  if (lines.length !== 1) return null;
  const only = (lines[0] ?? "").trim();
  if (only.startsWith("#") || only.endsWith("\\") || only.startsWith("$")) return null;
  return only;
};

/** Numbers as tables print them: `1,234.5`, `12/12`, `27.0×`, `227.1 MB`, `183 ms*`, `-`. */
const NUMBER_CELL = /^(?:[~≈<>]\s?)?[-+−]?(?:\d[\d,]*(?:\.\d+)?|\.\d+)(?:\s?(?:%|×|x|ms|s|min|h|KiB|MiB|GiB|KB|MB|GB|B|k|M|states))?\*?$|^\d+\/\d+$|^[-–—]$/;

/** 0-based columns whose body cells are all numbers (empty and dash cells allowed), or that the source right-aligns. */
export const numericColumns = (block: Extract<Block, { t: "table" }>): ReadonlyArray<number> =>
  block.head
    .map((_, col) => col)
    .filter((col) => {
      if (block.align[col] === "right") return true;
      const cells = block.rows.map((row) => row[col] ?? []);
      const values = cells.map((cell) => (cell.every((node) => node.t === "text") ? inlineText(cell).trim() : null));
      const filled = values.filter((value) => value !== "" && value !== null && !/^[-–—]$/.test(value));
      return filled.length > 0 && values.every((value) => value !== null && (value === "" || NUMBER_CELL.test(value)));
    });

interface RenderState {
  readonly topLevel: 1 | 2 | 3;
  readonly names: RegionNames;
  /** Nearest heading text so far. */
  heading: string;
}

const unsupported = (what: string, block: Block, why: string): Error =>
  new Error(`[ui/markdown] line ${block.span[0] + 1}: ${what} is not supported (${why})`);

const renderInline = (nodes: ReadonlyArray<Inline>, block: Block): ReadonlyArray<Child> =>
  nodes.map((node): Child => {
    switch (node.t) {
      case "text":
        // Visible text sets TLA+ with the raised plus (POLISH "The plus"); code keeps it as typed.
        return withTlaPlus(node.v, { plain: true });
      case "code":
        return code(node.v);
      case "strong":
        return el("strong", {}, renderInline(node.c, block));
      case "em":
        return el("em", {}, renderInline(node.c, block));
      case "del":
        return el("del", {}, renderInline(node.c, block));
      case "link":
        return link({ href: node.href, label: renderInline(node.c, block) });
      case "br":
        return el("br");
    }
  });

const renderTable = (block: Extract<Block, { t: "table" }>, state: RenderState): UiElement => {
  if (state.heading === "") throw unsupported("a table before any heading", block, "its caption comes from the nearest heading");
  const heading = state.heading;
  const caption = state.names.claim(heading, (n) => `${heading}, table ${n}`);
  const numeric = numericColumns(block);
  return table({
    caption,
    captionHidden: true,
    head: block.head.map((cell) => renderInline(cell, block)),
    rows: block.rows.map((row) => row.map((cell) => renderInline(cell, block))),
    numeric,
    // Rows of numbers are compared across, so they keep their columns and scroll; text rows reflow.
    mobile: numeric.length > 0 ? "scroll" : "stack",
  });
};

const renderList = (block: Extract<Block, { t: "list" }>, state: RenderState): UiElement => {
  const items = block.items.map((item, index) => {
    const first = item[0];
    const value = index === 0 && block.ordered && block.start !== 1 ? { value: String(block.start) } : {};
    // A tight item with a paragraph: its text sits in the <li> itself (no paragraph margins).
    const content: ReadonlyArray<Child> =
      block.tight && first !== undefined && first.t === "paragraph"
        ? [...renderInline(first.c, first), ...renderBlockList(item.slice(1), state)]
        : renderBlockList(item, state);
    return el("li", value, content);
  });
  return el(block.ordered ? "ol" : "ul", {}, items);
};

const renderBlock = (block: Block, state: RenderState): ReadonlyArray<UiNode> => {
  switch (block.t) {
    case "heading": {
      if (block.level < state.topLevel) {
        throw unsupported(`a level-${block.level} heading`, block, `this body starts at level ${state.topLevel}; the page owns the levels above`);
      }
      state.heading = block.text;
      const level = Math.min(block.level, 4) as 1 | 2 | 3 | 4;
      if (block.level > 4) throw unsupported(`a level-${block.level} heading`, block, "the kit draws h1 to h4");
      return [heading(level, renderInline(block.c, block), { id: block.id })];
    }
    case "paragraph":
      return [el("p", {}, renderInline(block.c, block))];
    case "code": {
      const command = singleCommand(block);
      if (command !== null) return [commandRow({ command })];
      // The bar says a file name or nothing (POLISH D3); without one, the language names the region
      // ("JSON, Exit codes") and the copy button says what it copies ("Copy JSON", "Copy commands").
      const file = codeTitle(block);
      const name = file ?? codeLanguageName(block);
      const where = state.heading;
      const region = state.names.claim(name, (n) => (where === "" ? `${name} ${n}` : n === 2 ? `${name}, ${where}` : `${name}, ${where} ${n - 1}`));
      const title = file ?? COPY_WHAT[block.lang] ?? name;
      return [
        codeBlock({
          title,
          code: block.text,
          lang: langOf(block.lang),
          ...(file === null ? { showTitle: false } : {}),
          ...(region === title ? {} : { regionLabel: region }),
        }),
      ];
    }
    case "list":
      return [renderList(block, state)];
    case "table":
      return [renderTable(block, state)];
    case "callout":
      return [callout({ label: block.label, tone: block.kind }, renderBlockList(block.c, state))];
    case "quote":
      return [el("blockquote", {}, renderBlockList(block.c, state))];
    case "hr":
      return [el("hr")];
  }
};

const renderBlockList = (blocks: ReadonlyArray<Block>, state: RenderState): ReadonlyArray<UiNode> =>
  blocks.flatMap((block) => renderBlock(block, state));

/** Renders parsed blocks with the kit. Throws on a construct the kit cannot draw (see the module comment). */
export const renderBlocks = (blocks: ReadonlyArray<Block>, options: RenderOptions = {}): ReadonlyArray<UiNode> =>
  renderBlockList(blocks, { topLevel: options.topLevel ?? 2, heading: options.heading ?? "", names: options.names ?? new RegionNames() });

/** One line of inline Markdown (code spans, emphasis, links) -> children, e.g. a lead or a table cell. */
export const renderInlineMarkdown = (source: string): ReadonlyArray<Child> => {
  const nodes = parseInline(source);
  return renderInline(nodes, { t: "paragraph", c: nodes, span: [0, 1] });
};

/** Markdown source -> ui nodes. */
export const renderMarkdown = (source: string, options: RenderOptions & ParseOptions = {}): ReadonlyArray<UiNode> =>
  renderBlocks(parseMarkdown(source, options), options);
