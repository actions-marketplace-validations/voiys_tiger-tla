/**
 * The Effect UI kit draws what the tree kit draws: every component, rendered by both renderers, gives
 * the same elements, attributes and text. The one difference allowed is the copy button's wiring
 * (`data-action` / `data-action-arg` for behaviors.ts in the tree, `data-copy` for the CopyButton).
 */
import { describe, expect, test } from "bun:test";

import { markupOf, renderView } from "../../../test/support/render.ts";
import * as tree from "../../ui/components.ts";
import { toHtml, type UiNode } from "../../ui/tree.ts";
import { kitFor, type Node } from "./kit.ts";

type Kit = ReturnType<typeof kitFor>;
type Case = readonly [name: string, tree: () => UiNode, effect: (k: Kit) => Node];

const COPY_WIRING = ["data-action", "data-action-arg", "data-copy"];

const CASES: ReadonlyArray<Case> = [
  ["icon", () => tree.icon("copy", "x"), (k) => k.icon("copy", "x")],
  ["srOnly", () => tree.srOnly(["hidden"], "p"), (k) => k.srOnly(["hidden"], "p")],
  ["skipLink", () => tree.skipLink(), (k) => k.skipLink()],
  ["liveRegion", () => tree.liveRegion({ id: "ui-status" }), (k) => k.liveRegion({ id: "ui-status" })],
  ["cell section", () => tree.cell({ as: "section", labelledBy: "h", tone: "panel", pad: "tight", span: 7, id: "c" }, ["x"]), (k) => k.cell({ as: "section", labelledBy: "h", tone: "panel", pad: "tight", span: 7, id: "c" }, ["x"])],
  ["inkCell", () => tree.inkCell({ label: "Close" }, ["x"]), (k) => k.inkCell({ label: "Close" }, ["x"])],
  ["cellRow", () => tree.cellRow([tree.cell({ span: 7 }, ["a"]), tree.cell({ span: 5 }, ["b"])], { class: "r" }), (k) => k.cellRow([k.cell({ span: 7 }, ["a"]), k.cell({ span: 5 }, ["b"])], { class: "r" })],
  ["col, flow, actions, stack", () => tree.col(1, 4, [tree.flow(["a"]), tree.actions(["b"]), tree.stack(3, ["c"])], { class: "k" }), (k) => k.col(1, 4, [k.flow(["a"]), k.actions(["b"]), k.stack(3, ["c"])], { class: "k" })],
  ["heading second", () => tree.heading(1, ["Main"], { id: "t", size: "display", second: "Second" }), (k) => k.heading(1, ["Main"], { id: "t", size: "display", second: "Second" })],
  ["lead, small, label, prose", () => tree.prose([tree.lead(["l"]), tree.small(["s"]), tree.label(["x"], { as: "h3", tone: "ink", id: "y" })]), (k) => k.prose([k.lead(["l"]), k.small(["s"]), k.label(["x"], { as: "h3", tone: "ink", id: "y" })])],
  ["callout", () => tree.callout({ label: "Note", tone: "tip" }, ["body"]), (k) => k.callout({ label: "Note", tone: "tip" }, ["body"])],
  ["code short and long", () => tree.flow([tree.code("--diff-trace"), tree.code("https://raw.githubusercontent.com/voiys/tiger-tla/main/install.sh")]), (k) => k.flow([k.code("--diff-trace"), k.code("https://raw.githubusercontent.com/voiys/tiger-tla/main/install.sh")])],
  ["kbd, tlaPlus, withTlaPlus", () => tree.flow([tree.kbd("K"), tree.tlaPlus(), ...tree.withTlaPlus("The TLA+ Arena", { plain: true })]), (k) => k.flow([k.kbd("K"), k.tlaPlus(), ...k.withTlaPlus("The TLA+ Arena", { plain: true })])],
  ["button link and disabled", () => tree.flow([tree.button({ label: "Go TLA+", variant: "solid", href: "/x" }), tree.button({ label: "Off", variant: "line", disabled: true, describedBy: ["why"] })]), (k) => k.flow([k.button({ label: "Go TLA+", variant: "solid", href: "/x" }), k.button({ label: "Off", variant: "line", disabled: true, describedBy: ["why"] })])],
  ["link external", () => tree.link({ href: "https://example.com/a", label: "Ex" }), (k) => k.link({ href: "https://example.com/a", label: "Ex" })],
  ["commandRow PS>", () => tree.commandRow({ command: "irm https://raw.githubusercontent.com/voiys/tiger-tla/main/install.ps1 | iex", prompt: "PS>" }), (k) => k.commandRow({ command: "irm https://raw.githubusercontent.com/voiys/tiger-tla/main/install.ps1 | iex", prompt: "PS>" })],
  ["codeBlock marks", () => tree.codeBlock({ title: "Spec.tla", code: "---- MODULE Spec ----\nVARIABLE x\nInit == x = 0\n====\n", lang: "tla", marks: [2], violated: [{ line: 3, note: "here" }], numbered: true }), (k) => k.codeBlock({ title: "Spec.tla", code: "---- MODULE Spec ----\nVARIABLE x\nInit == x = 0\n====\n", lang: "tla", marks: [2], violated: [{ line: 3, note: "here" }], numbered: true })],
  ["codeBlock ranges untitled", () => tree.codeBlock({ title: "a.sh", code: "a\nb\nc\nd\ne\n", lang: "sh", ranges: [[1, 2], [4, 5]], showTitle: false }), (k) => k.codeBlock({ title: "a.sh", code: "a\nb\nc\nd\ne\n", lang: "sh", ranges: [[1, 2], [4, 5]], showTitle: false })],
  ["terminalBlock", () => tree.terminalBlock({ command: "ttla Spec.tla", output: "ok\n" }), (k) => k.terminalBlock({ command: "ttla Spec.tla", output: "ok\n" })],
  ["table scroll", () => tree.table({ caption: "T", head: ["A", "B"], rows: [["1", "2"]], numeric: [1], mobile: "scroll" }), (k) => k.table({ caption: "T", head: ["A", "B"], rows: [["1", "2"]], numeric: [1], mobile: "scroll" })],
  ["table stack, markup head", () => tree.table({ caption: "T", head: ["A", [tree.code("--b")], "C"], rows: [["1", "2", "3"]], mobile: "stack" }), (k) => k.table({ caption: "T", head: ["A", [k.code("--b")], "C"], rows: [["1", "2", "3"]], mobile: "stack" })],
  ["barTable", () => tree.barTable({ caption: "B", nameHeader: "n", valueHeader: "v", rows: [{ name: "a", value: 1, valueText: "1 s", ours: true }, { name: "b", value: 2, valueText: "2 s" }] }), (k) => k.barTable({ caption: "B", nameHeader: "n", valueHeader: "v", rows: [{ name: "a", value: 1, valueText: "1 s", ours: true }, { name: "b", value: 2, valueText: "2 s" }] })],
  ["points, ruledList, tag", () => tree.flow([tree.points([{ lead: "L", body: "B" }]), tree.ruledList([["a"], ["b"]]), tree.tag("violated", "violated")]), (k) => k.flow([k.points([{ lead: "L", body: "B" }]), k.ruledList([["a"], ["b"]]), k.tag("violated", "violated")])],
  ["form controls", () => tree.flow([tree.input({ id: "i", label: "I", hint: "h", error: "e" }), tree.select({ id: "s", label: "S", options: [{ value: "a", label: "A" }], value: "a" }), tree.checkbox({ id: "c", label: "C", checked: true }), tree.radio({ name: "r", legend: "R", value: "a", options: [{ id: "ra", value: "a", label: "A" }] }), tree.range({ id: "g", label: "G", min: 0, max: 4, value: 2 })]), (k) => k.flow([k.input({ id: "i", label: "I", hint: "h", error: "e" }), k.select({ id: "s", label: "S", options: [{ value: "a", label: "A" }], value: "a" }), k.checkbox({ id: "c", label: "C", checked: true }), k.radio({ name: "r", legend: "R", value: "a", options: [{ id: "ra", value: "a", label: "A" }] }), k.range({ id: "g", label: "G", min: 0, max: 4, value: 2 })])],
  ["details", () => tree.details({ summary: "More", open: true }, ["body"]), (k) => k.details({ summary: "More", open: true }, ["body"])],
];

describe("the Effect UI kit draws what the tree kit draws", () => {
  for (const [name, treeCase, effectCase] of CASES) {
    test(name, async () => {
      const expected = markupOf(toHtml(treeCase()), COPY_WIRING);
      const actual = markupOf(await renderView((h) => effectCase(kitFor(h))), COPY_WIRING);
      expect(actual).toEqual(expected);
    });
  }

  test("an action or trusted markup throws (Effect UI has neither)", async () => {
    await expect(renderView((h) => kitFor(h).button({ label: "x", variant: "solid", on: ["go", ""] }))).rejects.toThrow(/render failed/);
  });
});
