/**
 * The stepper in a fake DOM (runtime/__fixtures__/fake-dom.ts): a fake clock drives requestAnimationFrame
 * and timers, a fake IntersectionObserver scrolls the figure in and out of view.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { figureCardHtml } from "./chrome.ts";
import { mountStepper, posedSvg } from "./stepper.ts";
import type { FigureArt, StepperModel } from "./types.ts";
import { FakeWorld, type FakeElement } from "./__fixtures__/fake-dom.ts";

const ART: FigureArt = {
  svg: '<svg class="iso-svg" viewBox="0 0 100 50" role="img" aria-label="A token on a track."><g data-part="token"><path d="M0 0h4v4z"/></g><text class="fig-digits" data-text="count">0</text></svg>',
  axes: { x: [1, 0], y: [0, 1], z: [0, -1] },
};
/** Step k: the token sits 10k units along x and the counter reads k. */
const MODEL: StepperModel = {
  count: 4,
  stateAt: (step) => ({ move: { token: [10 * step, 0, 0] }, on: {}, text: { count: String(step) } }),
  infoAt: (step) => ({ readout: `at ${step}`, spoken: `The token is at stop ${step}.`, violated: step === 3 }),
};

let world: FakeWorld;
beforeEach(() => {
  world = new FakeWorld().install();
});
afterEach(() => world.uninstall());

function card(step: number): FakeElement {
  const info = MODEL.infoAt(step);
  return world.render(
    figureCardHtml({ id: "demo", fig: "Fig 9", title: "Demo", hint: "Arrow keys step", caption: "A token.", keys: [], label: "Demo trace.", svg: posedSvg(ART, MODEL, step), readout: info.readout, step, count: MODEL.count, spoken: info.spoken, violated: info.violated, interactive: true }),
  );
}
const token = (root: FakeElement): string | null => root.querySelector('g[data-part="token"]')!.getAttribute("transform");
const readout = (root: FakeElement): string => root.querySelector("[data-readout]")!.textContent.replace(/\u00a0/g, " ");

describe("stepper: offscreen mid-step", () => {
  test("scrolling away mid-tween lands the step, and scrolling back does not replay the motion", () => {
    const root = card(0);
    const stepper = mountStepper(root as unknown as HTMLElement, ART, MODEL, { initialStep: 0 });
    world.intersect(true);
    stepper.goTo(2);
    world.advance(100);
    const midway = token(root);
    expect(midway).not.toBe("translate(20 0)");
    // The words follow the value at once; only the drawing is still on its way.
    expect(readout(root)).toBe("at 2");

    // Offscreen: the next frame lands the pose and the discrete state.
    world.intersect(false);
    world.advance(16);
    expect(token(root)).toBe("translate(20 0)");
    expect(readout(root)).toBe("at 2");

    // Back on screen within the tween's span: nothing may move again.
    world.intersect(true);
    const seen: Array<string | null> = [];
    for (let i = 0; i < 40; i++) {
      world.advance(16);
      seen.push(token(root));
    }
    expect(new Set(seen)).toEqual(new Set(["translate(20 0)"]));
    expect(world.pendingFrames()).toBe(0);
    stepper.destroy();
  });
});

/** A card the way static.ts renders it: inert, posed at `step` (default: the last). */
function staticCard(step = MODEL.count - 1, extra: Partial<Parameters<typeof figureCardHtml>[0]> = {}): FakeElement {
  const info = MODEL.infoAt(step);
  return world.render(
    figureCardHtml({ id: "demo", title: "Demo", hint: "Arrow keys step", hintTouch: "Tap Play", caption: "A token.", keys: [], label: "A token on a track.", stageLabel: "Demo trace.", svg: posedSvg(ART, MODEL, step), readout: info.readout, step, count: MODEL.count, spoken: info.spoken, violated: info.violated, ...extra }),
  );
}
const status = (root: FakeElement): string => root.querySelector("[data-status]")!.textContent;
const counter = (root: FakeElement): string => root.querySelector("[data-stepcount]")!.textContent;
const button = (root: FakeElement, name: string): FakeElement => root.querySelector(`[data-control="${name}"]`)!;
const POSITIONED: StepperModel = { ...MODEL, infoAt: (step) => ({ ...MODEL.infoAt(step), position: step === 0 ? "Start" : `Step ${step} of ${MODEL.count - 1}` }) };
/** A card with its step line (every sentence as a sizer), as the site renders it. */
const sayingCard = (): FakeElement => staticCard(MODEL.count - 1, { sentences: Array.from({ length: MODEL.count }, (_, step) => MODEL.infoAt(step).spoken) });
const sentence = (root: FakeElement): string => root.querySelector("[data-say]")!.textContent;

describe("stepper: first paint and mounting", () => {
  test("opens on the last step; mounting upgrades the inert card in place (slider, controls) and moves nothing", () => {
    const root = staticCard();
    const svgBefore = root.querySelector("svg");
    expect(root.querySelector("[data-stage]")!.getAttribute("tabindex")).toBeNull();
    const stepper = mountStepper(root as unknown as HTMLElement, ART, MODEL);
    const stage = root.querySelector("[data-stage]")!;
    expect(stepper.step()).toBe(MODEL.count - 1);
    expect(root.hasAttribute("data-mounted")).toBe(true);
    expect(root.querySelector("svg")).toBe(svgBefore);
    expect(stage.getAttribute("role")).toBe("slider");
    expect(stage.getAttribute("tabindex")).toBe("0");
    expect(stage.getAttribute("aria-label")).toBe("Demo trace.");
    expect(stage.getAttribute("aria-valuenow")).toBe("4");
    expect(token(root)).toBe("translate(30 0)");
    expect(button(root, "play").textContent).toBe("Replay");
    expect(button(root, "next").getAttribute("aria-disabled")).toBe("true");
    expect(button(root, "prev").getAttribute("aria-disabled")).toBe("false");
    expect(status(root)).toBe("");
    expect(world.pendingFrames() + world.pendingTimers()).toBe(0);
    stepper.destroy();
    stepper.destroy();
    expect(root.hasAttribute("data-mounted")).toBe(false);
    expect(stage.getAttribute("tabindex")).toBeNull();
    expect(root.listenerCount() + stage.listenerCount()).toBe(0);
  });
  test("one counter: the figure's position, spoken `position: sentence`; without one, Step n of N from 1", () => {
    const root = staticCard(0);
    const stepper = mountStepper(root as unknown as HTMLElement, ART, POSITIONED, { initialStep: 0 });
    expect(counter(root)).toBe("Start");
    expect(root.querySelector("[data-stage]")!.getAttribute("aria-valuetext")).toBe("Start: The token is at stop 0.");
    stepper.goTo(3, { instant: true });
    expect(counter(root)).toBe("Step 3 of 3");
    expect(status(root)).toBe("Step 3 of 3: The token is at stop 3.");
    stepper.setModel(MODEL, { step: 1 });
    expect(counter(root)).toBe("Step 2 of 4");
    expect(root.querySelector("[data-stage]")!.getAttribute("aria-valuetext")).toBe("Step 2 of 4. The token is at stop 1.");
    stepper.destroy();
  });
});

describe("stepper: Play, Pause, Replay", () => {
  test("Replay starts again from the first step, steps on, and stops at the end with its label back to Replay", () => {
    const root = staticCard();
    const stepper = mountStepper(root as unknown as HTMLElement, ART, POSITIONED, { playMs: 1000, tweenMs: 100 });
    world.intersect(true);
    const play = button(root, "play");
    play.focus();
    play.click();
    expect(stepper.step()).toBe(0);
    expect(token(root)).toBeNull();
    expect(play.textContent).toBe("Pause");
    expect(status(root)).toBe("Start: The token is at stop 0.");
    world.advance(500);
    expect(stepper.step()).toBe(1);
    expect(status(root)).toBe("Step 1 of 3: The token is at stop 1.");
    world.advance(2100);
    expect(stepper.step()).toBe(3);
    expect(play.textContent).toBe("Replay");
    expect(play.dataset.playing).toBe("false");
    world.advance(5000);
    expect(stepper.step()).toBe(3);
    expect(token(root)).toBe("translate(30 0)");
    expect(world.pendingTimers()).toBe(0);
    stepper.destroy();
  });
  test("Pause holds the step; Play then goes on from there; a manual step pauses", () => {
    const root = staticCard(0);
    const stepper = mountStepper(root as unknown as HTMLElement, ART, MODEL, { initialStep: 0, playMs: 1000 });
    const play = button(root, "play");
    expect(play.textContent).toBe("Play");
    play.click();
    world.advance(600);
    expect(stepper.step()).toBe(1);
    play.click();
    expect(play.textContent).toBe("Play");
    world.advance(3000);
    expect(stepper.step()).toBe(1);
    play.click();
    world.advance(600);
    expect(stepper.step()).toBe(2);
    button(root, "prev").click();
    expect(play.textContent).toBe("Play");
    world.advance(3000);
    expect(stepper.step()).toBe(1);
    stepper.destroy();
  });
});

describe("stepper: who speaks", () => {
  test("keys on the focused stage: the slider speaks its value text, the live region stays quiet", () => {
    const root = staticCard();
    const stepper = mountStepper(root as unknown as HTMLElement, ART, POSITIONED);
    const stage = root.querySelector("[data-stage]")!;
    stage.focus();
    expect(stage.dispatch("keydown", { key: "ArrowLeft" }).defaultPrevented).toBe(true);
    expect(stepper.step()).toBe(2);
    expect(stage.getAttribute("aria-valuetext")).toBe("Step 2 of 3: The token is at stop 2.");
    stage.dispatch("keydown", { key: "Home" });
    stage.dispatch("keydown", { key: "PageUp" });
    expect(stepper.step()).toBe(1);
    expect(status(root)).toBe("");
    stepper.destroy();
  });
  test("a button with focus: the live region says the new step", () => {
    const root = staticCard();
    const stepper = mountStepper(root as unknown as HTMLElement, ART, POSITIONED);
    const first = button(root, "first");
    first.focus();
    first.click();
    expect(stepper.step()).toBe(0);
    expect(status(root)).toBe("Start: The token is at stop 0.");
    expect(first.getAttribute("aria-disabled")).toBe("true");
    first.click();
    expect(status(root)).toBe("Start: The token is at stop 0.");
    stepper.destroy();
  });
});

describe("stepper: reduced motion", () => {
  test("every step lands at once, autoplay included: no frame is ever requested", () => {
    world.reducedMotion = true;
    const root = staticCard();
    const stepper = mountStepper(root as unknown as HTMLElement, ART, MODEL, { playMs: 1000 });
    world.intersect(true);
    stepper.goTo(1);
    expect(token(root)).toBe("translate(10 0)");
    expect(world.pendingFrames()).toBe(0);
    stepper.play();
    for (let i = 0; i < 4; i++) {
      world.advance(1000, 1000);
      expect(world.pendingFrames()).toBe(0);
      expect(token(root)).toBe(stepper.step() === 0 ? null : `translate(${10 * stepper.step()} 0)`);
    }
    expect(stepper.step()).toBe(3);
    stepper.destroy();
  });
});

describe("stepper: mid-tween", () => {
  test("the slider's value, the controls, the counter, the readout and the sentence change at once; only the drawing tweens", () => {
    const root = sayingCard();
    const stepper = mountStepper(root as unknown as HTMLElement, ART, POSITIONED);
    world.intersect(true);
    const stage = root.querySelector("[data-stage]")!;
    stage.focus();
    stage.dispatch("keydown", { key: "Home" });
    expect(stage.getAttribute("aria-valuetext")).toBe("Start: The token is at stop 0.");
    expect(button(root, "first").getAttribute("aria-disabled")).toBe("true");
    expect(button(root, "play").textContent).toBe("Play");
    // QA: "Step 4 of 4" and the readout stayed for a second after First while the slider said Start.
    expect(counter(root)).toBe("Start");
    expect(readout(root)).toBe("at 0");
    expect(sentence(root)).toBe("The token is at stop 0.");
    // The drawing is still on its way: its parts and digits land with it.
    expect(token(root)).not.toBeNull();
    world.advance(2000);
    expect(counter(root)).toBe("Start");
    expect(token(root)).toBeNull();
    stepper.destroy();
  });

  test("a Replay never shows a counter, readout or sentence other than the slider's step, at any frame", () => {
    const root = sayingCard();
    const stepper = mountStepper(root as unknown as HTMLElement, ART, POSITIONED, { playMs: 300, tweenMs: 520 });
    world.intersect(true);
    const stage = root.querySelector("[data-stage]")!;
    const check = (): void => {
      const step = Number(stage.getAttribute("aria-valuenow")) - 1;
      const info = POSITIONED.infoAt(step);
      expect(counter(root)).toBe(info.position!);
      expect(readout(root)).toBe(info.readout);
      expect(sentence(root)).toBe(info.spoken);
    };
    // From the last step: Replay goes back to the start, then steps on while the parts are still moving
    // (a step every 300 ms, a tween of 520 ms: each move is interrupted by the next).
    button(root, "play").click();
    const seen = new Set<number>();
    for (let frame = 0; frame < 200; frame++) {
      check();
      seen.add(Number(stage.getAttribute("aria-valuenow")));
      world.advance(16);
    }
    expect([...seen].sort()).toEqual([1, 2, 3, 4]);
    expect(button(root, "play").textContent).toBe("Replay");
    check();
    stepper.destroy();
  });
});

describe("stepper: the step line says what happened", () => {
  const sentences = Array.from({ length: MODEL.count }, (_, step) => MODEL.infoAt(step).spoken);
  test("it follows every step; its sizers hold every sentence; a live model's new sentences join them at the swap", () => {
    const info = MODEL.infoAt(3);
    const root = world.render(
      figureCardHtml({ id: "demo", title: "Demo", hint: "h", caption: "c", keys: [], label: "L", svg: posedSvg(ART, MODEL, 3), readout: info.readout, step: 3, count: 4, spoken: info.spoken, violated: true, sentences }),
    );
    const say = (): string => root.querySelector("[data-say]")!.textContent;
    const sizers = (): string[] => root.querySelectorAll(".fig-say-size").map((node) => node.textContent);
    expect(say()).toBe("The token is at stop 3.");
    expect(sizers()).toEqual(sentences);
    expect(root.querySelectorAll(".fig-say-size").every((node) => node.getAttribute("aria-hidden") === "true")).toBe(true);
    const stepper = mountStepper(root as unknown as HTMLElement, ART, MODEL);
    stepper.goTo(1, { instant: true });
    expect(say()).toBe("The token is at stop 1.");
    expect(sizers()).toEqual(sentences);
    const live: StepperModel = { ...MODEL, infoAt: (step) => ({ ...MODEL.infoAt(step), spoken: step === 2 ? "A much longer sentence that a live run can say about stop two." : MODEL.infoAt(step).spoken }) };
    stepper.setModel(live, { step: 2 });
    expect(say()).toBe("A much longer sentence that a live run can say about stop two.");
    expect(sizers()).toEqual([...sentences, "A much longer sentence that a live run can say about stop two."]);
    stepper.destroy();
  });
});
