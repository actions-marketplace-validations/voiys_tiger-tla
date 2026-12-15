/**
 * /downloads as one ui tree (DOM-free, Worker-safe): `downloadsTree({ target })` is the whole content
 * of `main`. The browser renders it with `toFoldkit` (index.ts); the Worker's no-JS page is
 * `toHtml(edgeShellTree(route, [downloadsTree({ target: "edge" })]))` (server/seo.ts `edgePageHtml`).
 * Built only from src/ui/components.ts; every word comes from copy.ts and FACTS.channels; layout
 * classes (`dl-*`) live in downloads.css.
 *
 * Cells: the H1, lead and the install tabs · "Install the command." · "Use it from code." ·
 * "In CI, editors and agents." Each group is a ruled list of the live channels in it; a row is the
 * channel's name, its command(s) with a copy button, its plain line, a snippet when it has one, and
 * its links out. A pending channel is never rendered.
 */
import { FACTS, fmt, type Channel, type ChannelGroup, type ChannelId } from "../../facts.ts";
import { cell, code, codeBlock, col, commandRow, heading, label, lead, link, ruledList, small, table } from "../../ui/components.ts";
import { el, type Child, type UiElement } from "../../ui/tree.ts";
import { DOWNLOADS, channelAnchor, promptOf } from "./copy.ts";
import { NEUTRAL_INSTALL_TAB, installTabsBlock, noteNodes, richNodes } from "./installTabs.ts";

/** Where the page is rendered: the Worker's no-JS HTML, or the browser. */
export type DownloadsTarget = "edge" | "client";

/** The release archives as a small real table: system, file (each file links to this version's download). */
const releaseTable = (): UiElement =>
  table({
    caption: DOWNLOADS.releaseTable.caption,
    captionHidden: true,
    head: [...DOWNLOADS.releaseTable.head],
    rows: FACTS.platforms.releases.map((release) => [release.label, [link({ href: fmt.releaseAssetUrl(release.asset), label: [code(release.asset)] })]]),
    mobile: "stack",
    class: "dl-releases",
  });

/** The links out, one small line, separated by a dot that is not read. */
const linksLine = (channel: Channel): UiElement | null =>
  channel.links.length === 0
    ? null
    : small(
        channel.links.flatMap((entry, index): ReadonlyArray<Child> => [
          index === 0 ? null : el("span", { "aria-hidden": "true" }, [" · "]),
          link({ href: entry.url, label: entry.label }),
        ]),
        { class: "dl-links" },
      );

/** One channel's row. */
const row = (channel: Channel): ReadonlyArray<Child> => [
  // A sub-label is muted like every other label on the site (POLISH H11).
  label([channel.label], { as: "h3", id: channelAnchor(channel.id) }),
  ...channel.commands.map((command) => commandRow({ command, prompt: promptOf(channel) })),
  channel.note === undefined ? null : small(noteNodes(channel.note)),
  channel.snippet === undefined ? null : codeBlock({ title: channel.snippet.title, code: channel.snippet.code, lang: channel.snippet.lang }),
  linksLine(channel),
  channel.id === "release" ? releaseTable() : null,
];

const group = (id: ChannelGroup): UiElement | null => {
  const channels = fmt.liveChannels(id);
  if (channels.length === 0) return null;
  const words = DOWNLOADS.groups[id];
  const last = id === DOWNLOADS.groupOrder[DOWNLOADS.groupOrder.length - 1];
  return cell({ as: "section", labelledBy: words.id, class: "dl-group" }, [
    col(1, 4, [heading(2, [words.h2], { id: words.id }), el("p", { class: "ui-muted" }, richNodes(words.lead))], { class: "dl-group-head" }),
    col(5, 12, [ruledList(channels.map(row), { class: "dl-rows" }), last ? small(richNodes(DOWNLOADS.missing), { class: "dl-missing" }) : null], {
      class: "dl-group-rows",
    }),
  ]);
};

export interface DownloadsTreeOptions {
  /** "client" (default): the browser. "edge": the Worker's no-JS HTML (always the neutral tab). */
  readonly target?: DownloadsTarget;
  /** The install tab to select (client only; the visitor's, from installChoice.ts). */
  readonly installTab?: ChannelId;
}

/** The whole content of `main` on /downloads. */
export function downloadsTree(options: DownloadsTreeOptions = {}): UiElement {
  const selected = options.target === "edge" ? NEUTRAL_INSTALL_TAB : (options.installTab ?? NEUTRAL_INSTALL_TAB);
  return el("div", { class: "dl" }, [
    cell({ as: "section", labelledBy: DOWNLOADS.h1Id, class: "dl-intro" }, [
      col(1, 4, [heading(1, [DOWNLOADS.h1], { id: DOWNLOADS.h1Id }), lead(richNodes(DOWNLOADS.lead))], { class: "dl-intro-text" }),
      col(5, 12, [installTabsBlock({ selected })], { class: "dl-intro-tabs" }),
    ]),
    ...DOWNLOADS.groupOrder.map(group),
  ]);
}
