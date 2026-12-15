/**
 * Renders a ui tree (tree.ts) through Foldkit's HtmlBuilder, so a Foldkit view
 * and the Worker's `toHtml` output are the same markup by construction.
 *
 *   h.div([h.Class("page")], [toFoldkit(h, hero)])
 *   toFoldkit(h, node, (name, arg) => Message.Clicked({ name, arg }))
 *   toFoldkit(h, figureHost, { mount: (name) => name === "figure:lease" ? h.OnMount(MountLease()) : fail(name) })
 *
 * Every attribute in tree.ts `Attrs` maps onto a typed Foldkit constructor
 * (class, id, href, ...); `aria-*` go through `h.Attribute`, `data-*` through
 * `h.DataAttribute`, `vars` through `h.Style`. SVG elements take raw
 * attributes (Foldkit's own rule for foreign content). Anything unmapped throws.
 *
 * Actions: `on.click` always renders `data-action`/`data-action-arg` (so
 * behaviors.ts delegation sees the same markup as the Worker's HTML). Actions
 * in BEHAVIOR_ACTIONS are handled by delegation only; any other action needs
 * `onAction`, which must return a Message (attached with `h.OnClick`).
 *
 * Imperative widgets: an element with `data-mount` and a `key` is a host; the
 * caller's `mount(name)` returns the `h.OnMount(...)` attribute for it, or
 * null when the page mounts it another way. A host with no handler throws.
 */
import type { Attribute, Html, HtmlBuilder } from "foldkit/html";

import { BEHAVIOR_ACTIONS, SVG_TAGS, VOID_TAGS, type UiElement, type UiNode } from "./tree.ts";

export type OnAction<Message> = (name: string, arg: string) => Message;

export interface FoldkitHandlers<Message> {
  readonly action?: OnAction<Message>;
  /** Attribute for a `data-mount` host (usually `h.OnMount(MountX())`), or null to leave it to the page. */
  readonly mount?: (name: string, node: UiElement) => Attribute<Message> | null;
}

type Child = Html | string;

const plainAttributes = <Message>(h: HtmlBuilder<Message>, node: UiElement, out: Array<Attribute<Message>>): void => {
  const a = node.attrs;
  if (a.class !== undefined && a.class !== "") out.push(h.Class(a.class));
  if (a.id !== undefined) out.push(h.Id(a.id));
  if (a.href !== undefined) out.push(h.Href(a.href));
  if (a.role !== undefined) out.push(h.Role(a.role));
  if (a.tabindex !== undefined) out.push(h.Tabindex(a.tabindex));
  if (a.type !== undefined) out.push(h.Type(a.type));
  if (a.scope !== undefined) out.push(h.Scope(a.scope));
  if (a.colspan !== undefined) out.push(h.Colspan(a.colspan));
  if (a.lang !== undefined) out.push(h.Lang(a.lang));
  if (a.for !== undefined) out.push(h.For(a.for));
  if (a.rel !== undefined) out.push(h.Rel(a.rel));
  if (a.target !== undefined) out.push(h.Target(a.target));
  if (a.title !== undefined) out.push(h.Title(a.title));
  if (a.hidden === true) out.push(h.Hidden(true));
  if (a.open === true) out.push(h.Open(true));
  if (a.datetime !== undefined) out.push(h.Datetime(a.datetime));
  if (a.download === true) out.push(h.Attribute("download", ""));
  else if (typeof a.download === "string") out.push(h.Attribute("download", a.download));
  if (a.name !== undefined) out.push(h.Name(a.name));
  if (a.value !== undefined) out.push(h.Value(a.value));
  if (a.placeholder !== undefined) out.push(h.Placeholder(a.placeholder));
  if (a.checked === true) out.push(h.Checked(true));
  if (a.selected === true) out.push(h.Selected(true));
  if (a.disabled === true) out.push(h.Disabled(true));
  if (a.required === true) out.push(h.Required(true));
  if (a.readonly === true) out.push(h.Readonly(true));
  if (a.min !== undefined) out.push(h.Min(a.min));
  if (a.max !== undefined) out.push(h.Max(a.max));
  if (a.step !== undefined) out.push(h.Step(a.step));
  if (a.autocomplete !== undefined) out.push(h.Autocomplete(a.autocomplete));
  if (a.spellcheck !== undefined) out.push(h.Spellcheck(a.spellcheck === "true"));
  if (a.inputmode !== undefined) out.push(h.Attribute("inputmode", a.inputmode));
  if (a.autocapitalize !== undefined) out.push(h.Autocapitalize(a.autocapitalize));
  if (a.autocorrect !== undefined) out.push(h.Autocorrect(a.autocorrect));
  if (a.enterkeyhint !== undefined) out.push(h.EnterKeyHint(a.enterkeyhint));
  if (a.inert === true) out.push(h.Inert(true));
};

/** On SVG, Foldkit wants raw attributes for everything but class (foreign elements have no HTML properties). */
const SVG_RAW = [
  "id", "role", "xmlns", "viewBox", "d", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "width", "height", "points",
  "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "shape-rendering", "vector-effect", "focusable",
] as const;

const SVG_FORBIDDEN = [
  "href", "tabindex", "type", "scope", "colspan", "lang", "for", "rel", "target", "title", "hidden", "open", "datetime",
  "download", "name", "value", "placeholder", "checked", "selected", "disabled", "required", "readonly", "min", "max", "step",
  "autocomplete", "spellcheck", "inputmode", "autocapitalize", "autocorrect", "enterkeyhint", "inert",
] as const;

const svgAttributes = <Message>(h: HtmlBuilder<Message>, node: UiElement, out: Array<Attribute<Message>>): void => {
  const a = node.attrs;
  for (const name of SVG_FORBIDDEN) {
    if (a[name] !== undefined) throw new Error(`[ui/foldkit] <${node.tag}> (SVG) cannot take "${name}"`);
  }
  if (a.class !== undefined && a.class !== "") out.push(h.Class(a.class));
  for (const name of SVG_RAW) {
    const value = a[name];
    if (value !== undefined) out.push(h.Attribute(name, value));
  }
};

const openAttributes = <Message>(h: HtmlBuilder<Message>, node: UiElement, out: Array<Attribute<Message>>): void => {
  const a = node.attrs;
  const names = Object.keys(a);
  for (const name of names) {
    if (!name.startsWith("aria-")) continue;
    const value = a[name as `aria-${string}`];
    if (value !== undefined) out.push(h.Attribute(name, value));
  }
  for (const name of names) {
    if (!name.startsWith("data-")) continue;
    const value = a[name as `data-${string}`];
    if (value !== undefined) out.push(h.DataAttribute(name.slice("data-".length), value));
  }
};

const attributesOf = <Message>(h: HtmlBuilder<Message>, node: UiElement, handlers: FoldkitHandlers<Message>): Array<Attribute<Message>> => {
  const out: Array<Attribute<Message>> = [];
  if (SVG_TAGS.has(node.tag)) svgAttributes(h, node, out);
  else plainAttributes(h, node, out);
  openAttributes(h, node, out);

  const click = node.attrs.on?.click;
  if (click !== undefined) {
    const [name, arg] = click;
    out.push(h.DataAttribute("action", name), h.DataAttribute("action-arg", arg));
    if (!BEHAVIOR_ACTIONS.has(name)) {
      if (handlers.action === undefined) {
        throw new Error(`[ui/foldkit] <${node.tag}> declares action "${name}" but toFoldkit got no action handler`);
      }
      out.push(h.OnClick(handlers.action(name, arg)));
    }
  }

  const needAction = (event: string, name: string): OnAction<Message> => {
    if (handlers.action === undefined) {
      throw new Error(`[ui/foldkit] <${node.tag}> declares on.${event} "${name}" but toFoldkit got no action handler`);
    }
    return handlers.action;
  };
  const input = node.attrs.on?.input;
  if (input !== undefined) {
    const action = needAction("input", input);
    out.push(h.OnInput((value) => action(input, value)));
  }
  const change = node.attrs.on?.change;
  if (change !== undefined) {
    const action = needAction("change", change);
    out.push(h.OnChange((value) => action(change, value)));
  }

  const vars = node.attrs.vars;
  if (vars !== undefined && Object.keys(vars).length > 0) out.push(h.Style({ ...vars }));

  if (node.attrs.inner !== undefined) out.push(h.InnerHTML(node.attrs.inner.html));

  const mountName = node.attrs["data-mount"];
  if (mountName !== undefined) {
    if (node.attrs.key === undefined) throw new Error(`[ui/foldkit] data-mount="${mountName}" host needs a key`);
    if (handlers.mount === undefined) throw new Error(`[ui/foldkit] data-mount="${mountName}" host but toFoldkit got no mount handler`);
    const mount = handlers.mount(mountName, node);
    if (mount !== null) out.push(mount);
  }
  return out;
};

const normalize = <Message>(handlers: OnAction<Message> | FoldkitHandlers<Message> | undefined): FoldkitHandlers<Message> =>
  handlers === undefined ? {} : typeof handlers === "function" ? { action: handlers } : handlers;

/** Renders one node (a text node becomes a string child). */
export const toFoldkit = <Message>(
  h: HtmlBuilder<Message>,
  node: UiNode,
  handlers?: OnAction<Message> | FoldkitHandlers<Message>,
): Child => {
  if (node.kind === "text") return node.text;
  const resolved = normalize(handlers);
  const attributes = attributesOf(h, node, resolved);
  const children = node.attrs.inner !== undefined ? [] : node.children.map((child) => toFoldkit(h, child, resolved));
  if (node.attrs.key !== undefined) return h.keyed(node.tag)(node.attrs.key, attributes, children);
  if (node.tag === "input") return h.input(attributes);
  if (node.tag === "br") return h.br(attributes);
  if (node.tag === "hr") return h.hr(attributes);
  if (node.tag === "wbr") return h.wbr(attributes);
  if (VOID_TAGS.has(node.tag)) throw new Error(`[ui/foldkit] void element <${node.tag}> has no builder mapping`);
  return h[node.tag](attributes, children);
};

/** Renders an element (throws on a text node, for call sites that need `Html`). */
export const toFoldkitElement = <Message>(
  h: HtmlBuilder<Message>,
  node: UiElement,
  handlers?: OnAction<Message> | FoldkitHandlers<Message>,
): Html => {
  const out = toFoldkit(h, node, handlers);
  if (typeof out === "string") throw new Error("[ui/foldkit] expected an element");
  return out;
};

/** Renders a list of nodes. */
export const toFoldkitAll = <Message>(
  h: HtmlBuilder<Message>,
  nodes: ReadonlyArray<UiNode>,
  handlers?: OnAction<Message> | FoldkitHandlers<Message>,
): Array<Child> => nodes.map((node) => toFoldkit(h, node, handlers));
