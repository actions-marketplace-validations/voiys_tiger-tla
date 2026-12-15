/**
 * The site's kit as Effect UI view functions: `kitFor(h)` is `makeKit` (src/ui/kit.ts) over Effect UI's
 * `h`, so every component draws the same markup and classes it always has, now as Effect UI nodes.
 *
 *   view: (h) => {
 *     const k = kitFor(h);
 *     return k.cell({ as: "section", labelledBy: "x" }, [k.col(1, 4, [k.heading(2, ["Install"], { id: "x" })])]);
 *   }
 *
 * - Children are Effect UI children: other kit calls, `h` builders, child components, text.
 * - Interactive parts are Effect UI: every copy button is a `CopyButton` (keyed by its label, repeats
 *   numbered: call `kitFor` once per view and pass `k` down); every
 *   scroll region (`[data-scroll-region]`) and tab row gets the `TrackOverflow` mount. Tabs are `Tabs`
 *   (src/components/ui/Tabs.ts), not this kit's.
 * - Tree-only features throw: an action (`on`: use `Button` from `effect/ui/kit` or a control wrapper)
 *   and `inner` (no raw HTML in Effect UI: use a custom-element host, MIGRATION.md section 5).
 */
import { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { makeKit, type Kid, type Kit } from "../../ui/kit.ts";
import { VOID_TAGS, el as treeEl, resolveAttributes, type Attrs, type Tag } from "../../ui/tree.ts";
import { CopyButton } from "./CopyButton.ts";
import { TrackOverflow } from "./TrackOverflow.ts";

/** What the Effect UI kit builds and takes: Effect UI view input. */
export type Node = View.Input<any, never>;

interface Builder {
  attrs(attributes: Readonly<Record<string, string | undefined>>): Builder;
  key(key: string): Builder;
  onMount(mount: unknown): Builder;
  children(...inputs: ReadonlyArray<unknown>): Builder;
}

const flatten = (children: ReadonlyArray<Kid<Node>>, out: Array<Node>): Array<Node> => {
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === "") continue;
    if (Array.isArray(child)) flatten(child as ReadonlyArray<Kid<Node>>, out);
    else out.push(child as Node);
  }
  return out;
};

/** The attributes of an element, validated and resolved exactly as tree.ts renders them. */
const attributesOf = (tag: Tag, attrs: Attrs): Record<string, string> => {
  if (attrs.on !== undefined) throw new Error(`[ui/kit] <${tag}> declares an action ${JSON.stringify(attrs.on)}: in Effect UI use a component (Button from effect/ui/kit, a control wrapper)`);
  if (attrs.inner !== undefined) throw new Error(`[ui/kit] <${tag}> has trusted inner markup: Effect UI renders no raw HTML (MIGRATION.md section 5)`);
  const checked = treeEl(tag, attrs, []);
  const out: Record<string, string> = {};
  for (const attribute of resolveAttributes(checked)) out[attribute.name] = attribute.value === true ? "" : attribute.value;
  return out;
};

const textOfKids = (children: ReadonlyArray<Kid<Node>>): string =>
  flatten(children, [])
    .map((child) => (typeof child === "string" ? child : View.textOf(View.toNode(child as View.Content<any, any>))))
    .join("");

/** The kit over `h`. Cheap: call it at the top of a view. */
export const kitFor = <M>(h: Html.H<M>): Kit<Node, Node> => {
  // A copy button is a child component keyed by its label; one view may show the same command twice
  // (two tabs end with the same next step), so repeats are numbered in render order.
  const copies = new Map<string, number>();
  const copyKey = (label: string): string => {
    const seen = (copies.get(label) ?? 0) + 1;
    copies.set(label, seen);
    return seen === 1 ? label : `${label}#${seen}`;
  };
  return makeKit<Node, Node>({
    el: (tag, attrs = {}, children = []) => {
      // Fenced cast: the tag is chosen at runtime, so Effect UI's per-tag attribute typing cannot follow it.
      const builders = h as unknown as Record<string, Builder | undefined>;
      const start = builders[tag];
      if (start === undefined) throw new Error(`[ui/kit] Effect UI's h has no builder for <${tag}>`);
      let builder = start.attrs(attributesOf(tag, attrs));
      if (attrs.key !== undefined) builder = builder.key(attrs.key);
      if (attrs["data-scroll-region"] !== undefined) builder = builder.onMount(TrackOverflow({ region: true }));
      else if (attrs.role === "tablist") builder = builder.onMount(TrackOverflow({ region: false }));
      if (VOID_TAGS.has(tag)) return builder as unknown as Node;
      return builder.children(...flatten(children, [])) as unknown as Node;
    },
    textOf: textOfKids,
    classOf: (node) => {
      const candidate = node as { readonly attrs?: Readonly<Record<string, string>>; readonly elementAttrs?: Readonly<Record<string, string>> };
      return candidate.elementAttrs?.class ?? candidate.attrs?.class ?? "";
    },
    copyButton: (opts) =>
      CopyButton(h, {
        key: copyKey(opts.label),
        props: { text: opts.text, label: opts.label, ...(opts.class === undefined ? {} : { className: opts.class }) },
      }) as unknown as Node,
  });
};
