/**
 * The pieces the install tabs are built from, written over the Effect UI kit (`SiteKit<M>`): the
 * channel notes and rich text as kit children, and one tab's panel. InstallMethodTabs.ts draws them
 * and content.ts uses the notes and rich text on /downloads; the home page takes `NEUTRAL_INSTALL_TAB`.
 *
 * - Built from `fmt.installTabs()`: the live channels that are tabs, in tab order. A pending channel
 *   (PyPI) never gets a tab.
 * - `NEUTRAL_INSTALL_TAB` is the tab the Worker's page selects (Shell); the browser then selects the
 *   visitor's tab (installChoice.ts).
 * - Each panel ends with its next step (POLISH H11): "Then run the example:", the command that runs
 *   Oversell.tla for that channel, and the two files. The library and agent tabs install no command, so
 *   they show only their own note (copy.ts `nextStepCommand`).
 */
import type { Child, Node, SiteKit } from "../../components/ui/kit.ts";
import type { Channel, ChannelId } from "../../facts.ts";
import { INSTALL_TABS, nextStepCommand, promptOf, type Inline, type Rich } from "./copy.ts";

/** The tab the Worker's HTML selects: no visitor is known there. */
export const NEUTRAL_INSTALL_TAB: ChannelId = "shell";

/** One id for the tab set on every page that shows it (never two on one page). */
export const INSTALL_TABS_ID = "install-method";

/**
 * A channel note as kit children: `code` in backticks becomes inline code, `[label](href)` a link (the
 * kit's link, so an external one gets its ↗). Everything else is text. Throws on an unclosed mark.
 */
export const noteNodesWith = <M>(k: SiteKit<M>, note: string): ReadonlyArray<Child<M>> => {
  const out: Array<Child<M>> = [];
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

/** A note as plain text (for accessible names, OG text and tests). */
export const notePlain = (note: string): string =>
  note.replace(/`([^`]+)`/g, "$1").replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1");

/** The step after installing: run the example, and the two files it needs. */
const nextStepWith = <M>(k: SiteKit<M>, command: string, prompt: "$" | "PS>"): Node<M> =>
  k.el("div", { class: "dl-next" }, [
    k.el("p", { class: "dl-next-lead" }, [INSTALL_TABS.nextStep]),
    k.commandRow({ command, prompt }),
    k.small(richNodesWith(k, INSTALL_TABS.exampleFiles)),
  ]);

/** One install tab's panel: the channel's first command, its note, then the next step */
export const installPanelWith = <M>(k: SiteKit<M>, channel: Channel & { readonly tab: { readonly note?: string } }): ReadonlyArray<Child<M>> => {
  const next = nextStepCommand(channel);
  return [
    // A tab is the quick start: the channel's first command. Its row on /downloads lists every command.
    ...channel.commands.slice(0, 1).map((command) => k.commandRow({ command, prompt: promptOf(channel) })),
    channel.tab.note === undefined ? null : k.small(noteNodesWith(k, channel.tab.note)),
    next === null ? null : nextStepWith(k, next, promptOf(channel)),
  ];
};

/** Rich text (copy.ts) as kit children. */
export const richNodesWith = <M>(k: SiteKit<M>, parts: Rich): ReadonlyArray<Child<M>> =>
  parts.map((part: Inline): Child<M> => {
    if (typeof part === "string") return part;
    if ("code" in part) return k.code(part.code);
    if ("strong" in part) return k.el("strong", {}, [part.strong]);
    return k.link({ href: part.link.href, label: part.link.code === true ? [k.code(part.link.label)] : part.link.label });
  });
