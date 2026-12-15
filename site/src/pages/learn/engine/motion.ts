/**
 * Motion and DOM helpers shared by the Learn studio and every chapter toy.
 *
 * This is the ONE place the Learn section reads `prefers-reduced-motion` and
 * the ONE spring engine (Ch 1–8 toys and the studio all use it). Under reduced
 * motion every spring lands on its target in the same frame and kicks are
 * ignored, so nothing tweens; scripted sequences keep their pace (one discrete
 * step at a time, like the figures).
 *
 * Module scope is DOM-free: chapters reach toy modules from the Edge Worker,
 * so `window`/`document` are only touched inside the functions below.
 */
import { createSpring, isSpringSettled, stepSpring, type SpringValue } from "./spring.ts";

export const SVG_NS = "http://www.w3.org/2000/svg";

/** Pause between two steps of a scripted sequence or of Play (ms). One value for every toy and the studio. */
export const STEP_PACE_MS = 650;

let reduceQuery: MediaQueryList | null | undefined;

/**
 * Live `prefers-reduced-motion: reduce`. The MediaQueryList is created once and
 * its `matches` is live, so a change in the OS setting applies on the next
 * call without a listener (nothing to clean up).
 */
export const prefersReducedMotion = (): boolean => {
  if (reduceQuery === undefined) {
    reduceQuery =
      typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  }
  return reduceQuery?.matches === true;
};

type AttrValue = string | number | boolean | null | undefined;

const applyAttrs = (el: Element, attrs: Readonly<Record<string, AttrValue>>): void => {
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) el.removeAttribute(name);
    else el.setAttribute(name, value === true ? "" : String(value));
  }
};

/** `svg("circle", { cx: 4, r: 2 }, child...)` */
export const svg = <K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Readonly<Record<string, AttrValue>> = {},
  ...children: ReadonlyArray<Node | string>
): SVGElementTagNameMap[K] => {
  const el = document.createElementNS(SVG_NS, tag);
  applyAttrs(el, attrs);
  el.append(...children);
  return el;
};

/** `html("button", { class: "x", type: "button" }, "Label")` */
export const html = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Readonly<Record<string, AttrValue>> = {},
  ...children: ReadonlyArray<Node | string>
): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  applyAttrs(el, attrs);
  el.append(...children);
  return el;
};

export const setAttrs = applyAttrs;

/** Rounds to 2 decimals so SVG/transform strings stay short. */
export const r2 = (n: number): string => (Math.round(n * 100) / 100).toString();

/**
 * A keyed set of springs driven by one requestAnimationFrame loop that only
 * runs while something moves. `render` gets the current positions every
 * frame. Under reduced motion `set` lands instantly and `kick` does nothing.
 */
export interface SpringSet {
  /** Sets a target (creating the spring at `target` the first time). `snap` jumps without animating. */
  readonly set: (key: string, target: number, snap?: boolean) => void;
  readonly get: (key: string) => number;
  /** Adds velocity for a tactile "press" kick (ignored under reduced motion). */
  readonly kick: (key: string, velocity: number) => void;
  readonly destroy: () => void;
}

export const createSpringSet = (render: (get: (key: string) => number) => void): SpringSet => {
  const springs = new Map<string, SpringValue>();
  let frame = 0;
  let last = 0;
  let destroyed = false;

  const get = (key: string): number => springs.get(key)?.pos ?? 0;

  const tick = (now: number): void => {
    frame = 0;
    if (destroyed) return;
    const delta = last === 0 ? 16 : now - last;
    last = now;
    const reduce = prefersReducedMotion();
    let moving = false;
    for (const [key, spring] of springs) {
      if (isSpringSettled(spring) && spring.pos === spring.target) continue;
      const next = stepSpring(spring, delta, reduce);
      springs.set(key, next);
      if (!isSpringSettled(next) || next.pos !== next.target) moving = true;
    }
    render(get);
    if (moving) frame = window.requestAnimationFrame(tick);
    else last = 0;
  };

  const wake = (): void => {
    if (destroyed || frame !== 0) return;
    last = 0;
    frame = window.requestAnimationFrame(tick);
  };

  return {
    set: (key, target, snap = false) => {
      if (destroyed) return;
      const existing = springs.get(key);
      if (existing === undefined || snap || prefersReducedMotion()) {
        springs.set(key, createSpring(target));
        render(get);
        return;
      }
      if (existing.target === target) return;
      springs.set(key, { ...existing, target });
      wake();
    },
    get,
    kick: (key, velocity) => {
      if (destroyed || prefersReducedMotion()) return;
      const existing = springs.get(key) ?? createSpring(0);
      springs.set(key, { ...existing, vel: existing.vel + velocity });
      wake();
    },
    destroy: () => {
      destroyed = true;
      if (frame !== 0) window.cancelAnimationFrame(frame);
      frame = 0;
      springs.clear();
    },
  };
};

