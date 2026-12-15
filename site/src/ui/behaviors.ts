/**
 * Client wiring for ui markup, by delegation, so it works the same for
 * Foldkit-rendered trees and the Worker's HTML once the client has booted.
 * No DOM access at module scope (the Worker may import this module's types).
 *
 *   const uninstall = installBehaviors();   // once, in entry.ts
 *   announce("Docs · tiger-tla");           // polite, via the shared #ui-status region
 *
 * - Copy buttons (`data-action="copy"`, from copyButton/commandRow/codeBlock):
 *   clipboard write, then "Copied." in the button tip and the status region.
 *   When the clipboard is unavailable or refuses, the text is selected and the
 *   user is told to press ⌘C (Apple) or Ctrl+C (everything else). Strings: COPY.md "Copy buttons".
 * - Tabs (`role="tablist"`, from tabs()): arrow keys, Home and End move focus
 *   and select (by clicking the tab, so Foldkit-managed tabs get their
 *   message); static tabs (`data-tabs="static"`) switch panels here.
 * - Scroll regions (`data-scroll-region`, from codeBlock and table): the
 *   markup ships focusable (tabindex=0, so the no-JS page is operable); here a
 *   region keeps its tab stop only while it actually overflows.
 * - Horizontal overflow affordance: scroll regions and tab rows get
 *   `data-overflow="start"`, `"end"` or `"start end"` naming the edges where
 *   content is cut off; tokens.css fades that edge. Updated on resize and scroll.
 * - Tab rows scroll sideways when they do not fit; the selected tab is kept in view.
 */
import { STATUS_REGION_ID } from "./components.ts";

const TIP_MS = 2000;

/** macOS / iOS (key hints say ⌘), everything else says Ctrl. */
export const isApplePlatform = (): boolean => {
  const data = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  const platform = data?.platform ?? navigator.platform ?? "";
  return /mac|iphone|ipad|ipod/i.test(platform);
};

/** The search shortcut as shown in the header: "⌘K" on Apple platforms, "Ctrl K" elsewhere. */
export const searchKeyHint = (): string => (isApplePlatform() ? "⌘K" : "Ctrl K");

export const COPIED_MESSAGE = "Copied.";

/** The failure sentence on this platform (COPY.md "Copy buttons"). */
export const manualCopyHint = (): string =>
  isApplePlatform() ? "Not copied. The text is selected: press ⌘C." : "Not copied. The text is selected: press Ctrl+C.";

let announceToken = 0;

/**
 * Says `message` through the shell's polite status region. The region is
 * cleared first so the same words twice in a row are announced twice.
 * Throws when the shell has not rendered the region (a wiring bug).
 */
export const announce = (message: string): void => {
  const region = document.getElementById(STATUS_REGION_ID);
  if (region === null) throw new Error(`[ui] announce("${message}"): no #${STATUS_REGION_ID} live region in the document`);
  announceToken += 1;
  const token = announceToken;
  region.textContent = "";
  window.setTimeout(() => {
    if (token === announceToken) region.textContent = message;
  }, 60);
};

const tipTimers = new WeakMap<HTMLElement, number>();

const showTip = (button: HTMLElement, state: "done" | "manual", message: string): void => {
  const tip = button.querySelector<HTMLElement>(".ui-copy-tip");
  if (tip === null) throw new Error("[ui] copy button is missing its .ui-copy-tip");
  tip.textContent = message;
  button.dataset.copyState = state;
  const previous = tipTimers.get(button);
  if (previous !== undefined) window.clearTimeout(previous);
  tipTimers.set(
    button,
    window.setTimeout(() => {
      delete button.dataset.copyState;
      tip.textContent = "";
      tipTimers.delete(button);
    }, state === "manual" ? TIP_MS * 2 : TIP_MS),
  );
};

/** The element holding the copyable text next to a copy button (command text or code body). */
const copySource = (button: HTMLElement): HTMLElement | null => {
  const host = button.closest(".ui-cmd, .ui-code");
  if (host === null) return null;
  return host.querySelector<HTMLElement>(host.classList.contains("ui-cmd") ? ".ui-cmd-text" : ".ui-term .ui-code-title, .ui-code-body");
};

const selectContents = (target: HTMLElement): boolean => {
  const selection = window.getSelection();
  if (selection === null) return false;
  const range = document.createRange();
  range.selectNodeContents(target);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
};

const copyFallback = (button: HTMLElement, reason: unknown): void => {
  console.warn("[ui] clipboard write failed; selecting the text for a manual copy:", reason);
  const source = copySource(button);
  if (source === null || !selectContents(source)) {
    throw new Error("[ui] copy failed and there is no text next to the button to select");
  }
  const hint = manualCopyHint();
  showTip(button, "manual", hint);
  announce(hint);
};

const runCopy = (button: HTMLElement, text: string): void => {
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (clipboard === undefined || typeof clipboard.writeText !== "function") {
    copyFallback(button, new Error("navigator.clipboard is unavailable (insecure context or old browser)"));
    return;
  }
  clipboard.writeText(text).then(
    () => {
      showTip(button, "done", COPIED_MESSAGE);
      announce(COPIED_MESSAGE);
    },
    (error: unknown) => copyFallback(button, error),
  );
};

// --- tabs ----------------------------------------------------------------------------------------

/** Static tabs: select `tab`, show its panel, hide the others. */
const selectStaticTab = (tab: HTMLElement): void => {
  const list = tab.closest('[role="tablist"]');
  if (list === null) throw new Error("[ui] tab outside a tablist");
  for (const other of list.querySelectorAll<HTMLElement>('[role="tab"]')) {
    const selected = other === tab;
    other.setAttribute("aria-selected", selected ? "true" : "false");
    other.tabIndex = selected ? 0 : -1;
    const panelId = other.getAttribute("aria-controls");
    const panel = panelId === null ? null : document.getElementById(panelId);
    if (panel === null) throw new Error(`[ui] tab "${other.id}" controls a missing panel "${panelId}"`);
    panel.hidden = !selected;
  }
};

const onTabKey = (event: KeyboardEvent): void => {
  const target = event.target;
  if (!(target instanceof HTMLElement) || target.getAttribute("role") !== "tab") return;
  const list = target.closest('[role="tablist"]');
  if (list === null) return;
  const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')].filter((tab) => !tab.hasAttribute("disabled"));
  const index = tabs.indexOf(target);
  if (index === -1) return;
  const vertical = list.getAttribute("aria-orientation") === "vertical";
  const prevKey = vertical ? "ArrowUp" : "ArrowLeft";
  const nextKey = vertical ? "ArrowDown" : "ArrowRight";
  let next: HTMLElement | undefined;
  if (event.key === prevKey) next = tabs[(index - 1 + tabs.length) % tabs.length];
  else if (event.key === nextKey) next = tabs[(index + 1) % tabs.length];
  else if (event.key === "Home") next = tabs[0];
  else if (event.key === "End") next = tabs[tabs.length - 1];
  if (next === undefined) return;
  event.preventDefault();
  next.focus();
  next.click(); // automatic activation; managed tabs get their Foldkit message from the click
  revealTab(next);
};

const onClick = (event: MouseEvent): void => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest<HTMLElement>("[data-action]");
  if (button === null) return;
  const action = button.dataset.action;
  if (action === "copy") {
    const text = button.dataset.actionArg;
    if (text === undefined) throw new Error("[ui] copy button without data-action-arg");
    runCopy(button, text);
  } else if (action === "tab") {
    if (button.closest('[data-tabs="static"]') !== null) selectStaticTab(button);
    revealTab(button);
  } else if (button.getAttribute("role") === "tab") {
    revealTab(button); // a managed tab (Foldkit action): keep it in view as well
  }
  // Any other action belongs to the Foldkit view that rendered it (h.OnClick).
};

// --- scroll regions and tab rows --------------------------------------------------------------

/** Names the edges where horizontally scrolled content is cut off (tokens.css fades them). */
const syncEdges = (element: HTMLElement): void => {
  const max = element.scrollWidth - element.clientWidth;
  const edges = max <= 1 ? "" : [element.scrollLeft > 1 ? "start" : "", element.scrollLeft < max - 1 ? "end" : ""].filter((e) => e !== "").join(" ");
  if (edges === "") {
    if (element.hasAttribute("data-overflow")) element.removeAttribute("data-overflow");
  } else if (element.getAttribute("data-overflow") !== edges) {
    element.setAttribute("data-overflow", edges);
  }
};

const syncRegion = (region: HTMLElement): void => {
  const overflows = region.scrollWidth > region.clientWidth + 1 || region.scrollHeight > region.clientHeight + 1;
  if (overflows) {
    if (region.getAttribute("tabindex") !== "0") region.setAttribute("tabindex", "0");
  } else if (region.hasAttribute("tabindex")) {
    region.removeAttribute("tabindex");
  }
  syncEdges(region);
};

/** Scrolls a tab row sideways (never the page) so `tab` is fully visible, clear of the edge fade. */
function revealTab(tab: HTMLElement): void {
  const list = tab.closest<HTMLElement>('[role="tablist"]');
  if (list === null || list.scrollWidth <= list.clientWidth + 1) return;
  const margin = 32;
  const tabBox = tab.getBoundingClientRect();
  const left = tabBox.left - list.getBoundingClientRect().left - list.clientLeft + list.scrollLeft;
  const right = left + tabBox.width;
  if (left - margin < list.scrollLeft) list.scrollLeft = Math.max(0, left - margin);
  else if (right + margin > list.scrollLeft + list.clientWidth) list.scrollLeft = right + margin - list.clientWidth;
  syncEdges(list);
}

const syncTablist = (list: HTMLElement): void => {
  const selected = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  if (selected !== null) revealTab(selected);
  syncEdges(list);
};

const REGION_SELECTOR = "[data-scroll-region]";
const TABLIST_SELECTOR = ".ui-tablist";
const TRACKED_SELECTOR = `${REGION_SELECTOR}, ${TABLIST_SELECTOR}`;

const syncTracked = (element: HTMLElement): void => {
  if (element.matches(REGION_SELECTOR)) syncRegion(element);
  if (element.matches(TABLIST_SELECTOR)) syncTablist(element);
};

const onScroll = (event: Event): void => {
  const target = event.target;
  if (target instanceof HTMLElement && target.matches(TRACKED_SELECTOR)) syncEdges(target);
};

/** Installs the delegated behaviours on `doc`. Returns an uninstall function. Call once. */
export const installBehaviors = (doc: Document = document): (() => void) => {
  // The header shows the search shortcut for this platform from :root[data-keys] (tokens.css), the
  // same in the served header and the app's. index.html's first-paint script sets it; this covers a
  // document without that line, so the hint is never wrong after the app starts.
  const root = doc.documentElement;
  if (root.dataset.keys === undefined) root.dataset.keys = isApplePlatform() ? "apple" : "other";
  doc.addEventListener("click", onClick);
  doc.addEventListener("keydown", onTabKey);
  // Element scrolls do not bubble; a capturing listener on the document sees them all.
  doc.addEventListener("scroll", onScroll, { capture: true, passive: true });

  const resize = new ResizeObserver((entries) => {
    for (const entry of entries) if (entry.target instanceof HTMLElement) syncTracked(entry.target);
  });
  const observed = new WeakSet<Element>();
  const scan = (root: ParentNode): void => {
    const found = root instanceof Element && root.matches(TRACKED_SELECTOR) ? [root, ...root.querySelectorAll(TRACKED_SELECTOR)] : [...root.querySelectorAll(TRACKED_SELECTOR)];
    for (const region of found) {
      if (observed.has(region)) continue;
      observed.add(region);
      resize.observe(region);
    }
  };
  const mutations = new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) if (node instanceof Element) scan(node);
  });
  scan(doc);
  mutations.observe(doc.documentElement, { childList: true, subtree: true });

  return () => {
    doc.removeEventListener("click", onClick);
    doc.removeEventListener("keydown", onTabKey);
    doc.removeEventListener("scroll", onScroll, { capture: true });
    mutations.disconnect();
    resize.disconnect();
  };
};
