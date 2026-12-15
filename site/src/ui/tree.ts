/**
 * A tiny DOM-free node model, rendered to a string by `toHtml`: what the Worker's Markdown mirrors and
 * the tree modules still being ported draw with, and the attribute checks the Effect UI kit reuses.
 *
 * Safe to import from the Worker: no DOM, no CSS at module scope.
 *
 *   el("a", { href: "/docs", class: "ui-link" }, ["Docs"])
 *   toHtml(node)  // '<a class="ui-link" href="/docs">Docs</a>'
 *
 * Every attribute a node may carry is listed in `Attrs`; anything else is a
 * type error, and `el()` re-checks at runtime (unknown keys and dangerous URL
 * schemes throw). Interactivity is declared, not attached: `on.click` names an
 * action plus one string argument and renders as `data-action` /
 * `data-action-arg`, so the same markup works wherever it is rendered.
 */

/** HTML elements the kit renders (non-void). */
export type HtmlTag =
  | "a" | "abbr" | "article" | "aside" | "b" | "blockquote" | "button" | "caption" | "code" | "dd" | "del" | "details" | "dialog"
  | "div" | "dl" | "dt" | "em" | "fieldset" | "figcaption" | "figure" | "footer" | "h1" | "h2" | "h3" | "h4"
  | "header" | "i" | "kbd" | "label" | "legend" | "li" | "main" | "mark" | "nav" | "ol" | "option" | "p" | "pre"
  | "samp" | "section" | "select" | "small" | "span" | "strong" | "sub" | "summary" | "sup" | "table" | "tbody" | "td"
  | "tfoot" | "th" | "thead" | "time" | "tr" | "ul";

/** Void HTML elements the kit renders (no children, no end tag). */
export type VoidTag = "input" | "br" | "hr" | "wbr";

export const VOID_TAGS: ReadonlySet<Tag> = new Set<Tag>(["input", "br", "hr", "wbr"]);

/** SVG elements the kit renders (icons, the wordmark's drawn parts). */
export type SvgTag = "svg" | "g" | "path" | "rect" | "line" | "polyline" | "circle";

export type Tag = HtmlTag | VoidTag | SvgTag;

export const SVG_TAGS: ReadonlySet<Tag> = new Set<Tag>(["svg", "g", "path", "rect", "line", "polyline", "circle"]);

/** A declared action (`data-action`): written by the tree kit, handled by nothing since the move. */
export type Action = readonly [name: string, arg: string];

/** The actions the old document-level delegation wired; the tree kit still names them. */
export const BEHAVIOR_ACTIONS: ReadonlySet<string> = new Set(["copy", "tab"]);

/** Trusted markup (figure SVG from build time). Only `trusted()` makes one. */
export interface TrustedHtml {
  readonly __trusted: true;
  readonly html: string;
}

export const trusted = (html: string): TrustedHtml => ({ __trusted: true, html });

/** Every attribute a node can carry. `aria-*` and `data-*` are open; the rest is a closed set. */
export interface Attrs {
  readonly class?: string;
  readonly id?: string;
  readonly href?: string;
  readonly role?: string;
  readonly tabindex?: number;
  readonly type?: "button" | "submit" | "reset" | "text" | "search" | "email" | "url" | "number" | "checkbox" | "radio" | "range";
  readonly scope?: "col" | "row" | "colgroup" | "rowgroup";
  readonly colspan?: number;
  readonly lang?: string;
  readonly for?: string;
  readonly rel?: string;
  readonly target?: "_blank" | "_self";
  readonly title?: string;
  readonly hidden?: boolean;
  readonly open?: boolean;
  readonly datetime?: string;
  /** Save the target instead of opening it: `true`, or the file name. */
  readonly download?: string | boolean;
  // Form controls.
  readonly name?: string;
  readonly value?: string;
  readonly placeholder?: string;
  readonly checked?: boolean;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly required?: boolean;
  readonly readonly?: boolean;
  readonly min?: string;
  readonly max?: string;
  readonly step?: string;
  readonly autocomplete?: string;
  readonly spellcheck?: "true" | "false";
  readonly inputmode?: "text" | "search" | "numeric" | "decimal" | "email" | "url";
  readonly autocapitalize?: "off" | "none" | "on" | "sentences" | "words" | "characters";
  readonly autocorrect?: "on" | "off";
  readonly enterkeyhint?: "enter" | "done" | "go" | "next" | "previous" | "search" | "send";
  /**
   * Present but not usable yet: no focus, no clicks, out of the accessibility tree, drawn as is.
   * For a control the served page shows in its final place before the app mounts.
   */
  readonly inert?: boolean;
  readonly [aria: `aria-${string}`]: string | undefined;
  readonly [data: `data-${string}`]: string | undefined;
  /** Keyed element (the Effect UI kit's `key`). Never rendered as an attribute. */
  readonly key?: string;
  /**
   * Declared interaction. `click` renders as `data-action` + `data-action-arg`. `input` / `change` name an
   * action whose argument is the control's value (nothing in the HTML). The Effect UI kit refuses all of
   * them: its controls are components.
   */
  readonly on?: { readonly click?: Action; readonly input?: string; readonly change?: string };
  /** Inline custom properties only (`--name`), e.g. `{ "--lines": "30" }`. */
  readonly vars?: Readonly<Record<`--${string}`, string>>;
  /** Trusted inner markup instead of children (string renders only; the Effect UI kit refuses it). */
  readonly inner?: TrustedHtml;
  // SVG presentation attributes (only valid on SVG tags).
  readonly viewBox?: string;
  readonly d?: string;
  readonly x?: string;
  readonly y?: string;
  readonly x1?: string;
  readonly y1?: string;
  readonly x2?: string;
  readonly y2?: string;
  readonly cx?: string;
  readonly cy?: string;
  readonly r?: string;
  readonly width?: string;
  readonly height?: string;
  readonly points?: string;
  readonly fill?: string;
  readonly stroke?: string;
  readonly "stroke-width"?: string;
  readonly "stroke-linecap"?: "butt" | "round" | "square";
  readonly "stroke-linejoin"?: "miter" | "round" | "bevel";
  readonly "shape-rendering"?: "auto" | "crispEdges" | "geometricPrecision";
  readonly "vector-effect"?: "non-scaling-stroke";
  readonly focusable?: "false";
  readonly xmlns?: string;
}

/** Attribute names rendered as-is (besides aria-*, data-*). Order here is the render order. */
export const PLAIN_ATTRIBUTES = [
  "class", "id", "href", "role", "tabindex", "type", "scope", "colspan", "lang", "for", "rel", "target", "title",
  "hidden", "open", "datetime", "download", "name", "value", "placeholder", "checked", "selected", "disabled", "required",
  "readonly", "min", "max", "step", "autocomplete", "spellcheck", "inputmode", "autocapitalize", "autocorrect", "enterkeyhint",
  "inert",
] as const;

/** Boolean attributes: present (no value) when true, absent otherwise. */
export const BOOLEAN_ATTRIBUTES: ReadonlySet<string> = new Set(["hidden", "open", "checked", "selected", "disabled", "required", "readonly", "inert"]);

export const SVG_ATTRIBUTES = [
  "xmlns", "viewBox", "d", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "width", "height", "points", "fill",
  "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "shape-rendering", "vector-effect", "focusable",
] as const;

const STRUCTURAL = new Set(["key", "on", "vars", "inner"]);
const PLAIN = new Set<string>(PLAIN_ATTRIBUTES);
const SVG_ONLY = new Set<string>(SVG_ATTRIBUTES);

export interface UiElement {
  readonly kind: "el";
  readonly tag: Tag;
  readonly attrs: Attrs;
  readonly children: ReadonlyArray<UiNode>;
}

export interface UiText {
  readonly kind: "text";
  readonly text: string;
}

export type UiNode = UiElement | UiText;

/** What `el()` accepts as children: nested arrays flatten; null/undefined/false drop out. */
export type Child = UiNode | string | null | undefined | false | ReadonlyArray<Child>;

export const text = (value: string): UiText => ({ kind: "text", text: value });

const DANGEROUS_SCHEME = /^\s*(javascript|vbscript)\s*:/i;

const flatten = (children: ReadonlyArray<Child>, out: Array<UiNode>): void => {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === "string") {
      if (child !== "") out.push(text(child));
    } else if (Array.isArray(child)) {
      flatten(child as ReadonlyArray<Child>, out);
    } else {
      out.push(child as UiNode);
    }
  }
};

const checkAttrs = (tag: Tag, attrs: Attrs): void => {
  const isSvg = SVG_TAGS.has(tag);
  for (const name of Object.keys(attrs)) {
    if (attrs[name as keyof Attrs] === undefined) continue;
    if (STRUCTURAL.has(name) || PLAIN.has(name) || name.startsWith("aria-") || name.startsWith("data-")) continue;
    if (SVG_ONLY.has(name)) {
      if (!isSvg) throw new Error(`[ui] <${tag}> cannot take the SVG attribute "${name}"`);
      continue;
    }
    throw new Error(`[ui] <${tag}> has an unknown attribute "${name}"`);
  }
  if (attrs.href !== undefined && DANGEROUS_SCHEME.test(attrs.href)) {
    throw new Error(`[ui] <${tag}> href uses a script scheme: ${attrs.href}`);
  }
  if (attrs["data-action"] !== undefined || attrs["data-action-arg"] !== undefined) {
    throw new Error(`[ui] <${tag}> sets data-action directly; declare it with on: { click: [action, arg] }`);
  }
  if (attrs.vars !== undefined) {
    for (const name of Object.keys(attrs.vars)) {
      if (!/^--[a-z][a-z0-9-]*$/.test(name)) throw new Error(`[ui] <${tag}> vars key "${name}" is not a custom property`);
    }
  }
};

/** Builds an element. Throws on an unknown attribute, a script URL, or children next to `inner`. */
export const el = (tag: Tag, attrs: Attrs = {}, children: ReadonlyArray<Child> = []): UiElement => {
  checkAttrs(tag, attrs);
  const flat: Array<UiNode> = [];
  flatten(children, flat);
  if (attrs.inner !== undefined && flat.length > 0) {
    throw new Error(`[ui] <${tag}> has both trusted inner markup and children`);
  }
  if (VOID_TAGS.has(tag) && (flat.length > 0 || attrs.inner !== undefined)) {
    throw new Error(`[ui] <${tag}> is a void element and cannot have children`);
  }
  return { kind: "el", tag, attrs, children: flat };
};

/** Joins class names, dropping empty parts. */
export const cx = (...parts: ReadonlyArray<string | false | null | undefined>): string =>
  parts.filter((part): part is string => typeof part === "string" && part !== "").join(" ");

// ---------------------------------------------------------------------------------------------
// Attribute resolution shared by toHtml and the Effect UI kit (one order, one meaning)
// ---------------------------------------------------------------------------------------------

/** A resolved attribute: what the element carries in the DOM, in render order. */
export interface ResolvedAttribute {
  readonly name: string;
  /** `true` = boolean attribute present with no value. */
  readonly value: string | true;
}

/** `vars` as a `style` declaration list (`--a:1;--b:2`), or undefined. */
export const styleOf = (attrs: Attrs): string | undefined => {
  if (attrs.vars === undefined) return undefined;
  const entries = Object.entries(attrs.vars);
  if (entries.length === 0) return undefined;
  return entries.map(([name, value]) => `${name}:${value}`).join(";");
};

/**
 * The DOM attributes of a node, in a fixed order: plain attributes, SVG
 * attributes, aria-*, data-* (including the action pair), style. `key` and
 * `inner` are structural and never appear.
 */
export const resolveAttributes = (node: UiElement): ReadonlyArray<ResolvedAttribute> => {
  const attrs = node.attrs;
  const out: Array<ResolvedAttribute> = [];
  for (const name of PLAIN_ATTRIBUTES) {
    const value = attrs[name];
    if (value === undefined || (name === "class" && value === "")) continue;
    if (name === "download") {
      if (value === true) out.push({ name, value: true });
      else if (typeof value === "string") out.push({ name, value });
      continue;
    }
    if (BOOLEAN_ATTRIBUTES.has(name)) {
      if (value === true) out.push({ name, value: true });
      continue;
    }
    out.push({ name, value: String(value) });
  }
  for (const name of SVG_ATTRIBUTES) {
    const value = attrs[name];
    if (value !== undefined) out.push({ name, value });
  }
  const rest = Object.keys(attrs).filter((name) => name.startsWith("aria-") || name.startsWith("data-"));
  for (const name of rest.filter((n) => n.startsWith("aria-"))) {
    const value = attrs[name as `aria-${string}`];
    if (value !== undefined) out.push({ name, value });
  }
  for (const name of rest.filter((n) => n.startsWith("data-"))) {
    const value = attrs[name as `data-${string}`];
    if (value !== undefined) out.push({ name, value });
  }
  const click = attrs.on?.click;
  if (click !== undefined) {
    out.push({ name: "data-action", value: click[0] });
    out.push({ name: "data-action-arg", value: click[1] });
  }
  const style = styleOf(attrs);
  if (style !== undefined) out.push({ name: "style", value: style });
  return out;
};

// ---------------------------------------------------------------------------------------------
// HTML serialisation
// ---------------------------------------------------------------------------------------------

export const escapeText = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const escapeAttribute = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Serialises a tree to HTML. Text and attribute values are escaped; `inner` is emitted verbatim. */
export const toHtml = (node: UiNode | ReadonlyArray<UiNode>): string => {
  if (Array.isArray(node)) return (node as ReadonlyArray<UiNode>).map((child) => toHtml(child)).join("");
  const single = node as UiNode;
  if (single.kind === "text") return escapeText(single.text);
  const attrs = resolveAttributes(single)
    .map((attr) => (attr.value === true ? ` ${attr.name}` : ` ${attr.name}="${escapeAttribute(attr.value)}"`))
    .join("");
  if (VOID_TAGS.has(single.tag)) return `<${single.tag}${attrs}>`;
  const inner = single.attrs.inner !== undefined ? single.attrs.inner.html : single.children.map((child) => toHtml(child)).join("");
  return `<${single.tag}${attrs}>${inner}</${single.tag}>`;
};

/** Concatenated text content of a tree (what a screen reader would read, minus ARIA). */
export const textOf = (node: UiNode | ReadonlyArray<UiNode>): string => {
  if (Array.isArray(node)) return (node as ReadonlyArray<UiNode>).map((child) => textOf(child)).join("");
  const single = node as UiNode;
  if (single.kind === "text") return single.text;
  return single.children.map((child) => textOf(child)).join("");
};

/** Depth-first walk (elements and text). */
export const walk = (node: UiNode, visit: (node: UiNode, parent: UiElement | null) => void, parent: UiElement | null = null): void => {
  visit(node, parent);
  if (node.kind === "el") for (const child of node.children) walk(child, visit, node);
};
