/**
 * The install tabs, one shared piece (DOM-free, Worker-safe): the home page's install cell and the
 * top of /downloads both render `installTabsTree({ selected })`.
 *
 * - Built from `fmt.installTabs()`: the live channels that are tabs, in tab order. A pending channel
 *   (PyPI) never gets a tab.
 * - The kit's `tabs` with `equalHeight`: every panel sits in one grid cell and the hidden ones keep
 *   their box, so the row of panels is as tall as the tallest at every width and switching tabs moves
 *   nothing below (pure CSS, no measuring).
 * - Static tabs (behaviors.ts switches them, arrow keys, Home and End included). Without JavaScript
 *   the tab row is hidden and every panel shows under its title, so every method is listed.
 * - `selected`: the Worker's page and any render that does not know the visitor use NEUTRAL_INSTALL_TAB
 *   (Shell); the client passes the visitor's tab (installChoice.ts) at its first render.
 * - Each panel ends with its next step (POLISH H11): "Then run the example:", the command that runs
 *   Oversell.tla for that channel, and the two files. The library and agent tabs install no command, so
 *   they show only their own note (copy.ts `nextStepCommand`).
 */
import { fmt, type Channel, type ChannelId } from "../../facts.ts";
import { tabs, treeKit } from "../../ui/components.ts";
import type { Kid, Kit } from "../../ui/kit.ts";
import { el, type Child, type UiElement } from "../../ui/tree.ts";
import { INSTALL_TABS, nextStepCommand, promptOf, type Inline, type Rich } from "./copy.ts";

/** The tab the static HTML selects: no visitor is known there. */
export const NEUTRAL_INSTALL_TAB: ChannelId = "shell";

/** One id for the tab set on every page that shows it (never two on one page). */
export const INSTALL_TABS_ID = "install-method";

/** The panel of a tab: `${INSTALL_TABS_ID}-panel-${id}` (the kit's naming). */
export const installTabIdOf = (elementId: string): ChannelId | null => {
  const prefix = `${INSTALL_TABS_ID}-tab-`;
  if (!elementId.startsWith(prefix)) return null;
  const id = elementId.slice(prefix.length);
  return fmt.installTabs().some((tab) => tab.id === id) ? (id as ChannelId) : null;
};

/**
 * A channel note as nodes: `code` in backticks becomes inline code, `[label](href)` a link (the
 * kit's link, so an external one gets its ↗). Everything else is text. Throws on an unclosed mark.
 */
export const noteNodesWith = <N extends C, C>(k: Kit<N, C>, note: string): ReadonlyArray<Kid<C>> => {
  const out: Array<Kid<C>> = [];
  const pattern = /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let at = 0;
  for (const match of note.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > at) out.push(note.slice(at, index));
    if (match[1] !== undefined) out.push(k.code(match[1]));
    else if (match[2] !== undefined && match[3] !== undefined) out.push(k.link({ href: match[3], label: match[2] }));
    at = index + match[0].length;
  }
  if (at < note.length) out.push(note.slice(at));
  const rest = note.replace(pattern, "");
  if (rest.includes("`") || /\]\(/.test(rest)) throw new Error(`[downloads] unbalanced mark in note: ${note}`);
  return out;
};

/** `noteNodesWith` over trees. */
export const noteNodes = (note: string): ReadonlyArray<Child> => noteNodesWith(treeKit, note) as ReadonlyArray<Child>;

/** A note as plain text (for accessible names, OG text and tests). */
export const notePlain = (note: string): string =>
  note.replace(/`([^`]+)`/g, "$1").replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1");

/** The step after installing: run the example, and the two files it needs. */
const nextStepWith = <N extends C, C>(k: Kit<N, C>, command: string, prompt: "$" | "PS>"): N =>
  k.el("div", { class: "dl-next" }, [
    k.el("p", { class: "dl-next-lead" }, [INSTALL_TABS.nextStep]),
    k.commandRow({ command, prompt }),
    k.small(richNodesWith(k, INSTALL_TABS.exampleFiles)),
  ]);

/** One install tab's panel: the channel's first command, its note, then the next step (both renderers). */
export const installPanelWith = <N extends C, C>(k: Kit<N, C>, channel: Channel & { readonly tab: { readonly note?: string } }): ReadonlyArray<Kid<C>> => {
  const next = nextStepCommand(channel);
  return [
    // A tab is the quick start: the channel's first command. Its row on /downloads lists every command.
    ...channel.commands.slice(0, 1).map((command) => k.commandRow({ command, prompt: promptOf(channel) })),
    channel.tab.note === undefined ? null : k.small(noteNodesWith(k, channel.tab.note)),
    next === null ? null : nextStepWith(k, next, promptOf(channel)),
  ];
};

const panel = (channel: Channel & { readonly tab: { readonly note?: string } }): ReadonlyArray<Child> =>
  installPanelWith(treeKit, channel) as ReadonlyArray<Child>;

export interface InstallTabsOptions {
  /** The selected tab. Must be a live install tab. */
  readonly selected: ChannelId;
  readonly class?: string;
}

/** The tab set: label "Install method", one tab per live install channel. */
export const installTabsTree = (options: InstallTabsOptions): UiElement => {
  const channels = fmt.installTabs();
  if (!channels.some((channel) => channel.id === options.selected)) {
    throw new Error(`[downloads] install tab "${options.selected}" is not a live install tab (${channels.map((c) => c.id).join(", ")})`);
  }
  return tabs({
    id: INSTALL_TABS_ID,
    label: INSTALL_TABS.label,
    selected: options.selected,
    equalHeight: true,
    items: channels.map((channel) => ({ id: channel.id, label: channel.tab.label, panel: panel(channel) })),
    ...(options.class === undefined ? {} : { class: options.class }),
  });
};

/** Rich text (copy.ts) as nodes, over a kit (both renderers). */
export const richNodesWith = <N extends C, C>(k: Kit<N, C>, parts: Rich): ReadonlyArray<Kid<C>> =>
  parts.map((part: Inline): Kid<C> => {
    if (typeof part === "string") return part;
    if ("code" in part) return k.code(part.code);
    if ("strong" in part) return k.el("strong", {}, [part.strong]);
    return k.link({ href: part.link.href, label: part.link.code === true ? [k.code(part.link.label)] : part.link.label });
  });

/** `richNodesWith` over trees. */
export const richNodes = (parts: Rich): ReadonlyArray<Child> => richNodesWith(treeKit, parts) as ReadonlyArray<Child>;

/**
 * The tabs with, on the home page, the "All downloads" link under them. (The line that explained
 * `Spec.tla` is gone: each tab now ends with its next step.) The wrapper class is for page layout only.
 */
export const installTabsBlock = (options: InstallTabsOptions & { readonly allDownloads?: boolean }): UiElement =>
  el("div", { class: "dl-install" }, [
    installTabsTree(options),
    options.allDownloads === true ? el("p", { class: "dl-install-more" }, [treeKit.link({ href: INSTALL_TABS.allDownloads.href, label: INSTALL_TABS.allDownloads.label })]) : null,
  ]);
