/**
 * /downloads in the browser. SPIKE (t3/tiger-site-foldkit-spike): the page is an Effect UI component
 * (island.ts) inside the Foldkit shell's page host.
 *
 * - Cold load: the Worker served the island (server/islands.ts); entry.ts kept its element across the
 *   shell's boot (src/islands.ts). mount() puts that same element into the page container and hydrates
 *   it with `HtmlHydrate.hydrateEffect`, so no node is rebuilt.
 * - Client navigation: no served markup; mount() builds the island fresh with `BrowserHost.mountEffect`,
 *   selecting the visitor's tab from the first render.
 *
 * Spike probes (query string, browser only), each writing what happened to `window.__spikeIsland`:
 * `?spike-mismatch=structure` hydrates a view with a section the server did not render (the figure
 * probe's); `?spike-mismatch=model` hydrates with the served Model tampered (another tab selected);
 * `?spike-figure` (with the Worker's `?spike-figure`) puts Fig 1 in a custom-element host inside the
 * island. (Different props alone are no mismatch: hydration adopts the server's Model from the state.)
 */
import "./downloads.css";

import { Effect, Exit, Fiber, Scope } from "effect";
import { BrowserHost, HtmlHydrate } from "effect/ui/html";

import { SITE_TITLES, setPageTitle, type PageView } from "../../contracts.ts";
import { takeServedIsland } from "../../islands.ts";
import { announce, manualCopyHint, resyncWithin } from "../../ui/behaviors.ts";
import { initialInstallTab, rememberInstallTab } from "./installChoice.ts";
import { DownloadsPage, installDownloadsBrowser, isInstallTab, type InstallTab } from "./island.ts";

const detectInstallTab = (): InstallTab => {
  const tab = initialInstallTab();
  if (!isInstallTab(tab)) throw new Error(`[downloads] detected install tab "${tab}" is not a live tab`);
  return tab;
};

/** The element holding the copyable text next to a copy button (as behaviors.ts finds it). */
const selectCommandText = (row: string): void => {
  const button = document.querySelector(`[data-copy-row="${row}"]`);
  const host = button?.closest(".ui-cmd, .ui-code") ?? null;
  const source = host?.querySelector(host.classList.contains("ui-cmd") ? ".ui-cmd-text" : ".ui-term .ui-code-title, .ui-code-body") ?? null;
  const selection = window.getSelection();
  if (source === null || selection === null) throw new Error(`[downloads] copy failed and row ${row} has no text to select`);
  const range = document.createRange();
  range.selectNodeContents(source);
  selection.removeAllRanges();
  selection.addRange(range);
};

const mountFigure = (host: HTMLElement): (() => void) => {
  let destroy: (() => void) | null = null;
  let gone = false;
  void import("../../figures/host.ts").then(
    (figures) => {
      if (!gone) destroy = figures.mountFigureHost(host).destroy;
    },
    (error: unknown) => console.error("[downloads] figure probe: could not load the figure runtime:", error),
  );
  return () => {
    gone = true;
    destroy?.();
  };
};

installDownloadsBrowser({
  detectInstallTab,
  rememberInstallTab: (tab) => rememberInstallTab(tab),
  writeClipboard: (text) => {
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (clipboard === undefined || typeof clipboard.writeText !== "function") {
      return Promise.reject(new Error("navigator.clipboard is unavailable (insecure context or old browser)"));
    }
    return clipboard.writeText(text);
  },
  selectCommandText,
  announce,
  manualCopyHint,
  mountFigure,
});

// A custom element the island's view leaves to its children: defined before hydrating, so hydration
// keeps the server's card inside it (HtmlHydrate docs: "preserves trailing nodes").
if (customElements.get("tiger-figure") === undefined) customElements.define("tiger-figure", class extends HTMLElement {});

interface SpikeReport {
  mode: "hydrate" | "mount";
  probe: string;
  adoptMs?: number;
  mutations?: { readonly childList: number; readonly added: number; readonly removed: number; readonly attributes: number; readonly attributeNames: ReadonlyArray<string> };
  sameNodes?: Record<string, boolean>;
  selectedAtAdopt?: string | null;
  error?: string;
}
const report = (value: SpikeReport): void => {
  (window as unknown as { __spikeIsland?: SpikeReport }).__spikeIsland = value;
};

/** Marks nodes before hydration so the report can say whether the adopted page still has them. */
const markNodes = (root: HTMLElement): Map<string, Element> => {
  const marked = new Map<string, Element>();
  for (const [name, selector] of [
    ["h1", "h1"],
    ["firstTab", '[role="tab"]'],
    ["firstCopy", ".ui-copy"],
    ["table", "table"],
    ["figureSvg", "tiger-figure svg"],
  ] as const) {
    const node = root.querySelector(selector);
    if (node !== null) marked.set(name, node);
  }
  return marked;
};

export const downloadsPage: PageView = {
  id: "downloads",
  mount: (container) => {
    setPageTitle(SITE_TITLES.downloads);
    const served = takeServedIsland("downloads");
    const island = served?.element ?? Object.assign(document.createElement("div"), { id: "island-downloads", className: "page-island" });
    container.replaceWith(island);
    const search = new URLSearchParams(window.location.search);
    const probe = search.has("spike-mismatch") ? `mismatch-${search.get("spike-mismatch") ?? ""}` : search.has("spike-figure") ? "figure" : "none";

    const run = Effect.gen(function* () {
      if (served === null) {
        const started = performance.now();
        yield* BrowserHost.mountEffect(DownloadsPage, { initialTab: detectInstallTab(), figureProbe: false }, island);
        report({ mode: "mount", probe, adoptMs: Math.round(performance.now() - started) });
        return yield* Effect.never;
      }
      const marked = markNodes(island);
      const counts = { childList: 0, added: 0, removed: 0, attributes: 0 };
      const attributeNames = new Set<string>();
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          if (record.type === "childList") {
            counts.childList += 1;
            counts.added += record.addedNodes.length;
            counts.removed += record.removedNodes.length;
          } else if (record.type === "attributes") {
            counts.attributes += 1;
            attributeNames.add(record.attributeName ?? "?");
          }
        }
      });
      observer.observe(island, { subtree: true, childList: true, attributes: true, characterData: true });
      const started = performance.now();
      const props =
        probe === "mismatch-structure"
          ? Effect.succeed({ initialTab: "shell" as InstallTab, figureProbe: true })
          : HtmlHydrate.decodeProps(DownloadsPage, served.state).pipe(Effect.orDie);
      const state =
        probe === "mismatch-model"
          ? { ...served.state, "/DownloadsPage": { ...(served.state["/DownloadsPage"] as object), installTab: "npm" } }
          : served.state;
      const root = yield* HtmlHydrate.hydrateEffect(DownloadsPage, props, island, state);
      yield* root.adopted;
      const adoptMs = Math.round(performance.now() - started);
      // behaviors.ts state (overflow fades, scroll regions' tab stops) that adoption reconciled away.
      resyncWithin(island);
      yield* Effect.sync(() => {
        for (const record of observer.takeRecords()) {
          if (record.type === "childList") {
            counts.childList += 1;
            counts.added += record.addedNodes.length;
            counts.removed += record.removedNodes.length;
          } else if (record.type === "attributes") {
            counts.attributes += 1;
            attributeNames.add(record.attributeName ?? "?");
          }
        }
        observer.disconnect();
        const sameNodes: Record<string, boolean> = {};
        for (const [name, node] of marked) sameNodes[name] = island.contains(node);
        const selectedAtAdopt = island.querySelector('[role="tab"][aria-selected="true"]')?.textContent ?? null;
        report({ mode: "hydrate", probe, adoptMs, mutations: { ...counts, attributeNames: [...attributeNames] }, sameNodes, selectedAtAdopt });
      });
      return yield* Effect.never;
    });

    const scope = Effect.runSync(Scope.make());
    const fiber = Effect.runFork(
      Scope.provide(run, scope).pipe(
        Effect.tapCause((cause) =>
          Effect.sync(() => {
            console.error("[downloads] the island failed:", cause);
            report({ mode: served === null ? "mount" : "hydrate", probe, error: String(cause) });
          }),
        ),
      ),
    );
    return {
      dispose: () => {
        Effect.runFork(Fiber.interrupt(fiber).pipe(Effect.andThen(Scope.close(scope, Exit.void))));
      },
    };
  },
};
