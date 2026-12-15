/**
 * [ Plain English ⇄ TLA+ ] line-locked spec view.
 *
 *   mountBilingualSpec(host, options) -> BilingualSpecHandle    client only
 *   renderBilingualSpecHtml(spec, mode?) -> string              DOM-free, escaped
 *
 * The markup comes from one DOM-free tree (src/pages/learn/specTree.ts), so
 * the live widget, the Worker's HTML and the tests render the same rows.
 * Styles: src/components/BilingualSpec.css (pages import it).
 *
 * Every row holds both languages of its line; the mode decides which one is
 * shown (the other is `hidden`). Plain English reads as sentences in the sans;
 * TLA+ is mono, highlighted, never wrapped (the panel scrolls sideways).
 *
 * Keyboard: the two language tabs are a tablist (arrow keys); the panel is one
 * tab stop for scrolling; the first row of every step holds a button, and the
 * buttons are ONE tab stop with Up/Down/Home/End moving between them (roving
 * tabindex). Enter or Space takes that step; pointer clicks work on any row of
 * the step. Highlight state only rewrites `data-*` attributes; rows are rebuilt
 * only when the spec changes.
 */
import type { BilingualSpec, SpecMode } from "../contracts.ts";
import { MODE_LABEL, bilingualSpecTree, specLinesTree } from "../pages/learn/specTree.ts";
import { toHtml } from "../ui/tree.ts";

export interface BilingualSpecOptions {
  readonly spec: BilingualSpec;
  /** Initial mode. Default "en": Plain English on first paint. */
  readonly mode?: SpecMode;
  /** Action of the current step (`Grant("c1")` or `Grant`): its rows get `data-active`. */
  readonly activeAction?: string | null;
  /** Action hovered elsewhere (toy, graph): its rows get `data-hovered`. */
  readonly highlightedAction?: string | null;
  /** Variables changed by the current step (rows of the active action touching them get `data-changed`). */
  readonly changedVars?: ReadonlyArray<string>;
  /** Broken rule (rows with that `ruleName` get `data-violated` and the word "broken"). */
  readonly violatedName?: string | null;
  /** Alias of `violatedName`. */
  readonly violatedRule?: string | null;
  /** Accepted for compatibility; not drawn (the studio shows the one step counter). */
  readonly activeStep?: number | null;
  /** Briefly marks the condition rows of this action ("this step cannot happen now"). Pass a new object to re-mark. */
  readonly flashAction?: { readonly action: string } | null;
  /** When set, the spec shown is NOT the code being checked; the bar says so in these words. */
  readonly staleNotice?: string | null;
  /** Hide the built-in language tabs (when a host renders its own toggle). */
  readonly hideToggle?: boolean;
  /**
   * Prefix for the element ids. Pass the one the page's served markup used (the Learn chapters do),
   * so the widget mounts over identical markup and nothing moves. Default: a fresh prefix.
   */
  readonly idBase?: string;
  readonly onModeChange?: (mode: SpecMode) => void;
  /** Pointer or focus enters / leaves a row that belongs to a step (`null` on leave). */
  readonly onHoverAction?: (actionTag: string | null) => void;
  /** A step row was clicked or its button pressed. */
  readonly onSelectAction?: (actionTag: string) => void;
  /** Alias of `onSelectAction`. */
  readonly onClickAction?: (actionTag: string) => void;
  /** Pointer enters / leaves a rule row (`null` on leave). */
  readonly onHoverRule?: (ruleName: string | null) => void;
}

export interface BilingualSpecHandle {
  readonly update: (next: Partial<BilingualSpecOptions>) => void;
  readonly setMode: (mode: SpecMode) => void;
  readonly getMode: () => SpecMode;
  /** Scrolls a line into view inside the spec panel (instantly: no motion). */
  readonly revealLine: (line: number) => void;
  readonly destroy: () => void;
}

/**
 * Static, escaped HTML for both runtimes (Worker fallback, no-JS, tests): the
 * same rows as the live view, the language named instead of tabs, no buttons.
 */
export const renderBilingualSpecHtml = (spec: BilingualSpec, mode: SpecMode = "en"): string =>
  toHtml(bilingualSpecTree(spec, { mode, interactive: false, idBase: `bspec-${spec.id}` }));

const baseAction = (label: string): string => {
  const paren = label.indexOf("(");
  return (paren === -1 ? label : label.slice(0, paren)).trim();
};

const sameAction = (rowTag: string | undefined, action: string | null | undefined): boolean =>
  rowTag !== undefined && action !== null && action !== undefined && action !== "" && baseAction(rowTag) === baseAction(action);

const FLASH_MS = 900;

let instanceCounter = 0;

export const mountBilingualSpec = (host: HTMLElement, options: BilingualSpecOptions): BilingualSpecHandle => {
  let current: BilingualSpecOptions = options;
  let mode: SpecMode = options.mode ?? "en";
  let destroyed = false;
  let renderedSpec: BilingualSpec | null = null;
  let rows: ReadonlyArray<HTMLLIElement> = [];
  let buttons: ReadonlyArray<HTMLButtonElement> = [];
  let hoveredAction: string | null = null;
  let hoveredRule: string | null = null;
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  let lastFlash: BilingualSpecOptions["flashAction"] = null;
  instanceCounter += 1;
  const idBase = options.idBase ?? `bspec-live-${instanceCounter}`;

  // The frame (bar, tabs, panel) is rendered once; the rows are re-rendered when the spec changes.
  // toHtml escapes every text run and attribute, so innerHTML only ever receives escaped markup.
  host.innerHTML = toHtml(bilingualSpecTree(options.spec, { mode, interactive: true, idBase }));
  const root = host.querySelector<HTMLElement>(".bspec");
  const scroll = host.querySelector<HTMLElement>(".bspec-scroll");
  const tablist = host.querySelector<HTMLElement>(".bspec-tablist");
  const stale = host.querySelector<HTMLElement>(".bspec-stale");
  if (root === null || scroll === null || tablist === null || stale === null) throw new Error("[BilingualSpec] the spec tree is missing its frame");
  const tabs = Array.from(tablist.querySelectorAll<HTMLButtonElement>(".bspec-tab"));
  renderedSpec = options.spec;

  const collect = (): void => {
    rows = Array.from(scroll.querySelectorAll<HTMLLIElement>("li.bspec-row"));
    buttons = Array.from(scroll.querySelectorAll<HTMLButtonElement>("button.bspec-act"));
  };
  collect();

  const renderSpec = (): void => {
    const spec = current.spec;
    renderedSpec = spec;
    root.setAttribute("aria-label", `The spec, ${spec.moduleName}.tla`);
    const module = root.querySelector(".bspec-module");
    if (module !== null) module.textContent = `${spec.moduleName}.tla`;
    const steps = scroll.querySelector<HTMLElement>(".bspec-steps");
    if (steps === null) throw new Error("[BilingualSpec] the spec tree is missing its step toolbar");
    steps.setAttribute("aria-label", `Steps in ${spec.moduleName}.tla`);
    steps.innerHTML = toHtml(specLinesTree(spec, { mode, interactive: true, idBase }));
    collect();
  };

  const renderMode = (): void => {
    root.dataset.mode = mode;
    for (const tab of tabs) {
      const selected = tab.dataset.mode === mode;
      tab.setAttribute("aria-selected", selected ? "true" : "false");
      tab.tabIndex = selected ? 0 : -1;
    }
    scroll.setAttribute("aria-labelledby", `${idBase}-tab-${mode}`);
    scroll.querySelector("ol")?.setAttribute("aria-label", `${current.spec.moduleName}.tla in ${MODE_LABEL[mode]}`);
    for (const layer of scroll.querySelectorAll<HTMLElement>(".bspec-en")) layer.hidden = mode !== "en";
    for (const layer of scroll.querySelectorAll<HTMLElement>(".bspec-tla")) layer.hidden = mode !== "tla";
    tablist.hidden = current.hideToggle === true;
  };

  const renderHighlights = (): void => {
    const active = current.activeAction ?? null;
    const hovered = hoveredAction ?? current.highlightedAction ?? null;
    const changed = new Set(current.changedVars ?? []);
    const violated = current.violatedName ?? current.violatedRule ?? null;
    for (const row of rows) {
      const tag = row.dataset.step;
      const rule = row.dataset.rule;
      const vars = current.spec.lines[Number(row.dataset.line) - 1]?.vars ?? [];
      const isActive = sameAction(tag, active);
      row.dataset.active = isActive ? "true" : "false";
      row.dataset.hovered = sameAction(tag, hovered) || (rule !== undefined && rule === hoveredRule) ? "true" : "false";
      row.dataset.changed = isActive && vars.some((name) => changed.has(name)) ? "true" : "false";
      row.dataset.violated = rule !== undefined && violated !== null && rule === violated ? "true" : "false";
    }
    const notice = current.staleNotice ?? null;
    stale.hidden = notice === null;
    stale.textContent = notice ?? "";
    if (notice === null) delete root.dataset.stale;
    else root.dataset.stale = "true";
  };

  const renderFlash = (): void => {
    const flash = current.flashAction ?? null;
    if (flash === null || flash === lastFlash) return;
    lastFlash = flash;
    clearTimeout(flashTimer);
    for (const row of rows) {
      const role = current.spec.lines[Number(row.dataset.line) - 1]?.role;
      row.dataset.flash = sameAction(row.dataset.step, flash.action) && (role === "guard" || role === "action_header") ? "true" : "false";
    }
    flashTimer = setTimeout(() => {
      for (const row of rows) row.dataset.flash = "false";
    }, FLASH_MS);
  };

  const setMode = (next: SpecMode): void => {
    if (destroyed || next === mode) return;
    mode = next;
    renderMode();
    current.onModeChange?.(mode);
  };

  const setHover = (action: string | null, rule: string | null): void => {
    if (action !== hoveredAction) {
      hoveredAction = action;
      current.onHoverAction?.(action);
    }
    if (rule !== hoveredRule) {
      hoveredRule = rule;
      current.onHoverRule?.(rule);
    }
    renderHighlights();
  };

  const selectAction = (action: string): void => {
    (current.onSelectAction ?? current.onClickAction)?.(action);
    if (current.onSelectAction !== undefined && current.onClickAction !== undefined) current.onClickAction(action);
  };

  const rowOf = (event: Event): HTMLLIElement | null => (event.target instanceof Element ? event.target.closest<HTMLLIElement>("li.bspec-row") : null);

  const focusButton = (button: HTMLButtonElement | undefined): void => {
    if (button === undefined) return;
    for (const other of buttons) other.tabIndex = other === button ? 0 : -1;
    button.focus();
  };

  const onClick = (event: MouseEvent): void => {
    const tab = event.target instanceof Element ? event.target.closest<HTMLElement>(".bspec-tab") : null;
    if (tab !== null) {
      const target = tab.dataset.mode;
      if (target === "tla" || target === "en") setMode(target);
      return;
    }
    const row = rowOf(event);
    const action = row?.dataset.step;
    if (row === null || action === undefined) return;
    const button = row.querySelector<HTMLButtonElement>("button.bspec-act");
    if (button !== null) for (const other of buttons) other.tabIndex = other === button ? 0 : -1;
    selectAction(action);
  };

  // The language tabs are the kit's (ui-tablist): its delegated keys (src/ui/behaviors.ts) move
  // focus and click the next tab, and the click above switches the mode. Only the step rows here.
  const onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target instanceof Element ? event.target : null;
    const button = target?.closest<HTMLButtonElement>("button.bspec-act") ?? null;
    if (button === null) return;
    const index = buttons.indexOf(button);
    const next =
      event.key === "ArrowDown" ? buttons[index + 1] : event.key === "ArrowUp" ? buttons[index - 1] : event.key === "Home" ? buttons[0] : event.key === "End" ? buttons[buttons.length - 1] : undefined;
    if (next === undefined) return;
    event.preventDefault();
    focusButton(next);
  };

  const onPointerOver = (event: PointerEvent): void => {
    const row = rowOf(event);
    setHover(row?.dataset.step ?? null, row?.dataset.rule ?? null);
  };
  const onPointerLeave = (): void => {
    const focused = document.activeElement instanceof Element ? document.activeElement.closest<HTMLLIElement>("li.bspec-row") : null;
    setHover(focused !== null && scroll.contains(focused) ? (focused.dataset.step ?? null) : null, null);
  };
  const onFocusIn = (event: FocusEvent): void => {
    const row = rowOf(event);
    if (row?.dataset.step !== undefined) setHover(row.dataset.step, row.dataset.rule ?? null);
  };
  const onFocusOut = (event: FocusEvent): void => {
    const next = event.relatedTarget instanceof Element ? event.relatedTarget.closest<HTMLLIElement>("li.bspec-row[data-step]") : null;
    if (next === null || !scroll.contains(next)) setHover(null, null);
  };

  root.addEventListener("click", onClick);
  root.addEventListener("keydown", onKeyDown);
  scroll.addEventListener("pointerover", onPointerOver);
  scroll.addEventListener("pointerleave", onPointerLeave);
  scroll.addEventListener("focusin", onFocusIn);
  scroll.addEventListener("focusout", onFocusOut);

  renderMode();
  renderHighlights();
  renderFlash();

  return {
    update: (next) => {
      if (destroyed) return;
      current = { ...current, ...next };
      if (next.mode !== undefined && next.mode !== mode) mode = next.mode;
      if (current.spec !== renderedSpec) renderSpec();
      renderMode();
      renderHighlights();
      renderFlash();
    },
    setMode,
    getMode: () => mode,
    revealLine: (line) => {
      const row = rows[line - 1];
      if (row === undefined) return;
      const top = row.offsetTop;
      const bottom = top + row.offsetHeight;
      if (top < scroll.scrollTop || bottom > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = Math.max(0, top - scroll.clientHeight / 3);
    },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      clearTimeout(flashTimer);
      root.removeEventListener("click", onClick);
      root.removeEventListener("keydown", onKeyDown);
      scroll.removeEventListener("pointerover", onPointerOver);
      scroll.removeEventListener("pointerleave", onPointerLeave);
      scroll.removeEventListener("focusin", onFocusIn);
      scroll.removeEventListener("focusout", onFocusOut);
      host.replaceChildren();
    },
  };
};
