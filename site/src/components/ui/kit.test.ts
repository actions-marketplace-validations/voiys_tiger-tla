/**
 * The site's kit (`kitFor(h)`): every component's markup, classes and validation, and the options only
 * Effect UI has (a heading a Command focuses, a details the Model owns).
 *
 * `CASES` pin the exact HTML each component draws. The tests after them check behaviour on the markup
 * a view renders: escaping, refused attributes, accessible names, command and code layout, tables,
 * form controls and highlighting. `copiesOf` reads what each copy button was given.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Effect, Schema } from "effect";
import { UiSchema, View } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { HtmlPlay, HtmlScene } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { markupOf, renderView } from "../../../test/support/render.ts";
import { FACTS } from "../../facts.ts";
import { LANGS, highlightLines, langFromFence, tokenize, type Lang } from "../../ui/highlight.ts";
import { Button } from "./Button.ts";
import { kitFor, type Node, type SiteKit } from "./kit.ts";

type Kit = SiteKit<never>;
type Case = readonly [name: string, effect: (k: Kit) => Node, html: string];

const LEASE_TLA = readFileSync(path.join(import.meta.dir, "../../../public/specs/Lease.tla"), "utf8");

// ---------------------------------------------------------------------------------------------
// Helpers: a rendered view as a small DOM, what a view throws, what its copy buttons were given
// ---------------------------------------------------------------------------------------------

interface Dom {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: Array<Dom | string>;
}

const VOID = new Set(["input", "br", "hr", "wbr"]);
const decode = (value: string): string => value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/** The elements and text of an HTML string (a bare attribute is `""`). */
const parse = (html: string): Array<Dom | string> => {
  const root: Dom = { tag: "#root", attrs: {}, children: [] };
  const open: Array<Dom> = [root];
  for (const match of html.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s=>]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/g)) {
    const parent = open[open.length - 1] as Dom;
    if (match[4] !== undefined) {
      parent.children.push(decode(match[4]));
    } else if (match[1] === "/") {
      open.pop();
    } else {
      const attrs: Record<string, string> = {};
      for (const [, name, value] of (match[3] ?? "").matchAll(/([^\s=]+)(?:="([^"]*)")?/g)) attrs[name ?? ""] = decode(value ?? "");
      const element: Dom = { tag: match[2] ?? "", attrs, children: [] };
      parent.children.push(element);
      if (!VOID.has(element.tag)) open.push(element);
    }
  }
  return root.children;
};

const elementsOf = (node: Dom | string): ReadonlyArray<Dom> => (typeof node === "string" ? [] : [node, ...node.children.flatMap(elementsOf)]);
const find = (root: Dom | string, predicate: (node: Dom) => boolean): ReadonlyArray<Dom> => elementsOf(root).filter(predicate);
const hasClass = (node: Dom, name: string): boolean => (node.attrs.class ?? "").split(" ").includes(name);
const textOf = (node: Dom | string): string => (typeof node === "string" ? node : node.children.map(textOf).join(""));
const childElements = (node: Dom): ReadonlyArray<Dom> => node.children.filter((child): child is Dom => typeof child !== "string");

/** What a view with the kit draws, as a DOM: its one root element. */
const dom = async (build: (k: Kit) => Node): Promise<Dom> => {
  const [root] = parse(await renderView((h) => build(kitFor(h))));
  if (root === undefined || typeof root === "string") throw new Error("the view drew no element");
  return root;
};

const html = (build: (k: Kit) => Node): Promise<string> => renderView((h) => build(kitFor(h)));

/** Runs `use` with the kit while a view renders (for what a kit function returns besides a node). */
const within = async <T>(use: (k: Kit) => T): Promise<T> => {
  let result: { readonly value: T } | undefined;
  await renderView((h) => {
    result = { value: use(kitFor(h)) };
    return h.div;
  });
  if (result === undefined) throw new Error("the view did not run");
  return result.value;
};

/** The message of the error a kit call throws. */
const refusal = async (call: (k: Kit) => unknown): Promise<string> => {
  let message: string | undefined;
  await renderView((h) => {
    try {
      call(kitFor(h));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    return h.div;
  });
  if (message === undefined) throw new Error("the call did not throw");
  return message;
};

/** The text and label of every copy button a kit node holds, in order. */
const copiesOf = async (build: (k: Kit) => Node): Promise<ReadonlyArray<{ readonly text: string; readonly label: string; readonly key: string | undefined }>> => {
  const found: Array<{ readonly text: string; readonly label: string; readonly key: string | undefined }> = [];
  await renderView((h) => {
    const visit = (node: any): void => {
      if (node === null || typeof node !== "object") return;
      if (node._tag === "Child") found.push({ text: node.props.text, label: node.props.label, key: node.key });
      for (const child of node.children ?? []) visit(child);
    };
    visit(View.toNode(build(kitFor(h)) as never));
    return h.div;
  });
  return found;
};

// ---------------------------------------------------------------------------------------------
// What every component draws
// ---------------------------------------------------------------------------------------------

const CASES: ReadonlyArray<Case> = [
  ["icon", (k) => k.icon("copy", "x"), "<svg class=\"ui-icon ui-icon--copy x\" viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1\" stroke-linecap=\"square\" stroke-linejoin=\"round\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M5.5 5.5h8v8h-8z\" vector-effect=\"non-scaling-stroke\"></path><path d=\"M10.5 3.5v-1h-8v8h1\" vector-effect=\"non-scaling-stroke\"></path></svg>"],
  ["srOnly", (k) => k.srOnly(["hidden"], "p"), "<p class=\"sr-only\">hidden</p>"],
  ["skipLink", (k) => k.skipLink(), "<a class=\"ui-skip\" href=\"#page-host\">Skip to content</a>"],
  ["liveRegion", (k) => k.liveRegion({ id: "ui-status" }), "<div class=\"sr-only\" id=\"ui-status\" role=\"status\" aria-live=\"polite\" aria-atomic=\"true\"></div>"],
  ["cell section", (k) => k.cell({ as: "section", labelledBy: "h", tone: "panel", pad: "tight", span: 7, id: "c" }, ["x"]), "<section class=\"cell cell--panel cell--tight span-7\" id=\"c\" aria-labelledby=\"h\">x</section>"],
  ["inkCell", (k) => k.inkCell({ label: "Close" }, ["x"]), "<div class=\"cell cell--ink\" aria-label=\"Close\">x</div>"],
  ["cellRow", (k) => k.cellRow([k.cell({ span: 7 }, ["a"]), k.cell({ span: 5 }, ["b"])], { class: "r" }), "<div class=\"cell-row r\"><div class=\"cell span-7\">a</div><div class=\"cell span-5\">b</div></div>"],
  ["col, flow, actions, stack", (k) => k.col(1, 4, [k.flow(["a"]), k.actions(["b"]), k.stack(3, ["c"])], { class: "k" }), "<div class=\"c-1-4 ui-flow k\"><div class=\"ui-flow\">a</div><div class=\"ui-actions\">b</div><div class=\"ui-stack gap-3\">c</div></div>"],
  ["heading second", (k) => k.heading(1, ["Main"], { id: "t", size: "display", second: "Second" }), "<h1 class=\"ui-display\" id=\"t\">Main <span class=\"ui-heading-second\">Second</span></h1>"],
  ["heading a Command focuses", (k) => k.heading(2, ["Result"], { id: "r", tabIndex: -1 }), "<h2 class=\"ui-h2\" id=\"r\" tabindex=\"-1\">Result</h2>"],
  ["highlight, codeLine", (k) => k.flow([k.codeLine("Next == x' = x + 1", { lang: "tla", mark: true, end: [k.code("new")] }), ...k.highlight("Init == x = 0\nVARIABLE x", "tla")]), "<div class=\"ui-flow\"><span class=\"ui-code-line\" data-mark><span class=\"syn-name\">Next</span> <span class=\"syn-operator\">==</span> <span class=\"syn-name\">x'</span> <span class=\"syn-operator\">=</span> x <span class=\"syn-operator\">+</span> <span class=\"syn-number\">1</span><code class=\"ui-inline-code\">new</code></span><span class=\"syn-name\">Init</span> <span class=\"syn-operator\">==</span> x <span class=\"syn-operator\">=</span> <span class=\"syn-number\">0</span>\n<span class=\"syn-keyword\">VARIABLE</span> x</div>"],
  ["lead, small, label, prose", (k) => k.prose([k.lead(["l"]), k.small(["s"]), k.label(["x"], { as: "h3", tone: "ink", id: "y" })]), "<div class=\"ui-prose\"><p class=\"ui-lead\">l</p><p class=\"ui-small\">s</p><h3 class=\"ui-label ui-label--ink\" id=\"y\">x</h3></div>"],
  ["callout", (k) => k.callout({ label: "Note", tone: "tip" }, ["body"]), "<div class=\"ui-callout ui-flow\" role=\"note\" data-kind=\"tip\"><p class=\"ui-label\">Note</p>body</div>"],
  ["code short and long", (k) => k.flow([k.code("--diff-trace"), k.code("https://raw.githubusercontent.com/voiys/tiger-tla/main/install.sh")]), "<div class=\"ui-flow\"><code class=\"ui-inline-code\">--diff-trace</code><code class=\"ui-inline-code ui-inline-code--long\"><span class=\"ui-code-piece\">https://</span><wbr><span class=\"ui-code-piece\">raw.githubusercontent.com/</span><wbr><span class=\"ui-code-piece\">voiys/</span><wbr><span class=\"ui-code-piece\">tiger-tla/</span><wbr><span class=\"ui-code-piece\">main/</span><wbr><span class=\"ui-code-piece\">install.sh</span></code></div>"],
  ["kbd, tlaPlus, withTlaPlus", (k) => k.flow([k.kbd("K"), k.tlaPlus(), ...k.withTlaPlus("The TLA+ Arena", { plain: true })]), "<div class=\"ui-flow\"><kbd class=\"ui-kbd\">K</kbd><span class=\"ui-tlaplus\">TLA<sup>+</sup></span>The <span class=\"ui-tlaplus\">TLA<sup>+</sup></span> Arena</div>"],
  ["button link and disabled", (k) => k.flow([k.button({ label: "Go TLA+", variant: "solid", href: "/x" }), k.button({ label: "Off", variant: "line", disabled: true, describedBy: ["why"] })]), "<div class=\"ui-flow\"><a class=\"ui-btn ui-btn--solid\" href=\"/x\"><span class=\"ui-btn-label\">Go <span class=\"ui-tlaplus\">TLA<sup>+</sup></span></span></a><button class=\"ui-btn ui-btn--line\" type=\"button\" aria-describedby=\"why\" aria-disabled=\"true\">Off</button></div>"],
  ["link external", (k) => k.link({ href: "https://example.com/a", label: "Ex" }), "<a class=\"ui-link ui-link--external\" href=\"https://example.com/a\" rel=\"noopener\">Ex<svg class=\"ui-icon ui-icon--external ui-ext\" viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1\" stroke-linecap=\"round\" stroke-linejoin=\"round\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M5 11 11 5\" vector-effect=\"non-scaling-stroke\"></path><path d=\"M6 4.5h5.5V10\" vector-effect=\"non-scaling-stroke\"></path></svg><span class=\"sr-only\"> (external)</span></a>"],
  ["commandRow PS>", (k) => k.commandRow({ command: "irm https://raw.githubusercontent.com/voiys/tiger-tla/main/install.ps1 | iex", prompt: "PS>" }), "<div class=\"ui-cmd\" data-prompt=\"PS&gt;\"><span class=\"ui-cmd-prompt\" aria-hidden=\"true\">PS&gt;</span><code class=\"ui-cmd-text\"><span class=\"ui-cmd-arg\">irm</span> <span class=\"ui-cmd-arg\"><span class=\"ui-cmd-host\"><span class=\"ui-code-piece\">https://</span><wbr><span class=\"ui-code-piece\">raw.githubusercontent.com/</span></span><wbr><span class=\"ui-code-piece\">voiys/</span><wbr><span class=\"ui-code-piece\">tiger-tla/</span><wbr><span class=\"ui-code-piece\">main/</span><wbr><span class=\"ui-code-piece\">install.ps1</span></span> <span class=\"ui-cmd-arg\">| iex</span></code><button class=\"ui-copy\" aria-label=\"Copy command: irm https://raw.githubusercontent.com/voiys/tiger-tla/main/install.ps1 | iex\" type=\"button\"><svg class=\"ui-icon ui-icon--copy ui-copy-idle\" viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1\" stroke-linecap=\"square\" stroke-linejoin=\"round\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M5.5 5.5h8v8h-8z\" vector-effect=\"non-scaling-stroke\"></path><path d=\"M10.5 3.5v-1h-8v8h1\" vector-effect=\"non-scaling-stroke\"></path></svg><svg class=\"ui-icon ui-icon--check ui-copy-done\" viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1\" stroke-linecap=\"round\" stroke-linejoin=\"round\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M3 8.5 6.5 12 13 4.5\" vector-effect=\"non-scaling-stroke\"></path></svg><span class=\"ui-copy-tip\" aria-hidden=\"true\"></span></button></div>"],
  ["codeBlock marks", (k) => k.codeBlock({ title: "Spec.tla", code: "---- MODULE Spec ----\nVARIABLE x\nInit == x = 0\n====\n", lang: "tla", marks: [2], violated: [{ line: 3, note: "here" }], numbered: true }), "<div class=\"ui-code\" data-lang=\"tla\"><div class=\"ui-code-bar\"><span class=\"ui-code-title\">Spec.tla</span><button class=\"ui-copy\" aria-label=\"Copy Spec.tla\" type=\"button\"><svg class=\"ui-icon ui-icon--copy ui-copy-idle\" viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1\" stroke-linecap=\"square\" stroke-linejoin=\"round\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M5.5 5.5h8v8h-8z\" vector-effect=\"non-scaling-stroke\"></path><path d=\"M10.5 3.5v-1h-8v8h1\" vector-effect=\"non-scaling-stroke\"></path></svg><svg class=\"ui-icon ui-icon--check ui-copy-done\" viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1\" stroke-linecap=\"round\" stroke-linejoin=\"round\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M3 8.5 6.5 12 13 4.5\" vector-effect=\"non-scaling-stroke\"></path></svg><span class=\"ui-copy-tip\" aria-hidden=\"true\"></span></button></div><pre class=\"ui-code-pre\" role=\"region\" tabindex=\"0\" aria-label=\"Spec.tla\" data-scroll-region style=\"--lines:4;--ln-digits:1\"><code class=\"ui-code-body\"><span class=\"ui-code-line\"><span class=\"ui-code-ln\" aria-hidden=\"true\">1</span><span class=\"syn-operator\">----</span> <span class=\"syn-keyword\">MODULE</span> Spec <span class=\"syn-operator\">----</span>\n</span><span class=\"ui-code-line\" data-mark><span class=\"ui-code-ln\" aria-hidden=\"true\">2</span><span class=\"syn-keyword\">VARIABLE</span> x\n</span><span class=\"ui-code-line\" data-violated><span class=\"ui-code-vrow\"><span class=\"ui-code-src\"><span class=\"ui-code-ln\" aria-hidden=\"true\">3</span><span class=\"syn-name\">Init</span> <span class=\"syn-operator\">==</span> x <span class=\"syn-operator\">=</span> <span class=\"syn-number\">0</span></span><span class=\"ui-code-flag\">here</span></span>\n</span><span class=\"ui-code-line\"><span class=\"ui-code-ln\" aria-hidden=\"true\">4</span><span class=\"syn-operator\">====</span></span></code></pre></div>"],
  ["codeBlock ranges untitled", (k) => k.codeBlock({ title: "a.sh", code: "a\nb\nc\nd\ne\n", lang: "sh", ranges: [[1, 2], [4, 5]], showTitle: false }), "<div class=\"ui-code\" data-lang=\"sh\"><div class=\"ui-code-bar ui-code-bar--untitled\"><button class=\"ui-copy\" aria-label=\"Copy a.sh\" type=\"button\"><svg class=\"ui-icon ui-icon--copy ui-copy-idle\" viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1\" stroke-linecap=\"square\" stroke-linejoin=\"round\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M5.5 5.5h8v8h-8z\" vector-effect=\"non-scaling-stroke\"></path><path d=\"M10.5 3.5v-1h-8v8h1\" vector-effect=\"non-scaling-stroke\"></path></svg><svg class=\"ui-icon ui-icon--check ui-copy-done\" viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1\" stroke-linecap=\"round\" stroke-linejoin=\"round\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M3 8.5 6.5 12 13 4.5\" vector-effect=\"non-scaling-stroke\"></path></svg><span class=\"ui-copy-tip\" aria-hidden=\"true\"></span></button></div><pre class=\"ui-code-pre\" role=\"region\" tabindex=\"0\" aria-label=\"a.sh\" data-scroll-region style=\"--lines:5;--ln-digits:0\"><code class=\"ui-code-body\"><span class=\"ui-code-line\"><span class=\"syn-keyword\">a</span>\n</span><span class=\"ui-code-line\"><span class=\"syn-keyword\">b</span>\n</span><span class=\"ui-code-line ui-code-gap\" aria-hidden=\"true\"><span class=\"ui-code-gap-mark\">⋯</span>\n</span><span class=\"ui-code-line\"><span class=\"syn-keyword\">d</span>\n</span><span class=\"ui-code-line\"><span class=\"syn-keyword\">e</span></span></code></pre></div>"],
  ["terminalBlock", (k) => k.terminalBlock({ command: "ttla Spec.tla", output: "ok\n" }), "<div class=\"ui-code ui-term\" data-lang=\"text\"><div class=\"ui-code-bar\"><span class=\"ui-code-title\"><span class=\"ui-term-prompt\" aria-hidden=\"true\">$ </span>ttla Spec.tla</span><button class=\"ui-copy\" aria-label=\"Copy command: ttla Spec.tla\" type=\"button\"><svg class=\"ui-icon ui-icon--copy ui-copy-idle\" viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1\" stroke-linecap=\"square\" stroke-linejoin=\"round\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M5.5 5.5h8v8h-8z\" vector-effect=\"non-scaling-stroke\"></path><path d=\"M10.5 3.5v-1h-8v8h1\" vector-effect=\"non-scaling-stroke\"></path></svg><svg class=\"ui-icon ui-icon--check ui-copy-done\" viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1\" stroke-linecap=\"round\" stroke-linejoin=\"round\" focusable=\"false\" aria-hidden=\"true\"><path d=\"M3 8.5 6.5 12 13 4.5\" vector-effect=\"non-scaling-stroke\"></path></svg><span class=\"ui-copy-tip\" aria-hidden=\"true\"></span></button></div><pre class=\"ui-code-pre\" role=\"region\" tabindex=\"0\" aria-label=\"Output of ttla Spec.tla\" data-scroll-region style=\"--lines:1;--ln-digits:0\"><code class=\"ui-code-body\"><span class=\"ui-code-line\">ok</span></code></pre></div>"],
  ["table scroll", (k) => k.table({ caption: "T", head: ["A", "B"], rows: [["1", "2"]], numeric: [1], mobile: "scroll" }), "<div class=\"ui-table\" data-mobile=\"scroll\"><p class=\"ui-table-caption\" aria-hidden=\"true\">T</p><div class=\"ui-table-scroll\" role=\"region\" tabindex=\"0\" aria-label=\"T\" data-scroll-region><table><caption class=\"ui-table-caption sr-only\">T</caption><thead><tr><th scope=\"col\">A</th><th class=\"ui-num\" scope=\"col\">B</th></tr></thead><tbody><tr><th scope=\"row\">1</th><td class=\"ui-num\">2</td></tr></tbody></table></div></div>"],
  ["table stack, markup head", (k) => k.table({ caption: "T", head: ["A", [k.code("--b")], "C"], rows: [["1", "2", "3"]], mobile: "stack" }), "<div class=\"ui-table\" data-mobile=\"stack\"><div class=\"ui-table-scroll\" role=\"region\" tabindex=\"0\" aria-label=\"T\" data-scroll-region><table role=\"table\"><caption class=\"ui-table-caption\">T</caption><thead role=\"rowgroup\"><tr role=\"row\"><th role=\"columnheader\" scope=\"col\">A</th><th role=\"columnheader\" scope=\"col\"><code class=\"ui-inline-code\">--b</code></th><th role=\"columnheader\" scope=\"col\">C</th></tr></thead><tbody role=\"rowgroup\"><tr role=\"row\"><th role=\"rowheader\" scope=\"row\">1</th><td role=\"cell\" data-label=\"--b\">2</td><td role=\"cell\" data-label=\"C\">3</td></tr></tbody></table></div></div>"],
  ["barTable", (k) => k.barTable({ caption: "B", nameHeader: "n", valueHeader: "v", rows: [{ name: "a", value: 1, valueText: "1 s", ours: true }, { name: "b", value: 2, valueText: "2 s" }] }), "<div class=\"ui-bars\"><table role=\"table\"><caption class=\"ui-table-caption\">B</caption><thead class=\"ui-bars-head\" role=\"rowgroup\"><tr role=\"row\"><th role=\"columnheader\" scope=\"col\">n</th><th role=\"columnheader\" scope=\"col\">v</th></tr></thead><tbody role=\"rowgroup\"><tr role=\"row\" data-ours><th role=\"rowheader\" scope=\"row\">a</th><td role=\"cell\"><span class=\"ui-bar\" aria-hidden=\"true\" style=\"--bar:50.00%\"></span><span class=\"sr-only\">1 s</span></td></tr><tr role=\"row\"><th role=\"rowheader\" scope=\"row\">b</th><td role=\"cell\"><span class=\"ui-bar\" aria-hidden=\"true\" style=\"--bar:100.00%\"></span><span class=\"sr-only\">2 s</span></td></tr></tbody></table></div>"],
  ["points, ruledList, tag", (k) => k.flow([k.points([{ lead: "L", body: "B" }]), k.ruledList([["a"], ["b"]]), k.tag("violated", "violated")]), "<div class=\"ui-flow\"><ul class=\"ui-points\"><li><strong class=\"ui-points-lead\">L</strong> B</li></ul><ul class=\"ui-ruled\"><li>a</li><li>b</li></ul><span class=\"ui-tag ui-tag--violated\">violated</span></div>"],
  ["form controls", (k) => k.flow([k.input({ id: "i", label: "I", hint: "h", error: "e" }), k.select({ id: "s", label: "S", options: [{ value: "a", label: "A" }], value: "a" }), k.checkbox({ id: "c", label: "C", checked: true }), k.radio({ name: "r", legend: "R", value: "a", options: [{ id: "ra", value: "a", label: "A" }] }), k.range({ id: "g", label: "G", min: 0, max: 4, value: 2 })]), "<div class=\"ui-flow\"><div class=\"ui-field ui-field--invalid\"><label class=\"ui-field-label\" for=\"i\">I</label><input class=\"ui-input\" id=\"i\" type=\"text\" aria-describedby=\"i-hint i-error\" aria-invalid=\"true\"><p class=\"ui-field-hint\" id=\"i-hint\">h</p><p class=\"ui-field-error\" id=\"i-error\">e</p></div><div class=\"ui-field\"><label class=\"ui-field-label\" for=\"s\">S</label><select class=\"ui-select\" id=\"s\"><option value=\"a\" selected>A</option></select></div><label class=\"ui-check\" for=\"c\"><input class=\"ui-check-input ui-checkbox\" id=\"c\" type=\"checkbox\" checked><span class=\"ui-check-label\">C</span></label><fieldset class=\"ui-radios\"><legend class=\"ui-field-label\">R</legend><label class=\"ui-check\" for=\"ra\"><input class=\"ui-check-input ui-radio\" id=\"ra\" type=\"radio\" name=\"r\" value=\"a\" checked><span class=\"ui-check-label\">A</span></label></fieldset><div class=\"ui-field\"><label class=\"ui-field-label\" for=\"g\">G</label><input class=\"ui-range\" id=\"g\" type=\"range\" value=\"2\" min=\"0\" max=\"4\" step=\"1\"></div></div>"],
  ["details", (k) => k.details({ summary: "More", open: true }, ["body"]), "<details class=\"ui-details\" open><summary class=\"ui-details-summary\"><span>More</span><span class=\"ui-details-mark\" aria-hidden=\"true\"></span></summary><div class=\"ui-details-body ui-flow\">body</div></details>"],
];

describe("the kit's markup", () => {
  for (const [name, effect, expected] of CASES) {
    test(name, async () => {
      expect(markupOf(await html(effect))).toEqual(markupOf(expected));
    });
  }
});

// ---------------------------------------------------------------------------------------------
// What only the Effect UI kit has: a heading a Command focuses, a details the Model owns.
// ---------------------------------------------------------------------------------------------

const Verdict = Html.ref("verdict", "h2");
const ResultMessage = UiSchema.TaggedEnum({ Checked: {}, Focused: {}, Toggled: { open: Schema.Boolean } });

const Result = Html.component({ name: "Result", model: Schema.Struct({ open: Schema.Boolean }), message: ResultMessage }).make({
  init: () => ({ open: false }),
  update: {
    Checked: ($) => $.run(HtmlCommand.focus(Verdict, () => ResultMessage.Focused())),
    Focused: ($) => $.model,
    Toggled: ($, { open }) => $.evolve({ open }),
  },
  view: (h, model) => {
    const k = kitFor(h);
    return h.div.children(
      Button(h, { variant: "solid", label: "Check", onPress: ResultMessage.Checked() }),
      k.heading(2, ["Result"], { ref: Verdict, tabIndex: -1 }),
      k.details({ summary: "Show all 37 lines", open: model.open, onToggle: (open) => ResultMessage.Toggled({ open }) }, ["the rest"]),
      h.p.children(model.open ? "is open" : "is closed"),
    );
  },
});

const OPEN_DETAILS =
  '<details class="ui-details" open><summary class="ui-details-summary"><span>More</span><span class="ui-details-mark" aria-hidden="true"></span></summary><div class="ui-details-body ui-flow">body</div></details>';

describe("the kit's own options", () => {
  test("heading ref: a Command moves focus to the heading", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Result, {});
      yield* play.click("Check");
      yield* play.expect(Locator.text("Result")).toBeFocused();
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise));

  test("details onToggle: the browser's toggle reaches the Model, and the Model's open is drawn", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(Result, {});
      scene
        .expect(Locator.tag("details"))
        .toHaveAttribute("open", false)
        .fire(Locator.tag("details"), "toggle", { open: true })
        .expect(Locator.text("is open"))
        .toExist();
    }).pipe(Effect.scoped, Effect.runPromise));

  test("details onToggle: the server draws the Model's open as an open details", async () => {
    const rendered = await renderView((h) => kitFor(h).details({ summary: "More", open: true, onToggle: () => undefined as never }, ["body"]));
    expect(markupOf(rendered)).toEqual(markupOf(OPEN_DETAILS));
  });

  test("details without onToggle is the native disclosure", async () => {
    expect(markupOf(await html((k) => k.details({ summary: "More", open: true }, ["body"])))).toEqual(markupOf(OPEN_DETAILS));
  });
});

// ---------------------------------------------------------------------------------------------
// Elements: escaping, refused attributes, copy buttons
// ---------------------------------------------------------------------------------------------

describe("el", () => {
  test("escapes text and attribute values", async () => {
    expect(await html((k) => k.el("a", { href: "/q?a=1&b=<2>", title: 'say "hi" & <bye>' }, ["<script>alert(1)</script> & done"]))).toBe(
      '<a href="/q?a=1&amp;b=&lt;2&gt;" title="say &quot;hi&quot; &amp; &lt;bye&gt;">&lt;script&gt;alert(1)&lt;/script&gt; &amp; done</a>',
    );
  });

  test("draws vars, booleans and void elements", async () => {
    expect(await html((k) => k.el("pre", { vars: { "--lines": "30" } }))).toBe('<pre style="--lines:30"></pre>');
    expect(await html((k) => k.el("input", { type: "checkbox", checked: true, disabled: false }))).toBe('<input type="checkbox" checked>');
    expect(await html((k) => k.el("details", { open: true, hidden: false }, ["x"]))).toBe("<details open>x</details>");
  });

  test("refuses unknown attributes, script URLs and misplaced SVG attributes", async () => {
    expect(await refusal((k) => k.el("div", { onclick: "x" } as never))).toMatch(/unknown attribute/);
    // An action or raw markup is not an attribute of this kit.
    expect(await refusal((k) => k.el("div", { on: { click: ["go", ""] } } as never))).toMatch(/unknown attribute "on"/);
    expect(await refusal((k) => k.el("div", { inner: "<b>x</b>" } as never))).toMatch(/unknown attribute "inner"/);
    expect(await refusal((k) => k.el("a", { href: " javascript:alert(1)" }))).toMatch(/script scheme/);
    expect(await refusal((k) => k.el("div", { d: "M0 0" }))).toMatch(/SVG attribute/);
    expect(await refusal((k) => k.el("pre", { vars: { "--Bad Name": "1" } as never }))).toMatch(/custom property/);
  });

  test("br and hr are void, blockquote escapes like any element", async () => {
    expect(await html((k) => k.el("p", {}, ["one", k.el("br"), "two"]))).toBe("<p>one<br>two</p>");
    expect(await html((k) => k.el("hr", { class: "x" }))).toBe('<hr class="x">');
    expect(await html((k) => k.el("blockquote", {}, [k.el("p", {}, ["<quoted> & said"])]))).toBe("<blockquote><p>&lt;quoted&gt; &amp; said</p></blockquote>");
    expect(await refusal((k) => k.el("input", {}, ["child"]))).toMatch(/void element/);
    expect(await refusal((k) => k.el("br", {}, ["x"]))).toMatch(/void element/);
    expect(await refusal((k) => k.el("hr", {}, ["x"]))).toMatch(/void element/);
  });

  test("download renders bare or with a file name", async () => {
    expect(await html((k) => k.link({ href: "/specs/A.tla", label: "A.tla", download: true }))).toBe('<a class="ui-link" href="/specs/A.tla" download>A.tla</a>');
    expect(await html((k) => k.el("a", { href: "/x", download: "x.tla" }, ["x"]))).toBe('<a href="/x" download="x.tla">x</a>');
    expect(await html((k) => k.el("a", { href: "/x", download: false }, ["x"]))).toBe('<a href="/x">x</a>');
  });
});

describe("copy buttons", () => {
  test("a command row copies its command, a code block its source, a terminal block its command", async () => {
    expect(await copiesOf((k) => k.commandRow({ command: "ttla Spec.tla" }))).toEqual([{ text: "ttla Spec.tla", label: "Copy command: ttla Spec.tla", key: "Copy command: ttla Spec.tla" }]);
    expect((await copiesOf((k) => k.codeBlock({ title: "A.tla", code: "a\nb\n", lang: "tla" })))[0]).toMatchObject({ text: "a\nb", label: "Copy A.tla" });
    expect((await copiesOf((k) => k.terminalBlock({ command: "ttla A.tla", output: "x" })))[0]).toMatchObject({ text: "ttla A.tla", label: "Copy command: ttla A.tla" });
  });

  test("two buttons with one label get distinct keys, numbered in render order", async () => {
    const keys = (await copiesOf((k) => k.flow([k.commandRow({ command: "ttla" }), k.commandRow({ command: "ttla" }), k.commandRow({ command: "ttla" })]))).map((copy) => copy.key);
    expect(keys).toEqual(["Copy command: ttla", "Copy command: ttla#2", "Copy command: ttla#3"]);
  });

  test("a copy button has no default name: it says what it copies (a bare or empty name is refused)", async () => {
    expect(await refusal((k) => k.copyButton({ text: "a", label: "Copy" }))).toMatch(/Copy <what it copies>/);
    expect(await refusal((k) => k.copyButton({ text: "a", label: "" }))).toMatch(/Copy <what it copies>/);
    expect(await refusal((k) => k.copyButton({ text: "a", label: "Copy " }))).toMatch(/Copy <what it copies>/);
  });
});

// ---------------------------------------------------------------------------------------------
// Accessible names
// ---------------------------------------------------------------------------------------------

const SAMPLES: ReadonlyArray<readonly [string, (k: Kit) => Node]> = [
  ["cell", (k) => k.cell({ as: "section", labelledBy: "h-spec", tone: "panel", pad: "tight", id: "spec" }, [k.heading(2, ["A spec is the steps and the rule."], { id: "h-spec" })])],
  ["inkCell", (k) => k.inkCell({ as: "section", labelledBy: "h-close" }, [k.heading(2, ["Start with a spec that already has a bug in it."], { id: "h-close" })])],
  ["cellRow", (k) => k.cellRow([k.cell({ span: 6 }, ["left"]), k.cell({ span: 6, tone: "panel" }, ["right"])])],
  ["cellRow quad", (k) => k.cellRow([k.cell({}, ["a"]), k.cell({}, ["b"]), k.cell({}, ["c"]), k.cell({}, ["d"])], { quad: true })],
  ["col + flow + stack", (k) => k.col(1, 6, [k.flow([k.label(["TLA+ model checker"]), k.heading(1, ["The fastest TLA+ model checker."], { size: "display", second: "One binary, no Java." }), k.lead(["You write the steps.", k.el("strong", {}, ["ttla"])]), k.stack(2, ["x"])])])],
  ["actions + button", (k) => k.actions([k.button({ label: "Open the playground", variant: "solid", href: "/playground" }), k.button({ label: "Read the docs", variant: "line" })])],
  ["link external", (k) => k.link({ href: FACTS.repo.releasesUrl, label: "Releases" })],
  ["link internal current", (k) => k.link({ href: "/docs", label: "Docs", current: true })],
  ["link download (name)", (k) => k.link({ href: "/specs/Oversell.tla", label: "Oversell.tla", download: "Oversell.tla" })],
  ["link download (true)", (k) => k.link({ href: "/specs/Oversell.cfg", label: "Oversell.cfg", download: true })],
  ["tlaPlus", (k) => k.el("p", {}, k.withTlaPlus("The TLA⁺ Arena is an independent benchmark."))],
  ["commandRow", (k) => k.commandRow({ command: FACTS.install.unix })],
  ["copyButton", (k) => k.copyButton({ text: 'a<b>&"c', label: "Copy a" })],
  ["codeBlock", (k) => k.codeBlock({ title: "Lease.tla", code: LEASE_TLA, lang: "tla", numbered: true, marks: [3], violated: [{ line: 38, note: "violated" }] })],
  ["terminalBlock", (k) => k.terminalBlock({ command: "ttla -workers auto --diff-trace Lease.tla", output: "Error: Invariant NoStaleWrite is violated.\n12", violated: [{ line: 1 }] })],
  ["table scroll", (k) => k.table({ caption: "TLA⁺ Arena", head: ["Checker", "CPU time"], rows: [["ttla", "83.7 s"], ["TLC", "2,379.1 s"]], numeric: [1], mobile: "scroll" })],
  ["table stack", (k) => k.table({ caption: "Other commands", captionHidden: true, head: ["Command", "What it does"], rows: [[[k.code("ttla lsp")], "Language server."]], mobile: "stack" })],
  ["barTable", (k) => k.barTable({ caption: "CPU time on the same models. A shorter bar is less time.", nameHeader: "Checker", valueHeader: "CPU time", rows: FACTS.arena.checkers.map((c) => ({ name: c.name, value: c.cpuSeconds, valueText: `${c.cpuSeconds} s`, ours: c.id === "ttla" })) })],
  ["points", (k) => k.points([{ lead: "Every state once.", body: "Each new state gets a 128-bit fingerprint." }])],
  ["ruledList", (k) => k.ruledList([["macOS and Linux", k.commandRow({ command: FACTS.install.unix })]])],
  ["tags", (k) => k.el("div", {}, [k.tag("Checked"), k.tag("Violated", "violated"), k.tag("Passed", "pass")])],
  ["label/small/kbd/code", (k) => k.el("div", {}, [k.label(["Fig 1"], { tone: "ink" }), k.small(["Exit code 12."]), k.kbd("⌘K"), k.code("ttla")])],
  ["prose", (k) => k.prose([k.el("p", {}, ["Text ", k.code("x")])])],
  ["skipLink", (k) => k.skipLink()],
  ["srOnly", (k) => k.srOnly(["hidden"])],
  ["liveRegion", (k) => k.liveRegion({ id: "ui-status" })],
  ["input", (k) => k.input({ id: "q", label: "Spec name", hint: "A .tla file", error: "Not a module name.", value: "Lease", placeholder: "Spec.tla" })],
  ["input disabled", (k) => k.input({ id: "q2", label: "Workers", disabled: true, value: "auto", mono: true })],
  ["select", (k) => k.select({ id: "preset", label: "Preset", value: "lease", options: [{ value: "lease", label: "Lease" }, { value: "oversell", label: "Oversell" }] })],
  ["checkbox", (k) => k.checkbox({ id: "fix", label: "With a fencing token", checked: true })],
  ["radio", (k) => k.radio({ name: "variant", legend: "Variant", value: "a", options: [{ id: "va", value: "a", label: "As written" }, { id: "vb", value: "b", label: "With the fix", disabled: true }] })],
  ["range", (k) => k.range({ id: "step", label: "Step", min: 1, max: 8, value: 8 })],
  ["details", (k) => k.details({ summary: "On this page", open: true }, [k.el("p", {}, ["Contents"])])],
  ["callout", (k) => k.callout({ label: "Tip", tone: "tip" }, [k.el("p", {}, ["x"]), k.el("ul", {}, [k.el("li", {}, ["y"])])])],
  ["text buttons", (k) => k.actions([k.button({ label: "Copy page as Markdown", variant: "text" }), k.button({ label: "View Markdown", variant: "text", href: "/docs/a.md" })])],
  ["br hr blockquote", (k) => k.el("div", {}, [k.el("p", {}, ["a", k.el("br"), "b"]), k.el("hr"), k.el("blockquote", {}, [k.el("p", {}, ["q"])])])],
  ["table head markup", (k) => k.table({ caption: "Flags", head: [[k.code("--flag")], "Meaning"], rows: [["-workers", [k.code("auto"), " or n"]]], mobile: "stack" })],
  ["code long (pieces + wbr)", (k) => k.el("p", {}, [k.code("ttla check --config=Oversell.cfg examples/Oversell.tla")])],
  ["commandRow PowerShell + URL", (k) => k.commandRow({ command: "irm https://tiger-tla.dev/install.ps1 | iex", prompt: "PS>" })],
  ["checkbox describedBy", (k) => k.checkbox({ id: "dt2", label: [k.code("--diff-trace")], checked: true, describedBy: ["dt2-hint", "dt2-error"] })],
  ["input hints", (k) => k.el("input", { class: "ui-input", type: "text", "aria-label": "Answer", autocapitalize: "off", autocorrect: "off", enterkeyhint: "go", spellcheck: "false" })],
  ["codeBlock excerpt untitled", (k) => k.codeBlock({ title: "Oversell.tla", code: "a\nb\nc\nd", lang: "tla", numbered: true, showTitle: false, ranges: [[1, 1], [3, 4]], marks: [3] })],
  ["button disabled", (k) => k.button({ label: "Check", variant: "solid", disabled: true, describedBy: ["why"] })],
  ["table stack labels", (k) => k.table({ caption: "Exit codes", head: ["Code", "Name", "Meaning"], rows: [["12", [k.code("violation")], "An invariant failed."]], numeric: [0], mobile: "stack" })],
];

const visibleText = (node: Dom | string): string => {
  if (typeof node === "string") return node;
  if (node.attrs["aria-hidden"] === "true" || node.tag === "svg") return "";
  return node.children.map(visibleText).join("");
};

const isInteractive = (node: Dom): boolean =>
  (node.tag === "a" && node.attrs.href !== undefined) ||
  node.tag === "button" ||
  node.tag === "input" ||
  node.tag === "select" ||
  node.tag === "summary" ||
  node.attrs.tabindex === "0" ||
  node.attrs.role === "tab" ||
  node.attrs.role === "region";

const accessibleName = (node: Dom, root: Dom): string => {
  const ariaLabel = node.attrs["aria-label"];
  if (ariaLabel !== undefined) return ariaLabel;
  const labelledBy = node.attrs["aria-labelledby"];
  if (labelledBy !== undefined) {
    return labelledBy
      .split(" ")
      .map((id) => {
        const target = find(root, (candidate) => candidate.attrs.id === id)[0];
        return target === undefined ? "" : visibleText(target);
      })
      .join(" ");
  }
  const id = node.attrs.id;
  if (id !== undefined) {
    const viaFor = find(root, (candidate) => candidate.tag === "label" && candidate.attrs.for === id)[0];
    const wrapping = find(root, (candidate) => candidate.tag === "label" && candidate.children.includes(node))[0];
    const labelled = viaFor ?? wrapping;
    if (labelled !== undefined && visibleText(labelled).trim() !== "") return visibleText(labelled);
  }
  return visibleText(node) || node.attrs.title || "";
};

describe("every interactive element has an accessible name", () => {
  for (const [name, build] of SAMPLES) {
    test(name, async () => {
      const root = await dom(build);
      const missing = find(root, isInteractive)
        .filter((node) => accessibleName(node, root).trim() === "")
        .map((node) => `<${node.tag} ${Object.keys(node.attrs).join(" ")}>`);
      expect(missing).toEqual([]);
    });
  }

  test("external links say so to screen readers unless the label does", async () => {
    const releases = await html((k) => k.link({ href: FACTS.repo.releasesUrl, label: "Releases" }));
    expect(releases).toContain('<span class="sr-only"> (external)</span>');
    expect(releases).toContain('aria-hidden="true"');
    expect(await html((k) => k.link({ href: FACTS.repo.url, label: "GitHub", saysExternal: true }))).not.toContain("(external)");
    expect(await html((k) => k.link({ href: "/docs", label: "Docs" }))).not.toContain("ui-ext");
  });

  test("the command row's prompt is hidden and not part of the copied text", async () => {
    const rendered = await html((k) => k.commandRow({ command: FACTS.install.npx }));
    expect(rendered).toContain('<span class="ui-cmd-prompt" aria-hidden="true">$</span>');
    expect(rendered).toContain(`aria-label="Copy command: ${FACTS.install.npx}"`);
    expect((await copiesOf((k) => k.commandRow({ command: FACTS.install.npx })))[0]?.text).toBe(FACTS.install.npx);
  });
});

// ---------------------------------------------------------------------------------------------
// Bar table
// ---------------------------------------------------------------------------------------------

describe("barTable", () => {
  const rows = FACTS.arena.checkers.map((c) => ({ name: c.name, value: c.cpuSeconds, valueText: `${c.cpuSeconds} s`, ours: c.id === "ttla" }));
  const bars = (k: Kit) => k.barTable({ caption: "CPU time on the same models. A shorter bar is less time.", nameHeader: "Checker", valueHeader: "CPU time", rows });

  test("draws no numeral: every digit on the page is visually hidden text", async () => {
    const [tbody] = find(await dom(bars), (n) => n.tag === "tbody");
    if (tbody === undefined) throw new Error("no tbody");
    const drawn = (n: Dom | string): string => (typeof n === "string" ? n : n.attrs.class === "sr-only" || n.tag === "caption" ? "" : n.children.map(drawn).join(""));
    expect(drawn(tbody)).not.toMatch(/\d/);
  });

  test("bar widths are shares of the largest value; the values are in the table as text", async () => {
    const rendered = await html(bars);
    const max = Math.max(...rows.map((r) => r.value));
    for (const row of rows) {
      expect(rendered).toContain(`--bar:${((row.value / max) * 100).toFixed(2)}%`);
      expect(rendered).toContain(`<span class="sr-only">${row.valueText}</span>`);
    }
    expect(rendered).toContain("--bar:100.00%");
    expect((rendered.match(/data-ours/g) ?? []).length).toBe(1);
  });

  test("refuses two rows marked ours, and an all-zero chart", async () => {
    expect(await refusal((k) => k.barTable({ caption: "c", nameHeader: "n", valueHeader: "v", rows: [{ name: "a", value: 1, valueText: "1", ours: true }, { name: "b", value: 2, valueText: "2", ours: true }] }))).toMatch(/more than one/);
    expect(await refusal((k) => k.barTable({ caption: "c", nameHeader: "n", valueHeader: "v", rows: [{ name: "a", value: 0, valueText: "0" }] }))).toMatch(/every value is 0/);
  });
});

// ---------------------------------------------------------------------------------------------
// Commands, code, terminals
// ---------------------------------------------------------------------------------------------

describe("commands and code", () => {
  test("a command breaks only between units, and its text is the command exactly", async () => {
    const command = "npx tiger-tla  -workers auto --diff-trace https://example.com/a-very-long/path";
    const [codeEl] = find(await dom((k) => k.commandRow({ command })), (n) => hasClass(n, "ui-cmd-text"));
    if (codeEl === undefined) throw new Error("no ui-cmd-text");
    expect(textOf(codeEl)).toBe(command);
    expect(find(codeEl, (n) => hasClass(n, "ui-cmd-arg")).map(textOf)).toEqual(["npx", "tiger-tla", "-workers", "auto", "--diff-trace", "https://example.com/a-very-long/path"]);
    // Separators are plain text between the unit spans (wrap opportunities), never inside one.
    expect(codeEl.children.filter((child) => typeof child === "string")).toEqual([" ", "  ", " ", " ", " "]);
  });

  test("a pipe or && is one unit with the word after it: `| sh` never leaves `sh` alone on a line", async () => {
    const command = "curl -fsSL https://tiger-tla.dev/install.sh | sh && ttla --version";
    const [codeEl] = find(await dom((k) => k.commandRow({ command })), (n) => hasClass(n, "ui-cmd-text"));
    if (codeEl === undefined) throw new Error("no ui-cmd-text");
    expect(textOf(codeEl)).toBe(command);
    expect(childElements(codeEl).map(textOf)).toEqual(["curl", "-fsSL", "https://tiger-tla.dev/install.sh", "| sh", "&& ttla", "--version"]);
    expect(codeEl.children.filter((child) => typeof child === "string")).toEqual([" ", " ", " ", " ", " "]);
  });

  test("a violated line keeps its code, then its note, in one row the width of the region", async () => {
    const source = "a\nNoOversell == sold <= 1\nc";
    const block = await dom((k) => k.codeBlock({ title: "Oversell.tla", code: source, lang: "tla", numbered: true, violated: [{ line: 2, note: "Both paid. That is the bug." }] }));
    const [line] = find(block, (n) => n.attrs["data-violated"] !== undefined);
    if (line === undefined) throw new Error("no violated line");
    const [row] = childElements(line);
    expect(row?.attrs.class).toBe("ui-code-vrow");
    expect(childElements(row as Dom).map((part) => part.attrs.class)).toEqual(["ui-code-src", "ui-code-flag"]);
    expect(textOf(line)).toBe("2NoOversell == sold <= 1Both paid. That is the bug.\n");
    expect(await html((k) => k.codeBlock({ title: "Oversell.tla", code: source, lang: "tla", numbered: true, violated: [{ line: 2 }] }))).toContain("--ln-digits:1");
  });

  test("regionLabel names a code or terminal region when two would share a name", async () => {
    expect(await html((k) => k.terminalBlock({ command: "ttla A.tla", output: "x", regionLabel: "What ttla printed" }))).toContain('aria-label="What ttla printed"');
    expect(await html((k) => k.terminalBlock({ command: "ttla A.tla", output: "x" }))).toContain('aria-label="Output of ttla A.tla"');
    expect(await html((k) => k.codeBlock({ title: "A.tla", code: "x", lang: "tla", regionLabel: "A.tla, fixed" }))).toContain('aria-label="A.tla, fixed"');
  });

  test("inline code up to 30 characters is one unbroken element", async () => {
    expect(await html((k) => k.code("--diff-trace"))).toBe('<code class="ui-inline-code">--diff-trace</code>');
    expect(await html((k) => k.code("ttla check --workers auto Spe.tla"))).toContain("ui-inline-code--long");
    expect(await html((k) => k.code("x".repeat(30)))).toBe(`<code class="ui-inline-code">${"x".repeat(30)}</code>`);
  });

  test("longer inline code breaks only after a space, /, = or , and copies back exactly", async () => {
    const value = "ttla check --config=Oversell.cfg examples/Oversell.tla";
    expect(textOf(await dom((k) => k.code(value)))).toBe(value);
    expect(await html((k) => k.code(value))).toBe(
      '<code class="ui-inline-code ui-inline-code--long"><span class="ui-code-piece">ttla</span> <span class="ui-code-piece">check</span> ' +
        '<span class="ui-code-piece">--config=</span><wbr><span class="ui-code-piece">Oversell.cfg</span> ' +
        '<span class="ui-code-piece">examples/</span><wbr><span class="ui-code-piece">Oversell.tla</span></code>',
    );
    // Never between two slashes, never at the end, and a hyphen is never a piece edge.
    const url = await html((k) => k.code("https://tiger-tla.dev/docs/reference/cli/"));
    expect(url).toContain('<span class="ui-code-piece">https://</span><wbr><span class="ui-code-piece">tiger-tla.dev/</span><wbr>');
    expect(url.endsWith('<span class="ui-code-piece">cli/</span></code>')).toBe(true);
    // The last resort: a piece longer than 30 characters is a box of its own (CSS breaks it only when
    // it is wider than the line, and never prefers a hyphen).
    expect(await html((k) => k.code(`run ${"a-".repeat(20)}`))).toContain(` <span class="ui-code-piece ui-code-piece--long">${"a-".repeat(20)}</span></code>`);
  });

  test("a command row takes a PowerShell prompt; $ stays the default", async () => {
    expect(await html((k) => k.commandRow({ command: "ttla Spec.tla" }))).toContain('<span class="ui-cmd-prompt" aria-hidden="true">$</span>');
    const command = "irm https://tiger-tla.dev/install.ps1 | iex";
    const ps = await dom((k) => k.commandRow({ command, prompt: "PS>" }));
    expect(ps.attrs["data-prompt"]).toBe("PS>");
    expect(await html((k) => k.commandRow({ command, prompt: "PS>" }))).toContain('<span class="ui-cmd-prompt" aria-hidden="true">PS&gt;</span>');
    // The prompt is never copied.
    expect((await copiesOf((k) => k.commandRow({ command, prompt: "PS>" })))[0]?.text).toBe(command);
  });

  test("a command takes one line", async () => {
    expect(await refusal((k) => k.commandRow({ command: "a\nb" }))).toMatch(/one line/);
  });

  test("a URL in a command is one unit: it breaks only after a path slash, never right after the scheme", async () => {
    const command = "curl -fsSL https://tiger-tla.dev/install.sh | sh";
    const [codeEl] = find(await dom((k) => k.commandRow({ command })), (n) => hasClass(n, "ui-cmd-text"));
    if (codeEl === undefined) throw new Error("no ui-cmd-text");
    const url = find(codeEl, (n) => hasClass(n, "ui-cmd-arg")).find((n) => textOf(n).startsWith("https"));
    if (url === undefined) throw new Error("no URL unit");
    // The scheme and the host are a box of their own (cut only when that alone is wider than the row).
    expect(childElements(url).map((part) => part.attrs.class ?? part.tag)).toEqual(["ui-cmd-host", "wbr", "ui-code-piece"]);
    const [host] = childElements(url);
    expect(childElements(host as Dom).filter((part) => part.tag === "span").map(textOf)).toEqual(["https://", "tiger-tla.dev/"]);
    expect(textOf(url)).toBe("https://tiger-tla.dev/install.sh");
    // An argument without a slash is one text node.
    expect(find(codeEl, (n) => hasClass(n, "ui-cmd-arg")).find((n) => textOf(n) === "-fsSL")?.children).toEqual(["-fsSL"]);
  });

  test("codeBlock({ ranges }) shows an excerpt: real line numbers, a gap row, the whole file copied", async () => {
    const source = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join("\n");
    const build = (k: Kit) => k.codeBlock({ title: "Oversell.tla", code: source, lang: "text", numbered: true, ranges: [[2, 3], [10, 11]], marks: [10], violated: [{ line: 3 }] });
    const block = await dom(build);
    const rows = find(block, (n) => hasClass(n, "ui-code-line"));
    expect(rows.map((r) => textOf(r).replace("\n", ""))).toEqual(["2line 2", "3line 3violated", "⋯", "10line 10", "11line 11"]);
    expect(rows[2]?.attrs["aria-hidden"]).toBe("true");
    expect(rows[3]?.attrs["data-mark"]).toBe("");
    expect(rows[1]?.attrs["data-violated"]).toBe("");
    expect(find(block, (n) => n.tag === "pre")[0]?.attrs.style).toBe("--lines:5;--ln-digits:2");
    expect((await copiesOf(build))[0]?.text).toBe(source);
  });

  test("ranges fail loudly: outside the file, out of order or touching, a mark outside them", async () => {
    const source = "a\nb\nc\nd\ne";
    expect(await refusal((k) => k.codeBlock({ title: "t", code: source, lang: "text", ranges: [[4, 6]] }))).toMatch(/not inside 1..5/);
    expect(await refusal((k) => k.codeBlock({ title: "t", code: source, lang: "text", ranges: [[3, 4], [1, 2]] }))).toMatch(/overlaps or touches/);
    expect(await refusal((k) => k.codeBlock({ title: "t", code: source, lang: "text", ranges: [[1, 2], [3, 4]] }))).toMatch(/merge them/);
    expect(await refusal((k) => k.codeBlock({ title: "t", code: source, lang: "text", ranges: [[1, 2]], marks: [4] }))).toMatch(/not inside the shown ranges/);
    expect(await refusal((k) => k.codeBlock({ title: "t", code: source, lang: "text", ranges: [] }))).toMatch(/empty/);
  });

  test("terminalBlock({ ranges }) starts where it is told; the copy button still copies the command", async () => {
    const output = ["Error: Invariant NoOversell is violated.", "x", "y", "State 5:", "/\\ sold = 2"].join("\n");
    const build = (k: Kit) => k.terminalBlock({ command: "ttla Oversell.tla", output, ranges: [[1, 1], [4, 5]] });
    const rows = find(await dom(build), (n) => hasClass(n, "ui-code-line"));
    expect(rows.map((r) => textOf(r).replace("\n", ""))).toEqual(["Error: Invariant NoOversell is violated.", "⋯", "State 5:", "/\\ sold = 2"]);
    expect(hasClass(rows[1] as Dom, "ui-code-gap")).toBe(true);
    expect((await copiesOf(build))[0]?.text).toBe("ttla Oversell.tla");
  });

  test("codeBlock({ showTitle: false }) keeps only the copy button; the title still names region and button", async () => {
    const block = await dom((k) => k.codeBlock({ title: "Oversell.tla", code: "a", lang: "text", showTitle: false }));
    expect(find(block, (n) => hasClass(n, "ui-code-bar"))[0]?.attrs.class).toBe("ui-code-bar ui-code-bar--untitled");
    expect(find(block, (n) => hasClass(n, "ui-code-title"))).toEqual([]);
    expect(find(block, (n) => hasClass(n, "ui-copy"))[0]?.attrs["aria-label"]).toBe("Copy Oversell.tla");
    expect(find(block, (n) => n.tag === "pre")[0]?.attrs["aria-label"]).toBe("Oversell.tla");
    // No title and no copy button: no bar at all.
    expect(find(await dom((k) => k.codeBlock({ title: "x", code: "a", lang: "text", showTitle: false, copy: false })), (n) => hasClass(n, "ui-code-bar"))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// Text, buttons and tables
// ---------------------------------------------------------------------------------------------

describe("text and buttons", () => {
  test("TLA⁺ is TLA with a real superscript plus, read as TLA+", async () => {
    expect(await html((k) => k.tlaPlus())).toBe('<span class="ui-tlaplus">TLA<sup>+</sup></span>');
    expect(textOf(await dom((k) => k.el("p", {}, k.withTlaPlus("The TLA⁺ Arena, TLA⁺ again."))))).toBe("The TLA+ Arena, TLA+ again.");
    expect(await within((k) => k.withTlaPlus("no plus here"))).toEqual(["no plus here"]);
  });

  test("withTlaPlus can also take a plain plus, never inside a longer word", async () => {
    const plain = await dom((k) => k.el("p", {}, k.withTlaPlus("Learn TLA+ and TLA⁺", { plain: true })));
    expect(textOf(plain)).toBe("Learn TLA+ and TLA+");
    expect(find(plain, (n) => n.attrs.class === "ui-tlaplus").length).toBe(2);
    expect(await within((k) => k.withTlaPlus("TLA++ is not TLA+"))).toEqual(["TLA++ is not TLA+"]);
    expect(find(await dom((k) => k.el("p", {}, k.withTlaPlus("TLA++ x", { plain: true }))), (n) => n.attrs.class === "ui-tlaplus").length).toBe(0);
  });

  test("callout is the docs markup: a ruled note with its label word, tone as data-kind only", async () => {
    expect(await html((k) => k.callout({ label: "Warning", tone: "warning" }, [k.el("p", {}, ["A ", k.code("java"), " symlink."])]))).toBe(
      '<div class="ui-callout ui-flow" role="note" data-kind="warning"><p class="ui-label">Warning</p><p>A <code class="ui-inline-code">java</code> symlink.</p></div>',
    );
    expect(await html((k) => k.callout({ label: "Note" }, ["x"]))).toContain('data-kind="note"');
  });

  test("a text button is a quiet ui-btn: a button or a link, same attributes", async () => {
    expect(await html((k) => k.button({ label: "Copy page as Markdown", variant: "text" }))).toBe('<button class="ui-btn ui-btn--text" type="button">Copy page as Markdown</button>');
    expect(await html((k) => k.button({ label: "View Markdown", variant: "text", href: "/docs/x.md" }))).toBe('<a class="ui-btn ui-btn--text" href="/docs/x.md">View Markdown</a>');
  });

  test("a button label sets TLA+ with the raised plus, in one span so the spaces stay", async () => {
    expect(await html((k) => k.button({ label: "See the results on the TLA⁺ Arena", variant: "line", href: "https://example.com/arena" }))).toBe(
      '<a class="ui-btn ui-btn--line" href="https://example.com/arena"><span class="ui-btn-label">See the results on the <span class="ui-tlaplus">TLA<sup>+</sup></span> Arena</span></a>',
    );
    expect(textOf(await dom((k) => k.button({ label: "Learn TLA+ in eight chapters", variant: "solid", href: "/learn" })))).toBe("Learn TLA+ in eight chapters");
    expect(await html((k) => k.button({ label: "Check", variant: "solid" }))).toContain(">Check</button>");
    expect(await html((k) => k.button({ label: [k.code("ttla"), " docs"], variant: "line", href: "/docs" }))).toContain('<span class="ui-btn-label"><code class="ui-inline-code">ttla</code> docs</span>');
  });

  test("button({ disabled }) is off but reachable: aria-disabled, never a link", async () => {
    expect(await html((k) => k.button({ label: "Step back", variant: "line", disabled: true, describedBy: "why" }))).toBe(
      '<button class="ui-btn ui-btn--line" type="button" aria-describedby="why" aria-disabled="true">Step back</button>',
    );
    expect(await refusal((k) => k.button({ label: "Docs", variant: "line", href: "/docs", disabled: true }))).toMatch(/never disabled/);
  });

  test("disabled controls draw a solid soft rule, never a dashed one", () => {
    const css = readFileSync(path.join(import.meta.dir, "../../tokens.css"), "utf8");
    expect(css).not.toMatch(/\bdashed\b(?![^*]*\*\/)/);
    expect(css).toMatch(/\.ui-btn\[aria-disabled="true"\], \.ui-btn:disabled \{\s*border-style: solid;\s*border-color: var\(--rule-soft\);/);
  });

  test("points leads and checkbox labels take markup", async () => {
    expect(await html((k) => k.points([{ lead: [k.code("-workers"), "."], body: "How many threads." }]))).toContain('<strong class="ui-points-lead"><code class="ui-inline-code">-workers</code>.</strong>');
    expect(await html((k) => k.checkbox({ id: "dt", label: [k.code("--diff-trace")], checked: false }))).toContain('<span class="ui-check-label"><code class="ui-inline-code">--diff-trace</code></span>');
  });

  test("checkbox takes describedBy: ids as a list or a string; empty ids drop out", async () => {
    const described = async (describedBy: string | ReadonlyArray<string>) => find(await dom((k) => k.checkbox({ id: "a", label: "A", checked: false, describedBy })), (n) => n.tag === "input")[0]?.attrs["aria-describedby"];
    expect(await described(["a-hint", "a-error"])).toBe("a-hint a-error");
    expect(await described("a-hint")).toBe("a-hint");
    expect(await described("")).toBeUndefined();
    expect(await described(["", "a-hint"])).toBe("a-hint");
    expect(await refusal((k) => k.checkbox({ id: "a", label: "A", checked: false, describedBy: ["a hint"] }))).toMatch(/whitespace/);
  });
});

describe("tables", () => {
  test("table heads take markup; a stacked cell's label is the head's text", async () => {
    const t = await dom((k) => k.table({ caption: "Flags", head: [[k.code("--flag")], "What it does", "Use instead"], rows: [["-workers", [k.code("auto"), " or a number"], ""]], mobile: "stack" }));
    expect(await html((k) => k.table({ caption: "Flags", head: [[k.code("--flag")], "What it does", "Use instead"], rows: [["-workers", [k.code("auto"), " or a number"], ""]], mobile: "stack" }))).toContain(
      '<th role="columnheader" scope="col"><code class="ui-inline-code">--flag</code></th>',
    );
    const cells = find(t, (n) => n.tag === "td" || (n.tag === "th" && n.attrs.scope === "row"));
    // The first cell is the row's title and prints no label.
    expect(cells.map((n) => n.attrs["data-label"])).toEqual([undefined, "What it does", "Use instead"]);
    // The empty cell has no children (tokens.css hides it, label included, when stacked).
    expect(cells[2]?.children).toEqual([]);
  });

  const stackLabels = async (build: (k: Kit) => Node): Promise<ReadonlyArray<string | undefined>> =>
    find(await dom(build), (n) => n.tag === "td" || (n.tag === "th" && n.attrs.scope === "row")).map((n) => n.attrs["data-label"]);
  const head = ["Code", "Name", "Meaning"];
  const rows = [["12", "violation", "An invariant failed."]];

  test("a stacked two-column table prints no labels: the first cell is the title, the second its text", async () => {
    const build = (k: Kit) => k.table({ caption: "Other commands", head: ["Command", "What it does"], rows: [[[k.code("ttla lsp")], "Language server."]], mobile: "stack" });
    expect(await stackLabels(build)).toEqual([undefined, undefined]);
    // The head stays in the table, for screen readers.
    expect(await html(build)).toContain('<th role="columnheader" scope="col">What it does</th>');
  });

  test("from three columns, every column after the first keeps its label, unless the table says otherwise", async () => {
    expect(await stackLabels((k) => k.table({ caption: "c", head, rows, mobile: "stack" }))).toEqual([undefined, "Name", "Meaning"]);
    expect(await stackLabels((k) => k.table({ caption: "c", head, rows, mobile: "stack", stackLabels: false }))).toEqual([undefined, undefined, undefined]);
    expect(await stackLabels((k) => k.table({ caption: "c", head, rows, mobile: "stack", stackLabels: [2] }))).toEqual([undefined, undefined, "Meaning"]);
    expect(await stackLabels((k) => k.table({ caption: "c", head: ["A", "B"], rows: [["1", "2"]], mobile: "stack", stackLabels: true }))).toEqual([undefined, "B"]);
    expect(await stackLabels((k) => k.table({ caption: "c", head, rows, mobile: "stack", rowHeaders: false, stackLabels: [0, 1] }))).toEqual(["Code", "Name", undefined]);
    // A scrolling table never carries stacked labels.
    expect(await stackLabels((k) => k.table({ caption: "c", head, rows, mobile: "scroll" }))).toEqual([undefined, undefined, undefined]);
  });

  test("stackLabels fails loudly on a column that is not there or is the row's title", async () => {
    expect(await refusal((k) => k.table({ caption: "c", head, rows, mobile: "stack", stackLabels: [3] }))).toMatch(/names column 3, the table has 3/);
    expect(await refusal((k) => k.table({ caption: "c", head, rows, mobile: "stack", stackLabels: [0] }))).toMatch(/row's title/);
  });

  test("a row as long as the head, and nothing else", async () => {
    expect(await refusal((k) => k.table({ caption: "c", head, rows: [["12", "violation"]], mobile: "scroll" }))).toMatch(/row 0 has 2 cells, head has 3/);
  });
});

// ---------------------------------------------------------------------------------------------
// Highlighting
// ---------------------------------------------------------------------------------------------

const SHELL_LINE = `curl -fsSL https://raw.githubusercontent.com/voiys/tiger-tla/main/install.sh | sh && ttla -workers auto Lease.tla # check`;
const JSON_SAMPLE = `{"status": "invariant", "exit": 12, "distinct": 145, "violated": "NoStaleWrite", "ok": false, "trace": [null, {"clock": 1}]}\n`;
const YAML_SAMPLE = `name: spec\non: [push]\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: voiys/tiger-tla@v0.12.1 # pin\n        with:\n          version: v0.12.1\n          spec: Lease.tla\n          workers: 4\n`;

describe("highlight", () => {
  const cases: ReadonlyArray<readonly [Lang, string]> = [
    ["tla", LEASE_TLA],
    ["sh", SHELL_LINE],
    ["json", JSON_SAMPLE],
    ["yaml", YAML_SAMPLE],
    ["cfg", "SPECIFICATION Spec\nCONSTANTS\n  Nodes = {n1, n2} \\* two nodes\nINVARIANT NoStaleWrite\n"],
    ["ts", "const x = `a ${b}` // c\nexport default { n: 1 }\n"],
    ["c", '#include <tiger_tla.h>\nint main(void) { /* x */ return tt_check("a", 2); }\n'],
    ["zig", 'const std = @import("std");\npub fn main() !void { // x\n    _ = 0x1f;\n}\n'],
    ["toml", '# ttla\n[check]\nworkers = 4 # cores\nspec = "Lease.tla"\n"a.b" = \'lit\'\nfail = true\nlist = [1, 2]\n[[jobs]]\nname = """two\nlines"""\nwhen = 1979-05-27\n'],
    ["lua", '-- c\nlocal t = require("tiger_tla") --[[ long\n]] local n = 0x1F + 2.5e3\nfor i = 1, #t do s = s .. [==[raw]==] end\nreturn n ~= nil\n'],
    ["text", "anything <at> all\n"],
  ];
  for (const [lang, source] of cases) {
    test(`${lang} round-trips the text exactly`, async () => {
      expect(tokenize(source, lang).map((token) => token.text).join("")).toBe(source);
      expect(highlightLines(source, lang).map((line) => line.map((token) => token.text).join("")).join("\n")).toBe(source);
      // The kit's nodes carry the same text, escaped and decoded back.
      expect(textOf(await dom((k) => k.el("code", {}, k.highlight(source, lang))))).toBe(source);
    });
  }

  test("every language is covered by a case", () => {
    expect(new Set(cases.map(([lang]) => lang))).toEqual(new Set(LANGS.filter((lang) => lang !== "js")));
  });

  test("TLA+ marks what it can be sure of, and nothing inside words", () => {
    const kinds = (source: string) => tokenize(source, "tla").filter((t) => t.kind !== "plain").map((t) => `${t.kind}:${t.text}`);
    expect(kinds("Init == x' = 1 \\* c")).toEqual(["name:Init", "operator:==", "name:x'", "operator:=", "number:1", "comment:\\* c"]);
    expect(kinds("INITIALLY == 1")).toEqual(["name:INITIALLY", "operator:==", "number:1"]);
    expect(kinds("x == \\A i \\in S : TRUE")).toContain("keyword:\\A");
  });

  test("JSON keys are names and values are strings", () => {
    const toks = tokenize(`{"a": "b"}`, "json").filter((t) => t.kind !== "plain");
    expect(toks).toEqual([{ kind: "name", text: '"a"' }, { kind: "string", text: '"b"' }]);
  });

  test("the kit draws a token as span.syn-<kind> and plain text unwrapped", async () => {
    expect(await html((k) => k.el("code", {}, k.highlight("Init == 1", "tla")))).toBe('<code><span class="syn-name">Init</span> <span class="syn-operator">==</span> <span class="syn-number">1</span></code>');
  });

  test("the code block keeps the text, minus decorations, and its copy text is the source", async () => {
    const build = (k: Kit) => k.codeBlock({ title: "Lease.tla", code: LEASE_TLA, lang: "tla", numbered: true, violated: [{ line: 2 }] });
    const [body] = find(await dom(build), (n) => n.attrs.class === "ui-code-body");
    if (body === undefined) throw new Error("no code body");
    const strip = (n: Dom | string): string => (typeof n === "string" ? n : n.attrs.class === "ui-code-ln" || n.attrs.class === "ui-code-flag" ? "" : n.children.map(strip).join(""));
    expect(strip(body)).toBe(LEASE_TLA.replace(/\n$/, ""));
    expect((await copiesOf(build))[0]?.text).toBe(LEASE_TLA.replace(/\n$/, ""));
  });

  test("fence names resolve or fail loudly", () => {
    expect(langFromFence("TLA+")).toBe("tla");
    expect(langFromFence("bash")).toBe("sh");
    expect(() => langFromFence("cobol")).toThrow(/unknown code language/);
  });
});
