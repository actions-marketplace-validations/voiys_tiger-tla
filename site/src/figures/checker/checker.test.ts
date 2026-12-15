/**
 * checker: every number the machine shows comes from the checker's own search statistics, and every word is its WORDS (design/COPY.md "Fig 3 plate: `checker`").
 */
import { describe, expect, test } from "bun:test";
import { spokenText } from "../runtime/chrome.ts";
import { posedSvg } from "../runtime/stepper.ts";
import { DEFAULT_TERMS, hasTermSlots, inTerms } from "../runtime/terms.ts";
import { SEARCH, TRACES } from "../lease/trace.gen.ts";
import { ART } from "./checker.art.ts";
import { BACK, CARD, CHAIN_PLACE, MODELS, RISE, SHELVES, START, STEPS, WORDS } from "./model.ts";

const model = MODELS.default;
const totals = TRACES.buggy.totals;
const last = model.count - 1;
const digitsAt = (step: number, id: string): string => {
  const value = model.stateAt(step).text[id];
  if (value === undefined) throw new Error(`no text ${id} at step ${step}`);
  return value;
};

describe("checker: the windows agree with the trace", () => {
  test("nine steps: the start filed, one per level, then the chain", () => {
    expect(SHELVES).toBe(totals.depth);
    expect(model.count).toBe(STEPS);
    expect(model.count).toBe(totals.depth + 1);
  });

  test("the shelf tallies at the last step are the trace's level counts", () => {
    const tallies = Array.from({ length: SHELVES }, (_, i) => Number(digitsAt(last, `tally-${i + 1}`)));
    expect(tallies).toEqual([...totals.levelCounts]);
    expect(tallies.reduce((a, b) => a + b, 0)).toBe(totals.distinct);
  });

  test("the bin's final count is generated minus distinct (59)", () => {
    expect(Number(digitsAt(last, "bin"))).toBe(totals.generated - totals.distinct);
  });

  test("the readout's running total ends at the trace's distinct count (145); the last names the bug and the way back", () => {
    expect(model.infoAt(0).readout).toBe(`${totals.levelCounts[0]} new · ${totals.levelCounts[0]} on file`);
    expect(model.infoAt(last - 1).readout).toBe(`${totals.levelCounts[totals.depth - 1]} new · ${totals.distinct} on file`);
    expect(model.infoAt(last).readout).toBe(`an older save got through · ${BACK} steps back to the start`);
  });

  test("one counter: Start, After 1 step .. After 7 steps, Shortest way found, spoken as `position: sentence`", () => {
    const positions = Array.from({ length: model.count }, (_, step) => model.infoAt(step).position);
    expect(positions).toEqual(["Start", "After 1 step", ...Array.from({ length: BACK - 1 }, (_, i) => `After ${i + 2} steps`), "Shortest way found"]);
    expect(spokenText(model.infoAt(1), 1, model.count)).toBe("After 1 step: Only three things can happen first: time passes, server 1 gets a ticket, or server 2 does.");
    for (let step = 0; step < model.count; step++) expect(model.infoAt(step).readout).not.toMatch(/level|step \d+ of/i);
  });

  test("the caption names the failing shelf and the trace's length, and lists no numbers", () => {
    expect(CARD.caption).toContain(`The first bad save is on shelf ${totals.depth}, which is ${TRACES.buggy.violatedAtStep} steps from the start.`);
    expect(CARD.caption).not.toContain(totals.levelCounts.join(", "));
  });

  test("one word, two registers: the slot is in the caption, the drawing's label, one legend key and five steps", () => {
    const steps = Array.from({ length: STEPS }, (_, step) => MODELS.default.infoAt(step).spoken);
    const slotted = [CARD.caption, CARD.label, ...CARD.keys, CARD.stageLabel ?? "", ...steps].filter(hasTermSlots);
    expect(slotted).toHaveLength(8);
    for (const text of slotted) {
      expect(inTerms(text, "snapshot")).toMatch(/\bsnapshots?\b/);
      expect(inTerms(text, "state")).toMatch(/\bstates?\b/);
      expect(inTerms(text, "state")).not.toMatch(/snapshot/i);
    }
    expect(inTerms(steps[0]!, "state")).toBe("The starting state goes on the top shelf: no tickets, nothing saved.");
    expect(inTerms(CARD.keys[0]!, "state")).toBe("number on a shelf · how many new states are on it");
  });

  test("card words: the drawing label is the art's, the stepper has its own, the page numbers the figure", () => {
    // The art is built with its label in the default terms (home's "snapshot").
    expect(ART.svg).toContain(`aria-label="${inTerms(CARD.label, DEFAULT_TERMS)}"`);
    expect(CARD.stageLabel).toBe(`Search for the late save, ${STEPS} frames. Arrow keys step, Home and End jump to the ends, Space plays.`);
    expect(CARD.fig).toBeUndefined();
    expect(CARD.hintTouch).toBe("USE THE BUTTONS TO STEP");
    expect(CARD.keys).toHaveLength(3);
  });

  test("shelves fill strictly in order: a tally shows only once the lift has reached its shelf", () => {
    for (let step = 0; step < model.count; step++) {
      const filed = Math.min(step + 1, SHELVES);
      for (let shelf = 1; shelf <= SHELVES; shelf++) {
        const shown = digitsAt(step, `tally-${shelf}`) !== "";
        expect(shown, `step ${step} shelf ${shelf}`).toBe(shelf <= filed);
        expect(Boolean(model.stateAt(step).on[`shelf-${shelf}`])).toBe(shelf <= filed);
      }
    }
  });

  test("the bin counts every repeat so far, level by level", () => {
    let binned = 0;
    for (let step = 0; step < SHELVES; step++) {
      binned += SEARCH.buggy.levels[step]!.duplicates;
      expect(Number(digitsAt(step, "bin"))).toBe(binned);
    }
  });

  test("red and the raised chain only on the last step; the lift is lit until then", () => {
    for (let step = 0; step < model.count; step++) {
      const pose = model.stateAt(step);
      const end = step === last;
      expect(model.infoAt(step).violated).toBe(end);
      expect(Boolean(pose.on.lamp)).toBe(end);
      expect(Boolean(pose.on.fail)).toBe(end);
      expect(Boolean(pose.on.chain)).toBe(end);
      expect(Boolean(pose.on.lift)).toBe(!end);
      for (let shelf = 1; shelf <= SHELVES; shelf++) {
        expect(Boolean(pose.on[`mark-${shelf}`])).toBe(end);
        expect(pose.move[`mark-${shelf}`]![2]).toBe(end ? RISE : 0);
      }
    }
  });

  test("one marker per shelf: the chain has a state on every level, from the start to the failing one", () => {
    const chain = SEARCH.buggy.violatingChain!;
    expect(chain.length).toBe(SHELVES);
    expect(chain.map((link) => link.level)).toEqual(Array.from({ length: SHELVES }, (_, i) => i + 1));
    expect(CHAIN_PLACE.every((place, i) => place >= 0 && place < totals.levelCounts[i]!)).toBe(true);
    expect(TRACES.buggy.violatedAtStep).toBe(BACK);
  });

  test("step 1's words are true to the trace's first state", () => {
    expect(START.vars.holder).toBe('"none"');
    expect(START.vars.storage).toBe("<<>>");
    expect(WORDS.steps[0]()).toContain("no tickets, nothing saved");
    expect(WORDS.steps[1]()).toContain("Only three things can happen first");
    expect(SEARCH.buggy.levels[1]!.distinct).toBe(3);
  });

  test("every step poses only parts the art has, with one plain sentence", () => {
    for (let step = 0; step < model.count; step++) {
      expect(() => posedSvg(ART, model, step)).not.toThrow();
      expect(model.infoAt(step).spoken).toMatch(/^[^\n]+\.$/);
    }
  });

  test("in flight: the ram strokes only while a level is expanded and lands back home", () => {
    const between = model.between!;
    const forward = between(model.stateAt(2), model.stateAt(3), 0.2);
    expect(forward.ram![2]).toBeLessThan(0);
    const chain = between(model.stateAt(last - 1), model.stateAt(last), 0.2);
    expect(chain.ram![2]).toBe(0);
    const back = between(model.stateAt(3), model.stateAt(2), 0.2);
    expect(back.ram![2]).toBe(0);
    for (const key of Object.keys(model.stateAt(3).move)) expect(between(model.stateAt(2), model.stateAt(3), 1)[key]).toEqual(model.stateAt(3).move[key]!);
  });
});
