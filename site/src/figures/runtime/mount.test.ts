/**
 * mountFigure (variants) and host.ts mountFigureHost on the real oversell card, in the fake DOM.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { toHtml } from "../../ui/tree.ts";
import { figureHostTree, mountFigureHost } from "../host.ts";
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

describe.if(ready)("host.ts: mountFigureHost", () => {
  test("upgrades the card already in the host, in place; destroy is idempotent and leaves it inert", () => {
    const host = world.render(toHtml(figureHostTree("oversell", { fig: "Fig 1" })));
    const root = host.querySelector(".fig-root")!;
    const svg = root.querySelector("svg");
    expect(root.hasAttribute("data-mounted")).toBe(false);
    const handle = mountFigureHost(host as unknown as HTMLElement);
    expect(root.hasAttribute("data-mounted")).toBe(true);
    expect(root.querySelector("svg")).toBe(svg);
    expect(root.querySelector("[data-stage]")!.getAttribute("role")).toBe("slider");
    expect(root.querySelector(".fig-label")!.textContent).toBe("Fig 1");
    handle.destroy();
    handle.destroy();
    expect(root.hasAttribute("data-mounted")).toBe(false);
    expect(root.querySelector("[data-stage]")!.getAttribute("tabindex")).toBeNull();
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
