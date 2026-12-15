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
import { View, type Command, type Renderer } from "effect/ui";
import type { Html } from "effect/ui/html";

import { makeKit, type Kid, type Kit } from "../../ui/kit.ts";
import { VOID_TAGS, cx, el as treeEl, resolveAttributes, type Attrs, type Tag } from "../../ui/tree.ts";
import { CopyButton } from "./CopyButton.ts";
import { TrackOverflow } from "./TrackOverflow.ts";

/**
 * What a kit child may require: only what the runtime gives every instance (its Scope, refs, the query
 * cache), which components drop from their requirements, so it never needs providing. A kit headless
 * part (`Tabs`) needs Scope. A child that needs one of the app's services is still a compile error.
 */
type Provided = Command.FrameworkService;

/**
 * What the Effect UI kit builds for a component whose Messages are `M`: an element a view can return as
 * it is, and a Markdown view override too (those want `Content<M, never>`). Its children's framework
 * requirements are not carried up: the runtime provides them wherever the element renders.
 */
export type Node<M = any> = View.Content<M, never>;
/** What its elements take as children: any Effect UI view input (text, nothing, lists). */
export type Child<M = any> = View.Input<M, Provided>;
type BaseKit<M> = Kit<Node<M>, Child<M>>;

/**
 * The kit a view of a component with Messages `M` gets from `kitFor(h)`: the generic kit, plus what only
 * Effect UI has. It is still a `Kit`, so content written once over the kit takes it.
 * - `heading(…, { ref })`: a Command reaches the heading (`HtmlCommand.focus(ref, …)`; give it `tabIndex: -1`).
 * - `details({ open, onToggle })`: the Model owns `open`; the browser's toggle comes back as `onToggle(open)`.
 *   Without `onToggle` it stays the native, uncontrolled disclosure.
 */
export interface SiteKit<M = any> extends Omit<BaseKit<M>, "heading" | "details"> {
  readonly heading: (
    level: 1 | 2 | 3 | 4,
    children: ReadonlyArray<Kid<Child<M>>>,
    opts?: Parameters<BaseKit<M>["heading"]>[2] & { readonly ref?: Renderer.Ref<HTMLHeadingElement> },
  ) => Node<M>;
  readonly details: (
    opts: Parameters<BaseKit<M>["details"]>[0] & { readonly onToggle?: (open: boolean) => M },
    children: ReadonlyArray<Kid<Child<M>>>,
  ) => Node<M>;
}

/** A built element's builder, for the chains only Effect UI has. */
interface Chain<M> {
  ref(ref: Renderer.Ref<HTMLHeadingElement>): Node<M>;
}

/**
 * The kit's lists (`k.withTlaPlus(…)`, a panel's `Kid`s: nested, with `null` and `false` for nothing) as
 * Effect UI children, e.g. to return from a Markdown view override or pass to `.children(...)`.
 */
export const childrenOf = <M>(kids: ReadonlyArray<Kid<Child<M>>>): Array<Child<M>> =>
  kids.flatMap((kid): Array<Child<M>> => (kid === null || kid === undefined || kid === false || kid === "" ? [] : Array.isArray(kid) ? childrenOf<M>(kid) : [kid as Child<M>]));

interface Builder {
  attrs(attributes: Readonly<Record<string, string | undefined>>): Builder;
  key(key: string): Builder;
  onMount(mount: unknown): Builder;
  children(...inputs: ReadonlyArray<unknown>): Builder;
}

const flatten = (children: ReadonlyArray<Kid<Child>>, out: Array<Child>): Array<Child> => {
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === "") continue;
    if (Array.isArray(child)) flatten(child as ReadonlyArray<Kid<Child>>, out);
    else out.push(child as Child);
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

const textOfKids = (children: ReadonlyArray<Kid<Child>>): string =>
  flatten(children, [])
    .map((child) => (typeof child === "string" ? child : View.textOf(View.toNode(child as View.Content<any, any>))))
    .join("");

/** The kit over `h`. Cheap: call it at the top of a view. */
export const kitFor = <M>(h: Html.H<M>): SiteKit<M> => {
  // A copy button is a child component keyed by its label; one view may show the same command twice
  // (two tabs end with the same next step), so repeats are numbered in render order.
  const copies = new Map<string, number>();
  const copyKey = (label: string): string => {
    const seen = (copies.get(label) ?? 0) + 1;
    copies.set(label, seen);
    return seen === 1 ? label : `${label}#${seen}`;
  };
  const base = makeKit<Node<M>, Child<M>>({
    el: (tag, attrs = {}, children = []) => {
      // Fenced cast: the tag is chosen at runtime, so Effect UI's per-tag attribute typing cannot follow it.
      const builders = h as unknown as Record<string, Builder | undefined>;
      const start = builders[tag];
      if (start === undefined) throw new Error(`[ui/kit] Effect UI's h has no builder for <${tag}>`);
      let builder = start.attrs(attributesOf(tag, attrs));
      if (attrs.key !== undefined) builder = builder.key(attrs.key);
      if (attrs["data-scroll-region"] !== undefined) builder = builder.onMount(TrackOverflow({ region: true }));
      else if (attrs.role === "tablist") builder = builder.onMount(TrackOverflow({ region: false }));
      if (VOID_TAGS.has(tag)) return builder as unknown as Node<M>;
      return builder.children(...flatten(children, [])) as unknown as Node<M>;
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
      }) as unknown as Node<M>,
  });
  return {
    ...base,
    heading: (level, children, opts = {}) => {
      const { ref, ...rest } = opts;
      const node = base.heading(level, children, rest);
      // Fenced cast: the kit's element is an Effect UI builder, which chains `ref` at any stage.
      return ref === undefined ? node : (node as unknown as Chain<M>).ref(ref);
    },
    details: (opts, children) => {
      const { onToggle, ...rest } = opts;
      if (onToggle === undefined) return base.details(rest, children);
      return h.details
        .attrs({ class: cx("ui-details", opts.class) })
        .open(opts.open === true)
        .on("toggle", ({ open }) => onToggle(open))
        .children(
          base.el("summary", { class: "ui-details-summary" }, [base.el("span", {}, [opts.summary]), base.el("span", { class: "ui-details-mark", "aria-hidden": "true" })]),
          base.el("div", { class: "ui-details-body ui-flow" }, children),
        );
    },
  };
};
