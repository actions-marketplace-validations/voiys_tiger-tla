/**
 * A page's ui tree (src/ui/tree.ts) as Markdown, so a `.md` mirror carries the page's own words:
 * the same tree the Worker serves as HTML and the browser renders. DOM-free, Worker-safe.
 *
 *   const { title, body } = treeMarkdown(landingTree({ target: "edge" }), { link: (href) => ... })
 *
 * What a reader sees becomes Markdown; what only a script or a screen reader uses does not:
 * navigation, buttons, tab rows, `aria-hidden` and visually hidden text, and drawings. A figure
 * becomes its label, title, caption and step sentences (from the figures manifest), because an
 * agent cannot look at a drawing. Commands and code blocks become fenced blocks; tables become GFM.
 */
import { MANIFEST } from "../../figures/manifest.gen.ts";
import { manifestOf, type FigureId } from "../../figures/parts.ts";
import type { FigureTerms } from "../../figures/runtime/terms.ts";
import type { UiElement, UiNode } from "../../ui/tree.ts";

export interface TreeMarkdownOptions {
  /** Rewrites a link's href (site paths to their `.md` mirror, absolute URLs as they are). */
  readonly link: (href: string) => string;
}

const classes = (node: UiElement): ReadonlyArray<string> => (node.attrs.class ?? "").split(/\s+/);
const hasClass = (node: UiElement, name: string): boolean => classes(node).includes(name);

/** Elements that are chrome, controls or for assistive technology only. */
const skipped = (node: UiElement): boolean =>
  node.tag === "nav" ||
  node.tag === "button" ||
  node.tag === "svg" ||
  node.tag === "input" ||
  node.attrs["aria-hidden"] === "true" ||
  node.attrs.role === "tablist" ||
  hasClass(node, "sr-only") ||
  hasClass(node, "ui-copy") ||
  hasClass(node, "ui-cmd-prompt") ||
  hasClass(node, "ui-code-ln") ||
  hasClass(node, "ui-table-caption");

const text = (node: UiNode): string => (node.kind === "text" ? node.text : skipped(node) ? "" : node.children.map(text).join(""));

/** "ONE ITEM, TWO BUYERS" -> "One item, two buyers" (the manifest's titles are plate labels). */
const sentenceCase = (value: string): string => {
  const lower = value.toLowerCase().replace(/\btla\+/g, "TLA+");
  return lower.charAt(0).toUpperCase() + lower.slice(1);
};

/**
 * A figure as text: its label and title, its caption, then every step of its default run as a
 * numbered sentence (the manifest is generated from the figure's own model).
 */
export const figureMarkdown = (id: string, fig: string | null, terms: FigureTerms = "snapshot"): string => {
  if (!(id in MANIFEST)) throw new Error(`[markdown] figure "${id}" has no manifest entry`);
  // The words the page itself uses for the figure (docs say "state", home "snapshot": src/figures/parts.ts).
  const entry = manifestOf(id as FigureId, terms);
  const head = `${fig === null ? "" : `${fig} · `}${sentenceCase(entry.card.title)}.`;
  return [
    `**${head}** ${entry.card.caption}`,
    "",
    ...entry.steps.default.map((step, index) => `${index + 1}. ${step.position === undefined ? "" : `${step.position}: `}${step.spoken}`),
  ].join("\n");
};

const escapeCell = (value: string): string => value.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();

const fence = (code: string, lang: string): string => {
  const longest = Math.max(2, ...Array.from(code.matchAll(/`+/g), (match) => match[0].length));
  const marks = "`".repeat(longest + 1);
  return `${marks}${lang}\n${code.replace(/\n$/, "")}\n${marks}`;
};

const find = (node: UiNode, test: (el: UiElement) => boolean): UiElement | null => {
  if (node.kind === "text") return null;
  if (test(node)) return node;
  for (const child of node.children) {
    const found = find(child, test);
    if (found !== null) return found;
  }
  return null;
};

const all = (node: UiNode, test: (el: UiElement) => boolean, out: UiElement[] = []): UiElement[] => {
  if (node.kind === "text") return out;
  if (test(node)) out.push(node);
  else for (const child of node.children) all(child, test, out);
  return out;
};

const INLINE_TAGS: ReadonlySet<string> = new Set(["a", "code", "strong", "b", "em", "i", "span", "kbd", "small", "sup", "sub", "time", "abbr", "mark"]);

class Writer {
  readonly blocks: string[] = [];
  title: string | null = null;
  constructor(private readonly options: TreeMarkdownOptions) {}

  inline(node: UiNode): string {
    if (node.kind === "text") return node.text;
    if (skipped(node)) return "";
    const inner = node.children.map((child) => this.inline(child)).join("");
    switch (node.tag) {
      case "code":
      case "kbd":
        return inner === "" ? "" : `\`${text(node)}\``;
      case "strong":
      case "b":
        return inner.trim() === "" ? inner : `**${inner}**`;
      case "em":
      case "i":
        return inner.trim() === "" ? inner : `*${inner}*`;
      case "a": {
        const href = node.attrs.href;
        return href === undefined || inner.trim() === "" ? inner : `[${inner.trim()}](${this.options.link(href)})`;
      }
      default:
        return inner;
    }
  }

  isInlineOnly(node: UiElement): boolean {
    return node.children.every((child) => child.kind === "text" || INLINE_TAGS.has(child.tag) || skipped(child));
  }

  block(node: UiNode): void {
    if (node.kind === "text") {
      if (node.text.trim() !== "") this.blocks.push(node.text.trim());
      return;
    }
    if (skipped(node)) return;
    const figureId = node.attrs["data-figure-slot"];
    // A ready figure (in the manifest): its words. A figure that is not ready renders its own fallback text.
    if (figureId !== undefined && MANIFEST[figureId] !== undefined) {
      // The page's label ("Fig 2") sits in the card's markup.
      const card = find(node, (el) => el.attrs.inner !== undefined);
      const label = card?.attrs.inner === undefined ? null : (/class="fig-label"[^>]*>([^<]+)</.exec(card.attrs.inner.html)?.[1] ?? null);
      this.blocks.push(figureMarkdown(figureId, label === null ? null : label.trim()));
      return;
    }
    if (hasClass(node, "fig-steps") || node.attrs["data-steps-for"] !== undefined) return; // the figure already listed its steps
    if (node.attrs.inner !== undefined) return; // opaque markup (a drawing, a lesson's live view)
    if (/^h[1-4]$/.test(node.tag)) {
      const level = Number(node.tag.slice(1));
      const words = this.inline(node).replace(/\s+/g, " ").trim();
      if (level === 1 && this.title === null) this.title = words;
      else this.blocks.push(`${"#".repeat(level)} ${words}`);
      return;
    }
    if (hasClass(node, "ui-tabpanel-title")) {
      this.blocks.push(`**${text(node).trim()}**`);
      return;
    }
    if (hasClass(node, "ui-cmd")) {
      const command = find(node, (el) => hasClass(el, "ui-cmd-text"));
      if (command !== null) this.blocks.push(fence(text(command), "sh"));
      return;
    }
    if (hasClass(node, "ui-code")) {
      const body = find(node, (el) => hasClass(el, "ui-code-body"));
      const lines = body === null ? [] : all(body, (el) => hasClass(el, "ui-code-line")).map((line) => {
        const source = find(line, (el) => hasClass(el, "ui-code-src"));
        return text(source ?? line).replace(/\n$/, "");
      });
      const lang = node.attrs["data-lang"] ?? "";
      this.blocks.push(fence(lines.length > 0 ? lines.join("\n") : text(body ?? node), lang === "text" ? "" : lang));
      return;
    }
    if (node.tag === "table") {
      const head = all(node, (el) => el.tag === "thead").flatMap((thead) => all(thead, (el) => el.tag === "th").map((th) => escapeCell(this.inline(th))));
      const rows = all(node, (el) => el.tag === "tbody").flatMap((tbody) =>
        all(tbody, (el) => el.tag === "tr").map((tr) => tr.children.filter((cell): cell is UiElement => cell.kind === "el").map((cell) => escapeCell(this.inline(cell)))),
      );
      if (head.length === 0) return;
      this.blocks.push([`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((row) => `| ${row.join(" | ")} |`)].join("\n"));
      return;
    }
    if (node.tag === "ul" || node.tag === "ol") {
      const items = node.children.filter((child): child is UiElement => child.kind === "el" && child.tag === "li");
      this.blocks.push(
        items
          .map((item, index) => {
            const marker = node.tag === "ol" ? `${index + 1}.` : "-";
            const words = this.isInlineOnly(item) ? this.inline(item) : (() => {
              const nested = new Writer(this.options);
              for (const child of item.children) nested.block(child);
              return nested.blocks.join("\n\n").replace(/\n/g, "\n   ");
            })();
            return `${marker} ${words.replace(/\s+\n/g, "\n").trim()}`;
          })
          .join("\n"),
      );
      return;
    }
    if (node.tag === "details") {
      for (const child of node.children) {
        if (child.kind === "el" && child.tag === "summary") this.blocks.push(`**${text(child).trim()}**`);
        else this.block(child);
      }
      return;
    }
    if (node.tag === "p" || node.tag === "figcaption" || this.isInlineOnly(node)) {
      const words = this.inline(node).replace(/[ \t]+/g, " ").trim();
      if (words !== "") this.blocks.push(words);
      return;
    }
    for (const child of node.children) this.block(child);
  }
}

/** The tree's words as Markdown: its first h1 as `title`, everything after as `body`. */
export const treeMarkdown = (tree: UiNode, options: TreeMarkdownOptions): { readonly title: string | null; readonly body: string } => {
  const writer = new Writer(options);
  writer.block(tree);
  return { title: writer.title, body: writer.blocks.join("\n\n") };
};
