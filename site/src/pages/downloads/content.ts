/**
 * /downloads as one function over the Effect UI kit (`SiteKit`, src/components/ui/kit.ts):
 * `downloadsContent(k, { installTabs })` is the whole content of `main`. page.ts calls it with
 * `kitFor(h)` and the `InstallMethodTabs` component. Every word comes from copy.ts and
 * FACTS.channels; layout classes (`dl-*`) live in downloads.css.
 *
 * Cells: the H1, lead and the install tabs · "Install the command." · "Use it from code." ·
 * "In CI, editors and agents." Each group is a ruled list of the live channels in it, with a lead; a row
 * is the channel's name, its command(s) with a copy button, its plain line, a snippet when it has one,
 * its links out, and for the release archives a table. A pending channel is never rendered.
 */
import type { Child, Node, SiteKit } from "../../components/ui/kit.ts";
import { FACTS, fmt, type Channel, type ChannelGroup } from "../../facts.ts";
import { DOWNLOADS, channelAnchor, promptOf } from "./copy.ts";
import { noteNodesWith, richNodesWith } from "./installTabs.ts";

/** The release archives as a small real table: system, file (each file links to this version's download). */
const releaseTable = <M>(k: SiteKit<M>): Node<M> =>
  k.table({
    caption: DOWNLOADS.releaseTable.caption,
    captionHidden: true,
    head: [...DOWNLOADS.releaseTable.head],
    rows: FACTS.platforms.releases.map((release) => [release.label, [k.link({ href: fmt.releaseAssetUrl(release.asset), label: [k.code(release.asset)] })]]),
    mobile: "stack",
    class: "dl-releases",
  });

/** The links out, one small line, separated by a dot that is not read. */
const linksLine = <M>(k: SiteKit<M>, channel: Channel): Node<M> | null =>
  channel.links.length === 0
    ? null
    : k.small(
        channel.links.flatMap((entry, index): ReadonlyArray<Child<M>> => [
          index === 0 ? null : k.el("span", { "aria-hidden": "true" }, [" · "]),
          k.link({ href: entry.url, label: entry.label }),
        ]),
        { class: "dl-links" },
      );

/** One channel's row. */
const row = <M>(k: SiteKit<M>, channel: Channel): ReadonlyArray<Child<M>> => [
  // A sub-label is muted like every other label on the site (POLISH H11).
  k.label([channel.label], { as: "h3", id: channelAnchor(channel.id) }),
  ...channel.commands.map((command) => k.commandRow({ command, prompt: promptOf(channel) })),
  channel.note === undefined ? null : k.small(noteNodesWith(k, channel.note)),
  channel.snippet === undefined ? null : k.codeBlock({ title: channel.snippet.title, code: channel.snippet.code, lang: channel.snippet.lang }),
  linksLine(k, channel),
  channel.id === "release" ? releaseTable(k) : null,
];

const group = <M>(k: SiteKit<M>, id: ChannelGroup): Node<M> | null => {
  const channels = fmt.liveChannels(id);
  if (channels.length === 0) return null;
  const words = DOWNLOADS.groups[id];
  const last = id === DOWNLOADS.groupOrder[DOWNLOADS.groupOrder.length - 1];
  return k.cell({ as: "section", labelledBy: words.id, class: "dl-group" }, [
    k.col(1, 4, [k.heading(2, [words.h2], { id: words.id }), k.el("p", { class: "ui-muted" }, richNodesWith(k, words.lead))], { class: "dl-group-head" }),
    k.col(5, 12, [k.ruledList(channels.map((channel) => row(k, channel)), { class: "dl-rows" }), last ? k.small(richNodesWith(k, DOWNLOADS.missing), { class: "dl-missing" }) : null], {
      class: "dl-group-rows",
    }),
  ]);
};

export interface DownloadsContentOptions<M> {
  /** The install tabs: the `InstallMethodTabs` component. */
  readonly installTabs: Child<M>;
}

/** The whole content of `main` on /downloads. */
export const downloadsContent = <M>(k: SiteKit<M>, options: DownloadsContentOptions<M>): Node<M> =>
  k.el("div", { class: "dl" }, [
    k.cell({ as: "section", labelledBy: DOWNLOADS.h1Id, class: "dl-intro" }, [
      k.col(1, 4, [k.heading(1, [DOWNLOADS.h1], { id: DOWNLOADS.h1Id }), k.lead(richNodesWith(k, DOWNLOADS.lead))], { class: "dl-intro-text" }),
      k.col(5, 12, [k.el("div", { class: "dl-install" }, [options.installTabs])], { class: "dl-intro-tabs" }),
    ]),
    ...DOWNLOADS.groupOrder.map((id) => group(k, id)),
  ]);
