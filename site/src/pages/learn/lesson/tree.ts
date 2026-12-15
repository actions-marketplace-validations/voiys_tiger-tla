/**
 * The lesson's markup as a DOM-free ui tree (src/ui/tree.ts): the Worker's no-JS HTML and the client's
 * first paint are the same bytes. mount.ts then updates the persistent elements in place (`data-ls`).
 *
 *   section.ls-root                                       (inside the chapter page's flush cell and host)
 *     div.ls-panel[data-layer]
 *       h2.ls-title
 *       div.ls-stage    div.ls-figure (3:2 box; the drawing mounts in it) · p.ls-values (the values line)
 *       div.ls-body     ONE grid cell: the live layer and one invisible sizer per arrangement, so the body is
 *                       always as tall as its tallest arrangement at this width (no JavaScript measuring).
 *                       Each layer: the words, then its buttons (the primary right under its task), the three
 *                       candidates ("Pick a condition"), and Full spec (the exact spec and config the checker
 *                       last ran or runs next). The reserved height is empty space below all of it.
 *       p[role=status]  the live region: one sentence per change
 *     div.ls-nojs       without JavaScript: the worked example as a numbered list
 */
import { codeBlock, details, link, srOnly, tag } from "../../../ui/components.ts";
import { highlight } from "../../../ui/highlight.ts";
import { el, type Child, type UiElement } from "../../../ui/tree.ts";
import { WORKED } from "./ch02.gen.ts";
import { initialState } from "./engine.ts";
import { isTall, panelView, type LinesView, type PanelView, type Tag } from "./panel.ts";
import { counterexampleOf, type Run } from "./runs.ts";
import { LESSON_COPY, type LessonScript, type ShownLine } from "./script.ts";

/** Ids inside one lesson (one lesson per page, but keep them per slug). */
export const idsOf = (slug: string) =>
  ({
    title: `ls-${slug}-title`,
    blank: `ls-${slug}-blank`,
    why: `ls-${slug}-why`,
    task: `ls-${slug}-task`,
    picks: `ls-${slug}-picks`,
    worked: `ls-${slug}-worked`,
  }) as const;

// ---------------------------------------------------------------------------------------------
// Pieces shared by the static tree and the DOM view
// ---------------------------------------------------------------------------------------------

export const tagsTree = (tags: ReadonlyArray<Tag>): ReadonlyArray<Child> => tags.flatMap((item) => [tag(item.text, item.tone), " "]);

export const sayTree = (say: PanelView["say"]): ReadonlyArray<Child> => (say === null ? [] : [...tagsTree(say.tags), say.text]);

const MARK_WORD: Readonly<Record<NonNullable<ShownLine["mark"]>, string | null>> = { new: "new", mine: "yours", step: null };

export const lineTree = (line: ShownLine): UiElement => {
  const word = line.mark === undefined ? null : MARK_WORD[line.mark];
  return el("span", { class: "ui-code-line", ...(line.mark !== undefined ? { "data-mark": "" } : {}) }, [
    ...highlight(line.text, "tla"),
    word === null ? null : el("span", { class: "ui-label ls-mark" }, [` ${word}`]),
  ]);
};

export const linesTree = (lines: ReadonlyArray<ShownLine>): ReadonlyArray<UiElement> => lines.map(lineTree);

export const valuesTree = (values: PanelView["values"]): ReadonlyArray<Child> =>
  values.flatMap((part, index) => [
    index === 0 ? null : " · ",
    el("code", { class: "ls-value" }, [`${part.name} `]),
    part.bad ? tag(part.value, "violated") : el("code", { class: "ls-value" }, [part.value]),
  ]);

export const claimsTree = (claims: PanelView["claims"]): ReadonlyArray<UiElement> =>
  claims.map((claim) => el("p", { class: "ls-claim" }, [...tagsTree([claim.tag]), claim.text]));

/** The spec and config as the checker gets them, and the playground link that carries them. */
export const fullBodyTree = (full: PanelView["full"], file: string): ReadonlyArray<Child> => [
  el("p", {}, [full.heading]),
  codeBlock({ title: file, code: full.tla, lang: "tla", numbered: true }),
  codeBlock({ title: file.replace(/\.tla$/, ".cfg"), code: full.cfg, lang: "cfg" }),
  el("p", { class: "ui-small" }, [full.options]),
  el("p", {}, [link({ href: full.playground, label: LESSON_COPY.playground })]),
];

// ---------------------------------------------------------------------------------------------
// The body: one live layer and the sizers, in one grid cell
// ---------------------------------------------------------------------------------------------

interface BodyContent {
  readonly say: PanelView["say"];
  readonly ask: string | null;
  readonly lines: LinesView | null;
  readonly task: string | null;
  readonly note: string | null;
  readonly claims: PanelView["claims"];
  readonly limits: string | null;
  readonly detail: string | null;
}

const slot = (tagName: "p" | "div", name: string, content: ReadonlyArray<Child>, attrs: Record<string, string | undefined> = {}, live = true): UiElement =>
  el(tagName, { class: `ls-${name}`, ...(live ? { "data-ls": name } : {}), ...(content.length === 0 ? { hidden: true } : {}), ...attrs }, content);

/** One arrangement of the body. `live`: the persistent elements mount.ts updates; otherwise an invisible sizer. */
/**
 * The buttons under the words: the primary (one element for the whole lesson) with why it cannot act yet,
 * then the secondary row. A sizer gets inert twins of the same size (spans with the same classes).
 */
const actionsTree = (script: LessonScript, primary: string, live: boolean): UiElement => {
  const ids = idsOf(script.slug);
  // One solid button; every other action is the kit's quiet text button (DESIGN: one solid button per screen).
  const button = (name: string, label: string, solid: boolean, extra: Record<string, string> = {}): UiElement =>
    live
      ? el("button", { class: `ui-btn ${solid ? "ui-btn--solid ls-primary" : "ui-btn--text"}`, type: "button", "data-ls": name, ...(solid ? {} : { hidden: true }), ...extra }, [label])
      : el("span", { class: `ui-btn ${solid ? "ui-btn--solid" : "ui-btn--text"}` }, [label]);
  return el("div", { class: "ls-actions" }, [
    el("div", { class: "ls-act-main" }, [
      button("primary", primary, true, live ? { "aria-describedby": ids.why } : {}),
      live ? el("p", { class: "ls-why ui-small", id: ids.why, "data-ls": "why", hidden: true }, []) : el("p", { class: "ls-why ui-small" }, [script.emptyBlank]),
    ]),
    el("div", { class: "ls-act-more ui-actions" }, [
      button("pick", script.pick, false, live ? { "aria-expanded": "false", "aria-controls": ids.picks } : {}),
      button("fix", script.fix, false),
      live ? button("swap", script.final.swap, false) : null,
      live ? button("write", LESSON_COPY.write, false) : null,
    ]),
  ]);
};

/** The Full spec row: a real disclosure in the live layer, an inert row of the same height in a sizer. */
const fullTree = (script: LessonScript, view: PanelView | null): UiElement =>
  view === null
    ? el("div", { class: "ui-details ls-full" }, [el("div", { class: "ui-details-summary" }, [el("span", {}, [LESSON_COPY.full])])])
    : details({ summary: LESSON_COPY.full, class: "ls-full" }, [el("div", { class: "ui-flow", "data-ls": "full" }, fullBodyTree(view.full, script.spec.file))]);

const bodyTree = (script: LessonScript, content: BodyContent, live: boolean, view: PanelView | null = null): UiElement => {
  const ids = idsOf(script.slug);
  const lines = content.lines;
  const blankSlot = script.slots[script.blank];
  if (blankSlot === undefined) throw new Error(`[lesson] no slot "${script.blank}"`);
  // The blank is the same element for the whole lesson (focus and the caret must survive every update).
  const blank = live
    ? el("span", { class: "ui-code-line ls-blank-row", "data-ls": "blank", ...(lines?.blank === null || lines === null ? { hidden: true } : {}) }, [
        el("span", { "aria-hidden": "true" }, [blankSlot.prefix]),
        el("label", { class: "sr-only", for: ids.blank }, [LESSON_COPY.blankLabel]),
        el("input", {
          class: "ui-input ui-input--mono ls-blank",
          id: ids.blank,
          type: "text",
          autocomplete: "off",
          autocapitalize: "off",
          autocorrect: "off",
          enterkeyhint: "go",
          spellcheck: "false",
          "aria-describedby": `${ids.task} ${ids.why}`,
          value: lines?.blank?.value ?? "",
        }),
      ])
    : lines?.blank === null || lines === null
      ? null
      : el("span", { class: "ui-code-line ls-blank-row" }, [el("span", {}, [blankSlot.prefix]), el("span", { class: "ui-input ui-input--mono ls-blank" }, [" "])]);
  return el("div", { class: `ls-layer ${live ? "ls-live" : "ls-sizer"}`, ...(live ? { "data-ls": "live" } : { "aria-hidden": "true" }) }, [
    slot("p", "say", sayTree(content.say), {}, live),
    // The checker's own message, verbatim and whole (wrapped at the cell's width; it keeps its own line breaks).
    slot("p", "detail", content.detail === null ? [] : [el("samp", {}, [content.detail])], { class: "ls-detail ui-small" }, live),
    slot("p", "ask", content.ask === null ? [] : [content.ask], {}, live),
    el("div", { class: "ui-code ls-lines", ...(live ? { "data-ls": "lines" } : {}), ...(lines === null ? { hidden: true } : {}) }, [
      el("pre", { class: "ui-code-pre ls-code" }, [
        el("code", { class: "ui-code-body" }, [
          el("span", { class: "ls-lines-part", ...(live ? { "data-ls": "before" } : {}) }, lines === null ? [] : linesTree(lines.before)),
          blank,
          el("span", { class: "ls-lines-part", ...(live ? { "data-ls": "after" } : {}) }, lines === null ? [] : linesTree(lines.after)),
        ]),
      ]),
    ]),
    slot("p", "task", content.task === null ? [] : [content.task], live ? { id: ids.task } : {}, live),
    slot("p", "note", content.note === null ? [] : [content.note], { class: "ls-note ui-small" }, live),
    slot("div", "claims", claimsTree(content.claims), {}, live),
    slot("p", "limits", content.limits === null ? [] : [content.limits], { class: "ls-limits ui-small" }, live),
    // The button follows the words it belongs to; whatever the tallest arrangement reserves is below everything.
    actionsTree(script, view?.primary.label ?? longestPrimary(script), live),
    live
      ? el(
          "div",
          { class: "ls-picks ui-actions", id: ids.picks, role: "group", "aria-label": script.pick, "data-ls": "picks", hidden: true },
          script.candidates.map((candidate, index) =>
            el("button", { class: "ui-btn ui-btn--text", type: "button", "data-ls": "choose", "data-index": String(index) }, [el("code", {}, [candidate.text])]),
          ),
        )
      : null,
    fullTree(script, live ? view : null),
  ]);
};

/** The widest primary label (the sizers' twin button). */
const longestPrimary = (script: LessonScript): string =>
  [...script.beats.map((beat) => beat.primary.label), LESSON_COPY.checking, LESSON_COPY.resume, LESSON_COPY.next, LESSON_COPY.retry].reduce((a, b) => (b.length > a.length ? b : a), "");

const contentOf = (view: PanelView): BodyContent => ({
  say: view.say,
  ask: view.ask,
  lines: view.lines,
  task: view.task,
  note: view.note,
  claims: view.claims,
  limits: view.limits,
  detail: view.detail,
});

/**
 * The arrangements the body can take, each filled with the longest words that arrangement holds (numbers
 * from the build-time run of the real checker), so the cell reserves the tallest one at every width.
 * Invisible and hidden from assistive technology.
 */
const sizers = (script: LessonScript, sale: Run): ReadonlyArray<BodyContent> => {
  const beat = (id: string) => script.beats.find((entry) => entry.id === id) ?? fail(`no beat "${id}"`);
  const longest = (texts: ReadonlyArray<string>): string => texts.reduce((a, b) => (b.length > a.length ? b : a), "");
  const captions = script.canonical.map((entry) => entry.caption);
  const lastVars = sale.steps[sale.steps.length - 1]?.vars ?? fail("empty run");
  const steps = sale.steps.slice(1).map((entry, index) => script.stepSentence(entry.action ?? "", sale.steps[index]?.vars ?? lastVars, entry.vars));
  const saleBeat = beat("sale");
  const writeBeat = beat("other");
  const outcomeTexts = [
    writeBeat.after.say({ run: sale, results: [] }),
    script.outcomeSay({ kind: "breaks", run: sale }, ""),
    script.outcomeSay({ kind: "starves", who: "Alice" }, ""),
    ...script.candidates.flatMap((candidate) => (candidate.breaks === undefined ? [] : [candidate.breaks(sale)])),
    "Both buyers can still end up with a ticket, and there is only one.",
  ];
  const finalSay = `${longest(["Alice", "Bob"])} buys first. ${longest(["Alice", "Bob"])} can't buy at \u22121.`;
  const empty: BodyContent = { say: null, ask: null, lines: null, task: null, note: null, claims: [], limits: null, detail: null };
  const tagsRun = [{ text: LESSON_COPY.claim.example, tone: "default" as const }];
  return [
    // A change of a run: position, "Broken", the longest caption, one line.
    { ...empty, say: { tags: [{ text: LESSON_COPY.broken, tone: "violated" }], text: longest([...captions, ...steps]) }, lines: { before: [{ text: longest(script.canonical.map((entry) => entry.line)), mark: "mine" }], blank: null, after: [] } },
    // The first run's result and the task with Bob's lines.
    { ...empty, say: { tags: [{ text: LESSON_COPY.claim.run, tone: "default" }], text: saleBeat.after.say({ run: sale, results: [] }) }, ask: saleBeat.after.ask ?? null, lines: saleBeat.after.lines === undefined ? null : { before: saleBeat.after.lines.before, blank: null, after: saleBeat.after.lines.after }, task: saleBeat.after.task ?? null, note: saleBeat.after.note ?? null },
    // The blank, with the longest outcome.
    {
      ...empty,
      say: { tags: [{ text: LESSON_COPY.claim.run, tone: "default" }], text: longest(outcomeTexts) },
      lines: { before: writeBeat.after.lines?.before ?? [], blank: { prefix: "", value: "", editable: true }, after: writeBeat.after.lines?.after ?? [] },
      task: writeBeat.after.task ?? null,
    },
    // The blank, with a line ttla could not read and its message (two lines tall at most; the rest scrolls).
    {
      ...empty,
      say: { tags: [], text: script.outcomeSay({ kind: "unreadable", message: "" }, "") },
      lines: { before: writeBeat.after.lines?.before ?? [], blank: { prefix: "", value: "", editable: true }, after: writeBeat.after.lines?.after ?? [] },
      task: writeBeat.after.task ?? null,
      // The longest message this lesson's blank gets from the real checker (ch02.gen.ts), shown whole.
      detail: WORKED.longMessage,
    },
    // The pass.
    {
      ...empty,
      say: { tags: tagsRun, text: finalSay },
      claims: [
        { tag: { text: LESSON_COPY.claim.checked, tone: "pass" }, text: script.final.checked(WORKED.fixedDistinct) },
        { tag: { text: LESSON_COPY.claim.solved, tone: "default" }, text: script.final.solved },
      ],
      // The run up to its last-but-one state: one buyer done, the other still waiting.
      limits: script.final.limits({ ...sale, steps: sale.steps.slice(0, -1) }),
    },
    // The checker could not run.
    { ...empty, say: { tags: [], text: LESSON_COPY.failed }, detail: WORKED.longMessage },
  ];
};

// ---------------------------------------------------------------------------------------------
// The host
// ---------------------------------------------------------------------------------------------

/** The run the page starts on: the start state of the build-time check (the WASM is not loaded before a tap). */
export const startRun = (): Run => {
  const sale = counterexampleOf({ status: "invariant", exit_code: 12, trace_text: WORKED.saleTrace, violated_name: WORKED.saleViolated, elapsed_ms: 0 });
  const first = sale.steps[0] ?? fail("no start state");
  return { kind: "example", steps: [first], violatedAt: null, violated: null, status: null };
};

/** The worked example in words, for the page without JavaScript (the build-time checker run). */
const workedTree = (script: LessonScript): UiElement => {
  const ids = idsOf(script.slug);
  const sale = counterexampleOf({ status: "invariant", exit_code: 12, trace_text: WORKED.saleTrace, violated_name: WORKED.saleViolated, elapsed_ms: 0 });
  const saleBeat = script.beats.find((beat) => beat.id === "sale") ?? fail("no sale beat");
  const fixLines = [...Object.values(script.lines).map((line) => line.text), script.demo.line];
  const fixLine = fixLines.every((text) => text === fixLines[0]) ? (fixLines[0] ?? "") : fail("the worked fix writes different lines");
  const valuesText = (vars: Run["steps"][number]["vars"]): string => script.values(vars).map((part) => `${part.name} ${part.value}`).join(" · ");
  const steps = sale.steps.slice(1).map((step, index) => {
    const entry = script.canonical[index];
    const caption = entry !== undefined && entry.action === step.action ? entry.caption : script.stepSentence(step.action ?? "", sale.steps[index]?.vars ?? step.vars, step.vars);
    return el("li", {}, [el("code", {}, [step.action ?? ""]), ". ", caption, " ", el("code", { class: "ls-value" }, [valuesText(step.vars)])]);
  });
  return el("div", { class: "ls-nojs" }, [
    el("h3", { class: "ui-h3", id: ids.worked }, [LESSON_COPY.workedHeading]),
    el("ol", { class: "ls-worked", "aria-labelledby": ids.worked }, [
      ...steps,
      el("li", {}, [saleBeat.after.say({ run: sale, results: [] })]),
      el("li", {}, [LESSON_COPY.workedRepair, " ", el("code", {}, [`/\\ ${fixLine}`])]),
      el("li", {}, [script.final.checked(WORKED.fixedDistinct)]),
    ]),
  ]);
};

/** The figures' chevrons (src/figures/runtime/chrome.ts ICONS, not exported): 16px, 1px, currentColor. */
const CHEVRON: Readonly<Record<"back" | "forward", string>> = { back: "M10 3.5 5.5 8l4.5 4.5", forward: "M6 3.5l4.5 4.5L6 12.5" };
const chevron = (which: "back" | "forward"): UiElement =>
  el("svg", { class: "ui-icon", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", "stroke-width": "1", "stroke-linecap": "square", "stroke-linejoin": "miter", "aria-hidden": "true", focusable: "false" }, [
    el("path", { d: CHEVRON[which], "vector-effect": "non-scaling-stroke" }),
  ]);

/**
 * Under the drawing: [previous] counter [next] and the values line. The buttons step through the run on the
 * drawing (touch and keyboard); they keep their box before a run exists (`data-off`), so nothing moves.
 */
export const stepButton = (which: "back" | "forward", on: boolean, enabled: boolean): UiElement =>
  el(
    "button",
    {
      class: "ui-btn ui-btn--line ls-step ls-js",
      type: "button",
      "data-ls": which,
      "aria-label": which === "back" ? LESSON_COPY.back : LESSON_COPY.forward,
      "aria-disabled": enabled ? "false" : "true",
      ...(on ? {} : { "data-off": "" }),
    },
    [chevron(which)],
  );

const stepsTree = (script: LessonScript, view: PanelView): UiElement =>
  el("div", { class: "ls-steps", inert: true }, [
    stepButton("back", view.steps.on, view.steps.back),
    el("span", { class: "ls-counter ui-label ls-js", "data-ls": "counter" }, [view.steps.counter]),
    stepButton("forward", view.steps.on, view.steps.forward),
    // The values line over an invisible copy of the widest one, so the row is one height on every beat.
    el("div", { class: "ls-values-cell" }, [
      el("p", { class: "ls-values ui-small", "data-ls": "values" }, valuesTree(view.values)),
      el("p", { class: "ls-values ls-values-size ui-small ls-js", "aria-hidden": "true" }, valuesTree(script.values(script.widestValues))),
    ]),
  ]);

/** The whole lesson, as it looks before the first tap. */
export const lessonTree = (script: LessonScript): UiElement => {
  const ids = idsOf(script.slug);
  const start = startRun();
  const view = panelView(script, initialState(script, start));
  const sale = counterexampleOf({ status: "invariant", exit_code: 12, trace_text: WORKED.saleTrace, violated_name: WORKED.saleViolated, elapsed_ms: 0 });
  const panel = el("div", { class: "ls-panel", "data-layer": view.layer, "data-beat": view.beat, ...(isTall(view) ? { "data-tall": "" } : {}) }, [
    el("h2", { class: "ui-h3 ls-title", id: ids.title }, [view.title]),
    // The drawing, then the row under it: the counter between two step buttons, and the values line.
    el("div", { class: "ls-stage" }, [
      el("div", { class: "ls-figure ls-js", "data-ls": "figure", "data-figure": "reserved" }, [
        el("p", { class: "ls-figure-note ui-small", "data-ls": "figure-note", hidden: true }, [LESSON_COPY.noDrawing]),
      ]),
      stepsTree(script, view),
    ]),
    // One grid cell: the live layer (words, then its buttons, then Full spec) over invisible sizers.
    // Inert until the lesson mounts: the served page is the first frame, every control in its place.
    el("div", { class: "ls-body ls-js", inert: true }, [bodyTree(script, contentOf(view), true, view), ...sizers(script, sale).map((content) => bodyTree(script, content, false))]),
    // Without JavaScript: the start's rule line and the spec (the live layer shows them with JavaScript).
    el("div", { class: "ls-nojs" }, [
      el("div", { class: "ui-code ls-lines" }, [el("pre", { class: "ui-code-pre ls-code" }, [el("code", { class: "ui-code-body" }, linesTree(view.lines?.before ?? []))])]),
      view.task === null ? null : el("p", {}, [view.task]),
      details({ summary: LESSON_COPY.full, class: "ls-full" }, [el("div", { class: "ui-flow" }, fullBodyTree(view.full, script.spec.file))]),
    ]),
    srOnly([], "p", { role: "status", "aria-live": "polite", "data-ls": "announce" }),
  ]);
  // The chapter page puts this inside its own flush cell and host (learn/tree.ts), as opaque markup.
  return el("section", { class: "ls-root", "data-ls": "root", "aria-labelledby": ids.title }, [panel, workedTree(script)]);
};

function fail(what: string): never {
  throw new Error(`[lesson] ${what}`);
}
