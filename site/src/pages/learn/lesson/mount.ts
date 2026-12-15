/**
 * Brings the lesson's static markup (tree.ts) to life: DOM events become engine events, engine effects
 * become checks, timers, progress and navigation, and every new state is drawn by updating the persistent
 * elements (`data-ls`) in place. DOM is touched only inside functions.
 *
 * - The primary button is one element for the whole lesson: after a tap focus stays on it (new label), so
 *   a keyboard reader can keep pressing Enter. "Checking" is aria-disabled, never `disabled` (that drops focus).
 * - The blank is one element too; nothing ever focuses it for the reader (no keyboard until they touch it).
 * - The checker is first asked on the first tap (the start needs no check: tree.ts has its state).
 * - A check that fails, or a WASM that does not load, shows the real error and Retry. After a boot or crash
 *   failure the shared worker keeps its error (src/wasm/client.ts), so Retry first resets it.
 */
import "./lesson.css";

import { WasmClientError, createWasmClient } from "../../../wasm/client.ts";
import { toHtml, type Child, type UiNode } from "../../../ui/tree.ts";
import { initialState, step as engineStep, type LessonEffect, type LessonEvent, type LessonState } from "./engine.ts";
import type { LessonController, LessonDeps } from "./static.ts";
import { isTall, panelView, type PanelView } from "./panel.ts";
import { LESSON_COPY, type LessonScript } from "./script.ts";
import { createStage, type Stage } from "./stage.ts";
import { claimsTree, fullBodyTree, linesTree, sayTree, startRun, valuesTree } from "./tree.ts";

/** Children (strings, nodes, nested arrays) as nodes, then HTML (toHtml escapes every text). */
const normalize = (children: ReadonlyArray<Child>): ReadonlyArray<UiNode> => {
  const out: Array<UiNode> = [];
  const walk = (items: ReadonlyArray<Child>): void => {
    for (const item of items) {
      if (item === null || item === undefined || item === false) continue;
      if (typeof item === "string") {
        if (item !== "") out.push({ kind: "text", text: item });
      } else if (Array.isArray(item)) walk(item as ReadonlyArray<Child>);
      else out.push(item as UiNode);
    }
  };
  walk(children);
  return out;
};
const html = (children: ReadonlyArray<Child>): string => toHtml(normalize(children));

const required = <T extends Element>(root: Element, name: string): T => {
  const found = root.querySelector<T>(`[data-ls="${name}"]`);
  if (found === null) throw new Error(`[lesson] the markup has no [data-ls="${name}"] (render it with lessonHostTree)`);
  return found;
};

/** How far the visual viewport must shrink, with the blank focused, to count as the on-screen keyboard. */
const KEYBOARD_PX = 120;

export function mountScript(host: HTMLElement, script: LessonScript, deps: LessonDeps): LessonController {
  const root = host.matches('[data-ls="root"]') ? host : host.querySelector<HTMLElement>('[data-ls="root"]');
  if (root === null) throw new Error(`[lesson] no lesson markup in <${host.tagName.toLowerCase()}> (render it with lessonHostTree)`);
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  if (win === null) throw new Error("[lesson] the lesson's document has no window");

  const panel = root.querySelector<HTMLElement>(".ls-panel") ?? (() => { throw new Error("[lesson] no .ls-panel"); })();
  const el = {
    values: required<HTMLElement>(root, "values"),
    figure: required<HTMLElement>(root, "figure"),
    figureNote: required<HTMLElement>(root, "figure-note"),
    say: required<HTMLElement>(root, "say"),
    ask: required<HTMLElement>(root, "ask"),
    lines: required<HTMLElement>(root, "lines"),
    before: required<HTMLElement>(root, "before"),
    after: required<HTMLElement>(root, "after"),
    blankRow: required<HTMLElement>(root, "blank"),
    task: required<HTMLElement>(root, "task"),
    note: required<HTMLElement>(root, "note"),
    why: required<HTMLElement>(root, "why"),
    claims: required<HTMLElement>(root, "claims"),
    limits: required<HTMLElement>(root, "limits"),
    detail: required<HTMLElement>(root, "detail"),
    primary: required<HTMLButtonElement>(root, "primary"),
    fix: required<HTMLButtonElement>(root, "fix"),
    pick: required<HTMLButtonElement>(root, "pick"),
    swap: required<HTMLButtonElement>(root, "swap"),
    write: required<HTMLButtonElement>(root, "write"),
    back: required<HTMLButtonElement>(root, "back"),
    forward: required<HTMLButtonElement>(root, "forward"),
    counter: required<HTMLElement>(root, "counter"),
    picks: required<HTMLElement>(root, "picks"),
    full: required<HTMLElement>(root, "full"),
    announce: required<HTMLElement>(root, "announce"),
  };
  const blank = el.blankRow.querySelector<HTMLInputElement>("input") ?? (() => { throw new Error("[lesson] the blank has no input"); })();
  // Not in the kit's attribute set: the blank needs them only once scripts run.

  let state: LessonState = initialState(script, startRun());
  let destroyed = false;
  let lastAnnounce = "";
  let lastFailure: WasmClientError | null = null;
  const timers = new Set<number>();
  const written = new Map<HTMLElement, string>();

  const setHtml = (node: HTMLElement, markup: string): void => {
    if (written.get(node) === markup) return;
    written.set(node, markup);
    node.innerHTML = markup;
  };
  const show = (node: HTMLElement, visible: boolean): void => {
    if (node.hidden === visible) node.hidden = !visible;
  };

  const render = (): void => {
    const view: PanelView = panelView(script, state, stage.words);
    panel.dataset.layer = view.layer;
    panel.dataset.beat = view.beat;
    // A checker message is on screen (CSS lets the drawing fold to its row on a phone, the box kept below).
    panel.toggleAttribute("data-detail", view.detail !== null);
    panel.toggleAttribute("data-tall", isTall(view));
    if (el.counter.textContent !== view.steps.counter) el.counter.textContent = view.steps.counter;
    for (const [button, enabled] of [[el.back, view.steps.back], [el.forward, view.steps.forward]] as const) {
      button.toggleAttribute("data-off", !view.steps.on);
      button.setAttribute("aria-disabled", enabled ? "false" : "true");
    }
    setHtml(el.values, html(valuesTree(view.values)));
    setHtml(el.say, html(sayTree(view.say)));
    show(el.say, view.say !== null);
    setHtml(el.ask, html(view.ask === null ? [] : [view.ask]));
    show(el.ask, view.ask !== null);
    const lines = view.lines;
    show(el.lines, lines !== null);
    setHtml(el.before, html(lines === null ? [] : linesTree(lines.before)));
    setHtml(el.after, html(lines === null ? [] : linesTree(lines.after)));
    show(el.blankRow, lines?.blank != null);
    if (lines?.blank != null) {
      if (blank.value !== lines.blank.value) blank.value = lines.blank.value;
      blank.readOnly = !lines.blank.editable;
    }
    setHtml(el.task, html(view.task === null ? [] : [view.task]));
    show(el.task, view.task !== null);
    setHtml(el.note, html(view.note === null ? [] : [view.note]));
    show(el.note, view.note !== null);
    setHtml(el.why, html(view.primary.why === null ? [] : [view.primary.why]));
    show(el.why, view.primary.why !== null);
    setHtml(el.claims, html(claimsTree(view.claims)));
    show(el.claims, view.claims.length > 0);
    setHtml(el.limits, html(view.limits === null ? [] : [view.limits]));
    show(el.limits, view.limits !== null);
    setHtml(el.detail, view.detail === null ? "" : `<samp>${toHtml({ kind: "text", text: view.detail })}</samp>`);
    show(el.detail, view.detail !== null);

    if (el.primary.textContent !== view.primary.label) el.primary.textContent = view.primary.label;
    el.primary.setAttribute("aria-disabled", view.primary.disabled ? "true" : "false");
    const offered = new Map(view.secondary.map((action) => [action.id, action]));
    for (const id of ["fix", "pick", "swap", "write"] as const) show(el[id], offered.has(id));
    el.pick.setAttribute("aria-expanded", offered.get("pick")?.expanded === true ? "true" : "false");
    show(el.picks, view.picks !== null);
    root.toggleAttribute("data-picking", view.picks !== null);
    setHtml(el.full, html(fullBodyTree(view.full, script.spec.file)));

    stage.show(view.drawing);

    if (view.announce !== "" && view.announce !== lastAnnounce) {
      el.announce.textContent = view.announce;
    }
    lastAnnounce = view.announce;

    // Focus never stays on something that just disappeared: it goes back to the primary button.
    const active = doc.activeElement;
    if (active instanceof HTMLElement && root.contains(active) && active !== el.primary && active.closest("[hidden]") !== null) el.primary.focus();
  };

  const run = (effect: LessonEffect): void => {
    switch (effect.kind) {
      case "check": {
        const id = effect.id;
        deps.wasm.check(effect.request).then(
          (result) => {
            if (!destroyed) dispatch({ kind: "checked", id, result });
          },
          (error: unknown) => {
            if (destroyed) return;
            lastFailure = error instanceof WasmClientError ? error : null;
            // The page went away under the check: nothing to show.
            if (lastFailure?.reason === "disposed") return;
            const message = error instanceof Error ? error.message : String(error);
            console.error(`[lesson] the check failed: ${message}`);
            dispatch({ kind: "failed", id, message, retry: true });
          },
        );
        return;
      }
      case "wait": {
        const token = effect.token;
        const timer = win.setTimeout(() => {
          timers.delete(timer);
          if (!destroyed) dispatch({ kind: "tick", token });
        }, effect.ms);
        timers.add(timer);
        return;
      }
      case "report":
        deps.onProgress(effect.progress);
        return;
      case "navigate":
        deps.navigate(effect.href);
        return;
      case "focus-primary":
        el.primary.focus();
        return;
    }
  };

  const dispatch = (event: LessonEvent): void => {
    if (destroyed) return;
    let next;
    try {
      next = engineStep(script, state, event);
    } catch (error) {
      // An engine error is a bug in the lesson: say it on the page and in the console, loudly.
      el.say.hidden = false;
      el.say.textContent = `${LESSON_COPY.failed} ${(error as Error).message}`;
      throw error;
    }
    state = next.state;
    render();
    for (const effect of next.effects) run(effect);
  };

  const stage: Stage = createStage(el.figure, el.figureNote, {
    figure: script.figure.id,
    spec: script.spec.file.replace(/\.tla$/, ""),
    label: script.figure.label,
    onSeek: (step) => dispatch({ kind: "seek", step }),
    onReady: () => {
      if (!destroyed) render();
    },
  });

  const onClick = (event: MouseEvent): void => {
    const target = event.target instanceof Element ? event.target : null;
    const link = target?.closest<HTMLAnchorElement>("a[href]");
    if (link !== null && link !== undefined && root.contains(link)) {
      // Same-origin links inside the lesson (the playground) go through the site's router.
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const url = new URL(link.href, win.location.href);
      if (url.origin !== win.location.origin) return;
      event.preventDefault();
      deps.navigate(`${url.pathname}${url.search}${url.hash}`);
      return;
    }
    const button = target?.closest<HTMLButtonElement>("button[data-ls]");
    if (button === null || button === undefined || !root.contains(button)) return;
    const name = button.dataset.ls;
    if (name === "primary") {
      if (button.getAttribute("aria-disabled") === "true") return;
      if (state.busy.kind === "failed" && (lastFailure?.reason === "boot" || lastFailure?.reason === "crashed")) {
        // The shared worker keeps a boot or crash failure; drop it so the retry starts a fresh one.
        createWasmClient().dispose();
        lastFailure = null;
      }
      dispatch({ kind: "primary" });
    } else if (name === "fix") dispatch({ kind: "fix" });
    else if (name === "pick") dispatch({ kind: "pick" });
    else if (name === "swap") dispatch({ kind: "swap" });
    else if (name === "write") dispatch({ kind: "write" });
    else if (name === "back" || name === "forward") {
      // A step under the drawing (touch or keyboard): it pauses a running run; the primary keeps its job.
      if (button.getAttribute("aria-disabled") === "true" || state.shown === null) return;
      dispatch({ kind: "seek", step: state.shown.step + (name === "back" ? -1 : 1) });
    }
    else if (name === "choose") dispatch({ kind: "choose", index: Number(button.dataset.index) });
  };
  const onInput = (): void => dispatch({ kind: "draft", text: blank.value });
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    if (el.primary.getAttribute("aria-disabled") !== "true") dispatch({ kind: "primary" });
  };

  // The on-screen keyboard: while the blank has focus and the visual viewport has shrunk, the drawing
  // folds away to the values line so the blank, its lines and the button stay in view.
  const viewport = win.visualViewport;
  const syncKeyboard = (): void => {
    const open = doc.activeElement === blank && viewport !== null && win.innerHeight - viewport.height > KEYBOARD_PX;
    const was = root.hasAttribute("data-keyboard");
    root.toggleAttribute("data-keyboard", open);
    // Just opened: the values line to the top of what is left, so the lines, the blank and the button are all above the keyboard.
    if (open && !was) el.values.scrollIntoView({ block: "start" });
  };

  root.addEventListener("click", onClick);
  blank.addEventListener("input", onInput);
  blank.addEventListener("keydown", onKey);
  blank.addEventListener("focus", syncKeyboard);
  blank.addEventListener("blur", syncKeyboard);
  viewport?.addEventListener("resize", syncKeyboard);

  // Upgrade the static markup: the buttons work from here on.
  // Upgrade the served markup (the first frame): the controls were in place and inert; now they work.
  const inertParts = [...root.querySelectorAll<HTMLElement>("[inert]")];
  for (const part of inertParts) part.inert = false;
  root.setAttribute("data-mounted", "");
  render();

  return {
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      for (const timer of timers) win.clearTimeout(timer);
      timers.clear();
      stage.destroy();
      root.removeEventListener("click", onClick);
      blank.removeEventListener("input", onInput);
      blank.removeEventListener("keydown", onKey);
      blank.removeEventListener("focus", syncKeyboard);
      blank.removeEventListener("blur", syncKeyboard);
      viewport?.removeEventListener("resize", syncKeyboard);
      root.removeAttribute("data-mounted");
      root.removeAttribute("data-keyboard");
      root.removeAttribute("data-picking");
      for (const part of inertParts) part.inert = true;
    },
  };
}
