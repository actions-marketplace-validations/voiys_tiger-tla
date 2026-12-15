/**
 * Every word on /downloads and in the install tabs (COPY.md v6 "Downloads" and home cell 9
 * "Install"), DOM-free so the client view, the Worker's no-JS page, the Markdown mirror and the OG
 * card all read the same strings. Every value comes from src/facts.ts; channel names, commands,
 * notes and links come from FACTS.channels. Nothing here is typed twice.
 */
import { SITE_TITLES, sitePathFor } from "../../contracts.ts";
import { FACTS, type ChannelGroup } from "../../facts.ts";

/** Rich text: plain, inline code, the product name in ink 500, or a link. */
export type Inline = string | { readonly code: string } | { readonly strong: string } | { readonly link: { readonly href: string; readonly label: string } };
export type Rich = ReadonlyArray<Inline>;

/** Plain text of rich text (meta, OG card, Markdown, tests). */
export const plain = (rich: Rich): string =>
  rich.map((part) => (typeof part === "string" ? part : "code" in part ? part.code : "strong" in part ? part.strong : part.link.label)).join("");

/** `/downloads`, from the route grammar. */
export const DOWNLOADS_PATH = sitePathFor({ _tag: "Downloads" });

/** The file name the tab commands use as a stand-in for the reader's own spec. */
const PLACEHOLDER = "Spec.tla";

/** The install tabs (home and /downloads). */
export const INSTALL_TABS = {
  /** Accessible name of the tab list. */
  label: "Install method",
  /** Link under the tabs on the home page. */
  allDownloads: { label: "All downloads", href: DOWNLOADS_PATH },
  /** The placeholder file name in the tab commands. */
  placeholder: PLACEHOLDER,
  /** Small line under the tabs. */
  note: [
    "The command is ",
    { code: FACTS.binary },
    ". Run ",
    { code: `${FACTS.binary} ${PLACEHOLDER}` },
    ", with your own file's name where ",
    { code: PLACEHOLDER },
    " is.",
  ] as Rich,
} as const;

export interface GroupWords {
  readonly h2: string;
  /** Heading id; the section is labelled by it. */
  readonly id: string;
}

export const DOWNLOADS = {
  title: SITE_TITLES.downloads,
  metaDescription:
    "Every way to get ttla: Homebrew, npm, shell and PowerShell installers, Nix, the WASM SDK, the MCP server, the GitHub Action and release binaries.",
  h1: "Downloads.",
  h1Id: "downloads-title",
  lead: ["Every way to get ", { strong: "ttla" }, `. They all give you the same checker, version ${FACTS.version}.`] as Rich,
  groups: {
    install: { h2: "Install the command.", id: "downloads-install" },
    code: { h2: "Use it from code.", id: "downloads-code" },
    tools: { h2: "In CI, editors and agents.", id: "downloads-tools" },
  } satisfies Readonly<Record<ChannelGroup, GroupWords>>,
  /** Order of the three ruled groups. */
  groupOrder: ["install", "code", "tools"] as ReadonlyArray<ChannelGroup>,
  /** The release archives table under "Release archives" (columns: system, file). */
  releaseTable: { caption: "Release archives", head: ["System", "File"] },
  missing: ["Get your tools some other way? ", { link: { href: FACTS.repo.issuesUrl, label: "Open an issue" } }, "."] as Rich,
} as const;

/** The anchor of a channel's row (`/downloads#channel-mcp`). */
export const channelAnchor = (id: string): string => `channel-${id}`;
