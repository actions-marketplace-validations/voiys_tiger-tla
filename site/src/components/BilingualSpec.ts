/**
 * [ Plain English ⇄ TLA+ ] line-locked spec view, an Effect UI component.
 *
 *   BilingualSpec(h, {
 *     key: "spec",
 *     props: { slug, which: "starter", idBase, activeAction, hoverAction, changedVars, violatedName, flash, staleNotice },
 *     onEmit: { PickedStep: ({ action }) => …, HoveredStep: ({ action }) => … },
 *   })
 *
 * - The spec is named by chapter and version (`slug`, `which`), so the props stay small; the lines
 *   come from the chapter data.
 * - Every row holds both languages of its line; the mode (this component's Model) decides which one
 *   shows, the other is `hidden`, so a screen reader reads one language at a time.
 * - The language switch is the site's `Tabs` over one shared panel, with the file name at the end of
 *   the tab row; the panel is the fixed-height scroll region (BilingualSpec.css, whole lines).
 * - The first row of every step holds a button. The buttons are the kit's vertical `Toolbar`: one tab
 *   stop, Up/Down/Home/End move. Enter or Space, or a click on any row of the step, picks that step.
 * - Highlights arrive as props (the chapter's Model): the step that led here (`data-active`), the step
 *   hovered anywhere (`data-hovered`), the variables it changed (`data-changed`), the broken rule
 *   (`data-violated`, with "Broken" from CSS) and a step that cannot happen now (`data-flash`). A
 *   highlight attribute is written only when it is true, as the served page has none.
 * - When a rule breaks, `RevealLine` scrolls its line into view inside the panel (no motion).
 */
import { Effect, Schema, Stream } from "effect";
import { Component, Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Toolbar } from "effect/ui/kit";

import type { BilingualLine, BilingualSpec as Spec } from "../contracts.ts";
import { kitFor } from "./ui/kit.ts";
import { Tabs } from "./ui/Tabs.ts";
import { highlightLines, type Token } from "../ui/highlight.ts";
import { LEARN_CHAPTERS } from "../pages/learn/chapters/index.ts";
import { inlineWith } from "../pages/learn/content.ts";
import { LEARN_CHAPTER_COPY } from "../pages/learn/copy.ts";
import { ChapterSlug, SpecFlash } from "../pages/learn/schemas.ts";

export const SpecMode = Schema.Literals(["en", "tla"]);
export type SpecMode = typeof SpecMode.Type;

export const MODE_LABEL: Readonly<Record<SpecMode, string>> = LEARN_CHAPTER_COPY.specModes;


export const BilingualSpecProps = Schema.Struct({
  slug: ChapterSlug,
  which: Schema.Literals(["starter", "fixed"]),
  /** Prefix for the ids (tabs, panel, hint): unique on the page. */
  idBase: Schema.String,
  activeAction: Schema.NullOr(Schema.String),
  hoverAction: Schema.NullOr(Schema.String),
  changedVars: Schema.Array(Schema.String),
  violatedName: Schema.NullOr(Schema.String),
  flash: Schema.NullOr(SpecFlash),
  /** When set, the spec shown is not the code being checked; the bar says so in these words. */
  staleNotice: Schema.NullOr(Schema.String),
});
export type BilingualSpecProps = typeof BilingualSpecProps.Type;

export const BilingualSpecModel = Schema.Struct({
  mode: SpecMode,
  /** The step under the pointer or holding focus here, and the rule under the pointer. */
  hoverAction: Schema.NullOr(Schema.String),
  hoverRule: Schema.NullOr(Schema.String),
  focusAction: Schema.NullOr(Schema.String),
});
export type BilingualSpecModel = typeof BilingualSpecModel.Type;

export const BilingualSpecMessage = UiSchema.TaggedEnum({
  SelectedMode: { mode: SpecMode },
  PointedRow: { action: Schema.NullOr(Schema.String), rule: Schema.NullOr(Schema.String) },
  LeftRows: {},
  FocusedStep: { action: Schema.String },
  BlurredStep: { action: Schema.String },
  PressedRow: { action: Schema.String },
});
export type BilingualSpecMessage = typeof BilingualSpecMessage.Type;

export const BilingualSpecEvents = UiSchema.TaggedEnum({
  /** A step was picked (its button, or a click on any row of it). */
  PickedStep: { action: Schema.String },
  /** The step under the pointer or focus changed (`null`: none). */
  HoveredStep: { action: Schema.NullOr(Schema.String) },
});

/** The spec a chapter shows: its starting version or its fix. */
export const specOf = (slug: string, which: "starter" | "fixed"): Spec => {
  const chapter = LEARN_CHAPTERS.find((entry) => entry.slug === slug);
  if (chapter === undefined) throw new Error(`[BilingualSpec] no chapter "${slug}"`);
  return which === "starter" ? chapter.starterSpec : chapter.fixedSpec;
};

/** `Grant("c1")` and `Grant` name the same step. */
const baseAction = (label: string): string => {
  const paren = label.indexOf("(");
  return (paren === -1 ? label : label.slice(0, paren)).trim();
};
export const sameAction = (rowTag: string | undefined, action: string | null | undefined): boolean =>
  rowTag !== undefined && action !== null && action !== undefined && action !== "" && baseAction(rowTag) === baseAction(action);

/** The number of the first line of each step (the row that holds the step button). */
export const stepLeadLines = (spec: Spec): ReadonlySet<number> => {
  const seen = new Set<string>();
  const out = new Set<number>();
  for (const line of spec.lines) {
    if (line.actionTag === undefined || seen.has(line.actionTag)) continue;
    seen.add(line.actionTag);
    out.add(line.line);
  }
  return out;
};

/** Scrolls the broken rule's line into the panel's view (instantly) when it changes. */
export const RevealLine = Mount.make("RevealLine", { args: { line: Schema.NullOr(Schema.Number) } }, (node: HTMLElement, _args, changes) =>
  Stream.runForEach(changes, ({ line }) =>
    Effect.sync(() => {
      if (line === null) return;
      const row = node.querySelector<HTMLElement>(`li.bspec-row[data-line="${line}"]`);
      if (row === null) throw new Error(`[BilingualSpec] no row for line ${line}`);
      const top = row.offsetTop;
      const bottom = top + row.offsetHeight;
      if (top < node.scrollTop || bottom > node.scrollTop + node.clientHeight) node.scrollTop = Math.max(0, top - node.clientHeight / 3);
    }),
  ).pipe(Effect.as(Component.noop)),
);

/** Splits `  • only if x` into its indent (spaces), whether it had a bullet, and the sentence. */
const BULLET = /^(\s*)(?:•\s+)?(.*)$/;

export const BilingualSpec = Html.component({
  name: "BilingualSpec",
  props: BilingualSpecProps,
  model: BilingualSpecModel,
  message: BilingualSpecMessage,
  events: BilingualSpecEvents,
}).make({
  init: () => ({ mode: "en" as const, hoverAction: null, hoverRule: null, focusAction: null }),
  update: {
    SelectedMode: ($, { mode }) => $.evolve({ mode }),
    PointedRow: ($, { action, rule }) => {
      const next = $.evolve({ hoverAction: action, hoverRule: rule });
      return action === $.model.hoverAction ? next : next.emit(BilingualSpecEvents.HoveredStep({ action }));
    },
    // Leaving the rows keeps the step that holds focus lit.
    LeftRows: ($) => {
      const action = $.model.focusAction;
      const next = $.evolve({ hoverAction: action, hoverRule: null });
      return action === $.model.hoverAction ? next : next.emit(BilingualSpecEvents.HoveredStep({ action }));
    },
    FocusedStep: ($, { action }) => {
      const next = $.evolve({ focusAction: action, hoverAction: action });
      return action === $.model.hoverAction ? next : next.emit(BilingualSpecEvents.HoveredStep({ action }));
    },
    BlurredStep: ($, { action }) =>
      $.model.focusAction !== action ? $.model : $.evolve({ focusAction: null, hoverAction: null }).emit(BilingualSpecEvents.HoveredStep({ action: null })),
    PressedRow: ($, { action }) => $.emit(BilingualSpecEvents.PickedStep({ action })),
  },
  view: (h, model) => {
    const props = h.props;
    const k = kitFor(h);
    const spec = specOf(props.slug, props.which);
    const mode = model.mode;
    const module = `${spec.moduleName}.tla`;
    const panelId = `${props.idBase}-panel`;
    const hintId = `${props.idBase}-hint`;
    const leads = stepLeadLines(spec);
    const tokens = highlightLines(spec.lines.map((line) => line.tla).join("\n"), "tla");
    const hovered = model.hoverAction ?? props.hoverAction;
    const changed = new Set(props.changedVars);

    const tokenNodes = (line: ReadonlyArray<Token>) => line.map((token) => (token.kind === "plain" ? token.text : h.span.attrs({ class: `syn-${token.kind}` }).children(token.text)));

    const englishLayer = (line: BilingualLine) => {
      const [, indent = "", body = ""] = BULLET.exec(line.en) ?? [];
      const bullet = /^\s*•\s+/.test(line.en);
      return k.el(
        "span",
        {
          class: "bspec-layer bspec-en",
          ...(mode === "en" ? {} : { hidden: true }),
          ...(bullet ? { "data-bullet": "" } : {}),
          ...(indent.length > 0 ? { vars: { "--indent": String(Math.min(8, indent.length)) } } : {}),
        },
        inlineWith(k, body),
      );
    };

    const row = (line: BilingualLine, index: number, toolbar: Parameters<Parameters<typeof Toolbar>[1]["view"]>[0]) => {
      const tla = h.span.attrs({ class: "bspec-layer bspec-tla", hidden: mode === "tla" ? undefined : "" }).children(...tokenNodes(tokens[index] ?? []));
      const en = englishLayer(line);
      const action = line.actionTag;
      // A step's first line is a button; without scripting (CSS only) the same words show as plain text.
      const body =
        action !== undefined && leads.has(line.line)
          ? [
              toolbar
                .button({ element: h.button, value: action })
                .attrs({ class: "bspec-act", "data-step": action, "aria-describedby": hintId })
                .on("focus", BilingualSpecMessage.FocusedStep({ action }))
                .on("blur", BilingualSpecMessage.BlurredStep({ action }))
                .children(en, tla),
              h.span.attrs({ class: "bspec-code bspec-static" }).children(englishLayer(line), h.span.attrs({ class: "bspec-layer bspec-tla", hidden: mode === "tla" ? undefined : "" }).children(...tokenNodes(tokens[index] ?? []))),
            ]
          : [h.span.attrs({ class: "bspec-code" }).children(en, tla)];
      const active = sameAction(action, props.activeAction);
      const flashed = props.flash !== null && sameAction(action, props.flash.action) && (line.role === "guard" || line.role === "action_header");
      const item = h.li
        .key(String(line.line))
        .attrs({
          class: "bspec-row",
          "data-line": String(line.line),
          "data-role": line.role,
          "data-step": action,
          "data-rule": line.ruleName,
          "data-active": active ? "true" : undefined,
          "data-hovered": sameAction(action, hovered) || (line.ruleName !== undefined && line.ruleName === model.hoverRule) ? "true" : undefined,
          "data-changed": active && (line.vars ?? []).some((name) => changed.has(name)) ? "true" : undefined,
          "data-violated": line.ruleName !== undefined && line.ruleName === props.violatedName ? "true" : undefined,
          "data-flash": flashed ? "true" : undefined,
        })
        .on("pointerenter", BilingualSpecMessage.PointedRow({ action: action ?? null, rule: line.ruleName ?? null }))
        .children(h.span.attrs({ class: "bspec-ln", "aria-hidden": "true" }).children(String(line.line)), ...body);
      return action === undefined ? item : item.on("click", BilingualSpecMessage.PressedRow({ action }));
    };

    const violatedLine = props.violatedName === null ? null : (spec.lines.find((line) => line.ruleName === props.violatedName)?.line ?? null);

    return h.section
      .attrs({ class: "bspec", "data-mode": mode, "aria-label": `The spec, ${module}`, "data-stale": props.staleNotice === null ? undefined : "true" })
      .children(
        Tabs(h, {
          id: props.idBase,
          label: "Show the spec in",
          value: mode,
          panel: { id: panelId },
          listClass: "bspec-tablist",
          bar: { class: "bspec-bar", end: k.el("span", { class: "bspec-module" }, [module]) },
          items: (["en", "tla"] as const).map((value) => ({ value, label: MODE_LABEL[value], class: "bspec-tab", attrs: { "data-mode": value } })),
          onSelect: (value) => BilingualSpecMessage.SelectedMode({ mode: value }),
        }),
        h.p.attrs({ class: "bspec-stale", role: "status", hidden: props.staleNotice === null ? "" : undefined }).children(props.staleNotice ?? ""),
        h.div
          .attrs({ class: "bspec-scroll", id: panelId, tabindex: "0", role: "tabpanel", "aria-labelledby": `${props.idBase}-tab-${mode}` })
          .onMount(RevealLine({ line: violatedLine }))
          .on("pointerleave", BilingualSpecMessage.LeftRows())
          .children(
            Toolbar(h, {
              key: "steps",
              props: { items: spec.lines.filter((line) => line.actionTag !== undefined && leads.has(line.line)).map((line) => ({ value: line.actionTag ?? "" })), orientation: "vertical", loopFocus: false },
              view: (toolbar) =>
                toolbar
                  .root(h.div)
                  .attrs({ class: "bspec-steps", "aria-label": `Steps in ${module}` })
                  .children(h.ol.attrs({ class: "bspec-lines", "aria-label": `${module} in ${MODE_LABEL[mode]}` }).children(...spec.lines.map((line, index) => row(line, index, toolbar)))),
            }),
          ),
        h.p.attrs({ class: "sr-only", id: hintId }).children("Enter takes this step in the example. Arrow keys move between steps."),
      );
  },
});
