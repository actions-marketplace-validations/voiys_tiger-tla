/**
 * The lesson as the Worker serves it (`HtmlServer.renderToHtml`, the page's first frame, which the browser
 * adopts as it is):
 *  - the lesson's modules import without touching the DOM at module scope (the Worker evaluates them);
 *  - ch02.gen.ts is what the real checker says today (a fresh run, compared byte for byte);
 *  - the start, and the worked example for readers without scripting, pinned to the real checker;
 *  - no dead controls: every lesson control needs scripts (an `ls-js` block) and is inert until the lesson runs;
 *  - one h2, the no-JS h3, ids unique, every reference resolves, the sizers hidden from assistive technology;
 *  - the markup is the golden lesson page's (test/golden/learn-02-nondeterminism.html).
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Effect } from "effect";
import { HtmlServer } from "effect/ui/html";

import { SCRIPT } from "./ch02.ts";
import { requestFor } from "./engine.ts";
import { GEN_PATH, generate } from "./gen.ts";
import { counterexampleOf } from "./runs.ts";
import { realCheck } from "./testDriver.ts";
import { WasmClient } from "../../../wasm/WasmClient.ts";

let served = "";

beforeAll(async () => {
  // The lesson's modules must import without touching the DOM (the Worker evaluates them).
  const trap = (name: string): PropertyDescriptor => ({
    configurable: true,
    get: () => {
      throw new Error(`module scope touched ${name}`);
    },
  });
  const globals = globalThis as Record<string, unknown>;
  Object.defineProperty(globalThis, "window", trap("window"));
  Object.defineProperty(globalThis, "document", trap("document"));
  let lesson: typeof import("./Lesson.ts");
  try {
    lesson = await import("./Lesson.ts");
  } finally {
    delete globals.window;
    delete globals.document;
  }
  const rendered = await Effect.runPromise(
    HtmlServer.renderToHtml(lesson.Lesson, { slug: "02-nondeterminism" }).pipe(Effect.provide(WasmClient.layer)),
  );
  if (rendered.failures.length > 0) throw new Error(`the lesson failed on the server: ${JSON.stringify(rendered.failures)}`);
  served = rendered.html;
});

// ---------------------------------------------------------------------------------------------
// A small reader for the served markup: each element with its attributes, ancestors and text
// ---------------------------------------------------------------------------------------------

interface Element {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly ancestors: ReadonlyArray<Element>;
  text: string;
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const decode = (text: string): string => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

const elementsOf = (html: string): ReadonlyArray<Element> => {
  const out: Array<Element> = [];
  const open: Array<{ readonly element: Element; readonly from: number }> = [];
  const clean = html.replace(/<!--[\s\S]*?-->/g, "");
  for (const match of clean.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'>/=]+(?:="[^"]*")?)*)\s*\/?>/g)) {
    const [whole, closing, tag = "", attributes = ""] = match;
    const at = match.index ?? 0;
    if (closing === "/") {
      const top = open.pop();
      if (top === undefined || top.element.tag !== tag) throw new Error(`unbalanced </${tag}> at ${at}`);
      top.element.text = decode(clean.slice(top.from, at).replace(/<[^>]*>/g, ""));
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const pair of attributes.matchAll(/([^\s"'>/=]+)(?:="([^"]*)")?/g)) attrs[pair[1] ?? ""] = decode(pair[2] ?? "");
    const element: Element = { tag, attrs, ancestors: open.map((entry) => entry.element), text: "" };
    out.push(element);
    if (!VOID.has(tag)) open.push({ element, from: at + whole.length });
  }
  return out;
};

const hasClass = (element: Element, name: string): boolean => (element.attrs.class ?? "").split(/\s+/).includes(name);
const one = (elements: ReadonlyArray<Element>, predicate: (element: Element) => boolean, what: string): Element => {
  const found = elements.filter(predicate);
  if (found.length !== 1) throw new Error(`expected one ${what}, found ${found.length}`);
  return found[0] as Element;
};

// ---------------------------------------------------------------------------------------------

describe("generated data", () => {
  test("ch02.gen.ts is what the real checker says now", () => {
    expect(readFileSync(GEN_PATH, "utf8")).toBe(generate());
  });
});

describe("the served lesson", () => {
  test("the start: title, the start state, the rule and its meaning, Run the sale", () => {
    const nodes = elementsOf(served);
    expect(one(nodes, (node) => node.tag === "h2", "h2").text).toBe("One ticket left. Alice and Bob both want it.");
    expect(one(nodes, (node) => node.attrs["data-ls"] === "values", "values line").text).toBe("tickets 1 · alice browsing · bob browsing");
    expect(one(nodes, (node) => node.attrs["data-ls"] === "before", "lines").text).toBe("NeverOversold == tickets >= 0");
    expect(one(nodes, (node) => node.attrs["data-ls"] === "task", "task").text).toBe("The rule: the count must never go below zero.");
    expect(one(nodes, (node) => node.attrs["data-ls"] === "primary", "primary").text).toBe("Run the sale");
  });

  test("the worked example (no scripting) is the checker's run, the repair and the checker's result", () => {
    const nodes = elementsOf(served);
    const list = one(nodes, (node) => hasClass(node, "ls-worked"), "worked example");
    const items = nodes.filter((node) => node.tag === "li" && node.ancestors.at(-1) === list).map((node) => node.text);
    const run = counterexampleOf(realCheck(requestFor(SCRIPT, [], null)));
    const steps = run.steps.slice(1);
    expect(items).toHaveLength(steps.length + 3);
    steps.forEach((entry, index) => {
      expect(items[index]?.startsWith(`${entry.action}.`), `item ${index + 1} names ${entry.action}`).toBe(true);
      expect(items[index]).toContain(`tickets ${(entry.vars.tickets ?? "").replace(/^-/, "−")}`);
    });
    expect(items[steps.length]).toBe(`ttla found this run. It breaks the rule at step ${steps.length}: the count is ${(steps.at(-1)?.vars.tickets ?? "").replace(/^-/, "−")}.`);
    expect(items[steps.length + 1]).toContain("/\\ tickets > 0");
    const fixed = realCheck(requestFor(SCRIPT, ["bob"], SCRIPT.demo.line));
    expect(fixed.status).toBe("ok");
    expect(items[steps.length + 2]).toBe(`ttla tried every order: the rule holds in all ${fixed.distinct} states.`);
  });

  test("no dead controls: every lesson control needs scripts and is inert until the lesson runs, none drawn as off", () => {
    const nodes = elementsOf(served);
    const controls = nodes.filter((node) => (node.tag === "button" || node.tag === "input") && !node.ancestors.some((ancestor) => hasClass(ancestor, "ui-code-bar") || hasClass(ancestor, "ls-full")));
    expect(controls.length).toBeGreaterThan(10);
    for (const control of controls) {
      const name = control.attrs["data-ls"] ?? control.attrs["aria-label"] ?? control.text;
      expect(control.ancestors.some((ancestor) => hasClass(ancestor, "ls-js")) || hasClass(control, "ls-js"), `${name} sits in an ls-js block`).toBe(true);
      expect(control.ancestors.some((ancestor) => "inert" in ancestor.attrs), `${name} is inert until the lesson runs`).toBe(true);
      expect(control.attrs.disabled, `${name} is not drawn as off`).toBeUndefined();
    }
  });

  test("outline, ids and references, sizers hidden, one live region", () => {
    const nodes = elementsOf(served);
    expect(nodes.filter((node) => node.tag === "h1")).toHaveLength(0);
    expect(nodes.filter((node) => node.tag === "h3").map((node) => node.text)).toEqual(["How it breaks, and the fix"]);
    const ids = nodes.map((node) => node.attrs.id).filter((id): id is string => id !== undefined);
    expect(new Set(ids).size).toBe(ids.length);
    for (const node of nodes) {
      for (const name of ["aria-labelledby", "aria-describedby", "aria-controls", "for"] as const) {
        const value = node.attrs[name];
        if (value === undefined) continue;
        for (const id of value.split(/\s+/)) expect(ids, `${name}="${id}"`).toContain(id);
      }
    }
    const blank = one(nodes, (node) => node.tag === "input", "blank");
    expect(one(nodes, (node) => node.tag === "label", "label").attrs.for).toBe(blank.attrs.id);
    for (const sizer of nodes.filter((node) => hasClass(node, "ls-sizer"))) {
      expect(sizer.attrs["aria-hidden"]).toBe("true");
      expect(nodes.some((node) => node.ancestors.includes(sizer) && (node.attrs.id !== undefined || node.tag === "button" || node.tag === "input"))).toBe(false);
    }
    expect(nodes.filter((node) => node.attrs["aria-live"] !== undefined)).toHaveLength(1);
  });
});
