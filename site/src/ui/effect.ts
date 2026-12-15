/**
 * Renders a ui tree (tree.ts) through Effect UI's `h` (`effect/ui/html`), so a page can move to
 * Effect UI one interactive part at a time while its static sections keep coming from the tree kit.
 *
 *   view: (h) => fromTree(h, downloadsTree(), {
 *     swap: (node, recurse) => isCopyButton(node) ? CopyButton.render(h, ...) : undefined,
 *     decorate: (node, builder) => node.attrs["data-scroll-region"] !== undefined ? builder.onMount(TrackOverflow(...)) : builder,
 *   })
 *
 * Every attribute goes through `resolveAttributes` (the order and meaning `toHtml` uses), so a static
 * section renders the same markup in both renderers. What Effect UI cannot express throws:
 * - `inner: trusted(html)`: Effect UI has no raw-HTML escape hatch (no innerHTML anywhere in
 *   effect/dist/ui). A figure card goes in a custom-element host the server fills (src/components/ui/README.md).
 * - `on.click` / `on.input` / `on.change`: the tree's declared actions belong to behaviors.ts or
 *   Foldkit. In Effect UI an interactive part is a component or a kit part, so `swap` replaces the node
 *   before the bridge sees its action.
 */
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { VOID_TAGS, resolveAttributes, type UiElement, type UiNode } from "./tree.ts";

/** An Effect UI child (element builder, element or text). */
export type EffectChild<M> = View.Input<M, any>;

/** The builder the bridge made for a tree element, before its children (attributes and a mount may be added). */
export interface TreeBuilder {
  attrs(attributes: Readonly<Record<string, string | undefined>>): TreeBuilder;
  key(key: string): TreeBuilder;
  onMount(mount: unknown): TreeBuilder;
  children(...inputs: ReadonlyArray<unknown>): TreeBuilder;
}

export interface FromTreeOptions<M> {
  /** A replacement for a tree element (a component, a kit part), or undefined to render it through the bridge. */
  readonly swap?: (node: UiElement, recurse: (child: UiNode) => EffectChild<M>) => EffectChild<M> | undefined;
  /** Adds to the builder of a bridged element (a mount), before its children. */
  readonly decorate?: (node: UiElement, builder: TreeBuilder) => TreeBuilder;
}

const builderFor = <M>(h: Html.H<M>, tag: string): TreeBuilder => {
  // Fenced cast: the tree kit's `Tag` union is a subset of Effect UI's HTML and SVG vocabulary, and the
  // per-tag attribute typing cannot follow a tag chosen at runtime.
  const builder = (h as unknown as Record<string, TreeBuilder | undefined>)[tag];
  if (builder === undefined) throw new Error(`[ui/effect] Effect UI's h has no builder for <${tag}>`);
  return builder;
};

/** The DOM attributes of a tree element, as Effect UI attributes (a boolean attribute is ""). */
export const effectAttributes = (node: UiElement): Record<string, string> => {
  const attributes: Record<string, string> = {};
  for (const attribute of resolveAttributes(node)) attributes[attribute.name] = attribute.value === true ? "" : attribute.value;
  return attributes;
};

/** Renders a tree node (and its subtree) as Effect UI view input. */
export const fromTree = <M>(h: Html.H<M>, node: UiNode, options: FromTreeOptions<M> = {}): EffectChild<M> => {
  const recurse = (child: UiNode): EffectChild<M> => fromTree(h, child, options);
  if (node.kind === "text") return node.text;
  const swapped = options.swap?.(node, recurse);
  if (swapped !== undefined) return swapped;
  if (node.attrs.inner !== undefined) {
    throw new Error(`[ui/effect] <${node.tag}> carries trusted inner markup, which Effect UI cannot render; swap it for a component or a custom-element host`);
  }
  if (node.attrs.on !== undefined) {
    throw new Error(`[ui/effect] <${node.tag}> declares an action (${JSON.stringify(node.attrs.on)}); swap it for an Effect UI part`);
  }
  let builder = builderFor(h, node.tag).attrs(effectAttributes(node));
  if (node.attrs.key !== undefined) builder = builder.key(node.attrs.key);
  if (options.decorate !== undefined) builder = options.decorate(node, builder);
  if (VOID_TAGS.has(node.tag)) return builder as unknown as EffectChild<M>;
  return builder.children(...node.children.map(recurse)) as unknown as EffectChild<M>;
};
