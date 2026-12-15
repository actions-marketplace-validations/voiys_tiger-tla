/**
 * The bilingual spec as a DOM-free ui tree (src/ui/tree.ts): one markup for
 * the live widget (components/BilingualSpec.ts renders it and wires events),
 * the Worker's no-JS HTML and the tests. Imports no DOM code and no CSS.
 *
 * Every row holds both layers of its line: the TLA+ (mono, highlighted with
 * the site's one highlighter, never wrapped) and the plain-English sentence
 * (sans, wraps like prose). Only the layer for the current mode is shown; the
 * other carries `hidden`, so a screen reader reads one language at a time.
 *
 * Live rows: the first row of each step (`actionTag`) holds a button that
 * takes that step; the buttons form one roving tab stop (arrow keys move).
 */
import type { BilingualLine, BilingualSpec, SpecMode } from "../../contracts.ts";
import { withTlaPlus } from "../../ui/components.ts";
import { highlightLines, tokenNode } from "../../ui/highlight.ts";
import { el, type UiElement } from "../../ui/tree.ts";
import { inline } from "./inline.ts";

export const MODE_LABEL: Readonly<Record<SpecMode, string>> = { en: "Plain English", tla: "TLA+" };

export interface SpecTreeOptions {
  readonly mode: SpecMode;
  /** Live widget: tabs, step buttons. Static: the mode is named, nothing is focusable but the scroll region. */
  readonly interactive: boolean;
  /** Prefix for element ids (unique per instance on a page). */
  readonly idBase: string;
}

/** Splits `  • only if x` into its indent (spaces), whether it had a bullet, and the sentence. */
const BULLET = /^(\s*)(?:•\s+)?(.*)$/;

const englishLayer = (line: BilingualLine, mode: SpecMode): UiElement => {
  const [, indent = "", body = ""] = BULLET.exec(line.en) ?? [];
  const bullet = /^\s*•\s+/.test(line.en);
  return el(
    "span",
    {
      class: "bspec-layer bspec-en",
      ...(mode === "en" ? {} : { hidden: true }),
      ...(bullet ? { "data-bullet": "" } : {}),
      ...(indent.length > 0 ? { vars: { "--indent": String(Math.min(8, indent.length)) } } : {}),
    },
    inline(body),
  );
};

/** The number of the first line of each step (the row that holds the step button). */
export const stepLeadLines = (spec: BilingualSpec): ReadonlySet<number> => {
  const seen = new Set<string>();
  const out = new Set<number>();
  for (const line of spec.lines) {
    if (line.actionTag === undefined || seen.has(line.actionTag)) continue;
    seen.add(line.actionTag);
    out.add(line.line);
  }
  return out;
};

/** `<ol class="bspec-lines">`: one `<li class="bspec-row">` per source line, both layers in each. */
export const specLinesTree = (spec: BilingualSpec, opts: SpecTreeOptions): UiElement => {
  const source = spec.lines.map((line) => line.tla).join("\n");
  const tokens = highlightLines(source, "tla");
  const leads = opts.interactive ? stepLeadLines(spec) : new Set<number>();
  let firstButton = true;
  return el(
    "ol",
    { class: "bspec-lines", "aria-label": `${spec.moduleName}.tla in ${MODE_LABEL[opts.mode]}` },
    spec.lines.map((line, index) => {
      const tla = el("span", { class: "bspec-layer bspec-tla", ...(opts.mode === "tla" ? {} : { hidden: true }) }, (tokens[index] ?? []).map(tokenNode));
      const en = englishLayer(line, opts.mode);
      const isLead = leads.has(line.line);
      const body = isLead
        ? el(
            "button",
            { class: "bspec-act", type: "button", tabindex: firstButton ? 0 : -1, "data-step": line.actionTag, "aria-describedby": `${opts.idBase}-hint` },
            [en, tla],
          )
        : el("span", { class: "bspec-code" }, [en, tla]);
      if (isLead) firstButton = false;
      return el(
        "li",
        {
          class: "bspec-row",
          "data-line": String(line.line),
          "data-role": line.role,
          ...(line.actionTag !== undefined ? { "data-step": line.actionTag } : {}),
          ...(line.ruleName !== undefined ? { "data-rule": line.ruleName } : {}),
        },
        [el("span", { class: "bspec-ln", "aria-hidden": "true" }, [String(line.line)]), body],
      );
    }),
  );
};

/**
 * The whole spec view. Live: the kit's tab strip (Plain English / TLA+) with the file name at its
 * right end (dropped when the panel is too narrow to hold both on one row), then the lines in a
 * panel sized in whole lines. Static: the file name and the language named, no tabs.
 *
 * The live markup is also what the Worker serves for a chapter, so the page's first frame already
 * has the spec's final box; the widget mounts over identical markup (BilingualSpec.ts).
 */
export const bilingualSpecTree = (spec: BilingualSpec, opts: SpecTreeOptions): UiElement => {
  const panelId = `${opts.idBase}-panel`;
  const module = el("span", { class: "bspec-module" }, [`${spec.moduleName}.tla`]);
  const bar = opts.interactive
    ? el("div", { class: "bspec-bar" }, [
        el(
          "div",
          { class: "ui-tablist bspec-tablist", role: "tablist", "aria-label": "Show the spec in" },
          (["en", "tla"] as const).map((mode) =>
            el(
              "button",
              {
                class: "ui-tab bspec-tab",
                type: "button",
                role: "tab",
                id: `${opts.idBase}-tab-${mode}`,
                "aria-selected": mode === opts.mode ? "true" : "false",
                "aria-controls": panelId,
                tabindex: mode === opts.mode ? 0 : -1,
                "data-mode": mode,
              },
              withTlaPlus(MODE_LABEL[mode], { plain: true }),
            ),
          ),
        ),
        module,
      ])
    : el("div", { class: "bspec-bar bspec-bar--static" }, [module, el("span", { class: "bspec-mode-label" }, [MODE_LABEL[opts.mode]])]);
  return el("section", { class: "bspec", "data-mode": opts.mode, "aria-label": `The spec, ${spec.moduleName}.tla`, ...(opts.interactive ? {} : { "data-static": "true" }) }, [
    bar,
    opts.interactive ? el("p", { class: "bspec-stale", role: "status", hidden: true }) : null,
    el(
      "div",
      {
        class: "bspec-scroll",
        id: panelId,
        tabindex: 0,
        ...(opts.interactive
          ? { role: "tabpanel", "aria-labelledby": `${opts.idBase}-tab-${opts.mode}` }
          : { role: "region", "aria-label": `${spec.moduleName}.tla in ${MODE_LABEL[opts.mode]}` }),
      },
      // Live: the step buttons are one roving tab stop, so their rows sit in a vertical toolbar
      // (which is also the strip that scrolls sideways for long TLA+ lines).
      [
        opts.interactive
          ? el("div", { class: "bspec-steps", role: "toolbar", "aria-orientation": "vertical", "aria-label": `Steps in ${spec.moduleName}.tla` }, [specLinesTree(spec, opts)])
          : el("div", { class: "bspec-steps" }, [specLinesTree(spec, opts)]),
      ],
    ),
    opts.interactive ? el("p", { class: "sr-only", id: `${opts.idBase}-hint` }, ["Enter takes this step in the example. Arrow keys move between steps."]) : null,
  ]);
};
