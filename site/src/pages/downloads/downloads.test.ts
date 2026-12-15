/**
 * /downloads and the install tabs: the content both renderers share (content.ts over the kit, read here
 * over trees; installTabs.ts), the page as the Worker serves it (the Effect UI App), the words
 * (copy.ts, FACTS.channels), the operating-system detection (os.ts) and the Markdown mirror.
 * Pins COPY.md v6 "Downloads" and home cell 9 "Install":
 *  - one h1, the three groups in order, every section labelled, one row per live channel;
 *  - a pending channel (PyPI) is never rendered: not its command, not its link, not its tab;
 *  - the install tabs: "Install method", COPY.md's order, one selected, every panel the same height
 *    (`ui-tabs--equal`), the neutral tab in the Worker's HTML (the visitor's tab: InstallMethodTabs.test.ts);
 *  - detection from real user-agent strings (macOS, iPadOS, Windows, Linux, Android, ChromeOS);
 *  - every link points at a route the router knows, a docs page that exists or an https URL;
 *  - none of DESIGN.md 7's banned words, no exclamation mark.
 */
import { describe, expect, test } from "bun:test";

import { parseSitePath } from "../../contracts.ts";
import { DOCS_CATALOG } from "../../content/docs/index.ts";
import { downloadsMarkdown } from "../../content/agent/pages.ts";
import { FACTS, fmt, type ChannelId, type VisitorOs } from "../../facts.ts";
import { NO_SHARES_OR_PRESETS, renderAppHtml } from "../../server/render.ts";
import { treeKit } from "../../ui/components.ts";
import { textOf, toHtml, walk, type UiElement, type UiNode } from "../../ui/tree.ts";
import { SPECS } from "../../figures/specs.gen.ts";
import { DOWNLOADS, INSTALL_TABS, channelAnchor, exampleHref, exampleName, plain } from "./copy.ts";
import { INSTALL_TABS_ID, NEUTRAL_INSTALL_TAB, installTabIdOf, installTabsBlock, installTabsTree, noteNodes, notePlain } from "./installTabs.ts";
import { detectOs, type OsProbe } from "./os.ts";
import { downloadsContent } from "./content.ts";

const elements = (root: UiNode): UiElement[] => {
  const out: UiElement[] = [];
  walk(root, (node) => {
    if (node.kind === "el") out.push(node);
  });
  return out;
};
const hasClass = (node: UiElement, name: string): boolean => (node.attrs.class ?? "").split(/\s+/).includes(name);

/** The page's content over trees, with the tabs on `selected` (the page draws the same with the kit's Tabs). */
const contentWith = (selected: ChannelId): UiElement => downloadsContent(treeKit, { installTabs: installTabsTree({ selected }) });
const edge = contentWith(NEUTRAL_INSTALL_TAB);
const client = contentWith("homebrew");
const ALL = elements(edge);
const HTML = toHtml(edge);
const pending = FACTS.channels.filter((channel) => channel.status === "pending");
const live = fmt.liveChannels();

// ============================================================================
// Structure
// ============================================================================

describe("downloads structure", () => {
  test("one h1, then the three groups' h2s in COPY.md's order", () => {
    const h1 = ALL.filter((node) => node.tag === "h1");
    expect(h1.map((node) => textOf(node))).toEqual([DOWNLOADS.h1]);
    expect(ALL.filter((node) => node.tag === "h2").map((node) => textOf(node))).toEqual(DOWNLOADS.groupOrder.map((group) => DOWNLOADS.groups[group].h2));
    // POLISH site-wide: a heading that is not a full sentence carries no full stop.
    expect([DOWNLOADS.h1, DOWNLOADS.groups.tools.h2]).toEqual(["Downloads", "In CI, editors and agents"]);
  });

  test("every section is labelled by a heading that exists", () => {
    const ids = new Set(ALL.map((node) => node.attrs.id).filter((id): id is string => id !== undefined));
    for (const section of ALL.filter((node) => node.tag === "section")) {
      const by = section.attrs["aria-labelledby"];
      expect({ by, exists: by !== undefined && ids.has(by) }).toEqual({ by, exists: true });
    }
  });

  test("one h3 row per live channel, in FACTS order within each group; never a pending one", () => {
    const rows = ALL.filter((node) => node.tag === "h3").map((node) => node.attrs.id);
    const expected = DOWNLOADS.groupOrder.flatMap((group) => fmt.liveChannels(group).map((channel) => channelAnchor(channel.id)));
    expect(rows).toEqual(expected);
    expect(rows.length).toBe(live.length);
    for (const channel of pending) expect(rows).not.toContain(channelAnchor(channel.id));
  });

  test("every live command is a command row whose copy button copies exactly that command", () => {
    for (const channel of live) {
      for (const command of channel.commands) {
        expect(HTML).toContain(`data-action-arg="${command.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`);
        expect(HTML).toContain(`aria-label="Copy command: ${command.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`);
      }
      if (channel.snippet !== undefined) expect(HTML).toContain(`aria-label="Copy ${channel.snippet.title}"`);
    }
  });

  test("the release table lists FACTS.platforms.releases, each file linked to this version's asset", () => {
    const table = ALL.find((node) => node.tag === "table");
    expect(table).toBeDefined();
    const rows = elements(table!).filter((node) => node.tag === "tr").slice(1);
    expect(rows.map((row) => textOf(row).replace(" (external)", ""))).toEqual(FACTS.platforms.releases.map((release) => `${release.label}${release.asset}`));
    for (const release of FACTS.platforms.releases) {
      expect(HTML).toContain(`href="https://github.com/${FACTS.repo.slug}/releases/download/v${FACTS.version}/${release.asset}"`);
    }
  });

  test("a tab is the quick start (one command); the MCP row adds the one-line setup for Claude Code and Codex", () => {
    const mcp = fmt.channel("mcp");
    expect(mcp.commands.length).toBe(3);
    const [launch, ...adds] = mcp.commands;
    for (const add of adds) expect(add.endsWith(` -- ${launch}`)).toBe(true);
    const tabs = textOf(installTabsTree({ selected: "mcp" }));
    expect(tabs).toContain(launch!);
    for (const add of adds) {
      expect(tabs).not.toContain(add);
      expect(textOf(edge)).toContain(add);
    }
  });

  test("the MCP row has the copyable config, the same launcher as its command", () => {
    const mcp = fmt.channel("mcp");
    expect(mcp.snippet?.lang).toBe("json");
    const config = JSON.parse(mcp.snippet?.code ?? "") as { mcpServers: Record<string, { command: string; args: ReadonlyArray<string> }> };
    const server = config.mcpServers[FACTS.sdk.cliNpmPackage];
    expect(`${server?.command} ${server?.args.join(" ")}`).toBe(mcp.commands[0]!);
    expect(textOf(edge)).toContain(mcp.snippet!.code);
  });

  test("the Action row pins `version:` (the action's own default is older)", () => {
    expect(fmt.channel("action").snippet?.code).toBe(fmt.actionSnippet());
    expect(fmt.actionSnippet()).toContain(`    version: ${FACTS.install.actionVersionInput}`);
  });
});

// ============================================================================
// Pending channels and names that do not exist
// ============================================================================

describe("only channels that really exist", () => {
  const outputs: ReadonlyArray<readonly [string, string]> = [
    ["edge HTML", HTML],
    ["client HTML", toHtml(client)],
    ["home install block", toHtml(installTabsBlock({ selected: NEUTRAL_INSTALL_TAB, allDownloads: true }))],
    ["/downloads.md", downloadsMarkdown("https://tiger-tla.test")],
  ];

  test("at least one channel is pending (PyPI) and it is nowhere: no command, no link, no tab", () => {
    expect(pending.map((channel) => channel.id)).toContain("pypi");
    for (const channel of pending) {
      const needles = [...channel.commands, ...channel.links.map((link) => link.url), ...(channel.snippet === undefined ? [] : [channel.snippet.code])];
      for (const [name, text] of outputs) {
        for (const needle of needles) expect({ name, needle, found: text.includes(needle) }).toEqual({ name, needle, found: false });
      }
      expect(fmt.installTabs().some((tab) => tab.id === channel.id)).toBe(false);
      expect(fmt.installers().some((installer) => installer.id === channel.id)).toBe(false);
    }
  });

  test("the `ttla` npm package (not ours) is never written as an npx command", () => {
    const wrong = new RegExp(`\\bnpx\\s+(-y\\s+)?${FACTS.binary}\\b`);
    for (const [name, text] of outputs) expect({ name, wrong: wrong.test(text) }).toEqual({ name, wrong: false });
  });

  test("every link goes to a route the router knows, a docs page that exists, or https", () => {
    const docs = new Set<string>(DOCS_CATALOG.map((doc) => doc.path));
    const hrefs = [...new Set(ALL.filter((node) => node.tag === "a").map((node) => node.attrs.href ?? ""))];
    expect(hrefs.length).toBeGreaterThan(15);
    for (const href of hrefs) {
      if (/^https:\/\//.test(href)) continue;
      // The example files the tabs offer are published by scripts/sync-assets.ts (named after their module).
      if (href === exampleHref("tla") || href === exampleHref("cfg")) continue;
      const [path = "", hash] = href.split("#");
      const route = parseSitePath(path);
      const ok = route._tag === "DocsArticle" ? docs.has(path) : route._tag !== "NotFound";
      expect({ href, ok }).toEqual({ href, ok: true });
      if (hash !== undefined) expect({ href, anchor: ALL.some((node) => node.attrs.id === hash) }).toEqual({ href, anchor: true });
    }
  });

  test("external links carry the kit's treatment: rel=noopener, a drawn arrow and a hidden \" (external)\"", () => {
    for (const anchor of ALL.filter((node) => node.tag === "a" && /^https?:/.test(node.attrs.href ?? ""))) {
      expect(anchor.attrs.rel).toBe("noopener");
      expect(hasClass(anchor, "ui-link--external")).toBe(true);
      expect(textOf(anchor).endsWith(" (external)")).toBe(true);
    }
  });
});

// ============================================================================
// Install tabs
// ============================================================================

describe("install tabs", () => {
  const tabsOf = (tree: UiElement): UiElement[] => elements(tree).filter((node) => node.attrs.role === "tab");
  const selectedOf = (tree: UiElement): ReadonlyArray<string> =>
    tabsOf(tree).filter((tab) => tab.attrs["aria-selected"] === "true").map((tab) => textOf(tab));

  test("labelled \"Install method\", in COPY.md's order, built from live channels only", () => {
    const tree = installTabsTree({ selected: NEUTRAL_INSTALL_TAB });
    const list = elements(tree).find((node) => node.attrs.role === "tablist");
    expect(list?.attrs["aria-label"]).toBe(INSTALL_TABS.label);
    expect(tabsOf(tree).map((tab) => textOf(tab))).toEqual(["Homebrew", "Shell", "PowerShell", "npm", "Nix", "MCP", "WASM SDK"]);
    expect(tree.attrs.id).toBe(INSTALL_TABS_ID);
  });

  test("every panel reserves the tallest one's height: the kit's equal-height tabs", () => {
    const tree = installTabsTree({ selected: NEUTRAL_INSTALL_TAB });
    expect(hasClass(tree, "ui-tabs--equal")).toBe(true);
    expect(tree.attrs["data-tabs"]).toBe("static");
  });

  test("the Worker's page selects the neutral tab (Shell); the visitor's comes in the browser", async () => {
    expect(NEUTRAL_INSTALL_TAB).toBe("shell");
    const served = await renderAppHtml("/downloads", NO_SHARES_OR_PRESETS);
    expect([...served.matchAll(/role="tab" id="[^"]*" aria-selected="true"[^>]*>([^<]+)</g)].map((m) => m[1])).toEqual(["Shell"]);
    expect(selectedOf(client)).toEqual(["Homebrew"]);
  });

  test("the served page is the Effect UI page: kit tabs, copy buttons as components, no behaviors.ts actions", async () => {
    const served = await renderAppHtml("/downloads", NO_SHARES_OR_PRESETS);
    expect(served).not.toContain("data-action=");
    const copies = [...served.matchAll(/<button class="ui-copy" aria-label="[^"]+" type="button">/g)].length;
    expect(copies).toBe([...HTML.matchAll(/class="ui-copy"/g)].length);
    expect(served).toContain('data-tabs="static"');
    expect(served).not.toMatch(/role="tabpanel"[^>]* inert/);
  });

  test("one tab stop: only the selected tab is tabbable; every panel is a focusable tabpanel", () => {
    const tree = installTabsTree({ selected: "npm" });
    expect(tabsOf(tree).map((tab) => tab.attrs.tabindex)).toEqual([-1, -1, -1, 0, -1, -1, -1]);
    const panels = elements(tree).filter((node) => node.attrs.role === "tabpanel");
    expect(panels.length).toBe(7);
    expect(panels.filter((panel) => panel.attrs.hidden !== true).map((panel) => panel.attrs.id)).toEqual([`${INSTALL_TABS_ID}-panel-npm`]);
    for (const panel of panels) expect(panel.attrs.tabindex).toBe(0);
  });

  test("a pending or unknown tab cannot be selected", () => {
    expect(() => installTabsTree({ selected: "pypi" })).toThrow(/not a live install tab/);
    expect(() => installTabsTree({ selected: "release" })).toThrow(/not a live install tab/);
  });

  test("tab ids map back to channels (the click watcher relies on it)", () => {
    expect(installTabIdOf(`${INSTALL_TABS_ID}-tab-homebrew`)).toBe("homebrew");
    expect(installTabIdOf(`${INSTALL_TABS_ID}-tab-pypi`)).toBeNull();
    expect(installTabIdOf("home-files-tab-tla")).toBeNull();
  });

  test("the tab for each system (COPY.md v6), and each serves that system", () => {
    const expected: ReadonlyArray<readonly [VisitorOs, ChannelId]> = [
      ["macos", "homebrew"],
      ["windows", "powershell"],
      ["linux", "shell"],
      ["other", "npm"],
    ];
    for (const [os, id] of expected) expect({ os, id: fmt.defaultChannelFor(os) }).toEqual({ os, id });
  });

  test("the home block adds \"All downloads\" under the tabs; no line about Spec.tla under them any more", () => {
    const block = installTabsBlock({ selected: "shell", allDownloads: true });
    const text = textOf(block);
    expect(text).toContain(INSTALL_TABS.allDownloads.label);
    expect(text).not.toMatch(/where Spec\.tla is/);
    expect(elements(block).some((node) => node.tag === "a" && node.attrs.href === "/downloads")).toBe(true);
    expect(textOf(installTabsBlock({ selected: "shell" }))).not.toContain(INSTALL_TABS.allDownloads.label);
    for (const tab of fmt.installTabs()) {
      for (const command of tab.commands) if (/\.tla\b/.test(command)) expect(command).toContain(INSTALL_TABS.placeholder);
    }
  });

  test("each install tab ends with its next step: run the example, then the two files; the WASM SDK and MCP tabs do not", () => {
    const panels = elements(installTabsTree({ selected: "shell" })).filter((node) => node.attrs.role === "tabpanel");
    const next: Record<string, string | null> = {};
    for (const panel of panels) {
      const id = panel.attrs.id?.replace(`${INSTALL_TABS_ID}-panel-`, "") ?? "";
      const step = elements(panel).find((node) => hasClass(node, "dl-next"));
      next[id] = step === undefined ? null : (elements(step).find((node) => hasClass(node, "ui-cmd"))?.children.length ?? 0) > 0 ? textOf(elements(step).find((node) => node.tag === "code")!) : null;
      if (step !== undefined) {
        expect(textOf(step)).toContain(INSTALL_TABS.nextStep);
        expect(elements(step).filter((node) => node.tag === "a").map((node) => node.attrs.href)).toEqual([exampleHref("tla"), exampleHref("cfg")]);
      }
    }
    const npx = fmt.installTabs().find((tab) => tab.id === "npm")!.commands[0]!;
    const nix = fmt.installTabs().find((tab) => tab.id === "nix")!.commands[0]!;
    expect(next).toEqual({
      homebrew: `${FACTS.binary} ${exampleName("tla")}`,
      shell: `${FACTS.binary} ${exampleName("tla")}`,
      powershell: `${FACTS.binary} ${exampleName("tla")}`,
      npm: npx.replace(INSTALL_TABS.placeholder, exampleName("tla")),
      nix: nix.replace(INSTALL_TABS.placeholder, exampleName("tla")),
      mcp: null,
      "js-sdk": null,
    });
  });

  test("the example files are the ones sync-assets publishes, named after their module", () => {
    expect(exampleName("tla")).toBe(`${SPECS.oversell.buggy.module}.tla`);
    expect(exampleHref("cfg")).toBe(`/specs/${SPECS.oversell.buggy.module}.cfg`);
  });
});

// ============================================================================
// Notes
// ============================================================================

describe("channel notes", () => {
  test("backticks become inline code, [label](href) a link, the rest stays text", () => {
    const nodes = noteNodes("Puts `ttla` in `~/.local/bin`. See [the page](/downloads#channel-mcp).");
    const html = toHtml(nodes.filter((node): node is UiNode => typeof node === "object" && node !== null && !Array.isArray(node) && "kind" in node));
    expect(html).toContain('<code class="ui-inline-code">ttla</code>');
    expect(html).toContain('<a class="ui-link" href="/downloads#channel-mcp">the page</a>');
    expect(notePlain("Puts `ttla` in [here](/x).")).toBe("Puts ttla in here.");
    expect(() => noteNodes("an `unclosed mark")).toThrow(/unbalanced/);
  });

  test("every note parses", () => {
    for (const channel of FACTS.channels) {
      for (const note of [channel.note, channel.tab?.note]) if (note !== undefined) expect(() => noteNodes(note)).not.toThrow();
    }
  });
});

// ============================================================================
// Operating system
// ============================================================================

const MAC_CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAC_SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const MAC_FIREFOX = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const WIN_CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const WIN_EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";
const WIN_FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
const LINUX_CHROME = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const LINUX_FIREFOX = "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const ANDROID_FIREFOX = "Mozilla/5.0 (Android 15; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0";
const CHROMEOS = "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const FREEBSD = "Mozilla/5.0 (X11; FreeBSD amd64; rv:133.0) Gecko/20100101 Firefox/133.0";

describe("detectOs", () => {
  const cases: ReadonlyArray<readonly [string, OsProbe, VisitorOs]> = [
    ["macOS Chrome (client hints)", { userAgentData: { platform: "macOS" }, platform: "MacIntel", userAgent: MAC_CHROME, maxTouchPoints: 0 }, "macos"],
    ["macOS Safari", { platform: "MacIntel", userAgent: MAC_SAFARI, maxTouchPoints: 0 }, "macos"],
    ["macOS Firefox", { platform: "MacIntel", userAgent: MAC_FIREFOX, maxTouchPoints: 0 }, "macos"],
    ["iPadOS Safari (says Mac, has touch)", { platform: "MacIntel", userAgent: MAC_SAFARI, maxTouchPoints: 5 }, "other"],
    ["iPhone Safari", { platform: "iPhone", userAgent: IPHONE, maxTouchPoints: 5 }, "other"],
    ["Windows Chrome (client hints)", { userAgentData: { platform: "Windows" }, platform: "Win32", userAgent: WIN_CHROME }, "windows"],
    ["Windows Edge", { userAgentData: { platform: "Windows" }, platform: "Win32", userAgent: WIN_EDGE }, "windows"],
    ["Windows Firefox", { platform: "Win32", userAgent: WIN_FIREFOX }, "windows"],
    ["Linux Chrome (client hints)", { userAgentData: { platform: "Linux" }, platform: "Linux x86_64", userAgent: LINUX_CHROME }, "linux"],
    ["Linux Firefox", { platform: "Linux x86_64", userAgent: LINUX_FIREFOX }, "linux"],
    ["Android Chrome (client hints)", { userAgentData: { platform: "Android" }, platform: "Linux armv81", userAgent: ANDROID_CHROME, maxTouchPoints: 5 }, "other"],
    ["Android Firefox (platform says Linux)", { platform: "Linux aarch64", userAgent: ANDROID_FIREFOX, maxTouchPoints: 5 }, "other"],
    ["ChromeOS (client hints)", { userAgentData: { platform: "Chrome OS" }, platform: "Linux x86_64", userAgent: CHROMEOS }, "other"],
    ["ChromeOS without client hints", { platform: "Linux x86_64", userAgent: CHROMEOS }, "other"],
    ["FreeBSD", { platform: "FreeBSD amd64", userAgent: FREEBSD }, "other"],
    ["empty client hints fall through to platform", { userAgentData: { platform: "" }, platform: "MacIntel", userAgent: MAC_CHROME, maxTouchPoints: 0 }, "macos"],
    ["user agent only (no platform)", { userAgent: WIN_FIREFOX }, "windows"],
    ["nothing at all", {}, "other"],
  ];
  for (const [name, probe, os] of cases) {
    test(`${name} -> ${os}`, () => {
      expect(detectOs(probe)).toBe(os);
    });
  }
});

// ============================================================================
// Words (DESIGN.md 7) and the Markdown mirror
// ============================================================================

const BANNED: ReadonlyArray<string> = [
  "blazing", "lightning", "powerful", "seamless", "simple", "easy", "robust", "modern", "next-generation",
  "cutting-edge", "best-in-class", "world-class", "revolutionary", "game-changing", "supercharge", "unlock",
  "unleash", "elevate", "empower", "leverage", "delve", "effortless", "magic", "beautiful", "elegant", "rich",
  "comprehensive", "state of the art", "at scale", "production-ready", "battle-tested", "developer experience",
  "built for", "designed to", "to the next level", "say goodbye to", "not just", "whether you are",
  "telemetry", "outbound", "phone home", "phones home", "#1", "ranked first",
];

describe("words", () => {
  const page = textOf(edge);

  test("no banned word, no exclamation mark", () => {
    const hits = BANNED.filter((word) => new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\#]/g, "\\$&")}($|[^a-z0-9])`, "i").test(page));
    expect(hits).toEqual([]);
    expect(page.replace(/<[^>]*>/g, "").includes("!")).toBe(false);
  });

  test("the lead names the current version", () => {
    expect(plain(DOWNLOADS.lead)).toBe(`Every way to get ttla. They all give you the same checker, version ${FACTS.version}.`);
  });

  test("/downloads.md carries every live command, snippet and external link, from the same list", () => {
    const md = downloadsMarkdown("https://tiger-tla.test");
    for (const channel of live) {
      expect(md).toContain(`### ${channel.label}`);
      for (const command of channel.commands) expect(md).toContain(command);
      if (channel.snippet !== undefined) expect(md).toContain(channel.snippet.code);
      for (const link of channel.links) expect(md).toContain(link.url.startsWith("/") ? `https://tiger-tla.test${link.url}.md` : link.url);
    }
    for (const group of DOWNLOADS.groupOrder) expect(md).toContain(`## ${DOWNLOADS.groups[group].h2}`);
  });
});
