/**
 * mountFigure (variants) on the real oversell card, in the fake DOM. The host that mounts it is attach.ts
 * (src/figures/host.test.ts).
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { isFigureReady } from "../static.ts";
import { READY } from "../static.gen.ts";
import { posedCardHtml, type PosedCardOptions } from "./card.ts";
import { readoutText } from "./chrome.ts";
import { mountFigure } from "./mount.ts";
import { FakeWorld, type FakeElement } from "./__fixtures__/fake-dom.ts";

let world: FakeWorld;
beforeEach(() => {
  world = new FakeWorld().install();
});
afterEach(() => world.uninstall());

const ready = isFigureReady("oversell");
const figure = READY.oversell;
const staticCard = (options: PosedCardOptions = {}): string => posedCardHtml("oversell", figure!, options);
const shown = (root: FakeElement, selector: string): string[] =>
  root.querySelectorAll(selector).filter((node) => !node.hidden).map((node) => (node.querySelector("p") ?? node).textContent);

describe.if(ready)("mountFigure: variants", () => {
  test("the switch swaps the trace and keeps the reader on the outcome (last step); words and pressed state follow", () => {
    const root = world.render(staticCard());
    const controller = mountFigure(root as unknown as HTMLElement, { art: figure!.art, models: figure!.models });
    const fixed = figure!.models.fixed!;
    expect(controller.variant()).toBe("default");
    expect(shown(root, "div[data-for]")).toEqual([figure!.card.variants!.default.caption]);
    const toFixed = root.querySelector('button[data-variant="fixed"]')!;
    toFixed.focus();
    toFixed.click();
    expect(controller.variant()).toBe("fixed");
    expect(controller.step()).toBe(fixed.count - 1);
    expect(root.querySelector("[data-readout]")!.textContent).toBe(readoutText(fixed.infoAt(fixed.count - 1).readout));
    expect(root.hasAttribute("data-violated")).toBe(false);
    expect(root.getAttribute("data-variant")).toBe("fixed");
    expect(toFixed.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector('button[data-variant="default"]')!.getAttribute("aria-pressed")).toBe("false");
    expect(root.querySelectorAll(".ui-btn--solid").length).toBe(0);
    expect(shown(root, "div[data-for]")).toEqual([figure!.card.variants!.fixed!.caption]);
    expect(root.querySelector("[data-status]")!.textContent).toBe(`${fixed.infoAt(fixed.count - 1).position}: ${fixed.infoAt(fixed.count - 1).spoken}`);
    expect(root.querySelector('[data-control="play"]')!.textContent).toBe("Replay");
    controller.destroy();
    controller.destroy();
  });
  test("a card rendered on the fixed variant mounts on it", () => {
    const root = world.render(staticCard({ variant: "fixed" }));
    const controller = mountFigure(root as unknown as HTMLElement, { art: figure!.art, models: figure!.models });
    expect(controller.variant()).toBe("fixed");
    expect(controller.step()).toBe(figure!.models.fixed!.count - 1);
    controller.destroy();
  });
  test("a card and a figure that disagree about variants fail loudly", () => {
    const root = world.render(staticCard());
    expect(() => mountFigure(root as unknown as HTMLElement, { art: figure!.art, models: { default: figure!.models.default } })).toThrow(/no fixed model/);
  });
});

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};
/** A promise the test settles by hand. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const lease = READY.lease;
