/**
 * /downloads and the install tabs: the page as Effect UI draws it (page.ts, rendered on the server,
 * and as the Worker serves it), the install tabs component (InstallMethodTabs.ts, its behaviour in
 * a scene), the notes (installTabs.ts), the words (copy.ts, FACTS.channels), the operating-system
 * detection (os.ts) and the Markdown mirror.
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

import { Effect, Option } from "effect";
import { HtmlServer } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Tabs as KitTabs, TabsEvents } from "effect/ui/kit";

import { renderView } from "../../../test/support/render.ts";
import { serve } from "../../../test/support/golden.ts";
import { kitFor } from "../../components/ui/kit.ts";
import { TrackOverflow } from "../../components/ui/TrackOverflow.ts";
import { parseSitePath } from "../../contracts.ts";
import { DOCS_CATALOG } from "../../content/docs/index.ts";
import { downloadsMarkdown } from "../../content/agent/pages.ts";
import { FACTS, fmt, type ChannelId, type VisitorOs } from "../../facts.ts";
import { AppRoute } from "../../routes.ts";
import { SPECS } from "../../figures/specs.gen.ts";
import { DOWNLOADS, INSTALL_TABS, channelAnchor, exampleHref, exampleName, plain } from "./copy.ts";
import { DetectInstallTab, InstallMethodTabs, InstallMethodTabsMessage, RememberInstallTab } from "./InstallMethodTabs.ts";
import { INSTALL_TABS_ID, NEUTRAL_INSTALL_TAB, noteNodesWith, notePlain } from "./installTabs.ts";
import { detectOs, type OsProbe } from "./os.ts";
import { Page } from "./page.ts";

// ---------------------------------------------------------------------------------------------
// The rendered markup as nested elements (tag, attributes, text), the shape every test below walks
// ---------------------------------------------------------------------------------------------

interface TextNode {
  readonly kind: "text";
  readonly text: string;
}
interface ElementNode {
  readonly kind: "el";
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: Array<MarkupNode>;
}
type MarkupNode = TextNode | ElementNode;

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const decode = (text: string): string =>
  text.replace(/&(?:lt|gt|quot|#39|amp);/g, (entity) => ({ "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&amp;": "&" })[entity] ?? entity);

/** The server's markup (well formed) as nested elements under a `#root` element. */
const parseMarkup = (html: string): ElementNode => {
  const root: ElementNode = { kind: "el", tag: "#root", attrs: {}, children: [] };
  const open: Array<ElementNode> = [root];
  const token = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'>/=]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g;
  for (const match of html.matchAll(token)) {
    const parent = open[open.length - 1]!;
    if (match[5] !== undefined) parent.children.push({ kind: "text", text: decode(match[5]) });
    else if (match[1] !== undefined) {
      const closed = open.pop();
      if (closed?.tag !== match[1]) throw new Error(`[test] </${match[1]}> closes <${closed?.tag}>`);
    } else if (match[2] !== undefined) {
      const attrs: Record<string, string> = {};
      for (const attribute of (match[3] ?? "").matchAll(/([^\s"'>/=]+)(?:="([^"]*)")?/g)) attrs[attribute[1]!] = decode(attribute[2] ?? "");
      const node: ElementNode = { kind: "el", tag: match[2], attrs, children: [] };
      parent.children.push(node);
      if (match[4] !== "/" && !VOID.has(match[2])) open.push(node);
    }
  }
  if (open.length !== 1) throw new Error(`[test] <${open[open.length - 1]!.tag}> is never closed`);
  return root;
};

const elements = (root: MarkupNode): ElementNode[] => {
  const out: ElementNode[] = [];
  const visit = (node: MarkupNode): void => {
    if (node.kind === "text") return;
    out.push(node);
    node.children.forEach(visit);
  };
  visit(root);
  return out;
};
const textOf = (node: MarkupNode): string => (node.kind === "text" ? node.text : node.children.map(textOf).join(""));
const hasClass = (node: ElementNode, name: string): boolean => (node.attrs.class ?? "").split(/\s+/).includes(name);

const withoutComments = (html: string): string => html.replace(/<!--[\s\S]*?-->/g, "");

/** The page as the server renders it: Shell selected, no visitor known. */
const rendered = await Effect.runPromise(HtmlServer.renderToHtml(Page, { route: Option.getOrThrow(AppRoute.parse("/downloads")), origin: "https://tiger-tla.test" }));
if (rendered.failures.length > 0) throw new Error(`[test] /downloads failed on the server: ${JSON.stringify(rendered.failures)}`);
const HTML = withoutComments(rendered.html);
const edge = parseMarkup(HTML);
const ALL = elements(edge).slice(1);

/** The install tabs alone, as the browser draws them once it knows the visitor's tab. */
const tabsRendered = async (initialTab: ChannelId): Promise<string> => {
  const result = await Effect.runPromise(HtmlServer.renderToHtml(InstallMethodTabs, { initialTab: initialTab as never }));
  if (result.failures.length > 0) throw new Error(`[test] the install tabs failed on the server: ${JSON.stringify(result.failures)}`);
  return withoutComments(result.html);
};
const CLIENT_HTML = await tabsRendered("homebrew");
const client = parseMarkup(CLIENT_HTML);
const pending = FACTS.channels.filter((channel) => channel.status === "pending");
const live = fmt.liveChannels();

const tabsOf = (root: ElementNode): ElementNode[] => elements(root).filter((node) => node.attrs.role === "tab");
const panelsOf = (root: ElementNode): ElementNode[] => elements(root).filter((node) => node.attrs.role === "tabpanel");
const selectedOf = (root: ElementNode): ReadonlyArray<string> => tabsOf(root).filter((tab) => tab.attrs["aria-selected"] === "true").map((tab) => textOf(tab));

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

  test("every live command is a command row whose copy button is labelled with, and sits beside, exactly that command", () => {
    const rows = ALL.filter((node) => hasClass(node, "ui-cmd"));
    const rowOf = (command: string): ElementNode | undefined =>
      rows.find((row) => elements(row).some((node) => node.tag === "button" && node.attrs["aria-label"] === `Copy command: ${command}`));
    for (const channel of live) {
      for (const command of channel.commands) {
        const row = rowOf(command);
        expect({ command, row: row !== undefined }).toEqual({ command, row: true });
        expect(textOf(elements(row!).find((node) => node.tag === "code")!)).toBe(command);
      }
      if (channel.snippet !== undefined) expect(ALL.some((node) => node.tag === "button" && node.attrs["aria-label"] === `Copy ${channel.snippet?.title}`)).toBe(true);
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
    const tabs = textOf(elements(edge).find((node) => node.attrs.id === INSTALL_TABS_ID)!);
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
  const outputs = async (): Promise<ReadonlyArray<readonly [string, string]>> => [
    ["edge HTML", HTML],
    ["client install tabs HTML", CLIENT_HTML],
    ["served /", (await serve("/")).html],
    ["served /downloads", (await serve("/downloads")).html],
    ["/downloads.md", downloadsMarkdown("https://tiger-tla.test")],
  ];

  test("at least one channel is pending (PyPI) and it is nowhere: no command, no link, no tab", async () => {
    expect(pending.map((channel) => channel.id)).toContain("pypi");
    const all = await outputs();
    for (const channel of pending) {
      const needles = [...channel.commands, ...channel.links.map((link) => link.url), ...(channel.snippet === undefined ? [] : [channel.snippet.code])];
      for (const [name, text] of all) {
        for (const needle of needles) expect({ name, needle, found: text.includes(needle) }).toEqual({ name, needle, found: false });
      }
      expect(fmt.installTabs().some((tab) => tab.id === channel.id)).toBe(false);
      expect(fmt.installers().some((installer) => installer.id === channel.id)).toBe(false);
    }
  });

  test("the `ttla` npm package (not ours) is never written as an npx command", async () => {
    const wrong = new RegExp(`\\bnpx\\s+(-y\\s+)?${FACTS.binary}\\b`);
    for (const [name, text] of await outputs()) expect({ name, wrong: wrong.test(text) }).toEqual({ name, wrong: false });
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
  const root = elements(edge).find((node) => node.attrs.id === INSTALL_TABS_ID)!;

  test("labelled \"Install method\", in COPY.md's order, built from live channels only", () => {
    const list = elements(edge).find((node) => node.attrs.role === "tablist");
    expect(list?.attrs["aria-label"]).toBe(INSTALL_TABS.label);
    expect(tabsOf(edge).map((tab) => textOf(tab))).toEqual(["Homebrew", "Shell", "PowerShell", "npm", "Nix", "MCP", "WASM SDK"]);
    expect(root.tag).toBe("div");
  });

  test("every panel reserves the tallest one's height: the kit's equal-height tabs", () => {
    expect(hasClass(root, "ui-tabs--equal")).toBe(true);
    expect(root.attrs["data-tabs"]).toBe("static");
  });

  test("the Worker's page selects the neutral tab (Shell); the visitor's comes in the browser", async () => {
    expect(NEUTRAL_INSTALL_TAB).toBe("shell");
    const served = (await serve("/downloads")).html;
    expect([...served.matchAll(/<button[^>]*role="tab"[^>]*aria-selected="true"[^>]*>([^<]+)</g)].map((m) => m[1])).toEqual(["Shell"]);
    expect(selectedOf(edge)).toEqual(["Shell"]);
    expect(selectedOf(client)).toEqual(["Homebrew"]);
  });

  test("the served page is the Effect UI page: kit tabs, copy buttons as components, no actions", async () => {
    const served = (await serve("/downloads")).html;
    expect(served).not.toContain("data-action=");
    const copies = [...served.matchAll(/<button class="ui-copy" aria-label="[^"]+" type="button">/g)].length;
    expect(copies).toBe([...HTML.matchAll(/class="ui-copy"/g)].length);
    expect(served).toContain('data-tabs="static"');
    expect(served).not.toMatch(/role="tabpanel"[^>]* inert/);
  });

  test("one tab stop: only the selected tab is tabbable; every panel is a focusable tabpanel", async () => {
    const npm = parseMarkup(await tabsRendered("npm"));
    expect(tabsOf(npm).map((tab) => tab.attrs.tabindex)).toEqual(["-1", "-1", "-1", "0", "-1", "-1", "-1"]);
    const panels = panelsOf(npm);
    expect(panels.length).toBe(7);
    const shown = panels.filter((panel) => panel.attrs.hidden === undefined);
    expect(shown.length).toBe(1);
    expect(shown[0]!.attrs["aria-labelledby"]).toBe(tabsOf(npm).find((tab) => tab.attrs["aria-selected"] === "true")!.attrs.id);
    for (const panel of panels) expect(panel.attrs.tabindex).toBe("0");
  });

  test("a selection moves the Model, and the tab row follows it (a scene)", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(InstallMethodTabs, { initialTab: "shell" });
      scene
        .expectMount(TrackOverflow({ region: false }))
        .expectExact(DetectInstallTab.make())
        .resolve(DetectInstallTab, InstallMethodTabsMessage.DetectedInstallTab({ tab: "shell" }))
        .expect(HtmlLocator.role("tab", { name: "Shell" })).toHaveAttribute("aria-selected", "true")
        // A scene runs no kit child's update: the kit's Selected stands in for the click (Tabs.test.ts covers the click).
        .childEmit(KitTabs, INSTALL_TABS_ID, TabsEvents.Selected({ value: "npm", activationDirection: "none" }))
        .expectExact(RememberInstallTab.make({ tab: "npm" }))
        .expect(HtmlLocator.role("tab", { name: "npm" })).toHaveAttribute("aria-selected", "true")
        .expect(HtmlLocator.role("tab", { name: "Shell" })).toHaveAttribute("aria-selected", "false")
        .resolve(RememberInstallTab, InstallMethodTabsMessage.CompletedRememberInstallTab());
    }).pipe(Effect.scoped, Effect.runPromise));

  test("a pending or unknown tab cannot be selected", async () => {
    // The component's props are the live install tabs: PyPI and the release archives are not among them.
    expect(fmt.installTabs().map((tab) => tab.id)).not.toContain("pypi");
    expect(fmt.installTabs().map((tab) => tab.id)).not.toContain("release");
    await expect(tabsRendered("pypi")).rejects.toThrow();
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

  test("a command that names a spec file uses the placeholder", () => {
    for (const tab of fmt.installTabs()) {
      for (const command of tab.commands) if (/\.tla\b/.test(command)) expect(command).toContain(INSTALL_TABS.placeholder);
    }
  });

  test("each install tab ends with its next step: run the example, then the two files; the WASM SDK and MCP tabs do not", () => {
    const channels = fmt.installTabs();
    const panels = panelsOf(edge);
    expect(panels.length).toBe(channels.length);
    const next: Record<string, string | null> = {};
    panels.forEach((panel, index) => {
      const step = elements(panel).find((node) => hasClass(node, "dl-next"));
      next[channels[index]!.id] = step === undefined ? null : textOf(elements(step).find((node) => node.tag === "code")!);
      if (step !== undefined) {
        expect(textOf(step)).toContain(INSTALL_TABS.nextStep);
        expect(elements(step).filter((node) => node.tag === "a").map((node) => node.attrs.href)).toEqual([exampleHref("tla"), exampleHref("cfg")]);
      }
    });
    const npx = channels.find((tab) => tab.id === "npm")!.commands[0]!;
    const nix = channels.find((tab) => tab.id === "nix")!.commands[0]!;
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
  test("backticks become inline code, [label](href) a link, the rest stays text", async () => {
    const html = await renderView((h) => {
      const k = kitFor(h);
      return k.small(noteNodesWith(k, "Puts `ttla` in `~/.local/bin`. See [the page](/downloads#channel-mcp)."));
    });
    expect(html).toContain('<code class="ui-inline-code">ttla</code>');
    expect(html).toContain('<a class="ui-link" href="/downloads#channel-mcp">the page</a>');
    expect(notePlain("Puts `ttla` in [here](/x).")).toBe("Puts ttla in here.");
    // The view's own failure is reported as a render failure; the helper's message is read where it throws.
    let thrown: unknown;
    await renderView((h) => {
      const k = kitFor(h);
      try {
        noteNodesWith(k, "an `unclosed mark");
      } catch (error) {
        thrown = error;
      }
      return k.small([]);
    });
    expect(String(thrown)).toMatch(/unbalanced/);
  });

  test("every note parses", async () => {
    const notes = FACTS.channels.flatMap((channel) => [channel.note, channel.tab?.note]).filter((note): note is string => note !== undefined);
    expect(notes.length).toBeGreaterThan(0);
    await renderView((h) => {
      const k = kitFor(h);
      return k.small(notes.flatMap((note) => noteNodesWith(k, note)));
    });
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
