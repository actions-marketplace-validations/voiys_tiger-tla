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
const shown = (root: FakeElement, selector: string): string[] => root.querySelectorAll(selector).filter((node) => !node.hidden).map((node) => node.textContent);

describe.if(ready)("mountFigure: variants", () => {
  test("the switch swaps the trace and keeps the reader on the outcome (last step); words and pressed state follow", () => {
    const root = world.render(staticFigureCardHtml("oversell"));
    const controller = mountFigure(root as unknown as HTMLElement, { art: figure!.art, models: figure!.models });
    const fixed = figure!.models.fixed!;
    expect(controller.variant()).toBe("default");
    expect(shown(root, "p[data-for]")).toEqual([figure!.card.variants!.default.caption]);
    const toFixed = root.querySelector('button[data-variant="fixed"]')!;
    toFixed.focus();
    toFixed.click();
    expect(controller.variant()).toBe("fixed");
    expect(controller.step()).toBe(fixed.count - 1);
    expect(root.querySelector("[data-readout]")!.textContent).toBe(readoutText(fixed.infoAt(fixed.count - 1).readout));
    expect(root.hasAttribute("data-violated")).toBe(false);
    expect(root.getAttribute("data-variant")).toBe("fixed");
    expect(toFixed.getAttribute("aria-pressed")).toBe("true");
    expect(toFixed.getAttribute("class")).toContain("ui-btn--solid");
    expect(root.querySelector('button[data-variant="default"]')!.getAttribute("class")).toContain("ui-btn--line");
    expect(shown(root, "p[data-for]")).toEqual([figure!.card.variants!.fixed!.caption]);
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
    const summaries = list.querySelector("summary")!.querySelectorAll("span").filter((node) => !node.hidden && node.textContent !== "").map((node) => node.textContent);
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

  test("phones: the list starts collapsed under its summary; elsewhere it stays open", () => {
    world.phone = true;
    world.render(toHtml(figureHostTree("lease", { eager: true })));
    const list = world.render(toHtml(figureStepsTree("lease")));
    const host = world.doc.body.children[0]!;
    const handle = mountFigureHost(host as unknown as HTMLElement);
    expect(list.querySelector("details")!.open).toBe(false);
    handle.destroy();
    world.phone = false;
    const host2 = world.render(toHtml(figureHostTree("oversell", { eager: true })));
    const list2 = world.render(toHtml(figureStepsTree("oversell")));
    const handle2 = mountFigureHost(host2 as unknown as HTMLElement);
    expect(list2.querySelector("details")!.open).toBe(true);
    handle2.destroy();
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
  test("oracle: All 6 steps, then All 7 steps once the run with one charge is shown", () => {
    const host = world.render(toHtml(figureHostTree("oracle", { eager: true })));
    const list = world.render(toHtml(figureStepsTree("oracle")));
    const handle = mountFigureHost(host as unknown as HTMLElement);
    const summary = (): string[] => list.querySelector("summary")!.querySelectorAll("span").filter((node) => !node.hidden && node.textContent !== "").map((node) => node.textContent);
    expect(summary()).toEqual(["All 6 steps"]);
    host.querySelector('button[data-variant="fixed"]')!.click();
    expect(summary()).toEqual(["All 7 steps"]);
    handle.destroy();
  });
});
