/**
 * Chapter 2's lesson against the REAL checker (public/tiger-tla.wasm):
 *  - the anchors are where ch02.ts's spec says, and both guards give exactly CHAPTER_02.fixedSpec;
 *  - the brief's table, row by row: what ttla says, the outcome kind and the sentence the reader reads;
 *  - the lesson's judge and CHAPTER_02.challenge.verify agree (pass or fail) on every row;
 *  - the whole story end to end (the reader's way and "Show the fix"), every view along the way;
 *  - no sentence on screen holds a number that did not come from the result in hand.
 */
import { describe, expect, test } from "bun:test";

import type { WasmCheckResult } from "../../../contracts.ts";
import { CHAPTER_02 } from "../chapters/ch02.ts";
import { specTla } from "../engine/spec.ts";
import { SCRIPT } from "./ch02.ts";
import { FINAL, requestFor, specText } from "./engine.ts";
import type { PanelView } from "./panel.ts";
import { counterexampleOf } from "./runs.ts";
import { anchorEnd, insertLine } from "./specEdit.ts";
import { Driver, realCheck } from "./testDriver.ts";

const BASE = specTla(CHAPTER_02.starterSpec);
const actionsOf = (result: WasmCheckResult): ReadonlyArray<string | null> => counterexampleOf(result).steps.map((step) => step.action);
const ticketsOf = (result: WasmCheckResult): ReadonlyArray<string | undefined> => counterexampleOf(result).steps.map((step) => step.vars.tickets);
const checkOf = (lines: ReadonlyArray<string>, answer: string | null): WasmCheckResult => realCheck(requestFor(SCRIPT, lines, answer));

describe("anchors (ch02.ts)", () => {
  test("every slot's anchor occurs exactly once in the chapter's spec", () => {
    for (const slot of Object.values(SCRIPT.slots)) expect(anchorEnd(BASE, slot.anchor)).toBeGreaterThan(0);
    expect(() => insertLine(BASE, { anchor: "NoSuchStep ==\n", prefix: "  /\\ " }, "TRUE")).toThrow("anchor not found");
    expect(() => insertLine(BASE, { anchor: "  /\\ tickets > 0\n", prefix: "  /\\ " }, "TRUE")).toThrow("more than once");
    expect(() => insertLine(BASE, SCRIPT.slots.alice ?? { anchor: "", prefix: "" }, "a\nb")).toThrow("one line");
  });

  test("Bob's guard and the worked fix together are exactly the chapter's fixed spec", () => {
    expect(specText(SCRIPT, ["bob"], SCRIPT.demo.line)).toBe(specTla(CHAPTER_02.fixedSpec));
    expect(specText(SCRIPT, [], null)).toBe(BASE);
    expect(SCRIPT.spec.cfg).toBe(CHAPTER_02.starterSpec.cfg);
    expect(SCRIPT.spec.deadlock).toBe(false);
  });

  test("every line the lesson shows is a line of the spec it talks about", () => {
    const withBob = specText(SCRIPT, ["bob"], null).split("\n");
    const sale = SCRIPT.beats.find((beat) => beat.id === "sale");
    for (const line of sale?.after.lines?.before ?? []) expect(specText(SCRIPT, ["bob"], null).split("\n"), line.text).toContain(line.text);
    const other = SCRIPT.beats.find((beat) => beat.id === "other");
    for (const line of [...(other?.after.lines?.before ?? []), ...(other?.after.lines?.after ?? [])]) expect(withBob, line.text).toContain(line.text);
    for (const entry of SCRIPT.canonical) expect(BASE.split("\n"), entry.line).toContain(entry.line);
    expect(BASE.split("\n")).toContain(SCRIPT.rule.code);
    for (const action of ["AliceChecks", "BobChecks", "AliceBuys", "BobBuys"]) expect(BASE.split("\n"), action).toContain(SCRIPT.stepLine(action));
  });
});

// ---------------------------------------------------------------------------------------------
// The brief's table, row by row
// ---------------------------------------------------------------------------------------------

interface Row {
  readonly name: string;
  readonly lines: ReadonlyArray<string>;
  readonly answer: string | null;
  readonly status: WasmCheckResult["status"];
  readonly distinct?: number;
  readonly trace?: ReadonlyArray<string | null>;
  readonly kind?: string;
  readonly say?: string;
}

const ALICE_FIRST = [null, "AliceChecks", "BobChecks", "AliceBuys", "BobBuys"];
const BOB_FIRST = [null, "AliceChecks", "BobChecks", "BobBuys", "AliceBuys"];
const ROWS: ReadonlyArray<Row> = [
  { name: "as written", lines: [], answer: null, status: "invariant", distinct: 9, trace: ALICE_FIRST },
  { name: "Bob's guard only", lines: ["bob"], answer: null, status: "invariant", trace: BOB_FIRST },
  { name: "tickets >= 0", lines: ["bob"], answer: "tickets >= 0", status: "invariant", trace: BOB_FIRST, kind: "breaks", say: "0 passes your test. Taking one leaves \u22121." },
  { name: "tickets > 0", lines: ["bob"], answer: "tickets > 0", status: "ok", distinct: 8, kind: "solved" },
  { name: "tickets > 1", lines: ["bob"], answer: "tickets > 1", status: "ok", distinct: 6, kind: "starves", say: "No ticket is sold twice, but Alice can never buy the one ticket." },
  { name: "tickets = 1", lines: ["bob"], answer: "tickets = 1", status: "ok", distinct: 8, kind: "solved" },
  { name: "tickets /= 0", lines: ["bob"], answer: "tickets /= 0", status: "ok", distinct: 8, kind: "solved" },
  { name: 'bob /= "done"', lines: ["bob"], answer: 'bob /= "done"', status: "ok", distinct: 8, kind: "solved" },
  { name: "TRUE", lines: ["bob"], answer: "TRUE", status: "invariant", trace: BOB_FIRST, kind: "breaks", say: "Alice bought at 0. Your condition allowed it, and the count is \u22121." },
  { name: 'alice = "buying"', lines: ["bob"], answer: 'alice = "buying"', status: "invariant", trace: BOB_FIRST, kind: "breaks", say: "Alice bought at 0. Your condition allowed it, and the count is \u22121." },
  { name: "tickets >", lines: ["bob"], answer: "tickets >", status: "parse_error", kind: "unreadable", say: "ttla could not read that line." },
];

describe("the brief's table, with the real checker", () => {
  for (const row of ROWS) {
    test(row.name, () => {
      const result = checkOf(row.lines, row.answer);
      expect(result.status).toBe(row.status);
      if (row.distinct !== undefined) expect(result.distinct).toBe(row.distinct);
      if (row.trace !== undefined) {
        expect(actionsOf(result)).toEqual(row.trace);
        expect(ticketsOf(result).slice(-2)).toEqual(["0", "-1"]);
      }
      if (row.kind === undefined) return;
      const outcome = SCRIPT.judge(result, SCRIPT.spec.cfg);
      expect(outcome.kind).toBe(row.kind as typeof outcome.kind);
      if (outcome.kind === "solved") expect(outcome.states).toBe(result.distinct ?? -1);
      else expect(SCRIPT.outcomeSay(outcome, row.answer ?? "")).toBe(row.say ?? "");
      if (outcome.kind === "unreadable") {
        expect(result.message ?? "").not.toBe("");
        expect(outcome.message).toBe(result.message ?? "");
      }
    });
  }

  test("tickets > 1: Alice can never be done", () => {
    const result = checkOf(["bob"], "tickets > 1");
    expect((result.states_text ?? []).some((text) => text.includes('alice = "done"'))).toBe(false);
  });

  test("the lesson's judge and CHAPTER_02.challenge.verify agree on every row", () => {
    for (const row of ROWS) {
      const request = requestFor(SCRIPT, row.lines, row.answer);
      const result = realCheck(request);
      const judged = SCRIPT.judge(result, request.cfg).kind === "solved";
      const verified = CHAPTER_02.challenge.verify(result, request.tla, request.cfg).passed;
      expect(judged, row.name).toBe(verified);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// The story, end to end
// ---------------------------------------------------------------------------------------------

/** Every integer the reader can read in a view, outside the spec lines (which are the spec's own text). */
const numbersIn = (view: PanelView): ReadonlyArray<string> => {
  const texts = [
    view.say?.text ?? "",
    ...(view.say?.tags.map((tag) => tag.text) ?? []),
    view.steps.counter,
    view.ask ?? "",
    view.task ?? "",
    ...view.claims.map((claim) => claim.text),
    view.limits ?? "",
    view.primary.label,
    view.primary.why ?? "",
    ...view.values.map((part) => `${part.name} ${part.value}`),
  ];
  // Counts print with a real minus sign (U+2212); compare them as the checker printed them.
  return texts.flatMap((text) => text.replace(/\u2212/g, "-").match(/-?\d+/g) ?? []);
};

/** Every integer the state's result in hand, its run and its outcome hold: where a number on screen may come from. */
const numbersFrom = (driver: Driver, index: number): ReadonlySet<string> => {
  const state = driver.states[index];
  if (state === undefined) throw new Error(`no state ${index}`);
  const sources = [JSON.stringify(state.results?.list ?? []), JSON.stringify(state.shown?.run ?? null), JSON.stringify(state.outcome ?? null)].join(" ");
  const out = new Set(sources.match(/-?\d+/g) ?? []);
  const steps = state.shown?.run.steps.length ?? 0;
  for (let n = 0; n < steps; n += 1) out.add(String(n));
  return out;
};

const expectNumbersFromResults = (driver: Driver): void => {
  driver.views.forEach((view, index) => {
    const allowed = numbersFrom(driver, index);
    for (const number of numbersIn(view)) expect(allowed.has(number), `view ${index} (${view.layer}) shows ${number}: "${view.say?.text ?? ""}"`).toBe(true);
  });
};

const sayOf = (driver: Driver): string => driver.view().say?.text ?? "";

describe("the reader's way through, with the real checker", () => {
  test("start -> the sale -> Bob's guard -> the other order -> three answers -> solved -> swap -> next chapter", () => {
    const d = new Driver(SCRIPT);
    let view = d.view();
    // The start: no check asked, the start state from the build-time result, the rule and its meaning.
    expect(d.asked).toHaveLength(0);
    expect(view.layer).toBe("start");
    expect(view.title).toBe("One ticket left. Alice and Bob both want it.");
    expect(view.values.map((part) => `${part.name} ${part.value}`).join(" · ")).toBe("tickets 1 · alice browsing · bob browsing");
    expect(view.lines?.before.map((line) => line.text)).toEqual(["NeverOversold == tickets >= 0"]);
    expect(view.task).toBe("The rule: the count must never go below zero.");
    expect(view.primary).toEqual({ label: "Run the sale", disabled: false, why: null });

    // Run the sale: one check, "Checking" cannot be pressed twice.
    d.press();
    expect(d.asked).toHaveLength(1);
    expect(d.view().primary).toEqual({ label: "Checking", disabled: true, why: null });
    d.press();
    expect(d.asked).toHaveLength(1);
    const sale = d.deliver();
    expect(actionsOf(sale)).toEqual(ALICE_FIRST);
    // The run plays one change at a time with the brief's captions and lines.
    const captions: Array<string> = [];
    const lines: Array<string> = [];
    while (d.state.shown?.play === "running") {
      d.fire();
      const play = d.view();
      if (play.layer === "play") {
        captions.push(play.say?.text ?? "");
        lines.push(play.lines?.before[0]?.text ?? "");
      }
    }
    expect(captions.slice(0, 3)).toEqual(["Alice saw a ticket. Looking didn't reserve it.", "Bob saw it too. Still one left.", "Alice bought it. The mark ' means the count after this step."]);
    expect(lines.slice(0, 3)).toEqual([`  /\\ alice' = "buying"`, "  /\\ UNCHANGED <<tickets, alice>>", "  /\\ tickets' = tickets - 1"]);
    view = d.view();
    expect(view.layer).toBe("rest");
    expect(view.say?.tags.map((tag) => tag.text)).toEqual(["One run"]);
    expect(view.say?.text).toBe("ttla found this run. It breaks the rule at step 4: the count is \u22121.");
    expect(view.values.find((part) => part.name === "tickets")).toEqual({ name: "tickets", value: "\u22121", bad: true });
    expect(view.ask).toBe("What if Bob checks again as he buys?");
    expect(view.lines?.before.map((line) => [line.text, line.mark ?? ""])).toEqual([
      ["BobBuys ==", ""],
      ['  /\\ bob = "buying"', ""],
      ["  /\\ tickets > 0", "new"],
      ["  /\\ tickets' = tickets - 1", ""],
    ]);
    expect(view.note).toBe('/\\ means "and". Both conditions have to hold now.');
    expect(view.primary.label).toBe("Try it for Bob");
    expect(view.secondary.map((action) => action.label)).toEqual(["Show the fix"]);
    // The last change of the sale, as the reader saw it: 4 of 4, broken, Bob's line.
    const last = d.views.filter((entry) => entry.layer === "play").at(-1);
    expect(last?.say?.tags.map((tag) => [tag.text, tag.tone])).toEqual([["Broken", "violated"]]);
    expect(last?.steps).toEqual({ counter: "4 of 4", on: true, back: true, forward: false });
    expect(last?.say?.text).toBe("Bob was ready. That is all his Buy step asked.");
    expect(last?.lines?.before[0]?.text).toBe('  /\\ bob = "buying"');

    // Try it for Bob: the verdict (still broken), then the whole graph without the rule, then the Alice-first example.
    d.press();
    expect(d.view().values.some((part) => part.bad)).toBe(false); // the old result went with the old spec
    const bobVerdict = d.deliver();
    expect(bobVerdict.status).toBe("invariant");
    expect(d.asked.at(-1)?.cfg).not.toContain("INVARIANT");
    expect(d.asked.at(-1)?.tla).toBe(d.asked.at(-2)?.tla);
    const whole = d.deliver();
    expect(whole.status).toBe("ok");
    d.settle();
    view = d.view();
    expect(d.state.shown?.run.steps.map((step) => step.action)).toEqual([null, "AliceChecks", "BobChecks", "AliceBuys"]);
    expect(view.say?.tags.map((tag) => tag.text)).toEqual(["One possible run"]);
    expect(view.say?.text).toBe("Alice buys first. Bob can't buy at 0.");
    expect(view.task).toBe("Does it hold the other way round?");
    expect(view.primary.label).toBe("Let Bob buy first");

    // Let Bob buy first: the counterexample this check returned, no new check.
    const before = d.asked.length;
    d.press().settle();
    expect(d.asked).toHaveLength(before);
    expect(d.state.shown?.run.steps.map((step) => step.action)).toEqual(BOB_FIRST);
    view = d.view();
    expect(view.say?.text).toBe("ttla found another order. Now Alice buys the ticket that isn't there.");
    expect(view.lines?.before.map((line) => line.text)).toEqual(["AliceBuys ==", '  /\\ alice = "buying"']);
    expect(view.lines?.blank).toEqual({ prefix: "  /\\ ", value: "", editable: true });
    expect(view.lines?.after.map((line) => line.text)).toEqual(["  /\\ tickets' = tickets - 1"]);
    expect(view.task).toBe("What must be true when Alice buys?");
    expect(view.primary).toEqual({ label: "Check my change", disabled: true, why: "Type a condition in the blank, or pick one." });
    expect(view.secondary.map((action) => action.label)).toEqual(["Pick a condition", "Show the fix"]);

    // Typing clears the result and returns the drawing to the last state both specs share (just before AliceBuys).
    d.send({ kind: "draft", text: "TRUE" });
    view = d.view();
    expect(view.say).toBeNull();
    expect(d.state.shown?.lit).toBe(false);
    expect(view.values.map((part) => `${part.name} ${part.value}`).join(" · ")).toBe("tickets 0 · alice buying · bob done");
    expect(view.primary).toEqual({ label: "Check my change", disabled: false, why: null });
    d.press();
    d.deliver();
    // The replay starts where the drawing already is: only the step that differs plays.
    expect(d.state.shown?.step).toBe(3);
    d.settle();
    expect(sayOf(d)).toBe("Alice bought at 0. Your condition allowed it, and the count is \u22121.");
    expect(d.view().lines?.blank?.value).toBe("TRUE");

    // Pick a condition: three candidates; picking one fills the blank and checks it.
    d.send({ kind: "pick" });
    expect(d.view().picks).toEqual(["tickets >= 0", "tickets > 0", "tickets > 1"]);
    d.send({ kind: "choose", index: 0 });
    expect(d.view().lines?.blank?.value).toBe("tickets >= 0");
    expect(d.view().picks).toBeNull();
    d.settle();
    expect(sayOf(d)).toBe("0 passes your test. Taking one leaves \u22121.");
    d.send({ kind: "pick" }).send({ kind: "choose", index: 2 }).settle();
    expect(sayOf(d)).toBe("No ticket is sold twice, but Alice can never buy the one ticket.");
    expect(d.reports).toEqual([]);

    // A different correct fix, typed: solved.
    d.send({ kind: "draft", text: "tickets = 1" }).press().settle();
    expect(d.state.beat).toBe(FINAL);
    expect(d.reports).toEqual(["solved"]);
    view = d.view();
    expect(view.layer).toBe("final");
    expect(view.say?.tags.map((tag) => tag.text)).toEqual(["One possible run"]);
    expect(view.say?.text).toBe("Bob buys first. Alice can't buy at 0.");
    expect(view.claims.map((claim) => [claim.tag.text, claim.tag.tone, claim.text])).toEqual([
      ["Checked", "pass", "ttla tried every order: the rule holds in all 8 states."],
      ["Solved", "default", "Either buyer can get the ticket. They can't both."],
    ]);
    expect(view.limits).toBe('That covers two buyers and one ticket. The buyer who loses stays "buying": we didn\'t check for getting stuck.');
    expect(view.secondary.map((action) => action.label)).toEqual(["Swap buyers"]);
    expect(view.primary.label).toBe("Next chapter");
    expect(d.state.shown?.run.steps.at(-1)?.vars).toEqual({ alice: '"buying"', bob: '"done"', tickets: "0" });

    // Swap buyers: the other buyer wins, in the same graph.
    const asked = d.asked.length;
    d.send({ kind: "swap" }).settle();
    expect(d.asked).toHaveLength(asked);
    expect(sayOf(d)).toBe("Alice buys first. Bob can't buy at 0.");
    expect(d.state.shown?.run.steps.at(-1)?.vars).toEqual({ alice: '"done"', bob: '"buying"', tickets: "0" });

    d.press();
    expect(d.navigations).toEqual(["/learn/03-invariants"]);
    expectNumbersFromResults(d);
  });

  test("the three correct fixes in the brief and a picked correct candidate are all solved", () => {
    for (const line of ["tickets > 0", "tickets = 1", "tickets /= 0", 'bob /= "done"']) {
      const d = new Driver(SCRIPT);
      d.press().settle().press().settle().press().settle();
      d.send({ kind: "draft", text: line }).press().settle();
      expect(d.state.beat, line).toBe(FINAL);
      expect(d.reports, line).toEqual(["solved"]);
      expectNumbersFromResults(d);
    }
    const picked = new Driver(SCRIPT);
    picked.press().settle().press().settle().press().settle();
    picked.send({ kind: "pick" }).send({ kind: "choose", index: 1 }).settle();
    expect(picked.reports).toEqual(["solved"]);
  });

  test("a line ttla cannot read: plain words about the reader's line (no checker message, no line number), the blank kept", () => {
    const d = new Driver(SCRIPT);
    d.press().settle().press().settle().press().settle();
    d.send({ kind: "draft", text: "tickets >" }).press();
    const result = d.deliver();
    expect(result.status).toBe("parse_error");
    const view = d.view();
    expect(view.say?.text).toBe("ttla could not read that line.");
    expect(view.detail).toBeNull();
    expect(view.announce).not.toContain("line 16");
    expect(view.lines?.blank?.value).toBe("tickets >");
    expect(view.primary.label).toBe("Check my change");
    expectNumbersFromResults(d);
  });

  test("an unclosed bracket (QA's `this is (garbage`): ttla could not read it, and the brackets are named", () => {
    const d = new Driver(SCRIPT);
    d.press().settle().press().settle().press().settle();
    d.send({ kind: "draft", text: "this is (garbage" }).press();
    const result = d.deliver();
    expect(result.message).toContain("MismatchedDelimiter");
    const view = d.view();
    expect(view.say?.text).toBe("ttla could not read that line. Check the brackets.");
    expect(view.detail).toBeNull();
    expect(`${view.say?.text} ${view.announce}`).not.toMatch(/MismatchedDelimiter|line \d+|column/);
  });
});

describe("Show the fix, with the real checker", () => {
  test("plays Bob's guard, the Bob-first break, the guard on both and the pass; reports viewed; no Solved line", () => {
    const d = new Driver(SCRIPT);
    d.press().settle();
    const start = d.asked.length;
    d.send({ kind: "fix" });
    expect(d.focusPrimary.length).toBe(1);
    // It is pausable: the primary pauses and resumes it.
    d.deliver();
    d.deliver();
    expect(d.view().primary.label).toBe("Pause");
    d.press();
    expect(d.view().primary.label).toBe("Play the rest");
    const stale = d.timers.length;
    for (let index = 0; index < stale; index += 1) d.fire();
    expect(d.view().primary.label).toBe("Play the rest");
    d.press().settle();
    expect(d.state.beat).toBe(FINAL);
    expect(d.state.mode).toBe("demo");
    expect(d.reports).toEqual(["viewed"]);
    const view = d.view();
    expect(view.claims.map((claim) => claim.tag.text)).toEqual(["Checked"]);
    expect(view.claims[0]?.text).toBe("ttla tried every order: the rule holds in all 8 states.");
    expect(view.primary.label).toBe("Next chapter");
    // Real checks at each stage: Bob's guard (verdict + whole graph), then the guard on both.
    const stages = d.asked.slice(start).map((request) => [request.tla === specText(SCRIPT, ["bob"], null), request.tla === specTla(CHAPTER_02.fixedSpec), request.cfg.includes("INVARIANT")]);
    expect(stages).toEqual([
      [true, false, true],
      [true, false, false],
      [false, true, true],
    ]);
    // It played the Alice-first example and the Bob-first break before the pass.
    const played = d.states.filter((state) => state.shown?.lit === true).map((state) => state.shown?.run.steps.map((step) => step.action).join(","));
    expect(played).toContain(",AliceChecks,BobChecks,AliceBuys");
    expect(played).toContain(BOB_FIRST.join(","));
    expectNumbersFromResults(d);
  });
});

describe("round 2, with the real checker", () => {
  test("a line ttla cannot check: the sentence and the checker's whole message (line breaks kept)", () => {
    const d = new Driver(SCRIPT);
    d.press().settle().press().settle().press().settle();
    d.send({ kind: "draft", text: 'tickets > "a"' }).press();
    const result = d.deliver();
    expect(result.status).toBe("runtime_error");
    const view = d.view();
    expect(view.say?.text).toBe("ttla could not check that line.");
    expect(view.detail).toBe(result.message ?? "");
    expect((view.detail ?? "").split("\n").length).toBeGreaterThan(2);
  });

  test("every count on screen prints a real minus sign; the spec and the reader's line stay ASCII", () => {
    const d = new Driver(SCRIPT);
    d.press().settle().press().settle().press().settle().send({ kind: "draft", text: "TRUE" }).press().settle();
    for (const view of d.views) {
      const texts = [view.say?.text ?? "", view.ask ?? "", view.task ?? "", view.limits ?? "", ...view.claims.map((claim) => claim.text), ...view.values.map((part) => part.value)];
      for (const text of texts) expect(/(^|[^\w])-\d/.test(text), `ASCII minus in "${text}"`).toBe(false);
      expect(view.full.tla).not.toContain("\u2212");
    }
  });
});

