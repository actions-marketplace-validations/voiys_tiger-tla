/**
 * /downloads, the reference page (MIGRATION.md section 3): an Effect UI component over the site's kit.
 * Every word comes from copy.ts and FACTS.channels; layout classes (`dl-*`) live in downloads.css.
 *
 * Cells: the H1, lead and the install tabs · "Install the command." · "Use it from code." ·
 * "In CI, editors and agents." Each group is a ruled list of its live channels; a row is the channel's
 * name, its command(s) with a copy button, its note, a snippet when it has one, its links out, and for
 * the release archives a table. A pending channel is never rendered.
 */
import "./downloads.css";

import { Schema } from "effect";
import { Head } from "effect/ui";
import { Html } from "effect/ui/html";

import { kitFor, type Node } from "../../components/ui/kit.ts";
import { FACTS, fmt, type Channel, type ChannelGroup } from "../../facts.ts";
import { AppRoute } from "../../routes.ts";
import type { Kid, Kit } from "../../ui/kit.ts";
import { DOWNLOADS, channelAnchor, promptOf } from "./copy.ts";
import { InstallMethodTabs } from "./InstallMethodTabs.ts";
import { NEUTRAL_INSTALL_TAB, noteNodesWith, richNodesWith } from "./installTabs.ts";

type K = Kit<Node, Node>;

const releaseTable = (k: K): Node =>
  k.table({
    caption: DOWNLOADS.releaseTable.caption,
    captionHidden: true,
    head: [...DOWNLOADS.releaseTable.head],
    rows: FACTS.platforms.releases.map((release) => [release.label, [k.link({ href: fmt.releaseAssetUrl(release.asset), label: [k.code(release.asset)] })]]),
    mobile: "stack",
    class: "dl-releases",
  });

/** The links out, one small line, separated by a dot that is not read. */
const linksLine = (k: K, channel: Channel): Node | null =>
  channel.links.length === 0
    ? null
    : k.small(
        channel.links.flatMap((entry, index): ReadonlyArray<Kid<Node>> => [
          index === 0 ? null : k.el("span", { "aria-hidden": "true" }, [" · "]),
          k.link({ href: entry.url, label: entry.label }),
        ]),
        { class: "dl-links" },
      );

const row = (k: K, channel: Channel): ReadonlyArray<Kid<Node>> => [
  k.label([channel.label], { as: "h3", id: channelAnchor(channel.id) }),
  ...channel.commands.map((command) => k.commandRow({ command, prompt: promptOf(channel) })),
  channel.note === undefined ? null : k.small(noteNodesWith(k, channel.note)),
  channel.snippet === undefined ? null : k.codeBlock({ title: channel.snippet.title, code: channel.snippet.code, lang: channel.snippet.lang }),
  linksLine(k, channel),
  channel.id === "release" ? releaseTable(k) : null,
];

const group = (k: K, id: ChannelGroup): Node | null => {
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

export const Page = Html.component({
  name: "DownloadsPage",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title(DOWNLOADS.title)],
  view: (h) => {
    const k = kitFor(h);
    return k.el("div", { class: "dl" }, [
      k.cell({ as: "section", labelledBy: DOWNLOADS.h1Id, class: "dl-intro" }, [
        k.col(1, 4, [k.heading(1, [DOWNLOADS.h1], { id: DOWNLOADS.h1Id }), k.lead(richNodesWith(k, DOWNLOADS.lead))], { class: "dl-intro-text" }),
        k.col(5, 12, [k.el("div", { class: "dl-install" }, [InstallMethodTabs(h, { key: "install", props: { initialTab: NEUTRAL_INSTALL_TAB } })])], { class: "dl-intro-tabs" }),
      ]),
      ...DOWNLOADS.groupOrder.map((id) => group(k, id)),
    ]) as never;
  },
});
