/**
 * The shell's slice of the UI kit: what App, Shell, failure boundaries, Button and MenuDrawer draw.
 * Kept separate from `kit.ts` so the entry chunk never pulls the syntax highlighter (`ui/highlight.ts`),
 * `CopyButton` / `Clipboard`, `TrackOverflow`, tables or code blocks into every route (including 404).
 * `kitFor(h)` in `kit.ts` extends this with the full `SiteKit`.
 */
import type { Renderer } from "effect/ui";
import type { Html } from "effect/ui/html";

import { cx } from "../../ui/cx.ts";
import { VOID_TAGS, attributesOf, type Attrs, type Tag } from "./attributes.ts";
import {
  INLINE_CODE_WRAP_AT,
  type CellOptions,
  type Child,
  type DetailsOptions,
  type HeadingOptions,
  type IconName,
  type LinkOptions,
  type Node,
} from "./kit/options.ts";
import { type CodeRun, codeRuns, isExternalHref, isSiteFile } from "./kit/rules.ts";

export { INLINE_CODE_WRAP_AT, STATUS_REGION_ID } from "./kit/options.ts";
export type { Attrs, Child, IconName, Node, Tag };

/** The minimal kit the shell, failure fallbacks, Button and MenuDrawer use. `SiteKit` extends this. */
export interface ShellKit<M = any> {
  readonly el: (tag: Tag, attrs?: Attrs, children?: ReadonlyArray<Child<M>>) => Node<M>;
  readonly icon: (name: IconName, className?: string) => Node<M>;
  readonly srOnly: (children: ReadonlyArray<Child<M>>, as?: "span" | "p" | "h2" | "h3", attrs?: Attrs) => Node<M>;
  readonly skipLink: (target?: string, label?: string) => Node<M>;
  readonly liveRegion: (opts: { readonly id: string; readonly politeness?: "polite" | "assertive" }) => Node<M>;
  readonly cell: (opts: CellOptions, children: ReadonlyArray<Child<M>>) => Node<M>;
  readonly actions: (children: ReadonlyArray<Child<M>>, attrs?: Attrs) => Node<M>;
  readonly heading: (level: 1 | 2 | 3 | 4, children: ReadonlyArray<Child<M>>, opts?: HeadingOptions) => Node<M>;
  readonly lead: (children: ReadonlyArray<Child<M>>, attrs?: Attrs) => Node<M>;
  readonly codePieces: (value: string, breakAfter: string) => ReadonlyArray<Child<M>>;
  readonly code: (value: string) => Node<M>;
  readonly tlaPlus: () => Node<M>;
  readonly withTlaPlus: (value: string, opts?: { readonly plain?: boolean }) => ReadonlyArray<Child<M>>;
  readonly link: (opts: LinkOptions<M>) => Node<M>;
  readonly details: (opts: DetailsOptions<M>, children: ReadonlyArray<Child<M>>) => Node<M>;
}

/** A built element's builder, for the chains only Effect UI has. */
interface Chain<M> {
  ref(ref: Renderer.Ref<HTMLHeadingElement>): Node<M>;
}

export interface KitBuilder {
  attrs(attributes: Readonly<Record<string, string | undefined>>): KitBuilder;
  key(key: string): KitBuilder;
  onMount(mount: unknown): KitBuilder;
  children(...inputs: ReadonlyArray<unknown>): KitBuilder;
}

export const flatten = <M>(children: ReadonlyArray<Child<M>>, out: Array<Child<M>>): Array<Child<M>> => {
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === "") continue;
    if (Array.isArray(child)) flatten(child as ReadonlyArray<Child<M>>, out);
    else out.push(child);
  }
  return out;
};

/**
 * The kit's lists (`k.withTlaPlus(…)`, a panel's children: nested, with `null` and `false` for nothing) as
 * a flat array of Effect UI children, e.g. to return from a Markdown view override or pass to `.children(...)`.
 */
export const childrenOf = <M>(kids: ReadonlyArray<Child<M>>): Array<Child<M>> => flatten(kids, []);

const ICON_PATHS: Readonly<Record<IconName, ReadonlyArray<string>>> = {
  copy: ["M5.5 5.5h8v8h-8z", "M10.5 3.5v-1h-8v8h1"],
  check: ["M3 8.5 6.5 12 13 4.5"],
  external: ["M5 11 11 5", "M6 4.5h5.5V10"],
  sun: ["M8 10.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z", "M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.06 1.06M11.54 11.54l1.06 1.06M3.4 12.6l1.06-1.06M11.54 4.46l1.06-1.06"],
  moon: ["M13.5 9.6A5.5 5.5 0 0 1 6.4 2.5a5.5 5.5 0 1 0 7.1 7.1Z"],
  search: ["M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z", "m10.25 10.25 3.25 3.25"],
  menu: ["M2 4.5h12M2 8h12M2 11.5h12"],
  close: ["M3.5 3.5l9 9M12.5 3.5l-9 9"],
};

export interface ShellKitOptions {
  readonly decorate?: (attrs: Attrs, builder: KitBuilder) => KitBuilder;
}

/** The shell's kit over `h`. Cheap: call it at the top of a view. */
export const shellKitFor = <M>(h: Html.H<M>, options?: ShellKitOptions): ShellKit<M> => {
  // Fenced cast: the tag is chosen at runtime, so Effect UI's per-tag attribute typing cannot follow it.
  const builders = h as unknown as Record<string, KitBuilder | undefined>;
  const decorate = options?.decorate;

  const el = (tag: Tag, attrs: Attrs = {}, children: ReadonlyArray<Child<M>> = []): Node<M> => {
    const start = builders[tag];
    if (start === undefined) throw new Error(`[ui/kit] Effect UI's h has no builder for <${tag}>`);
    let builder = start.attrs(attributesOf(tag, attrs));
    if (attrs.key !== undefined) builder = builder.key(attrs.key);
    if (decorate !== undefined) builder = decorate(attrs, builder);
    const kids = flatten(children, []);
    if (VOID_TAGS.has(tag)) {
      if (kids.length > 0) throw new Error(`[ui] <${tag}> is a void element and cannot have children`);
      return builder as unknown as Node<M>;
    }
    return builder.children(...kids) as unknown as Node<M>;
  };

  const icon = (name: IconName, className?: string): Node<M> =>
    el(
      "svg",
      {
        class: cx("ui-icon", `ui-icon--${name}`, className),
        viewBox: "0 0 16 16",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1",
        "stroke-linecap": name === "copy" || name === "menu" ? "square" : "round",
        "stroke-linejoin": "round",
        "aria-hidden": "true",
        focusable: "false",
      },
      ICON_PATHS[name].map((d) => el("path", { d, "vector-effect": "non-scaling-stroke" })),
    );

  const srOnly = (children: ReadonlyArray<Child<M>>, as: "span" | "p" | "h2" | "h3" = "span", attrs: Attrs = {}): Node<M> =>
    el(as, { ...attrs, class: cx("sr-only", attrs.class) }, children);

  const skipLink = (target = "#page-host", label = "Skip to content"): Node<M> => el("a", { class: "ui-skip", href: target }, [label]);

  const liveRegion = (opts: { readonly id: string; readonly politeness?: "polite" | "assertive" }): Node<M> =>
    el("div", {
      id: opts.id,
      class: "sr-only",
      role: opts.politeness === "assertive" ? "alert" : "status",
      "aria-live": opts.politeness ?? "polite",
      "aria-atomic": "true",
    });

  const cell = (opts: CellOptions, children: ReadonlyArray<Child<M>>): Node<M> => {
    const as = opts.as ?? "div";
    if (as === "section" && opts.labelledBy === undefined && opts.label === undefined) {
      throw new Error('[ui] cell({ as: "section" }) needs labelledBy (its heading\'s id) or label');
    }
    return el(
      as,
      {
        class: cx(
          "cell",
          opts.tone === "panel" && "cell--panel",
          opts.tone === "ink" && "cell--ink",
          opts.pad === "tight" && "cell--tight",
          opts.pad === "flush" && "cell--flush",
          opts.span !== undefined && `span-${opts.span}`,
          opts.class,
        ),
        ...(opts.id !== undefined ? { id: opts.id } : {}),
        ...(opts.labelledBy !== undefined ? { "aria-labelledby": opts.labelledBy } : {}),
        ...(opts.label !== undefined ? { "aria-label": opts.label } : {}),
      },
      children,
    );
  };

  const actions = (children: ReadonlyArray<Child<M>>, attrs: Attrs = {}): Node<M> => el("div", { ...attrs, class: cx("ui-actions", attrs.class) }, children);

  const heading = (level: 1 | 2 | 3 | 4, children: ReadonlyArray<Child<M>>, opts: HeadingOptions = {}): Node<M> => {
    const size = opts.size ?? (level === 1 ? "h1" : level === 2 ? "h2" : "h3");
    const node = el(`h${level}`, { class: cx(`ui-${size}`, opts.class), ...(opts.id !== undefined ? { id: opts.id } : {}), ...(opts.tabIndex !== undefined ? { tabindex: opts.tabIndex } : {}) }, [
      ...children,
      opts.second !== undefined ? [" ", el("span", { class: "ui-heading-second" }, [opts.second])] : null,
    ]);
    // Fenced cast: the kit's element is an Effect UI builder, which chains `ref` at any stage.
    return opts.ref === undefined ? node : (node as unknown as Chain<M>).ref(opts.ref);
  };

  const lead = (children: ReadonlyArray<Child<M>>, attrs: Attrs = {}): Node<M> => el("p", { ...attrs, class: cx("ui-lead", attrs.class) }, children);

  const runNode = (run: CodeRun): Child<M> => {
    if (run.kind === "space") return run.text;
    if (run.kind === "wbr") return el("wbr");
    return el("span", { class: run.long ? "ui-code-piece ui-code-piece--long" : "ui-code-piece" }, [run.text]);
  };
  const codePieces = (value: string, breakAfter: string): ReadonlyArray<Child<M>> => codeRuns(value, breakAfter).map(runNode);

  const code = (value: string): Node<M> =>
    value.length > INLINE_CODE_WRAP_AT
      ? el("code", { class: "ui-inline-code ui-inline-code--long" }, codePieces(value, "/=,"))
      : el("code", { class: "ui-inline-code" }, [value]);

  const tlaPlus = (): Node<M> => el("span", { class: "ui-tlaplus" }, ["TLA", el("sup", {}, ["+"])]);

  const withTlaPlus = (value: string, opts: { readonly plain?: boolean } = {}): ReadonlyArray<Child<M>> =>
    value
      // `plain: true` also takes "TLA+" written with an ordinary plus (not inside a longer word).
      .split(opts.plain === true ? /TLA⁺|TLA\+(?![\w+])/ : /TLA⁺/)
      .flatMap((part, index): ReadonlyArray<Child<M>> => (index === 0 ? [part] : [tlaPlus(), part]))
      .filter((part) => part !== "");

  const link = (opts: LinkOptions<M>): Node<M> => {
    const external = opts.external ?? isExternalHref(opts.href);
    const labelNodes: ReadonlyArray<Child<M>> = typeof opts.label === "string" ? [opts.label] : opts.label;
    return el(
      "a",
      {
        class: cx("ui-link", external && "ui-link--external", opts.class),
        href: opts.href,
        ...(external ? { rel: "noopener" } : isSiteFile(opts.href) && opts.download === undefined ? { rel: "external" } : {}),
        ...(opts.current === true ? { "aria-current": "page" } : {}),
        ...(opts.download !== undefined ? { download: opts.download } : {}),
      },
      [...labelNodes, external ? icon("external", "ui-ext") : null, external && opts.saysExternal !== true ? srOnly([" (external)"]) : null],
    );
  };

  const details = (opts: DetailsOptions<M>, children: ReadonlyArray<Child<M>>): Node<M> => {
    const summary = el("summary", { class: "ui-details-summary" }, [el("span", {}, [opts.summary]), el("span", { class: "ui-details-mark", "aria-hidden": "true" })]);
    const body = el("div", { class: "ui-details-body ui-flow" }, children);
    const { onToggle } = opts;
    if (onToggle === undefined) return el("details", { class: cx("ui-details", opts.class), ...(opts.open === true ? { open: true } : {}) }, [summary, body]);
    return h.details
      .attrs({ class: cx("ui-details", opts.class) })
      .open(opts.open === true)
      .on("toggle", ({ open }) => onToggle(open))
      .children(summary, body);
  };

  return { el, icon, srOnly, skipLink, liveRegion, cell, actions, heading, lead, codePieces, code, tlaPlus, withTlaPlus, link, details };
};
