/**
 * The attributes a kit element may carry: a closed set, checked when the element is built.
 *
 *   attributesOf("a", { href: "/docs", class: "ui-link" })  // { class: "ui-link", href: "/docs" }
 *
 * Every attribute is listed in `Attrs`; anything else is a type error, and `attributesOf` re-checks at
 * runtime (an unknown name, an SVG attribute on an HTML tag, a script URL and a malformed custom
 * property throw). `aria-*` and `data-*` are open. `key` is structural (never an attribute) and `vars`
 * becomes `style`. Booleans are present with an empty value when true and absent otherwise.
 */

/** HTML elements the kit draws (non-void). */
export type HtmlTag =
  | "a" | "abbr" | "article" | "aside" | "b" | "blockquote" | "button" | "caption" | "code" | "dd" | "del" | "details" | "dialog"
  | "div" | "dl" | "dt" | "em" | "fieldset" | "figcaption" | "figure" | "footer" | "h1" | "h2" | "h3" | "h4"
  | "header" | "i" | "kbd" | "label" | "legend" | "li" | "main" | "mark" | "nav" | "ol" | "option" | "p" | "pre"
  | "samp" | "section" | "select" | "small" | "span" | "strong" | "sub" | "summary" | "sup" | "table" | "tbody" | "td"
  | "tfoot" | "th" | "thead" | "time" | "tr" | "ul";

/** Void HTML elements the kit draws (no children, no end tag). */
export type VoidTag = "input" | "br" | "hr" | "wbr";

export const VOID_TAGS: ReadonlySet<Tag> = new Set<Tag>(["input", "br", "hr", "wbr"]);

/** SVG elements the kit draws (icons, the wordmark's drawn parts). */
export type SvgTag = "svg" | "g" | "path" | "rect" | "line" | "polyline" | "circle";

export type Tag = HtmlTag | VoidTag | SvgTag;

export const SVG_TAGS: ReadonlySet<Tag> = new Set<Tag>(["svg", "g", "path", "rect", "line", "polyline", "circle"]);

/** Every attribute an element can carry. `aria-*` and `data-*` are open; the rest is a closed set. */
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
  /** Keyed element: Effect UI keeps its identity across renders. Never drawn as an attribute. */
  readonly key?: string;
  /** Inline custom properties only (`--name`), e.g. `{ "--lines": "30" }`; drawn as `style`. */
  readonly vars?: Readonly<Record<`--${string}`, string>>;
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

/** Attribute names drawn as-is (besides aria-*, data-*). Order here is the order they are written in. */
export const PLAIN_ATTRIBUTES = [
  "class", "id", "href", "role", "tabindex", "type", "scope", "colspan", "lang", "for", "rel", "target", "title",
  "hidden", "open", "datetime", "download", "name", "value", "placeholder", "checked", "selected", "disabled", "required",
  "readonly", "min", "max", "step", "autocomplete", "spellcheck", "inputmode", "autocapitalize", "autocorrect", "enterkeyhint",
  "inert",
] as const;

/** Boolean attributes: present (empty value) when true, absent otherwise. */
export const BOOLEAN_ATTRIBUTES: ReadonlySet<string> = new Set(["hidden", "open", "checked", "selected", "disabled", "required", "readonly", "inert"]);

export const SVG_ATTRIBUTES = [
  "xmlns", "viewBox", "d", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "width", "height", "points", "fill",
  "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "shape-rendering", "vector-effect", "focusable",
] as const;

const STRUCTURAL = new Set(["key", "vars"]);
const PLAIN = new Set<string>(PLAIN_ATTRIBUTES);
const SVG_ONLY = new Set<string>(SVG_ATTRIBUTES);

const DANGEROUS_SCHEME = /^\s*(javascript|vbscript)\s*:/i;

/** Throws on an unknown attribute, an SVG attribute on an HTML tag, a script URL or a malformed custom property. */
export const checkAttributes = (tag: Tag, attrs: Attrs): void => {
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
  if (attrs.vars !== undefined) {
    for (const name of Object.keys(attrs.vars)) {
      if (!/^--[a-z][a-z0-9-]*$/.test(name)) throw new Error(`[ui] <${tag}> vars key "${name}" is not a custom property`);
    }
  }
};

/** `vars` as a `style` declaration list (`--a:1;--b:2`), or undefined. */
const styleOf = (attrs: Attrs): string | undefined => {
  if (attrs.vars === undefined) return undefined;
  const entries = Object.entries(attrs.vars);
  return entries.length === 0 ? undefined : entries.map(([name, value]) => `${name}:${value}`).join(";");
};

/**
 * The DOM attributes of an element after `checkAttributes`, in a fixed order: plain attributes, SVG
 * attributes, aria-*, data-*, style. `key` is structural and never appears; a boolean attribute that
 * is present has the value `""`.
 */
export const attributesOf = (tag: Tag, attrs: Attrs): Record<string, string> => {
  checkAttributes(tag, attrs);
  const out: Record<string, string> = {};
  for (const name of PLAIN_ATTRIBUTES) {
    const value = attrs[name];
    if (value === undefined || (name === "class" && value === "")) continue;
    if (name === "download") {
      if (value === true) out[name] = "";
      else if (typeof value === "string") out[name] = value;
      continue;
    }
    if (BOOLEAN_ATTRIBUTES.has(name)) {
      if (value === true) out[name] = "";
      continue;
    }
    out[name] = String(value);
  }
  for (const name of SVG_ATTRIBUTES) {
    const value = attrs[name];
    if (value !== undefined) out[name] = value;
  }
  const rest = Object.keys(attrs);
  for (const prefix of ["aria-", "data-"] as const) {
    for (const name of rest.filter((candidate) => candidate.startsWith(prefix))) {
      const value = attrs[name as `${typeof prefix}${string}`];
      if (value !== undefined) out[name] = value;
    }
  }
  const style = styleOf(attrs);
  if (style !== undefined) out.style = style;
  return out;
};
