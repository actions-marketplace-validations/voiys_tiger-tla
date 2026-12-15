/**
 * Frame for the studio-driven toys (Ch 1–4): the chrome (toys/chrome.ts) plus
 * an <svg> stage, action buttons that fire spec actions, a primary script and
 * the values to draw.
 *
 * These toys have no local simulation: they draw the state the studio shows.
 * The checker only loads when the reader first asks for something, so until
 * its first result arrives the toy draws the chapter's starting state
 * (`initialValues`, pinned to the real Init by learn.test.ts) and every button
 * stays pressable: a press starts the checker and the studio applies it when
 * the result is in.
 *
 * Module scope is DOM-free; everything is built inside `createToyFrame`.
 */
import type { ToyMountContext } from "../../../contracts.ts";
import { STEP_PACE_MS, svg } from "../engine/motion.ts";
import { actionMatches } from "../engine/spec.ts";
import { isActionEnabled, isActionHighlighted, toyValues } from "../engine/toyKit.ts";
import { createToyChrome, markActionButton, type ToyChrome, type ToyTone } from "./chrome.ts";

export interface ToyFrameOptions {
  readonly viewBox: string;
  /** aria-label of the drawing. */
  readonly stageLabel: string;
  /** Variables shown in the readout, in order. */
  readonly readoutVars: ReadonlyArray<string>;
  /** The spec's Init state as `var -> TLA+ value text` (drawn before the checker has run). */
  readonly initialValues: Readonly<Record<string, string>>;
}

export interface ToyFrame {
  readonly chrome: ToyChrome;
  readonly stage: SVGSVGElement;
  /** True once the studio shows a real graph state. */
  readonly ready: () => boolean;
  /** The values to draw: the studio's state, else the starting state. */
  readonly values: () => Readonly<Record<string, string>>;
  /** A line button firing `tag` (a bare action or a full label), kept in sync with the studio. */
  readonly action: (tag: string, label: string, group?: HTMLElement, ariaLabel?: string) => HTMLButtonElement;
  /** Removes every action button made with `action` (when the spec on screen changes its steps). */
  readonly removeActions: () => void;
  /** The primary button: plays `script` (action tags) from the start, one step per beat. */
  readonly primary: (label: string, script: ReadonlyArray<string>) => HTMLButtonElement;
  /** The Reset button (back to the starting state). */
  readonly reset: (label?: string) => HTMLButtonElement;
  readonly say: (sentence: string, tone?: ToyTone) => void;
  /** Re-derives buttons and readout from a new context; call from the toy's `update`. */
  readonly sync: (ctx: ToyMountContext) => void;
  readonly destroy: () => void;
}

export const createToyFrame = (host: HTMLElement, initial: ToyMountContext, options: ToyFrameOptions): ToyFrame => {
  let ctx = initial;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let pendingScript: ReadonlyArray<string> | null = null;
  const actions: Array<{ readonly tag: string; readonly node: HTMLButtonElement }> = [];

  const chrome = createToyChrome(host, { onHover: (action) => ctx.onHoverAction(action) });
  const stage = svg("svg", { class: "toy-svg", viewBox: options.viewBox, role: "img", "aria-label": options.stageLabel, preserveAspectRatio: "xMinYMid meet" });
  chrome.stage.append(stage);

  const ready = (): boolean => ctx.wasmResult?.graph !== undefined && ctx.activeStep >= 0;

  const clearTimers = (): void => {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  };

  const startScript = (script: ReadonlyArray<string>): void => {
    pendingScript = null;
    script.forEach((tag, index) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        ctx.onFireAction(tag);
      }, (index + 1) * STEP_PACE_MS);
      timers.add(timer);
    });
  };

  const sync = (next: ToyMountContext): void => {
    ctx = next;
    const isReady = ready();
    chrome.root.dataset.ready = isReady ? "true" : "false";
    for (const { tag, node } of actions) {
      const active = ctx.activeAction;
      markActionButton(node, {
        // Before the first result every step is pressable: pressing it is what starts the checker.
        enabled: !isReady || isActionEnabled(ctx, tag),
        hot: isActionHighlighted(ctx, tag),
        active: active !== null && (tag.includes("(") ? active === tag : actionMatches(active, tag)),
      });
    }
    const values = isReady ? toyValues(ctx) : options.initialValues;
    chrome.readout(options.readoutVars.map((name) => [name, values[name] ?? "?"] as const));
    if (isReady && pendingScript !== null) startScript(pendingScript);
  };

  return {
    chrome,
    stage,
    ready,
    values: () => (ready() ? toyValues(ctx) : options.initialValues),
    action: (tag, label, group, ariaLabel) => {
      const node = chrome.button(label, () => {
        clearTimers();
        pendingScript = null;
        ctx.onFireAction(tag);
      }, { action: tag, ...(group !== undefined ? { group } : {}), ...(ariaLabel !== undefined ? { ariaLabel } : {}) });
      actions.push({ tag, node });
      return node;
    },
    removeActions: () => {
      for (const { node } of actions.splice(0)) node.remove();
    },
    primary: (label, script) =>
      chrome.primary(label, () => {
        clearTimers();
        ctx.onFireAction("Init");
        // The first press may be the one that loads the checker: play once the studio has a state.
        if (ready()) startScript(script);
        else pendingScript = script;
      }),
    reset: (label = "Reset") =>
      chrome.button(label, () => {
        clearTimers();
        pendingScript = null;
        ctx.onFireAction("Init");
      }),
    say: chrome.say,
    sync,
    destroy: () => {
      clearTimers();
      pendingScript = null;
      chrome.destroy();
    },
  };
};
