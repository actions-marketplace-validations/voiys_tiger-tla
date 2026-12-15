/**
 * The one chrome every chapter toy sits in (Ch 1–8). Styles: `toys/toys.css`.
 *
 *   lead      ONE primary action (solid: the thing that makes the bug happen),
 *             then the line buttons Check (when the host asks for one:
 *             `data-check="Check the rule"`) and Reset
 *   stage     the drawing (an <svg role="img">) or panels, left-aligned under the lead row
 *   say       a status tag ("VIOLATED") when a rule is broken, then one plain
 *             sentence in ink (polite live region): what just happened
 *   actors    one row per actor, its name as the row label, or, when the panel
 *             is too narrow for a row (a container query), the kit's tabs to
 *             choose the actor and its buttons on one row
 *   readout   the variable values in mono, for readers matching the spec
 *
 * The cell around the toy carries its heading, so the chrome has none.
 *
 * The same code renders the toy's first frame for the Worker (toys/firstFrame.ts runs it against a
 * fake document), so the page's served markup is this markup. Ids are therefore derived from the
 * host's id, never from a global counter. The lead row and the actors need scripting: they
 * carry `data-requires-js` (hidden only under `@media (scripting: none)`).
 *
 * Check does not belong to the toy: the button dispatches a bubbling `learn-check` event on the
 * host, and the studio runs the check and takes the reader to the verdict.
 *
 * Module scope is DOM-free; everything is built inside `createToyChrome`.
 * Every listener the chrome adds is removed by `destroy()`.
 */
import { html } from "../engine/motion.ts";

export type ToyTone = "violated" | "pass" | null;

/** The event the Check button dispatches on the toy's host. */
export const CHECK_EVENT = "learn-check";

export interface ToyChrome {
  readonly root: HTMLElement;
  readonly stage: HTMLElement;
  /** Sets the sentence under the stage and the optional tag in front of it. */
  readonly say: (sentence: string, tone?: ToyTone) => void;
  /** Mono `name = value` pairs under the controls ([] hides the row). */
  readonly readout: (pairs: ReadonlyArray<readonly [string, string]>) => void;
  /** The one solid button. Call once (a later call replaces it). */
  readonly primary: (label: string, onClick: () => void) => HTMLButtonElement;
  /** An actor (or a named set of steps): its row of line buttons. */
  readonly group: (label: string) => HTMLElement;
  /** A line button inside `group` (or the lead row, after Check). `action` sets `data-action` (the studio's hover/fire tag). */
  readonly button: (
    label: string,
    onClick: () => void,
    opts?: { readonly group?: HTMLElement; readonly action?: string; readonly ariaLabel?: string; readonly place?: "lead" | "after-actors" },
  ) => HTMLButtonElement;
  /** Removes every listener and the chrome itself. */
  readonly destroy: () => void;
}

const TAG_TEXT: Readonly<Record<"violated" | "pass", string>> = { violated: "Violated", pass: "Passed" };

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
  const idBase = host.id === "" ? "toy" : host.id;

  const stage = html("div", { class: "toy-stage" });
  const tag = html("span", { class: "ui-tag ui-tag--violated toy-tag" });
  tag.hidden = true;
  const sentence = html("span", { class: "toy-sentence" });
  // One polite region for the toy: the tag word is read with the sentence, so colour is never the only cue.
  const say = html("p", { class: "toy-say", role: "status", "aria-live": "polite" }, tag, sentence);
  const primarySlot = html("span", { class: "toy-primary" });
  // The lead row sits above the drawing: on a phone its three buttons are on the first screen, and a
  // press on any of them is watched in the drawing right under it.
  const lead = html("div", { class: "toy-lead", "data-requires-js": "" }, primarySlot);
  const tabs = html("div", { class: "ui-tablist toy-actor-tabs", role: "tablist", "aria-label": "Choose who moves" });
  const actors = html("div", { class: "toy-actors", "data-count": "0", "data-requires-js": "" }, tabs);
  // Steps that belong to no actor ("Random step"): under the actors' rows, never in the lead row.
  const more = html("div", { class: "toy-buttons toy-more", "data-requires-js": "" });
  more.hidden = true;
  const readoutRow = html("p", { class: "toy-readout" });
  const root = html("div", { class: "toy" }, lead, stage, say, actors, more, readoutRow);
  host.replaceChildren(root);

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

  const checkLabel = host.dataset.check;
  if (checkLabel !== undefined && checkLabel !== "") {
    lead.append(makeButton(checkLabel, "line", () => host.dispatchEvent(new CustomEvent(CHECK_EVENT, { bubbles: true }))));
  }

  // Actors: rows; the tabs choose one when the panel is narrow (toys.css container query).
  const groups: Array<{ readonly tab: HTMLButtonElement; readonly row: HTMLElement }> = [];
  const select = (index: number): void => {
    groups.forEach((group, i) => {
      group.tab.setAttribute("aria-selected", i === index ? "true" : "false");
      group.tab.tabIndex = i === index ? 0 : -1;
      group.row.dataset.selected = i === index ? "true" : "false";
    });
  };
  listen(tabs, "click", (event) => {
    const tab = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("[role='tab']") : null;
    const index = groups.findIndex((group) => group.tab === tab);
    if (index !== -1) select(index);
  });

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
    for (const controls of [lead, actors, more]) {
      listen(controls, "pointerover", (event) => set(actionOf(event)));
      listen(controls, "pointerleave", () => set(null));
      listen(controls, "focusin", (event) => set(actionOf(event)));
      listen(controls, "focusout", () => set(null));
    }
  }

  return {
    root,
    stage,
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
      primarySlot.replaceChildren(node);
      return node;
    },
    group: (label) => {
      const n = groups.length + 1;
      const rowId = `${idBase}-actor-${n}`;
      const nameId = `${rowId}-name`;
      const buttons = html("div", { class: "toy-buttons" });
      const row = html("div", { class: "toy-actor", id: rowId, role: "group", "aria-labelledby": nameId }, html("p", { class: "toy-actor-name", id: nameId }, label), buttons);
      const tab = html("button", { type: "button", class: "ui-tab toy-actor-tab", role: "tab", id: `${rowId}-tab`, "aria-controls": rowId }, label);
      tabs.append(tab);
      actors.append(row);
      groups.push({ tab, row });
      actors.dataset.count = String(groups.length);
      select(0);
      return buttons;
    },
    button: (label, onClick, options = {}) => {
      const node = makeButton(label, "line", onClick, options.action, options.ariaLabel);
      if (options.group !== undefined) options.group.append(node);
      else if (options.place === "after-actors") {
        more.hidden = false;
        more.append(node);
      } else lead.append(node);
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
