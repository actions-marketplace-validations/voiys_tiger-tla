/**
 * SPIKE (t3/tiger-site-foldkit-spike): /downloads as an Effect UI component (`effect/ui`, shipped in
 * `effect` 4.2), the page's whole `main` content. Worker-safe: no DOM at module scope; only Command
 * bodies touch the browser.
 *
 * - Static sections (headings, notes, snippets, links, the release table) come from the tree kit's
 *   `downloadsTree()` through `fromTree` (src/ui/effect.ts), so the markup stays the kit's.
 * - The install tabs are the kit's headless `Tabs` (`effect/ui/kit`) drawn with the site's classes;
 *   the selected tab is this component's Model.
 * - Every command row's copy button is the kit's `Button`; a press is a Message, the clipboard write
 *   a `Command.Service` (I/O behind a service), the "Copied." tip Model state that a timer Command
 *   clears.
 *
 * Server: `HtmlServer.renderToHtml(DownloadsPage, { initialTab }, { includeProps: true })` in
 * server/seo.ts. Browser: hydrated over that markup by index.ts (`HtmlHydrate.hydrateEffect`), or
 * mounted fresh after a client navigation (`BrowserHost.mountEffect`).
 */
import { Effect, Schema } from "effect";
import { Command, Component, Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button, makeTabs } from "effect/ui/kit";

import { FACTS, fmt, type ChannelId } from "../../facts.ts";
import { icon } from "../../ui/components.ts";
import { textOf, walk, type UiElement, type UiNode } from "../../ui/tree.ts";
import { fromTree, type EffectChild } from "../../ui/effect.ts";
import { COPIED_MESSAGE } from "../../ui/behaviors.ts";
import { INSTALL_TABS_ID } from "./installTabs.ts";
import { downloadsTree } from "./tree.ts";

// ---------------------------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------------------------

const installTabIds = fmt.installTabs().map((tab) => tab.id);
const [firstTab, ...otherTabs] = installTabIds;
if (firstTab === undefined) throw new Error("[downloads] no live install tabs");

/** A live install tab (FACTS.channels, tab order). */
export const InstallTab = Schema.Literals([firstTab, ...otherTabs]);
export type InstallTab = typeof InstallTab.Type;

export const isInstallTab = (value: string): value is InstallTab => (installTabIds as ReadonlyArray<string>).includes(value);

const InstallTabs = makeTabs({ value: InstallTab });
const tabEntries = installTabIds.map((value) => ({ value, keepMounted: true }));

/** "done": the clipboard took it. "manual": it refused, the text is selected for ⌘C / Ctrl+C. */
const TipOutcome = Schema.Literals(["done", "manual"]);

export const DownloadsProps = Schema.Struct({
  /** The tab the first render selects: the server's guess (neutral), or the client's on a fresh mount. */
  initialTab: InstallTab,
  /** SPIKE probe: render Fig 1 in a custom-element host inside the hydrated island (see seo.ts). */
  figureProbe: Schema.Boolean,
});
export type DownloadsProps = typeof DownloadsProps.Type;

const DownloadsModel = Schema.Struct({
  installTab: InstallTab,
  tip: Schema.NullOr(Schema.Struct({ row: Schema.String, outcome: TipOutcome, text: Schema.String })),
});

export const DownloadsMessage = UiSchema.TaggedEnum({
  SelectedInstallTab: { tab: InstallTab },
  DetectedInstallTab: { tab: InstallTab },
  CompletedRememberInstallTab: {},
  PressedCopy: { row: Schema.String, text: Schema.String },
  SucceededCopy: { row: Schema.String },
  FailedCopy: { row: Schema.String, hint: Schema.String },
  CompletedSelectCommandText: {},
  ElapsedCopyTip: { row: Schema.String },
  CompletedAnnounce: {},
  MountedFigure: {},
});

// ---------------------------------------------------------------------------------------------
// Commands (the browser hooks are injected by index.ts, so this module stays Worker-safe)
// ---------------------------------------------------------------------------------------------

/** What only the browser can do; index.ts installs the real ones before the island runs. */
export interface DownloadsBrowser {
  readonly detectInstallTab: () => InstallTab;
  readonly rememberInstallTab: (tab: InstallTab) => void;
  readonly writeClipboard: (text: string) => Promise<void>;
  readonly selectCommandText: (row: string) => void;
  readonly announce: (text: string) => void;
  readonly manualCopyHint: () => string;
  readonly mountFigure: (host: HTMLElement) => () => void;
}

let browser: DownloadsBrowser | null = null;
export const installDownloadsBrowser = (hooks: DownloadsBrowser): void => {
  browser = hooks;
};
const needBrowser = (): DownloadsBrowser => {
  if (browser === null) throw new Error("[downloads] a browser Command ran before index.ts installed the browser hooks");
  return browser;
};

/** The clipboard is I/O, so it sits behind a service (a test provides its own layer). */
export class WriteClipboard extends Command.Service<WriteClipboard>()("tiger/downloads/WriteClipboard", {
  args: { row: Schema.String, text: Schema.String },
  success: DownloadsMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ row, text }: { readonly row: string; readonly text: string }) =>
      Effect.tryPromise(() => needBrowser().writeClipboard(text)).pipe(
        Effect.match({
          onSuccess: () => DownloadsMessage.SucceededCopy({ row }),
          onFailure: (error) => {
            console.warn("[downloads] clipboard write failed; selecting the text for a manual copy:", error);
            return DownloadsMessage.FailedCopy({ row, hint: needBrowser().manualCopyHint() });
          },
        }),
      ),
    ),
  );
}

const DetectInstallTab = Command.make("DetectInstallTab", {}, () =>
  Effect.sync(() => DownloadsMessage.DetectedInstallTab({ tab: needBrowser().detectInstallTab() })),
);

const RememberInstallTab = Command.make("RememberInstallTab", { args: { tab: InstallTab } }, ({ tab }) =>
  Effect.sync(() => {
    needBrowser().rememberInstallTab(tab);
    return DownloadsMessage.CompletedRememberInstallTab();
  }),
);

const SelectCommandText = Command.make("SelectCommandText", { args: { row: Schema.String } }, ({ row }) =>
  Effect.sync(() => {
    needBrowser().selectCommandText(row);
    return DownloadsMessage.CompletedSelectCommandText();
  }),
);

const WaitBeforeHidingTip = Command.make("WaitBeforeHidingTip", { args: { row: Schema.String, millis: Schema.Number } }, ({ row, millis }) =>
  Effect.sleep(millis).pipe(Effect.as(DownloadsMessage.ElapsedCopyTip({ row }))),
);

/** Speaks through the shell's polite #ui-status region (the shell is still Foldkit's). */
const AnnounceStatus = Command.make("AnnounceStatus", { args: { text: Schema.String } }, ({ text }) =>
  Effect.sync(() => {
    needBrowser().announce(text);
    return DownloadsMessage.CompletedAnnounce();
  }),
);

/** SPIKE probe: upgrades the server's figure card in place (the stepper), torn down with the element. */
const AttachFigure = Mount.make("AttachFigure", {}, (node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => needBrowser().mountFigure(node)),
    (destroy) => Effect.sync(destroy),
  ).pipe(Effect.as(DownloadsMessage.MountedFigure())),
);

const TIP_MS = 2000;

// ---------------------------------------------------------------------------------------------
// View functions
// ---------------------------------------------------------------------------------------------

/** The page's static tree, built once: the island swaps its interactive nodes by identity. */
const TREE = downloadsTree({ target: "edge" });

/** A tree copy button (copyButton in components.ts): `on.click = ["copy", text]`. */
const copyActionOf = (node: UiElement): { readonly text: string; readonly label: string } | undefined => {
  const click = node.attrs.on?.click;
  if (node.tag !== "button" || click === undefined || click[0] !== "copy") return undefined;
  return { text: click[1], label: node.attrs["aria-label"] ?? `Copy ${click[1]}` };
};

/** Each copy button's row id, in document order (stable across renders and across server and client). */
const COPY_ROWS = (() => {
  const rows = new Map<UiElement, string>();
  walk(TREE, (node) => {
    if (node.kind === "el" && copyActionOf(node) !== undefined) rows.set(node, `copy-${rows.size + 1}`);
  });
  return rows;
})();

// ---------------------------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------------------------

const DownloadsPageNoDeps = Html.component({
  name: "DownloadsPage",
  props: DownloadsProps,
  model: DownloadsModel,
  message: DownloadsMessage,
}).make({
  init: ($) => $.set({ installTab: $.props.initialTab, tip: null }).run(DetectInstallTab.make()),
  update: {
    SelectedInstallTab: ($, { tab }) => $.evolve({ installTab: tab }).run(RememberInstallTab.make({ tab })),
    DetectedInstallTab: ($, { tab }) => $.evolve({ installTab: tab }),
    CompletedRememberInstallTab: ($) => $.model,
    PressedCopy: ($, { row, text }) => $.run(WriteClipboard.make({ row, text })),
    SucceededCopy: ($, { row }) =>
      $.evolve({ tip: { row, outcome: "done" as const, text: COPIED_MESSAGE } })
        .run(AnnounceStatus.make({ text: COPIED_MESSAGE }))
        .run(WaitBeforeHidingTip.make({ row, millis: TIP_MS })),
    FailedCopy: ($, { row, hint }) =>
      $.evolve({ tip: { row, outcome: "manual" as const, text: hint } })
        .run(SelectCommandText.make({ row }))
        .run(AnnounceStatus.make({ text: hint }))
        .run(WaitBeforeHidingTip.make({ row, millis: TIP_MS * 2 })),
    CompletedSelectCommandText: ($) => $.model,
    ElapsedCopyTip: ($, { row }) => ($.model.tip?.row === row ? $.evolve({ tip: null }) : $.model),
    CompletedAnnounce: ($) => $.model,
    MountedFigure: ($) => $.model,
  },
  view: (h, model) => {
    const tip = model.tip;

    const CopyButton = (node: UiElement, copy: { readonly text: string; readonly label: string }) => {
      const row = COPY_ROWS.get(node);
      if (row === undefined) throw new Error(`[downloads] a copy button outside the page tree: ${copy.label}`);
      const shown = tip !== null && tip.row === row ? tip : null;
      return Button(h, { onPress: DownloadsMessage.PressedCopy({ row, text: copy.text }) })
        .attrs({ class: node.attrs.class ?? "ui-copy", "aria-label": copy.label, "data-copy-row": row, "data-copy-state": shown?.outcome })
        .children(
          fromTree(h, icon("copy", "ui-copy-idle")),
          fromTree(h, icon("check", "ui-copy-done")),
          h.span.attrs({ class: "ui-copy-tip", "aria-hidden": "true" }).children(shown?.text ?? ""),
        );
    };

    const Tabs = (node: UiElement, recurse: (child: UiNode) => EffectChild<typeof DownloadsMessage.Type>) => {
      const panels = node.children.filter((child): child is UiElement => child.kind === "el" && child.attrs.role === "tabpanel");
      const list = node.children.find((child): child is UiElement => child.kind === "el" && child.attrs.role === "tablist");
      if (list === undefined || panels.length !== installTabIds.length) throw new Error("[downloads] the install tabs tree changed shape");
      const labels = list.children.map((tab) => textOf(tab));
      return InstallTabs(h, {
        // activateOnFocus: arrow keys, Home and End select as they move (the kit's tabs did; WAI-ARIA "automatic").
        props: { value: model.installTab, tabs: tabEntries, activateOnFocus: true },
        onEmit: { Selected: ({ value }) => DownloadsMessage.SelectedInstallTab({ tab: value }) },
        view: (parts) =>
          parts
            .root(h.div)
            // data-tabs="static" keeps the kit's no-JS rule: without scripting every panel shows, stacked.
            .attrs({ class: node.attrs.class ?? "ui-tabs", id: INSTALL_TABS_ID, "data-tabs": "static" })
            .children(
              parts
                .list(h.div)
                .attrs({ class: "ui-tablist", "aria-label": list.attrs["aria-label"] })
                .children(...installTabIds.map((value, index) => parts.tab({ element: h.button, value }).attrs({ class: "ui-tab" }).children(labels[index] ?? value))),
              ...installTabIds.map((value, index) =>
                parts
                  .panel({ element: h.div, value })
                  // `inert` would also hide the stacked no-JS panels from assistive technology; with
                  // scripting on, a hidden panel is invisible anyway (visibility: hidden in tokens.css).
                  ?.attrs({ class: "ui-tabpanel", inert: undefined })
                  .children(...(panels[index]?.children ?? []).map((child) => recurse(child))),
              ),
            ),
      });
    };

    const Figure = () =>
      h.div.attrs({ class: "c-1-12 dl-probe" }).children(
        FigureHost(h)
          .attrs({ class: "fig-host", "data-mount": "figure:oversell", "data-spike-probe": "figure" })
          .onMount(AttachFigure()),
      );

    const content = fromTree(h, TREE, { swap: (node, recurse) => {
      const copy = copyActionOf(node);
      if (copy !== undefined) return CopyButton(node, copy);
      if (node.attrs.id === INSTALL_TABS_ID) return Tabs(node, recurse);
      if (h.props.figureProbe && (node.attrs.class ?? "").includes("dl-intro") && node.attrs["aria-labelledby"] !== undefined) {
        // Same section, plus the probe's figure as a last full-width row.
        const swappedChildren = node.children.map((child) => recurse(child));
        return h.section
          .attrs({ class: node.attrs.class, "aria-labelledby": node.attrs["aria-labelledby"] })
          .children(...swappedChildren, Figure());
      }
      return undefined;
    } });
    return content as never;
  },
});

/** SPIKE probe: a custom element the view never fills, so hydration keeps the server's card inside it. */
export const FigureHost = Html.customElement({ tag: "tiger-figure" });

export const DownloadsPage = DownloadsPageNoDeps.pipe(Component.provide(WriteClipboard.layer));

/** The facts the server needs to pick the neutral tab (no visitor is known there). */
export const SERVER_INSTALL_TAB: InstallTab = (() => {
  const neutral: string = "shell";
  if (!isInstallTab(neutral)) throw new Error(`[downloads] the neutral tab "${neutral}" is not a live install tab`);
  return neutral;
})();

// Keep FACTS referenced for the doc comment's claim (the words come from FACTS through the tree).
void FACTS;
