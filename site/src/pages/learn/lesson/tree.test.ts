/**
 * The lesson's static markup (what the Worker and the first paint show):
 *  - the lesson modules import without touching the DOM at module scope;
 *  - ch02.gen.ts is what the real checker says today (a fresh run, compared byte for byte);
 *  - the start state, the rule line and the worked example as a numbered list, pinned to the checker;
 *  - no dead buttons: every button needs scripts, so it sits in an `ls-js` block and is disabled until mounted;
 *  - one h2, the no-JS h3, ids unique, every aria reference resolves, the sizers hidden from assistive technology.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { toHtml, walk, type UiElement, type UiNode } from "../../../ui/tree.ts";
import { SCRIPT } from "./ch02.ts";
import { GEN_PATH, generate } from "./gen.ts";
import { counterexampleOf } from "./runs.ts";
import { realCheck } from "./testDriver.ts";
import { requestFor } from "./engine.ts";

let lessonTree: (slug: string) => UiElement;
let hasLesson: (slug: string) => boolean;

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
  try {
    const module = await import("./index.ts");
    lessonTree = module.scriptedLessonTree;
    hasLesson = module.hasLesson;
  } finally {
    delete globals.window;
    delete globals.document;
  }
});

const elements = (root: UiNode): ReadonlyArray<UiElement> => {
  const out: Array<UiElement> = [];
  walk(root, (node) => {
    if (node.kind === "el") out.push(node);
  });
  return out;
};
const textOf = (node: UiNode): string => (node.kind === "text" ? node.text : node.children.map(textOf).join(""));
const hasClass = (node: UiElement, name: string): boolean => (node.attrs.class ?? "").split(/\s+/).includes(name);

describe("generated data", () => {
  test("ch02.gen.ts is what the real checker says now", () => {
    expect(readFileSync(GEN_PATH, "utf8")).toBe(generate());
  });
});

describe("the static lesson", () => {
  test("the start: title, the start state, the rule and its meaning", () => {
    const tree = lessonTree(SCRIPT.slug);
    const html = toHtml(tree);
    expect(html).toContain("One ticket left. Alice and Bob both want it.");
    const values = elements(tree).find((node) => node.attrs["data-ls"] === "values");
    expect(values === undefined ? "" : textOf(values)).toBe("tickets 1 · alice browsing · bob browsing");
    expect(html).toContain("NeverOversold");
    expect(html).toContain("The rule: the count must never go below zero.");
    const primary = elements(tree).find((node) => node.attrs["data-ls"] === "primary");
    expect(primary === undefined ? "" : textOf(primary)).toBe("Run the sale");
  });

  test("the worked example (no JavaScript) is the checker's run, the repair and the checker's result", () => {
    const tree = lessonTree(SCRIPT.slug);
    const list = elements(tree).find((node) => hasClass(node, "ls-worked"));
    if (list === undefined) throw new Error("no worked example");
    const items = list.children.filter((child): child is UiElement => child.kind === "el").map(textOf);
    const sale = realCheck(requestFor(SCRIPT, [], null));
    const run = counterexampleOf(sale);
    const steps = run.steps.slice(1);
    expect(items).toHaveLength(steps.length + 3);
    steps.forEach((entry, index) => {
      expect(items[index]?.startsWith(`${entry.action}.`), `item ${index + 1} names ${entry.action}`).toBe(true);
      expect(items[index]).toContain(`tickets ${(entry.vars.tickets ?? "").replace(/^-/, "\u2212")}`);
    });
    expect(items[steps.length]).toBe(`ttla found this run. It breaks the rule at step ${steps.length}: the count is ${(steps.at(-1)?.vars.tickets ?? "").replace(/^-/, "\u2212")}.`);
    expect(items[steps.length + 1]).toContain("/\\ tickets > 0");
    const fixed = realCheck(requestFor(SCRIPT, ["bob"], SCRIPT.demo.line));
    expect(fixed.status).toBe("ok");
    expect(items[steps.length + 2]).toBe(`ttla tried every order: the rule holds in all ${fixed.distinct} states.`);
  });

  test("no dead buttons: every lesson button needs scripts, sits in an ls-js block and an inert one until mounted", () => {
    const tree = lessonTree(SCRIPT.slug);
    const inside = (predicate: (node: UiElement) => boolean): ReadonlySet<UiElement> => {
      const out = new Set<UiElement>();
      for (const block of elements(tree).filter(predicate)) for (const node of elements(block)) out.add(node);
      return out;
    };
    const inJs = inside((node) => hasClass(node, "ls-js"));
    const inInert = inside((node) => node.attrs.inert === true);
    const buttons = elements(tree).filter((node) => node.tag === "button");
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      // The Full spec's copy buttons work without the lesson (behaviors.ts); every lesson button is in an ls-js block.
      if (button.attrs["data-action"] !== undefined || button.attrs.on?.click?.[0] === "copy") continue;
      expect(inJs.has(button), `${textOf(button)} sits in an ls-js block`).toBe(true);
      // The first frame shows every control in its place, inert (not disabled: a disabled control looks off).
      expect(inInert.has(button), `${textOf(button)} is inert until mounted`).toBe(true);
      expect(button.attrs.disabled, `${textOf(button)} is not drawn as off`).toBeUndefined();
    }
    const input = elements(tree).find((node) => node.tag === "input");
    expect(input !== undefined && inJs.has(input)).toBe(true);
  });

  test("outline, ids and references", () => {
    const tree = lessonTree(SCRIPT.slug);
    const nodes = elements(tree);
    expect(nodes.filter((node) => node.tag === "h2")).toHaveLength(1);
    expect(nodes.filter((node) => node.tag === "h1")).toHaveLength(0);
    expect(nodes.filter((node) => node.tag === "h3").map(textOf)).toEqual(["How it breaks, and the fix"]);
    const ids = nodes.map((node) => node.attrs.id).filter((id): id is string => id !== undefined);
    expect(new Set(ids).size).toBe(ids.length);
    for (const node of nodes) {
      for (const name of ["aria-labelledby", "aria-describedby", "aria-controls"] as const) {
        const value = node.attrs[name];
        if (value === undefined) continue;
        for (const id of value.split(/\s+/)) expect(ids, `${name}="${id}"`).toContain(id);
      }
    }
    const label = nodes.find((node) => node.tag === "label");
    expect(label?.attrs.for).toBe(nodes.find((node) => node.tag === "input")?.attrs.id);
    for (const sizer of nodes.filter((node) => hasClass(node, "ls-sizer"))) {
      expect(sizer.attrs["aria-hidden"]).toBe("true");
      expect(elements(sizer).some((node) => node.attrs.id !== undefined || node.tag === "button" || node.tag === "input")).toBe(false);
    }
    const live = nodes.filter((node) => node.attrs["aria-live"] !== undefined);
    expect(live).toHaveLength(1);
  });

  test("the switch: a scripted lesson can be rendered before the page shows it", () => {
    expect(hasLesson(SCRIPT.slug)).toBe(true);
    expect(hasLesson("01-states")).toBe(false);
  });
});

describe("the Worker's side", () => {
  test("static.ts reaches no client module: no mount.ts, stage.ts, lesson.css or src/wasm/", () => {
    const { dirname, resolve } = require("node:path") as typeof import("node:path");
    const { existsSync } = require("node:fs") as typeof import("node:fs");
    const seen = new Set<string>();
    const walk = (file: string): void => {
      if (seen.has(file)) return;
      seen.add(file);
      if (!file.endsWith(".ts")) return;
      const source = readFileSync(file, "utf8");
      // Value imports and re-exports only: `import type` and `export type` vanish from every bundle.
      for (const match of source.matchAll(/^(?:import|export)\s+(?!type\b)[^"';]*?from\s+"([^"]+)"|^import\s+"([^"]+)"/gm)) {
        const spec = match[1] ?? match[2] ?? "";
        if (!spec.startsWith(".")) continue;
        const target = resolve(dirname(file), spec);
        if (!existsSync(target)) throw new Error(`${file} imports ${spec}, which does not exist`);
        walk(target);
      }
    };
    walk(resolve(import.meta.dir, "static.ts"));
    const lesson = (name: string): string => resolve(import.meta.dir, name);
    const client = [...seen].filter((file) => file === lesson("mount.ts") || file === lesson("stage.ts") || file.endsWith(".css") || file.includes("/src/wasm/"));
    expect(client).toEqual([]);
    expect(seen.has(lesson("tree.ts"))).toBe(true);
  });
});

