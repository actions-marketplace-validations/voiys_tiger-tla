/**
 * The one chrome every chapter toy sits in (Ch 1–8). Styles: `toys/toys.css`.
 *
 *   stage     the drawing (an <svg role="img">) or panels
 *   say       a status tag ("VIOLATED") when a rule is broken, then one plain
 *             sentence in ink (polite live region): what just happened
 *   controls  ONE primary action (solid button: the thing that makes the bug
 *             happen), then labelled groups of step buttons (line buttons),
 *             then Reset
 *   readout   the variable values in mono, for readers matching the spec
 *
 * The cell around the toy carries its heading, so the chrome has none.
 * Module scope is DOM-free; everything is built inside `createToyChrome`.
 * Every listener the chrome adds is removed by `destroy()`.
 */
import { html } from "../engine/motion.ts";

export type ToyTone = "violated" | "pass" | null;

export interface ToyChrome {
  readonly root: HTMLElement;
  readonly stage: HTMLElement;
  readonly controls: HTMLElement;
  /** Sets the sentence under the stage and the optional tag in front of it. */
  readonly say: (sentence: string, tone?: ToyTone) => void;
  /** Mono `name = value` pairs under the controls ([] hides the row). */
  readonly readout: (pairs: ReadonlyArray<readonly [string, string]>) => void;
  /** The one solid button. Call once. */
  readonly primary: (label: string, onClick: () => void) => HTMLButtonElement;
  /** A labelled group of line buttons. */
  readonly group: (label: string) => HTMLElement;
  /** A line button inside `group` (or the aux row). `action` sets `data-action` (the studio's hover/fire tag). */
  readonly button: (label: string, onClick: () => void, opts?: { readonly group?: HTMLElement; readonly action?: string; readonly ariaLabel?: string }) => HTMLButtonElement;
  /** Removes every listener and the chrome itself. */
  readonly destroy: () => void;
}

const TAG_TEXT: Readonly<Record<"violated" | "pass", string>> = { violated: "Violated", pass: "Passed" };

let groupCounter = 0;

export interface ToyChromeOptions {
  /** Pointer or focus enters / leaves a button with `data-action` (the studio lights the matching spec rows). */
  readonly onHover?: (action: string | null) => void;
}

export const createToyChrome = (host: HTMLElement, opts: ToyChromeOptions = {}): ToyChrome => {
  const cleanups: Array<() => void> = [];
  const listen = (node: EventTarget, type: string, handler: EventListener): void => {
    node.addEventListener(type, handler);
    cleanups.push(() => node.removeEventListener(type, handler));
  };

  const stage = html("div", { class: "toy-stage" });
  const tag = html("span", { class: "ui-tag ui-tag--violated toy-tag" });
  tag.hidden = true;
  const sentence = html("span", { class: "toy-sentence" });
  // One polite region for the toy: the tag word is read with the sentence, so colour is never the only cue.
  const say = html("p", { class: "toy-say", role: "status", "aria-live": "polite" }, tag, sentence);
  const lead = html("div", { class: "toy-lead" });
  const groups = html("div", { class: "toy-groups" });
  const aux = html("div", { class: "toy-aux" });
  const controls = html("div", { class: "toy-controls" }, lead, groups, aux);
  const readoutRow = html("p", { class: "toy-readout" });
  const root = html("div", { class: "toy" }, stage, say, controls, readoutRow);
  host.replaceChildren(root);

  const onHover = opts.onHover;
  if (onHover !== undefined) {
    let hovered: string | null = null;
    const actionOf = (event: Event): string | null =>
      event.target instanceof Element ? (event.target.closest<HTMLElement>("[data-action]")?.dataset.action ?? null) : null;
    const set = (action: string | null): void => {
      if (action === hovered) return;
      hovered = action;
      onHover(action);
    };
    listen(controls, "pointerover", (event) => set(actionOf(event)));
    listen(controls, "pointerleave", () => set(null));
    listen(controls, "focusin", (event) => set(actionOf(event)));
    listen(controls, "focusout", () => set(null));
  }

  const makeButton = (label: string, variant: "solid" | "line", onClick: () => void, action?: string, ariaLabel?: string): HTMLButtonElement => {
    const node = html("button", {
      type: "button",
      class: `ui-btn ui-btn--${variant} toy-btn`,
      ...(action !== undefined ? { "data-action": action } : {}),
      ...(ariaLabel !== undefined ? { "aria-label": ariaLabel } : {}),
    }, label);
    listen(node, "click", () => {
      if (node.disabled) return;
      onClick();
    });
    return node;
  };

  return {
    root,
    stage,
    controls,
    say: (text, tone = null) => {
      sentence.textContent = text;
      tag.hidden = tone === null;
      tag.className = `ui-tag ${tone === "pass" ? "ui-tag--pass" : "ui-tag--violated"} toy-tag`;
      tag.textContent = tone === null ? "" : TAG_TEXT[tone];
      root.dataset.tone = tone ?? "none";
    },
    readout: (pairs) => {
      readoutRow.hidden = pairs.length === 0;
      readoutRow.replaceChildren(...pairs.map(([name, value]) => html("code", { class: "toy-value" }, `${name} = ${value}`)));
    },
    primary: (label, onClick) => {
      const node = makeButton(label, "solid", onClick);
      lead.replaceChildren(node);
      return node;
    },
    group: (label) => {
      groupCounter += 1;
      const id = `toy-group-${groupCounter}`;
      const buttons = html("div", { class: "toy-buttons" });
      const group = html("div", { class: "toy-group", role: "group", "aria-labelledby": id }, html("p", { class: "toy-group-label", id }, label), buttons);
      groups.append(group);
      return buttons;
    },
    button: (label, onClick, options = {}) => {
      const node = makeButton(label, "line", onClick, options.action, options.ariaLabel);
      (options.group ?? aux).append(node);
      return node;
    },
    destroy: () => {
      for (const cleanup of cleanups.splice(0)) cleanup();
      root.remove();
    },
  };
};

/** Marks a toy action button from the studio context: enabled (aria-disabled), hovered elsewhere, the step that led here. */
export const markActionButton = (node: HTMLElement, state: { readonly enabled: boolean; readonly hot: boolean; readonly active: boolean }): void => {
  node.setAttribute("aria-disabled", state.enabled ? "false" : "true");
  node.dataset.hot = state.hot ? "true" : "false";
  node.dataset.active = state.active ? "true" : "false";
};
