/**
 * SPIKE (t3/tiger-site-foldkit-spike): renders a ui tree (tree.ts) through Effect UI's `h`
 * (`effect/ui/html`), so a page can move to Effect UI one interactive part at a time while its
 * static sections keep coming from the tree kit.
 *
 *   view: (h, model) => fromTree(h, downloadsTree(), (node, recurse) => isCommandRow(node) ? CommandRow(h, ...) : undefined)
 *
 * Every attribute goes through `resolveAttributes` (the order and meaning `toHtml` uses), so a static
 * section renders the same markup in both renderers. What Effect UI cannot express throws:
 * - `inner: trusted(html)`: Effect UI has no raw-HTML escape hatch (no innerHTML anywhere in
 *   effect/dist/ui). A figure card is drawn by a mount, or spliced into a custom element host.
 * - `on.click` / `on.input` / `on.change`: the tree's declared actions belong to behaviors.ts or
 *   Foldkit. In Effect UI an interactive part is a component or a kit part, so `swap` must replace
 *   the node before the bridge sees its action.
 */
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { resolveAttributes, type UiElement, type UiNode } from "./tree.ts";

/** An Effect UI child (element builder, element or text). */
export type EffectChild<M> = View.Input<M, any>;

/** Returns a replacement for a tree element, or undefined to render it through the bridge. */
export type Swap<M> = (node: UiElement, recurse: (child: UiNode) => EffectChild<M>) => EffectChild<M> | undefined;

interface DynamicBuilder {
  attrs(attributes: Readonly<Record<string, string | undefined>>): DynamicBuilder;
  key(key: string): DynamicBuilder;
  children(...inputs: ReadonlyArray<unknown>): DynamicBuilder;
}

/** `h.svgText` is SVG `<text>`; every other tag the tree kit knows has a builder of its own name. */
const builderFor = <M>(h: Html.H<M>, tag: string): DynamicBuilder => {
  // Fenced cast: the tree kit's `Tag` union is a subset of Effect UI's HTML and SVG vocabulary, and the
  // per-tag attribute typing cannot follow a tag chosen at runtime.
  const builder = (h as unknown as Record<string, DynamicBuilder | undefined>)[tag];
  if (builder === undefined) throw new Error(`[ui/effect] Effect UI's h has no builder for <${tag}>`);
  return builder;
};

/** Renders a tree node (and its subtree) as Effect UI view input. */
export const fromTree = <M>(h: Html.H<M>, node: UiNode, swap?: Swap<M>): EffectChild<M> => {
  const recurse = (child: UiNode): EffectChild<M> => fromTree(h, child, swap);
  if (node.kind === "text") return node.text;
  const swapped = swap?.(node, recurse);
  if (swapped !== undefined) return swapped;
  if (node.attrs.inner !== undefined) {
    throw new Error(`[ui/effect] <${node.tag}> carries trusted inner markup, which Effect UI cannot render; swap it for a component or a mount`);
  }
  if (node.attrs.on !== undefined) {
    throw new Error(`[ui/effect] <${node.tag}> declares an action (${JSON.stringify(node.attrs.on)}); swap it for an Effect UI part`);
  }
  const attributes: Record<string, string> = {};
  for (const attribute of resolveAttributes(node)) attributes[attribute.name] = attribute.value === true ? "" : attribute.value;
  let builder = builderFor(h, node.tag).attrs(attributes);
  if (node.attrs.key !== undefined) builder = builder.key(node.attrs.key);
  return builder.children(...node.children.map(recurse)) as unknown as EffectChild<M>;
};
