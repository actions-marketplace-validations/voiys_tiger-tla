/**
 * Global ⌘K / Ctrl+K command palette (contracts.ts §11 `OpenGlobalSearch`).
 *
 * A singleton native modal `<dialog class="search-modal-root">` appended to
 * <body>: `showModal()` makes the rest of the page inert (focus is trapped),
 * Escape / backdrop / close button all go through `dialog.close()`, which
 * removes the node and restores focus to whatever was focused before. Calling
 * `openGlobalSearch` while it is open only re-focuses the input.
 *
 * Built with plain DOM + textContent (never innerHTML) rather than a Foldkit
 * runtime because it lives outside any page container and must work from
 * every page, including before the docs page was ever mounted.
 *
 * Sources (see searchIndex.ts): DOCS_CATALOG, the 8 Learn chapters
 * (lazy-loaded chunk) and the 54 presets from `/presets.js`, an ES module
 * served from site/public that is imported at runtime (not bundled) and
 * cached; nothing is written to `window`.
 */
import type { OpenGlobalSearch, PageContext } from "../../contracts.ts";
import { DOCS_CATALOG } from "../../content/docs/index.ts";
import { isApplePlatform } from "../../ui/behaviors.ts";
import { orderDocs } from "./catalog.ts";
import {
  CATEGORY_LABEL,
  SEARCH_CATEGORIES,
  buildDocItems,
  buildLearnItems,
  buildPresetItems,
  highlightRanges,
  parsePresetModule,
  searchItems,
  type SearchCategory,
  type SearchItem,
} from "./searchIndex.ts";

/** COPY.md "Shell": the dialog's name and the field's placeholder, and the no-result line. */
const SEARCH_LABEL = "Search docs, chapters and examples";
const noMatch = (query: string): string => `Nothing matches "${query}".`;

const PRESETS_MODULE_URL = "/presets.js";
const COUNT_FORMAT = new Intl.NumberFormat("en-US");

// ---------------------------------------------------------------------------
// Cached data sources (a failed load is not cached, so reopening retries)
// ---------------------------------------------------------------------------

let presetItemsPromise: Promise<ReadonlyArray<SearchItem>> | null = null;
let learnItemsPromise: Promise<ReadonlyArray<SearchItem>> | null = null;

/**
 * Absolute URL on purpose: Vite's dev server rewrites root-relative dynamic
 * imports to `/presets.js?import` and refuses to serve public/ files that way
 * (500). Absolute URLs are left alone in dev and in the production bundle.
 */
const presetsModuleHref = (): string => new URL(PRESETS_MODULE_URL, window.location.origin).href;

const loadPresetItems = (): Promise<ReadonlyArray<SearchItem>> => {
  presetItemsPromise ??= import(/* @vite-ignore */ presetsModuleHref())
    .then((mod: unknown) => buildPresetItems(parsePresetModule(mod)))
    .catch((error: unknown) => {
      presetItemsPromise = null;
      throw error;
    });
  return presetItemsPromise;
};

const loadLearnItems = (): Promise<ReadonlyArray<SearchItem>> => {
  learnItemsPromise ??= import("../learn/chapters/index.ts")
    .then((mod) => buildLearnItems(mod.LEARN_CHAPTERS))
    .catch((error: unknown) => {
      learnItemsPromise = null;
      throw error;
    });
  return learnItemsPromise;
};

const docItems = (): ReadonlyArray<SearchItem> => buildDocItems(orderDocs(DOCS_CATALOG));

const SVG_NS = "http://www.w3.org/2000/svg";
/** The kit's search icon (src/ui/components.ts ICON_PATHS.search): 16px grid, 1px stroke. */
const SEARCH_ICON_PATHS = ["M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z", "m10.25 10.25 3.25 3.25"];

const searchIcon = (): SVGSVGElement => {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ui-icon docs-search-glyph");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const d of SEARCH_ICON_PATHS) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("vector-effect", "non-scaling-stroke");
    svg.append(path);
  }
  return svg;
};

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  children: ReadonlyArray<Node | string> = [],
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className !== "") node.className = className;
  node.append(...children);
  return node;
};

/** Text with every match of the query wrapped in <mark> (text nodes only, never markup). */
const highlighted = (text: string, query: string): ReadonlyArray<Node | string> => {
  const out: Array<Node | string> = [];
  let at = 0;
  for (const [start, end] of highlightRanges(text, query)) {
    if (start > at) out.push(text.slice(at, start));
    out.push(el("mark", "", [text.slice(start, end)]));
    at = end;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
};

/**
 * A subtitle with its code in mono (`code.ui-inline-code`, as in the docs catalogue) and every
 * match marked: the matches are found in the plain text, then cut at the code runs' edges.
 */
const highlightedRuns = (item: SearchItem, query: string): ReadonlyArray<Node | string> => {
  if (item.subtitleRuns === undefined) return highlighted(item.subtitle, query);
  const ranges = highlightRanges(item.subtitle, query);
  const out: Array<Node | string> = [];
  let offset = 0;
  for (const run of item.subtitleRuns) {
    const from = offset;
    const to = offset + run.text.length;
    offset = to;
    const parts: Array<Node | string> = [];
    let at = from;
    for (const [start, end] of ranges) {
      const a = Math.max(start, from);
      const b = Math.min(end, to);
      if (a >= b) continue;
      if (a > at) parts.push(item.subtitle.slice(at, a));
      parts.push(el("mark", "", [item.subtitle.slice(a, b)]));
      at = b;
    }
    if (at < to) parts.push(item.subtitle.slice(at, to));
    if (run.code) out.push(el("code", "ui-inline-code", parts));
    else out.push(...parts);
  }
  if (offset !== item.subtitle.length) throw new Error(`[tiger-tla] search: subtitle runs of "${item.key}" do not add up to its subtitle`);
  return out;
};

const kbd = (key: string): HTMLElement => el("kbd", "ui-kbd", [key]);

let paletteSequence = 0;

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

type CategoryFilter = SearchCategory | "all";

interface LoadState {
  docs: ReadonlyArray<SearchItem>;
  learn: ReadonlyArray<SearchItem>;
  presets: ReadonlyArray<SearchItem>;
  learnFailed: boolean;
  presetsFailed: boolean;
  learnLoading: boolean;
  presetsLoading: boolean;
}

class SearchPalette {
  readonly dialog: HTMLDialogElement;
  private readonly input: HTMLInputElement;
  private readonly list: HTMLUListElement;
  /** The no-result line and its ways out: outside the listbox (a listbox holds options only). */
  private readonly empty: HTMLDivElement;
  private readonly status: HTMLParagraphElement;
  private readonly pills = new Map<CategoryFilter, HTMLButtonElement>();
  private readonly listId: string;
  private ctx: PageContext;
  private category: CategoryFilter = "all";
  private results: ReadonlyArray<SearchItem> = [];
  private activeIndex = 0;
  private readonly restoreFocus: HTMLElement | null;
  private disposed = false;
  private readonly state: LoadState = {
    docs: docItems(),
    learn: [],
    presets: [],
    learnFailed: false,
    presetsFailed: false,
    learnLoading: true,
    presetsLoading: true,
  };

  constructor(ctx: PageContext, private readonly onDispose: () => void) {
    this.ctx = ctx;
    paletteSequence += 1;
    const id = `search-modal-${paletteSequence}`;
    this.listId = `${id}-list`;
    const active = document.activeElement;
    this.restoreFocus = active instanceof HTMLElement && active !== document.body ? active : null;

    this.dialog = el("dialog", "search-modal-root docs-search");
    this.dialog.setAttribute("aria-labelledby", `${id}-title`);

    const title = el("h2", "sr-only", [SEARCH_LABEL]);
    title.id = `${id}-title`;

    this.input = el("input", "sm-input docs-search-input");
    this.input.type = "search";
    this.input.placeholder = SEARCH_LABEL;
    this.input.autocomplete = "off";
    this.input.spellcheck = false;
    this.input.setAttribute("role", "combobox");
    this.input.setAttribute("aria-autocomplete", "list");
    this.input.setAttribute("aria-expanded", "true");
    this.input.setAttribute("aria-controls", this.listId);
    this.input.setAttribute("aria-labelledby", `${id}-title`);
    this.input.setAttribute("enterkeyhint", "go");

    // Named by its content: "Close search" (hidden) plus the visible key, so the name holds what is seen.
    const close = el("button", "sm-close docs-search-close", [el("span", "sr-only", ["Close search "]), kbd("Esc")]);
    close.type = "button";
    close.addEventListener("click", () => this.close());

    const head = el("div", "sm-head docs-search-head", [searchIcon(), this.input, close]);

    const pillRow = el("div", "sm-pills docs-search-pills");
    pillRow.setAttribute("role", "group");
    pillRow.setAttribute("aria-label", "Filter by category");
    const categories = ["all", ...SEARCH_CATEGORIES] as ReadonlyArray<CategoryFilter>;
    categories.forEach((category, index) => {
      const pill = el("button", "sm-pill docs-search-pill");
      pill.type = "button";
      pill.dataset.category = category;
      pill.addEventListener("click", () => {
        this.setCategory(category);
        this.input.focus();
      });
      // one tab stop for the row (the pressed pill); arrows / Home / End move and select
      pill.addEventListener("keydown", (event) => {
        if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
        let next: number | null = null;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % categories.length;
        else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + categories.length) % categories.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = categories.length - 1;
        else if (event.key === " ") next = index;
        if (next === null) return;
        event.preventDefault();
        const target = categories[next];
        if (target === undefined) return;
        this.setCategory(target);
        this.pills.get(target)?.focus();
      });
      this.pills.set(category, pill);
      pillRow.append(pill);
    });

    this.status = el("p", "sm-status ui-small docs-search-status");
    this.status.setAttribute("role", "status");
    this.status.setAttribute("aria-live", "polite");

    this.list = el("ul", "sm-list docs-search-list");
    this.list.id = this.listId;
    this.list.setAttribute("role", "listbox");
    this.list.setAttribute("aria-label", "Results");

    this.empty = el("div", "sm-empty docs-search-empty");
    this.empty.hidden = true;

    // Key hints are decoration (aria-hidden); the platform decides ⌘ or Ctrl.
    const mod = isApplePlatform() ? "⌘" : "Ctrl";
    const foot = el("div", "sm-foot ui-small docs-search-foot", [
      el("span", "", [kbd("↑"), " ", kbd("↓"), " move"]),
      el("span", "", [kbd("Enter"), " open"]),
      el("span", "", [kbd(mod), " ", kbd("Enter"), " new tab"]),
      el("span", "", [kbd("Esc"), " close"]),
    ]);
    foot.setAttribute("aria-hidden", "true");

    const panel = el("div", "sm-panel docs-search-panel", [title, head, pillRow, this.status, this.list, this.empty, foot]);
    this.dialog.append(panel);

    this.input.addEventListener("input", () => {
      this.activeIndex = 0;
      this.render();
    });
    this.input.addEventListener("keydown", (event) => this.onKeyDown(event));
    this.list.addEventListener("click", (event) => this.onListClick(event));
    this.list.addEventListener("mousemove", (event) => {
      const option = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-index]") : null;
      const index = option === null ? -1 : Number(option.dataset.index);
      if (index >= 0 && index !== this.activeIndex) {
        this.activeIndex = index;
        this.syncActive(false);
      }
    });
    // Backdrop: clicks on the ::backdrop land on the <dialog> itself.
    this.dialog.addEventListener("click", (event) => {
      if (event.target === this.dialog) this.close();
    });
    this.dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      this.close();
    });
    this.dialog.addEventListener("close", () => this.dispose());

    document.body.append(this.dialog);
    this.dialog.showModal();
    this.render();
    this.focusInput();
    this.load();
  }

  reopen(ctx: PageContext): void {
    this.ctx = ctx;
    this.focusInput();
    this.input.select();
  }

  isAlive(): boolean {
    return !this.disposed && this.dialog.isConnected && this.dialog.open;
  }

  close(): void {
    if (this.disposed) return;
    if (this.dialog.open) this.dialog.close();
    else this.dispose();
  }

  private dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.dialog.remove();
    if (this.restoreFocus !== null && this.restoreFocus.isConnected) this.restoreFocus.focus({ preventScroll: true });
    this.onDispose();
  }

  private focusInput(): void {
    this.input.focus({ preventScroll: true });
  }

  private load(): void {
    loadLearnItems().then(
      (items) => {
        this.state.learn = items;
        this.state.learnFailed = false;
      },
      (error: unknown) => {
        console.error("[tiger-tla] search: could not load Learn chapters:", error);
        this.state.learnFailed = true;
      },
    ).finally(() => {
      this.state.learnLoading = false;
      if (!this.disposed) this.render();
    });
    loadPresetItems().then(
      (items) => {
        this.state.presets = items;
        this.state.presetsFailed = false;
      },
      (error: unknown) => {
        console.error(`[tiger-tla] search: could not load presets from ${PRESETS_MODULE_URL}:`, error);
        this.state.presetsFailed = true;
      },
    ).finally(() => {
      this.state.presetsLoading = false;
      if (!this.disposed) this.render();
    });
  }

  private allItems(): ReadonlyArray<SearchItem> {
    return [...this.state.docs, ...this.state.learn, ...this.state.presets];
  }

  private setCategory(category: CategoryFilter): void {
    this.category = category;
    this.activeIndex = 0;
    this.render();
  }

  private render(): void {
    const query = this.input.value;
    const items = this.allItems();

    // pills with live match counts
    const perCategory = new Map<CategoryFilter, number>();
    const matched = searchItems(items, query, "all");
    perCategory.set("all", matched.length);
    for (const category of SEARCH_CATEGORIES) perCategory.set(category, matched.filter((result) => result.item.category === category).length);
    for (const [category, pill] of this.pills) {
      const label = category === "all" ? "All" : CATEGORY_LABEL[category];
      const loading =
        (category === "learn" && this.state.learnLoading) || (category === "presets" && this.state.presetsLoading);
      pill.replaceChildren(label, " ", el("span", "sm-pill-count", [loading ? "…" : COUNT_FORMAT.format(perCategory.get(category) ?? 0)]));
      pill.setAttribute("aria-pressed", String(this.category === category));
      pill.tabIndex = this.category === category ? 0 : -1;
    }

    this.results = (this.category === "all" ? matched : matched.filter((result) => result.item.category === this.category)).map(
      (result) => result.item,
    );
    if (this.activeIndex >= this.results.length) this.activeIndex = Math.max(0, this.results.length - 1);

    const rows: HTMLLIElement[] = [];
    const showGroups = query.trim() === "" && this.category === "all";
    let lastCategory: SearchCategory | null = null;
    this.results.forEach((item, index) => {
      if (showGroups && item.category !== lastCategory) {
        const header = el("li", "sm-group ui-label docs-search-group", [CATEGORY_LABEL[item.category]]);
        header.setAttribute("role", "presentation");
        rows.push(header);
        lastCategory = item.category;
      }
      // The option is the target: no link inside it (an option's children are presentational).
      const link = el("div", "sm-link docs-search-link", [
        el("span", "docs-search-text", [
          el("span", "sm-title docs-search-title", [...highlighted(item.title, query)]),
          el("span", "sm-sub ui-small docs-search-sub", [...highlightedRuns(item, query)]),
        ]),
        el("span", "sm-cat ui-label docs-search-kind", [item.tag]),
      ]);
      const row = el("li", "sm-option docs-search-option", [link]);
      row.id = `${this.listId}-${index}`;
      row.dataset.index = String(index);
      row.setAttribute("role", "option");
      rows.push(row);
    });
    const loading = this.state.learnLoading || this.state.presetsLoading;
    this.list.replaceChildren(...rows);
    const isEmpty = this.results.length === 0 && !loading;
    this.list.hidden = isEmpty;
    this.input.setAttribute("aria-expanded", String(!isEmpty));
    if (isEmpty) this.empty.replaceChildren(...this.emptyContent(query));
    this.empty.hidden = !isEmpty;

    // status line: counts, loading and load failures (details go to the console)
    const notes: string[] = [];
    if (this.state.learnFailed) notes.push("Learn chapters could not be loaded.");
    if (this.state.presetsFailed) notes.push("Examples could not be loaded.");
    if (notes.length > 0) notes.push("Close and reopen search to try again.");
    const count = `${COUNT_FORMAT.format(this.results.length)} result${this.results.length === 1 ? "" : "s"}`;
    this.status.textContent = [count, loading ? "Loading…" : "", ...notes]
      .filter((part) => part !== "")
      .join(" ");
    this.status.classList.toggle("is-error", notes.length > 0);

    this.syncActive(true);
  }

  /** Empty state: the COPY.md line, then the ways out. */
  private emptyContent(query: string): ReadonlyArray<HTMLElement> {
    const actions: HTMLButtonElement[] = [];
    if (query.trim() !== "") {
      const clear = el("button", "ui-btn ui-btn--line", ["Clear search"]);
      clear.type = "button";
      clear.addEventListener("click", () => {
        this.input.value = "";
        this.activeIndex = 0;
        this.render();
        this.focusInput();
      });
      actions.push(clear);
    }
    if (this.category !== "all") {
      const all = el("button", "ui-btn ui-btn--line", ["Search all"]);
      all.type = "button";
      all.addEventListener("click", () => {
        this.setCategory("all");
        this.focusInput();
      });
      actions.push(all);
    }
    const text = query.trim() === "" ? `Nothing in ${CATEGORY_LABEL[this.category === "all" ? "docs" : this.category]} yet.` : noMatch(query.trim());
    return [el("p", "", [text]), el("div", "ui-actions", actions)];
  }

  private syncActive(scroll: boolean): void {
    const options = this.list.querySelectorAll<HTMLElement>(".sm-option");
    options.forEach((option) => {
      const isActive = Number(option.dataset.index) === this.activeIndex;
      option.setAttribute("aria-selected", String(isActive));
      option.classList.toggle("is-active", isActive);
      if (isActive && scroll) option.scrollIntoView({ block: "nearest" });
    });
    if (this.results.length === 0) this.input.removeAttribute("aria-activedescendant");
    else this.input.setAttribute("aria-activedescendant", `${this.listId}-${this.activeIndex}`);
  }

  private move(delta: number): void {
    if (this.results.length === 0) return;
    this.activeIndex = (this.activeIndex + delta + this.results.length) % this.results.length;
    this.syncActive(true);
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    switch (event.key) {
      case "Escape":
        // type="search" clears itself on Escape and swallows the dialog's cancel: close explicitly
        event.preventDefault();
        event.stopPropagation();
        this.close();
        return;
      case "ArrowDown":
        event.preventDefault();
        this.move(1);
        return;
      case "ArrowUp":
        event.preventDefault();
        this.move(-1);
        return;
      case "Home":
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          this.activeIndex = 0;
          this.syncActive(true);
        }
        return;
      case "End":
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          this.activeIndex = Math.max(0, this.results.length - 1);
          this.syncActive(true);
        }
        return;
      case "Enter": {
        const item = this.results[this.activeIndex];
        if (item === undefined) return;
        event.preventDefault();
        if (event.metaKey || event.ctrlKey) {
          window.open(item.href, "_blank", "noopener");
          return;
        }
        this.go(item.href);
        return;
      }
      default:
        return;
    }
  }

  private onListClick(event: MouseEvent): void {
    const option = event.target instanceof Element ? event.target.closest<HTMLElement>(".sm-option[data-index]") : null;
    if (option === null) return;
    const item = this.results[Number(option.dataset.index)];
    if (item === undefined) throw new Error(`[docs/search] clicked option ${option.dataset.index ?? "?"} has no result`);
    // ⌘ / Ctrl click opens a new tab and keeps the palette, like ⌘ / Ctrl Enter.
    if (event.metaKey || event.ctrlKey) {
      window.open(item.href, "_blank", "noopener");
      return;
    }
    this.go(item.href);
  }

  private go(href: string): void {
    const ctx = this.ctx;
    this.close();
    ctx.navigate(href);
  }
}

let activePalette: SearchPalette | null = null;

export const openGlobalSearch: OpenGlobalSearch = (ctx) => {
  if (activePalette !== null && activePalette.isAlive()) {
    activePalette.reopen(ctx);
    return;
  }
  activePalette?.close();
  const palette: SearchPalette = new SearchPalette(ctx, () => {
    if (activePalette === palette) activePalette = null;
  });
  activePalette = palette;
};

/** Test/HMR hook: closes the palette if open. */
export const closeGlobalSearch = (): void => {
  activePalette?.close();
};
