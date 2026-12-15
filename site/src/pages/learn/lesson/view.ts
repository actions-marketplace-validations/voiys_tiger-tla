/**
 * The lesson's view: `panelView` (panel.ts, the view as data) drawn with `h` and the site's kit. The served
 * page is this view's first frame; the browser adopts it as it is (no node moves, every control in place,
 * inert until the lesson runs).
 *
 *   section.ls-root                                  the keyboard mount (VirtualKeyboard.TrackKeyboard)
 *     div.ls-panel[data-layer]
 *       h2.ls-title
 *       div.ls-stage    div.ls-figure (3:2 box: the shared figure host) · the step row (counter, values line)
 *       div.ls-body     ONE grid cell: the live layer and one invisible sizer per arrangement, so the body is
 *                       always as tall as its tallest arrangement at this width (no measuring). The live
 *                       layer: the words, then its buttons (the primary right under its task), the three
 *                       candidates, and Full spec. The reserved height is empty space below all of it.
 *       div.ls-nojs     without scripting: the start's rule and the spec
 *       p[role=status]  the live region: one sentence per change
 *     div.ls-nojs       without scripting: the worked example as a numbered list
 *
 * The parts that stay one element for the whole lesson (focus and the caret must survive every update):
 * the primary button, the blank, every secondary button (hidden, never removed), the step buttons.
 */
import { Component, Mount } from "effect/ui";
import type { Html } from "effect/ui/html";
import { VirtualKeyboard } from "effect/ui/kit";

import { Button } from "../../../components/ui/Button.ts";
import { FigureHost, type FigureEvent } from "../../../components/ui/FigureHost.ts";
import { kitFor, type Child, type SiteKit } from "../../../components/ui/kit.ts";
import { isFigureId } from "../../../figures/parts.ts";
import { WORKED } from "./ch02.gen.ts";
import { KeepLesson, PrimaryRef, ValuesRef } from "./commands.ts";
import { initialState } from "./engine.ts";
import { isTall, panelView, type FigureWords, type LinesView, type PanelView, type Tag } from "./panel.ts";
import { traceOfRun, type Run } from "./runs.ts";
import { LessonMessage, type LessonModel } from "./schema.ts";
import { LESSON_COPY, type LessonScript, type ShownLine } from "./script.ts";
import { engineOf, restingForm } from "./restore.ts";
import { startRun, workedSale } from "./start.ts";
import { MARK_WORD } from "./walk.ts";

type M = LessonMessage;
type K = SiteKit<M>;
type Kids = ReadonlyArray<Child<M>>;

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
// Pieces
// ---------------------------------------------------------------------------------------------

const tagsOf = (k: K, tags: ReadonlyArray<Tag>): Kids => tags.flatMap((item) => [k.tag(item.text, item.tone), " "]);

const sayOf = (k: K, say: PanelView["say"]): Kids => (say === null ? [] : [...tagsOf(k, say.tags), say.text]);


const lineOf = (k: K, line: ShownLine) => {
  const word = line.mark === undefined ? null : MARK_WORD[line.mark];
  return k.codeLine(line.text, { lang: "tla", mark: line.mark !== undefined, end: word === null ? [] : [k.el("span", { class: "ui-label ls-mark" }, [` ${word}`])] });
};

const linesOf = (k: K, lines: ReadonlyArray<ShownLine>) => lines.map((line) => lineOf(k, line));

/** Each value one unbreakable item, its dot glued to the item it introduces: a line breaks between items, never after a dot. */
const valuesOf = (k: K, values: PanelView["values"]): Kids =>
  values.flatMap((part, index) => [
    index === 0 ? null : " ",
    k.el("span", { class: "ls-value-item" }, [
      index === 0 ? null : "· ",
      k.el("code", { class: "ls-value" }, [`${part.name} `]),
      part.bad ? k.tag(part.value, "violated") : k.el("code", { class: "ls-value" }, [part.value]),
    ]),
  ]);

const claimsOf = (k: K, claims: PanelView["claims"]) => claims.map((claim) => k.el("p", { class: "ls-claim" }, [...tagsOf(k, [claim.tag]), claim.text]));

/** The spec and config as the checker gets them, and the playground link that carries them. */
/** `copy`: false for the copy that shows without scripting (a copy button needs scripts; one pair per file on the page). */
const fullBodyOf = (k: K, full: PanelView["full"], file: string, copy = true): Kids => [
  k.el("p", {}, [full.heading]),
  k.codeBlock({ title: file, code: full.tla, lang: "tla", numbered: true, copy }),
  k.codeBlock({ title: file.replace(/\.tla$/, ".cfg"), code: full.cfg, lang: "cfg", copy }),
  k.el("p", { class: "ui-small" }, [full.options]),
  k.el("p", {}, [k.link({ href: full.playground, label: LESSON_COPY.playground })]),
];

/** The figures' chevrons (src/figures/runtime/chrome.ts ICONS): 16px, 1px, currentColor. */
const CHEVRON: Readonly<Record<"back" | "forward", string>> = { back: "M10 3.5 5.5 8l4.5 4.5", forward: "M6 3.5l4.5 4.5L6 12.5" };
const chevron = (k: K, which: "back" | "forward") =>
  k.el("svg", { class: "ui-icon", viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", "stroke-width": "1", "stroke-linecap": "square", "stroke-linejoin": "miter", "aria-hidden": "true", focusable: "false" }, [
    k.el("path", { d: CHEVRON[which], "vector-effect": "non-scaling-stroke" }),
  ]);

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

/** A part of a layer, hidden while it has nothing to say. `live`: the reader's layer (with its `data-ls` hook). */
const slot = (k: K, tag: "p" | "div", name: string, content: Kids, live: boolean, attrs: Readonly<Record<string, string | undefined>> = {}) =>
  k.el(tag, { class: `ls-${name}`, ...(live ? { "data-ls": name } : {}), ...(content.length === 0 ? { hidden: true } : {}), ...attrs }, content);

/** The blank: the reader's line, one controlled input for the whole lesson (the host keeps the caret). */
const blankRow = (h: Html.H<M>, k: K, script: LessonScript, lines: LinesView | null) => {
  const ids = idsOf(script.slug);
  const slotOf = script.slots[script.blank] ?? fail(`no slot "${script.blank}"`);
  const blank = lines?.blank ?? null;
  return k.el("span", { class: "ui-code-line ls-blank-row", "data-ls": "blank", ...(blank === null ? { hidden: true } : {}) }, [
    k.el("span", { "aria-hidden": "true" }, [slotOf.prefix]),
    k.el("label", { class: "sr-only", for: ids.blank }, [LESSON_COPY.blankLabel]),
    h.input
      .attrs({
        class: "ui-input ui-input--mono ls-blank",
        id: ids.blank,
        type: "text",
        autocomplete: "off",
        autocapitalize: "off",
        autocorrect: "off",
        enterkeyhint: "go",
        spellcheck: "false",
        "aria-describedby": `${ids.task} ${ids.why}`,
        readonly: blank !== null && !blank.editable ? "" : undefined,
      })
      .value(blank?.value ?? "")
      .on("input", ({ value }) => LessonMessage.ChangedDraft({ text: value }))
      .on("keydown", ({ key, composing }) => (key === "Enter" && !composing ? LessonMessage.PressedEnterInBlank() : undefined), { preventDefault: true })
      .on("focus", () => LessonMessage.FocusedBlank())
      .on("blur", () => LessonMessage.BlurredBlank()),
  ]);
};

/** A sizer's blank: a box of the input's size, no control. */
const blankTwin = (k: K, script: LessonScript, lines: LinesView | null) => {
  const slotOf = script.slots[script.blank] ?? fail(`no slot "${script.blank}"`);
  return lines?.blank == null ? null : k.el("span", { class: "ui-code-line ls-blank-row" }, [k.el("span", {}, [slotOf.prefix]), k.el("span", { class: "ui-input ui-input--mono ls-blank" }, [" "])]);
};

/** The primary (one solid button for the whole lesson) with why it cannot act yet, then the quiet secondaries. */
const actions = (h: Html.H<M>, k: K, script: LessonScript, view: PanelView) => {
  const ids = idsOf(script.slug);
  const offered = new Map(view.secondary.map((action) => [action.id, action]));
  const secondary = (id: "skip" | "pick" | "fix" | "swap" | "write", label: string, onPress: M, attrs: Readonly<Record<string, string | undefined>> = {}) =>
    Button(h, { variant: "text", label, onPress, attrs: { ...attrs, "data-ls": id, hidden: offered.has(id) ? undefined : "" } });
  return k.el("div", { class: "ls-actions" }, [
    k.el("div", { class: "ls-act-main" }, [
      Button(h, {
        variant: "solid",
        class: "ls-primary",
        label: view.primary.label,
        onPress: LessonMessage.ClickedPrimary(),
        disabled: view.primary.disabled,
        describedBy: ids.why,
        ref: PrimaryRef,
        attrs: { "data-ls": "primary" },
      }),
      k.el("p", { class: "ls-why ui-small", id: ids.why, "data-ls": "why", ...(view.primary.why === null ? { hidden: true } : {}) }, view.primary.why === null ? [] : [view.primary.why]),
    ]),
    // No secondary action on offer: the row is gone (the sizers hold the body's height, so nothing below moves).
    k.el("div", { class: "ls-act-more ui-actions", ...(offered.size === 0 ? { hidden: true } : {}) }, [
      secondary("skip", LESSON_COPY.skip, LessonMessage.ClickedSkip()),
      secondary("pick", script.pick, LessonMessage.ClickedPick(), { "aria-expanded": offered.get("pick")?.expanded === true ? "true" : "false", "aria-controls": ids.picks }),
      secondary("fix", script.fix, LessonMessage.ClickedShowFix()),
      secondary("swap", script.final.swap, LessonMessage.ClickedSwap()),
      secondary("write", LESSON_COPY.write, LessonMessage.ClickedWrite()),
    ]),
  ]);
};

/** A sizer's buttons: spans of the same classes and the longest words. */
const actionsTwin = (k: K, script: LessonScript) =>
  k.el("div", { class: "ls-actions" }, [
    k.el("div", { class: "ls-act-main" }, [k.el("span", { class: "ui-btn ui-btn--solid" }, [longestPrimary(script)]), k.el("p", { class: "ls-why ui-small" }, [script.emptyBlank])]),
    k.el("div", { class: "ls-act-more ui-actions" }, [k.el("span", { class: "ui-btn ui-btn--text" }, [script.pick]), k.el("span", { class: "ui-btn ui-btn--text" }, [script.fix])]),
  ]);

/** The widest primary label (the sizers' twin button). */
const longestPrimary = (script: LessonScript): string =>
  [...script.beats.map((beat) => beat.primary.label), LESSON_COPY.checking, LESSON_COPY.resume, LESSON_COPY.next, LESSON_COPY.retry].reduce((a, b) => (b.length > a.length ? b : a), "");

const linesBox = (k: K, lines: LinesView | null, blank: Child<M> | null, live: boolean) =>
  k.el("div", { class: "ui-code ls-lines", ...(live ? { "data-ls": "lines" } : {}), ...(lines === null ? { hidden: true } : {}) }, [
    k.el("pre", { class: "ui-code-pre ls-code" }, [
      k.el("code", { class: "ui-code-body" }, [
        k.el("span", { class: "ls-lines-part", ...(live ? { "data-ls": "before" } : {}) }, lines === null ? [] : linesOf(k, lines.before)),
        blank,
        k.el("span", { class: "ls-lines-part", ...(live ? { "data-ls": "after" } : {}) }, lines === null ? [] : linesOf(k, lines.after)),
      ]),
    ]),
  ]);

const words = (k: K, content: BodyContent, live: boolean, ids: ReturnType<typeof idsOf> | null, blank: Child<M> | null): Kids => [
  slot(k, "p", "say", sayOf(k, content.say), live),
  // The checker's own message, verbatim and whole (wrapped at the cell's width; it keeps its own line breaks).
  slot(k, "p", "detail", content.detail === null ? [] : [k.el("samp", {}, [content.detail])], live, { class: "ls-detail ui-small" }),
  slot(k, "p", "ask", content.ask === null ? [] : [content.ask], live),
  linesBox(k, content.lines, blank, live),
  slot(k, "p", "task", content.task === null ? [] : [content.task], live, ids === null ? {} : { id: ids.task }),
  slot(k, "p", "note", content.note === null ? [] : [content.note], live, { class: "ls-note ui-small" }),
  slot(k, "div", "claims", claimsOf(k, content.claims), live),
  slot(k, "p", "limits", content.limits === null ? [] : [content.limits], live, { class: "ls-limits ui-small" }),
];

/** The reader's layer: the words, the buttons right under them, the candidates and Full spec. */
const liveLayer = (h: Html.H<M>, k: K, script: LessonScript, view: PanelView) => {
  const ids = idsOf(script.slug);
  return k.el("div", { class: "ls-layer ls-live", "data-ls": "live" }, [
    ...words(k, contentOf(view), true, ids, blankRow(h, k, script, view.lines)),
    actions(h, k, script, view),
    k.el(
      "div",
      { class: "ls-picks ui-actions", id: ids.picks, role: "group", "aria-label": script.pick, "data-ls": "picks", ...(view.picks === null ? { hidden: true } : {}) },
      script.candidates.map((candidate, index) =>
        Button(h, { variant: "text", label: [k.el("code", {}, [candidate.text])], onPress: LessonMessage.ClickedCandidate({ index }), attrs: { "data-ls": "choose", "data-index": String(index) } }),
      ),
    ),
    k.details({ summary: LESSON_COPY.full, class: "ls-full" }, [k.el("div", { class: "ui-flow", "data-ls": "full" }, fullBodyOf(k, view.full, script.spec.file))]),
  ]);
};

/** An invisible arrangement (aria-hidden): only its height counts. */
const sizerLayer = (k: K, script: LessonScript, content: BodyContent) =>
  k.el("div", { class: "ls-layer ls-sizer", "aria-hidden": "true" }, [
    ...words(k, content, false, null, blankTwin(k, script, content.lines)),
    actionsTwin(k, script),
    k.el("div", { class: "ui-details ls-full" }, [k.el("div", { class: "ui-details-summary" }, [k.el("span", {}, [LESSON_COPY.full])])]),
  ]);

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
  const finalSay = `${longest(["Alice", "Bob"])} buys first. ${longest(["Alice", "Bob"])} can't buy at −1.`;
  const empty: BodyContent = { say: null, ask: null, lines: null, task: null, note: null, claims: [], limits: null, detail: null };
  const tagsRun = [{ text: LESSON_COPY.claim.example, tone: "default" as const }];
  const blankLines = { before: writeBeat.after.lines?.before ?? [], blank: { prefix: "", value: "", editable: true }, after: writeBeat.after.lines?.after ?? [] };
  return [
    // A change of a run: position, "Broken", the longest caption, one line.
    { ...empty, say: { tags: [{ text: LESSON_COPY.broken, tone: "violated" }], text: longest([...captions, ...steps]) }, lines: { before: [{ text: longest(script.canonical.map((entry) => entry.line)), mark: "mine" }], blank: null, after: [] } },
    // The first run's result and the task with Bob's lines.
    { ...empty, say: { tags: [{ text: LESSON_COPY.claim.run, tone: "default" }], text: saleBeat.after.say({ run: sale, results: [] }) }, ask: saleBeat.after.ask ?? null, lines: saleBeat.after.lines === undefined ? null : { before: saleBeat.after.lines.before, blank: null, after: saleBeat.after.lines.after }, task: saleBeat.after.task ?? null, note: saleBeat.after.note ?? null },
    // The blank, with the longest outcome.
    { ...empty, say: { tags: [{ text: LESSON_COPY.claim.run, tone: "default" }], text: longest(outcomeTexts) }, lines: blankLines, task: writeBeat.after.task ?? null },
    // The blank, with a line ttla could not read and the longest message this lesson's blank gets from the real checker (ch02.gen.ts).
    { ...empty, say: { tags: [], text: script.outcomeSay({ kind: "unreadable", message: "" }, "") }, lines: blankLines, task: writeBeat.after.task ?? null, detail: WORKED.longMessage },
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
// The no-JS parts: the start and the worked example (the build-time checker run)
// ---------------------------------------------------------------------------------------------

const workedExample = (k: K, script: LessonScript) => {
  const ids = idsOf(script.slug);
  const sale = workedSale();
  const saleBeat = script.beats.find((beat) => beat.id === "sale") ?? fail("no sale beat");
  const fixLines = [...Object.values(script.lines).map((line) => line.text), script.demo.line];
  const fixLine = fixLines.every((text) => text === fixLines[0]) ? (fixLines[0] ?? "") : fail("the worked fix writes different lines");
  const valuesText = (vars: Run["steps"][number]["vars"]): string => script.values(vars).map((part) => `${part.name} ${part.value}`).join(" · ");
  const steps = sale.steps.slice(1).map((step, index) => {
    const entry = script.canonical[index];
    const caption = entry !== undefined && entry.action === step.action ? entry.caption : script.stepSentence(step.action ?? "", sale.steps[index]?.vars ?? step.vars, step.vars);
    return k.el("li", {}, [k.el("code", {}, [step.action ?? ""]), ". ", caption, " ", k.el("code", { class: "ls-value" }, [valuesText(step.vars)])]);
  });
  return k.el("div", { class: "ls-nojs" }, [
    k.el("h3", { class: "ui-h3", id: ids.worked }, [LESSON_COPY.workedHeading]),
    k.el("ol", { class: "ls-worked", "aria-labelledby": ids.worked }, [
      ...steps,
      k.el("li", {}, [saleBeat.after.say({ run: sale, results: [] })]),
      k.el("li", {}, [LESSON_COPY.workedRepair, " ", k.el("code", {}, [`/\\ ${fixLine}`])]),
      k.el("li", {}, [script.final.checked(WORKED.fixedDistinct)]),
    ]),
  ]);
};

/** Without scripting: the start's rule line, its task and the spec (the live layer shows them with scripting). */
const startNoJs = (k: K, script: LessonScript) => {
  const view = panelView(script, initialState(script, startRun()));
  return k.el("div", { class: "ls-nojs" }, [
    k.el("div", { class: "ui-code ls-lines" }, [k.el("pre", { class: "ui-code-pre ls-code" }, [k.el("code", { class: "ui-code-body" }, linesOf(k, view.lines?.before ?? []))])]),
    view.task === null ? null : k.el("p", {}, [view.task]),
    k.details({ summary: LESSON_COPY.full, class: "ls-full" }, [k.el("div", { class: "ui-flow" }, fullBodyOf(k, view.full, script.spec.file, false))]),
  ]);
};

// ---------------------------------------------------------------------------------------------
// The lesson
// ---------------------------------------------------------------------------------------------

/** The step buttons and the counter under the drawing, then the values line over an invisible copy of the widest one. */
const stepRow = (h: Html.H<M>, k: K, script: LessonScript, view: PanelView, mounted: boolean) => {
  const step = (which: "back" | "forward", enabled: boolean) =>
    Button(h, {
      variant: "line",
      class: "ls-step ls-js",
      label: [chevron(k, which)],
      ariaLabel: which === "back" ? LESSON_COPY.back : LESSON_COPY.forward,
      onPress: LessonMessage.ClickedStep({ delta: which === "back" ? -1 : 1 }),
      disabled: !enabled,
      // The buttons keep their box before a run exists (`data-off`), so nothing moves.
      attrs: { "data-ls": which, "data-off": view.steps.on ? undefined : "" },
    });
  return k.el("div", { class: "ls-steps", ...(mounted ? {} : { inert: true }) }, [
    step("back", view.steps.back),
    k.el("span", { class: "ls-counter ui-label ls-js", "data-ls": "counter" }, [view.steps.counter]),
    step("forward", view.steps.forward),
    k.el("div", { class: "ls-values-cell" }, [
      h.p.attrs({ class: "ls-values ui-small", "data-ls": "values" }).ref(ValuesRef).children(...(valuesOf(k, view.values))),
      k.el("p", { class: "ls-values ls-values-size ui-small ls-js", "aria-hidden": "true" }, valuesOf(k, script.values(script.widestValues))),
    ]),
  ]);
};

/**
 * The drawing's box (reserved by CSS, 3:2, 168 px on short phones): the shared figure host, the stage alone,
 * driven by the run on screen and its step, and one sentence over it when the figure cannot draw the run.
 * The Worker serves it posed at the start (the figure's own run starts where the lesson does).
 */
const figureBox = (h: Html.H<M>, k: K, script: LessonScript, view: PanelView, note: string | null) => {
  const id = script.figure.id;
  if (!isFigureId(id)) fail(`the script's figure "${id}" is not a figure (src/figures/parts.ts FIGURE_IDS)`);
  const drawing = view.drawing ?? fail("the lesson always shows a run on the drawing");
  const live = traceOfRun(drawing.run, id, script.spec.file.replace(/\.tla$/, ""), drawing.kind);
  const on = (event: FigureEvent): M | typeof Component.noop => {
    switch (event._tag) {
      case "Stepped":
        return event.by === "reader" ? LessonMessage.SteppedDrawing({ step: event.step }) : Component.noop;
      case "Failed":
        // `load`: the stage says so itself, with Reload. `live`: the figure stays where it was, so the box says so.
        return event.reason === "live" ? LessonMessage.ReportedDrawing({ note: LESSON_COPY.noDrawing }) : Component.noop;
      case "Landed":
        return note === null ? Component.noop : LessonMessage.ReportedDrawing({ note: null });
      default:
        return Component.noop;
    }
  };
  return k.el("div", { class: "ls-figure ls-js", "data-ls": "figure" }, [
    FigureHost(h, { id, load: "eager", plate: false, stageLabel: script.figure.label, step: drawing.step, live }, on),
    k.el("p", { class: "ls-figure-note ui-small", "data-ls": "figure-note", ...(note === null ? { hidden: true } : {}) }, [note ?? LESSON_COPY.noDrawing]),
  ]);
};

/** The keyboard folds the drawing away only while the reader types in the blank. */
export const isFolded = (model: Pick<LessonModel, "keyboard" | "blankFocused">): boolean => model.keyboard && model.blankFocused;

export const lessonView = (h: Html.H<M>, script: LessonScript, model: LessonModel, figure: FigureWords) => {
  const k = kitFor(h);
  const ids = idsOf(script.slug);
  const view = panelView(script, model, figure);
  // The panel also keeps where the reader is in this tab (KeepLesson), in its resting form, once the lesson runs.
  const panel = h.div
    .attrs({ class: "ls-panel", "data-layer": view.layer, "data-beat": view.beat, "data-detail": view.detail !== null ? "" : undefined, "data-tall": isTall(view) ? "" : undefined })
    .onMount(KeepLesson({ slug: script.slug, live: model.mounted, state: restingForm(engineOf(model)) }).pipe(Mount.map(() => Component.noop)))
    .children(
      k.heading(2, [view.title], { id: ids.title, size: "h3", class: "ls-title" }),
      k.el("div", { class: "ls-stage" }, [figureBox(h, k, script, view, model.figureNote), stepRow(h, k, script, view, model.mounted)]),
      // One grid cell: the live layer over invisible sizers. Inert until the lesson runs: the served page is the first frame.
      k.el("div", { class: "ls-body ls-js", ...(model.mounted ? {} : { inert: true }) }, [liveLayer(h, k, script, view), ...sizers(script, workedSale()).map((content) => sizerLayer(k, script, content))]),
      startNoJs(k, script),
      k.srOnly([view.announce], "p", { role: "status", "aria-live": "polite", "data-ls": "announce" }),
    );
  return h.section
    .attrs({
      class: "ls-root",
      "data-ls": "root",
      "aria-labelledby": ids.title,
      "data-mounted": model.mounted ? "" : undefined,
      "data-keyboard": isFolded(model) ? "" : undefined,
      "data-picking": view.picks !== null ? "" : undefined,
    })
    .onMount(VirtualKeyboard.TrackKeyboard().pipe(Mount.map((band) => LessonMessage.ChangedKeyboard({ open: band !== null }))))
    .children(panel, workedExample(k, script));
};

function fail(what: string): never {
  throw new Error(`[lesson] ${what}`);
}
