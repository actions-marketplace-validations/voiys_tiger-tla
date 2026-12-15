/**
 * mountFigure (variants) and host.ts mountFigureHost on the real oversell card, in the fake DOM.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { toHtml } from "../../ui/tree.ts";
import { figureHostTree, figureStepsTree, mountFigureHost } from "../host.ts";
import { isFigureReady, staticFigureCardHtml } from "../static.ts";
import { READY } from "../static.gen.ts";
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
const shown = (root: FakeElement, selector: string): string[] =>
  root.querySelectorAll(selector).filter((node) => !node.hidden).map((node) => (node.querySelector("p") ?? node).textContent);

describe.if(ready)("mountFigure: variants", () => {
  test("the switch swaps the trace and keeps the reader on the outcome (last step); words and pressed state follow", () => {
    const root = world.render(staticFigureCardHtml("oversell"));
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
    const root = world.render(staticFigureCardHtml("oversell", { variant: "fixed" }));
    const controller = mountFigure(root as unknown as HTMLElement, { art: figure!.art, models: figure!.models });
    expect(controller.variant()).toBe("fixed");
    expect(controller.step()).toBe(figure!.models.fixed!.count - 1);
    controller.destroy();
  });
  test("a card and a figure that disagree about variants fail loudly", () => {
    const root = world.render(staticFigureCardHtml("oversell"));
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

describe.if(ready && isFigureReady("lease"))("host.ts: mountFigureHost", () => {
  test("a card with its drawing (eager, edge) mounts at once, in place; destroy is idempotent and leaves it inert", () => {
    const host = world.render(toHtml(figureHostTree("oversell", { fig: "Fig 1", eager: true })));
    const root = host.querySelector(".fig-root")!;
    const svg = root.querySelector("svg");
    expect(root.querySelector('[data-control="play"]')!.hasAttribute("disabled")).toBe(true);
    const handle = mountFigureHost(host as unknown as HTMLElement);
    expect(root.hasAttribute("data-mounted")).toBe(true);
    expect(root.querySelector("svg")).toBe(svg);
    expect(root.querySelector("[data-stage]")!.getAttribute("role")).toBe("slider");
    expect(root.querySelector('[data-control="play"]')!.hasAttribute("disabled")).toBe(false);
    expect(root.querySelector('button[data-variant="fixed"]')!.hasAttribute("disabled")).toBe(false);
    expect(root.querySelector(".fig-label")!.textContent).toBe("Fig 1");
    handle.destroy();
    handle.destroy();
    expect(root.hasAttribute("data-mounted")).toBe(false);
    expect(root.querySelector("[data-stage]")!.getAttribute("tabindex")).toBeNull();
    expect(root.querySelector('[data-control="play"]')!.hasAttribute("disabled")).toBe(true);
  });

  test("a reserved card loads its drawing only within 600 px of the viewport, then swaps the reserve for it", async () => {
    const host = world.render(toHtml(figureHostTree("lease", { fig: "Fig 2" })));
    const root = host.querySelector(".fig-root")!;
    expect(root.querySelector("svg[data-reserve]")).not.toBeNull();
    const load = deferred<typeof lease & object>();
    let asked = 0;
    const handle = mountFigureHost(host as unknown as HTMLElement, { load: () => (asked++, load.promise) });
    expect(world.observerOptions.at(-1)).toEqual({ rootMargin: "600px 0px" });
    await flush();
    expect(asked).toBe(0);
    expect(root.hasAttribute("data-mounted")).toBe(false);
    world.intersect(true);
    expect(asked).toBe(1);
    world.intersect(true);
    expect(asked).toBe(1);
    load.resolve(lease!);
    await flush();
    expect(root.hasAttribute("data-mounted")).toBe(true);
    expect(root.querySelector("svg[data-reserve]")).toBeNull();
    expect(root.querySelectorAll("g[data-part]").length).toBeGreaterThan(10);
    expect(root.querySelector("[data-stepcount]")!.textContent).toBe("Step 7 of 7");
    handle.destroy();
  });

  test("destroyed before the drawing arrives: it never mounts", async () => {
    const host = world.render(toHtml(figureHostTree("lease")));
    const load = deferred<typeof lease & object>();
    const handle = mountFigureHost(host as unknown as HTMLElement, { load: () => load.promise });
    world.intersect(true);
    handle.destroy();
    load.resolve(lease!);
    await flush();
    expect(host.querySelector(".fig-root")!.hasAttribute("data-mounted")).toBe(false);
  });

  test("a failed load says so in the stage, with a Reload button, and logs the error", async () => {
    const host = world.render(toHtml(figureHostTree("lease")));
    const logged: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void logged.push(args);
    try {
      mountFigureHost(host as unknown as HTMLElement, { load: () => Promise.reject(new Error("Failed to fetch dynamically imported module")) });
      world.intersect(true);
      await flush();
    } finally {
      console.error = original;
    }
    const error = host.querySelector(".fig-error")!;
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.querySelector("p")!.textContent).toBe("The drawing did not load: Failed to fetch dynamically imported module. Reload the page to try again.");
    expect(error.querySelector("button")!.textContent).toBe("Reload");
    expect(host.hasAttribute("data-figure-error")).toBe(true);
    expect(host.querySelector("svg[data-reserve]")).not.toBeNull();
    expect(logged.length).toBe(1);
  });

  test("the step list follows the figure, jumps it on a press, switches with the variant, and keeps the live region quiet", async () => {
    const host = world.render(toHtml(figureHostTree("lease", { fig: "Fig 2", eager: true })));
    const list = world.render(toHtml(figureStepsTree("lease")));
    const root = host.querySelector(".fig-root")!;
    const handle = mountFigureHost(host as unknown as HTMLElement);
    const marked = (): Array<string | undefined> => list.querySelectorAll('[aria-current="step"]').map((node) => `${node.closest<FakeElement>("ol")!.dataset.for}:${node.dataset.step}`);
    expect(marked()).toEqual(["default:7"]);
    const item = list.querySelector('ol[data-for="default"]')!.querySelector('button[data-step="2"]')!;
    item.focus();
    item.click();
    expect(root.querySelector("[data-stage]")!.getAttribute("aria-valuenow")).toBe("3");
    expect(marked()).toEqual(["default:2"]);
    expect(root.querySelector("[data-status]")!.textContent).toBe("");
    const toFixed = root.querySelector('button[data-variant="fixed"]')!;
    toFixed.focus();
    toFixed.click();
    expect(list.querySelector("[data-figure-steps]")!.dataset.variant).toBe("fixed");
    expect(list.querySelector('ol[data-for="default"]')!.hidden).toBe(true);
    expect(list.querySelector('ol[data-for="fixed"]')!.hidden).toBe(false);
    expect(marked()).toEqual(["fixed:7"]);
    const summaries = list.querySelector(".fig-steps-toggle")!.querySelectorAll("span").filter((node) => !node.hidden && node.querySelectorAll("span").length === 0 && node.textContent !== "").map((node) => node.textContent);
    expect(summaries).toEqual(["All 7 steps"]);
    expect(root.querySelector("[data-status]")!.textContent).toContain("Step 7 of 7: ");
    root.querySelector('[data-control="first"]')!.click();
    expect(marked()).toEqual(["fixed:0"]);
    handle.destroy();
    item.click();
    expect(marked()).toEqual(["fixed:0"]);
  });

  test("a press on the list before the drawing has loaded loads it now and lands on that step", async () => {
    const host = world.render(toHtml(figureHostTree("lease")));
    const list = world.render(toHtml(figureStepsTree("lease")));
    const load = deferred<typeof lease & object>();
    const handle = mountFigureHost(host as unknown as HTMLElement, { load: () => load.promise });
    list.querySelector('ol[data-for="default"]')!.querySelector('button[data-step="3"]')!.click();
    load.resolve(lease!);
    await flush();
    expect(host.querySelector("[data-stage]")!.getAttribute("aria-valuenow")).toBe("4");
    handle.destroy();
  });

  test("mounting changes nothing about the list's layout: it enables the items and the toggle, which then flips it open and shut", () => {
    world.render(toHtml(figureHostTree("lease", { eager: true })));
    const list = world.render(toHtml(figureStepsTree("lease")));
    const steps = list.querySelector("[data-figure-steps]")!;
    const toggle = list.querySelector(".fig-steps-toggle")!;
    const host = world.doc.body.children[0]!;
    expect(toggle.hasAttribute("disabled")).toBe(true);
    expect(list.querySelector("button[data-step]")!.hasAttribute("disabled")).toBe(true);
    const handle = mountFigureHost(host as unknown as HTMLElement);
    expect(steps.hasAttribute("data-open")).toBe(false);
    expect(toggle.hasAttribute("disabled")).toBe(false);
    expect(list.querySelectorAll("button[data-step]").every((node) => !node.hasAttribute("disabled"))).toBe(true);
    toggle.click();
    expect(steps.hasAttribute("data-open")).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    toggle.click();
    expect(steps.hasAttribute("data-open")).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    handle.destroy();
    expect(toggle.hasAttribute("disabled")).toBe(true);
  });

  test("a host that is not a figure host fails loudly", () => {
    const host = world.render('<div data-mount="figure:nope"><figure class="fig-root"></figure></div>');
    expect(() => mountFigureHost(host as unknown as HTMLElement)).toThrow(/expected figure:<id>/);
    const empty = world.render('<div data-mount="figure:oversell"></div>');
    expect(() => mountFigureHost(empty as unknown as HTMLElement)).toThrow(/no \.fig-root/);
    const other = world.render('<div data-mount="figure:oversell"><figure class="fig-root" data-figure="lease"></figure></div>');
    expect(() => mountFigureHost(other as unknown as HTMLElement)).toThrow(/the card inside is "lease"/);
  });
});

describe.if(isFigureReady("oracle"))("host.ts: the summary follows the variant", () => {
  test("oracle: All 6 lines, then All 7 lines once the run with one charge is shown", () => {
    const host = world.render(toHtml(figureHostTree("oracle", { eager: true })));
    const list = world.render(toHtml(figureStepsTree("oracle")));
    const handle = mountFigureHost(host as unknown as HTMLElement);
    const summary = (): string[] => list.querySelector(".fig-steps-toggle")!.querySelectorAll("span").filter((node) => !node.hidden && node.querySelectorAll("span").length === 0 && node.textContent !== "").map((node) => node.textContent);
    expect(summary()).toEqual(["All 6 lines"]);
    host.querySelector('button[data-variant="fixed"]')!.click();
    expect(summary()).toEqual(["All 7 lines"]);
    handle.destroy();
  });
});

describe.if(ready && isFigureReady("lease"))("host.ts: a card without controls, driven through the handle (playground, lesson)", () => {
  test("figureHostTree({ controls: false }): no control row, no switch, no hint; the reserved card is the same box", () => {
    for (const eager of [true, false]) {
      const html = toHtml(figureHostTree("oversell", { controls: false, eager }));
      expect(html).toContain('data-controls="none"');
      expect(html).not.toContain("fig-controls");
      expect(html).not.toContain("data-variant=\"fixed\" aria-pressed");
      expect(html).not.toContain("fig-hint");
      expect(html).toContain("data-readout");
      expect(html).toContain('role="status"');
      expect(html).toContain("fig-says");
    }
    expect(toHtml(figureHostTree("oversell", { controls: false, says: false }))).not.toContain("fig-says");
  });

  test("an eager card: the handle is the controller at once; onStep hears every change; quiet keeps the live region empty", async () => {
    const host = world.render(toHtml(figureHostTree("oversell", { controls: false, eager: true })));
    const root = host.querySelector(".fig-root")!;
    const steps: number[] = [];
    const handle = mountFigureHost(host as unknown as HTMLElement, { onStep: (step) => steps.push(step), quiet: true });
    expect(await handle.mounted).toBe(true);
    expect(handle.controller()).not.toBeNull();
    expect(handle.count()).toBe(figure!.models.default.count);
    expect(handle.step()).toBe(figure!.models.default.count - 1);
    handle.goTo(1, { instant: true });
    expect(handle.step()).toBe(1);
    root.querySelector("[data-stage]")!.dispatch("keydown", { key: "ArrowRight" });
    expect(steps).toEqual([1, 2]);
    expect(root.querySelector("[data-status]")!.textContent).toBe("");
    // No switch on the card: the page switches the variant, and the caption follows.
    handle.setVariant("fixed");
    expect(handle.variant()).toBe("fixed");
    expect(shown(root, "div[data-for]")).toEqual([figure!.card.variants!.fixed!.caption]);
    const model = figure!.models.default;
    handle.setModel(model, { step: 0 });
    expect(handle.step()).toBe(0);
    handle.destroy();
    handle.destroy();
    expect(root.hasAttribute("data-mounted")).toBe(false);
  });

  test("a lazy card: calls before the drawing arrives are held and applied when it mounts", async () => {
    const host = world.render(toHtml(figureHostTree("lease", { controls: false })));
    const load = deferred<typeof lease & object>();
    const handle = mountFigureHost(host as unknown as HTMLElement, { load: () => load.promise });
    expect(handle.controller()).toBeNull();
    expect(handle.count()).toBe(lease!.models.default.count);
    expect(handle.step()).toBe(lease!.models.default.count - 1);
    handle.setVariant("fixed");
    handle.setModel(lease!.models.fixed!, { step: 2 });
    expect(handle.step()).toBe(2);
    handle.goTo(5);
    expect(handle.step()).toBe(5);
    world.intersect(true);
    load.resolve(lease!);
    expect(await handle.mounted).toBe(true);
    expect(handle.controller()).not.toBeNull();
    expect(handle.variant()).toBe("fixed");
    expect(handle.step()).toBe(5);
    expect(host.querySelector("[data-stage]")!.getAttribute("aria-valuenow")).toBe("6");
    handle.destroy();
  });

  test("destroyed before the drawing arrives: mounted resolves false", async () => {
    const host = world.render(toHtml(figureHostTree("lease", { controls: false })));
    const load = deferred<typeof lease & object>();
    const handle = mountFigureHost(host as unknown as HTMLElement, { load: () => load.promise });
    handle.destroy();
    load.resolve(lease!);
    expect(await handle.mounted).toBe(false);
  });
});
