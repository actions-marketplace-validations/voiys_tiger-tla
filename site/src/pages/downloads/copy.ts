/**
 * Every word on /downloads and in the install tabs (COPY.md v6 "Downloads" and home cell 9
 * "Install"), DOM-free so the client view, the Worker's no-JS page, the Markdown mirror and the OG
 * card all read the same strings. Every value comes from src/facts.ts; channel names, commands,
 * notes and links come from FACTS.channels. Nothing here is typed twice.
 */
import { SITE_TITLES, sitePathFor } from "../../contracts.ts";
import { FACTS, type Channel, type ChannelGroup } from "../../facts.ts";
import { SPECS } from "../../figures/specs.gen.ts";

/** Rich text: plain, inline code, the product name in ink 500, or a link. */
export type Inline =
  | string
  | { readonly code: string }
  | { readonly strong: string }
  /** `code: true` sets the label in mono (a file name). */
  | { readonly link: { readonly href: string; readonly label: string; readonly code?: boolean } };
export type Rich = ReadonlyArray<Inline>;

/** Plain text of rich text (meta, OG card, Markdown, tests). */
export const plain = (rich: Rich): string =>
  rich.map((part) => (typeof part === "string" ? part : "code" in part ? part.code : "strong" in part ? part.strong : part.link.label)).join("");

/** `/downloads`, from the route grammar. */
export const DOWNLOADS_PATH = sitePathFor({ _tag: "Downloads" });

/** The file name the tab commands use as a stand-in for the reader's own spec. */
const PLACEHOLDER = "Spec.tla";

/** The example the home page explains; a tab's next step runs it (`/specs/Oversell.tla`, written by sync-assets). */
const EXAMPLE = SPECS.oversell.buggy;
export const exampleName = (ext: "tla" | "cfg"): string => `${EXAMPLE.module}.${ext}`;
export const exampleHref = (ext: "tla" | "cfg"): string => `/specs/${exampleName(ext)}`;

/**
 * What a tab's reader runs next (POLISH H11), or null where it does not apply:
 * - a channel whose command already runs a spec (npm, Nix) runs the example the same way;
 * - an install channel (Homebrew, Shell, PowerShell) has put `ttla` on the machine: `ttla Oversell.tla`;
 * - the library and the agent tabs (WASM SDK, MCP) installed no command, so they show only their own note.
 */
export const nextStepCommand = (channel: Channel): string | null => {
  const first = channel.commands[0];
  if (first !== undefined && first.includes(PLACEHOLDER)) return first.replace(PLACEHOLDER, exampleName("tla"));
  if (channel.group === "install") return `${FACTS.binary} ${exampleName("tla")}`;
  return null;
};

/** The prompt a channel's commands are typed at: PowerShell's for the PowerShell installer, `$` for the rest. */
export const promptOf = (channel: Channel): "$" | "PS>" => (channel.id === "powershell" ? "PS>" : "$");

/** The install tabs (home and /downloads). */
export const INSTALL_TABS = {
  /** Accessible name of the tab list. */
  label: "Install method",
  /** Link under the tabs on the home page. */
  allDownloads: { label: "All downloads", href: DOWNLOADS_PATH },
  /** The placeholder file name in the tab commands. */
  placeholder: PLACEHOLDER,
  /** The next step inside a tab, before its command (POLISH H11; not in COPY.md). */
  nextStep: "Then run the example:",
  /** Under that command: the two files the example needs (the hero's two links). */
  exampleFiles: [
    "Get ",
    { link: { href: exampleHref("tla"), label: exampleName("tla"), code: true } },
    " and ",
    { link: { href: exampleHref("cfg"), label: exampleName("cfg"), code: true } },
  ] as Rich,
} as const;

export interface GroupWords {
  readonly h2: string;
  /** Heading id; the section is labelled by it. */
  readonly id: string;
  /** One line under the heading (POLISH H11; not in COPY.md). */
  readonly lead: Rich;
}

export const DOWNLOADS = {
  title: SITE_TITLES.downloads,
  metaDescription:
    "Every way to get ttla: Homebrew, npm, shell and PowerShell installers, Nix, the WASM SDK, the MCP server, the GitHub Action and release binaries.",
  h1: "Downloads",
  h1Id: "downloads-title",
  lead: ["Every way to get ", { strong: "ttla" }, `. They all give you the same checker, version ${FACTS.version}.`] as Rich,
  groups: {
    install: { h2: "Install the command.", id: "downloads-install", lead: ["Put ", { code: FACTS.binary }, " on your computer. One of these is enough."] },
    code: { h2: "Use it from code.", id: "downloads-code", lead: ["Call the checker from your own program or its tests."] },
    tools: { h2: "In CI, editors and agents", id: "downloads-tools", lead: ["Check specs on every push, see errors as you type, or let a coding agent run the checks."] },
  } satisfies Readonly<Record<ChannelGroup, GroupWords>>,
  /** Order of the three ruled groups. */
  groupOrder: ["install", "code", "tools"] as ReadonlyArray<ChannelGroup>,
  /** The release archives table under "Release archives" (columns: system, file). */
  releaseTable: { caption: "Release archives", head: ["System", "File"] },
  missing: ["Get your tools some other way? ", { link: { href: FACTS.repo.issuesUrl, label: "Open an issue" } }, "."] as Rich,
} as const;

/** The anchor of a channel's row (`/downloads#channel-mcp`). */
export const channelAnchor = (id: string): string => `channel-${id}`;
