#!/usr/bin/env bun
/**
 * Checks every distribution channel in FACTS.channels (src/facts.ts) against the real world and
 * prints a table. Run it before a deploy; it makes network requests (and runs the npm launcher),
 * so it is NOT part of `bun test`:
 *
 *   cd site && bun scripts/check-channels.ts             # registries, GitHub, links, MCP and LSP probes
 *   cd site && bun scripts/check-channels.ts --no-probe  # skip the two `npx` probes
 *
 * What it asks: the npm registry (both packages, and `ttla`, which must never be written as a
 * command), the PyPI JSON API, the tap's formula version, both installer URLs, the latest GitHub
 * release tag and its asset names against FACTS.platforms, the official MCP registry, the
 * Action's default `version` at the release tag, the flake, the skill file, every external link of
 * a live channel, and `ttla mcp` / `ttla lsp` through the launcher.
 *
 * Exit 1 when a channel marked live is not live (or no longer serves FACTS.version), or when a
 * channel marked pending has gone live (flip it to "live" in src/facts.ts), or when something new
 * appeared that the site should list. Exit 2 when a check could not run (network error, rate
 * limit): then the answer is unknown, not fine. Requests carry one header, a generic User-Agent.
 */
import { FACTS, fmt, type Channel, type ChannelId } from "../src/facts.ts";

const USER_AGENT = "channel-check/1";
const SITE_ORIGIN = process.env.SITE_ORIGIN ?? "https://tiger-tla.dev";
const PROBE = !process.argv.includes("--no-probe");
const VERSION = FACTS.version;
const TAG = `v${VERSION}`;
const REPO = FACTS.repo.slug;
const RAW = (ref: string, path: string): string => `https://raw.githubusercontent.com/${REPO}/${ref}/${path}`;

/** live: answers and serves FACTS.version. absent: not published. drift: answers, but not what FACTS says. error: the check itself failed. */
type State = "live" | "absent" | "drift" | "error";

interface Finding {
  readonly state: State;
  readonly detail: string;
}

interface Row {
  readonly name: string;
  readonly expected: "live" | "pending" | "watch";
  readonly finding: Finding;
  /** OK, FAIL, PENDING, NOTE, ERROR */
  readonly verdict: "OK" | "FAIL" | "PENDING" | "NOTE" | "ERROR";
}

// ---------------------------------------------------------------------------------------------
// HTTP (one generic header; no token, no cookie)
// ---------------------------------------------------------------------------------------------

interface Fetched {
  readonly status: number;
  readonly text: string;
  readonly location: string | null;
}

const get = async (url: string, redirect: "follow" | "manual" = "follow"): Promise<Fetched> => {
  const response = await fetch(url, { headers: { "user-agent": USER_AGENT }, redirect, signal: AbortSignal.timeout(30_000) });
  return { status: response.status, text: await response.text(), location: response.headers.get("location") };
};

const errorFinding = (what: string, error: unknown): Finding => ({
  state: "error",
  detail: `${what}: ${error instanceof Error ? error.message : String(error)}`,
});

/** 200 is live, 404 is absent, anything else is an error (a 403 or 429 tells us nothing). */
const exists = async (url: string): Promise<Finding & { readonly body: string }> => {
  try {
    const response = await get(url);
    if (response.status === 200) return { state: "live", detail: `200 ${url}`, body: response.text };
    if (response.status === 404) return { state: "absent", detail: `404 ${url}`, body: "" };
    return { state: "error", detail: `HTTP ${response.status} ${url}`, body: "" };
  } catch (error) {
    return { ...errorFinding(url, error), body: "" };
  }
};

const npmLatest = async (name: string): Promise<Finding & { readonly bin: ReadonlyArray<string> }> => {
  const found = await exists(`https://registry.npmjs.org/${name.replace("/", "%2F")}/latest`);
  if (found.state !== "live") return { ...found, bin: [] };
  const json = JSON.parse(found.body) as { version?: string; bin?: Record<string, string> | string };
  const bin = typeof json.bin === "string" ? [name] : Object.keys(json.bin ?? {});
  const detail = `npm ${name}@${json.version ?? "?"}${bin.length > 0 ? ` (bin: ${bin.join(", ")})` : ""}`;
  return { state: json.version === VERSION ? "live" : "drift", detail, bin };
};

// ---------------------------------------------------------------------------------------------
// Probes: run the launcher and talk to the server it starts
// ---------------------------------------------------------------------------------------------

const PROBE_MS = 180_000;

/** Starts `npx -y tiger-tla@<version> <sub>`, writes `frames`, resolves with stdout once `done(stdout)` holds. */
const launch = async (sub: string, frames: ReadonlyArray<string>, done: (stdout: string) => boolean): Promise<string> => {
  const child = Bun.spawn(["npx", "-y", `${FACTS.sdk.cliNpmPackage}@${VERSION}`, sub], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  for (const frame of frames) child.stdin.write(frame);
  child.stdin.flush();
  const decoder = new TextDecoder();
  let out = "";
  const reader = child.stdout.getReader();
  const timer = setTimeout(() => child.kill(), PROBE_MS);
  try {
    while (!done(out)) {
      const chunk = await reader.read();
      if (chunk.done) break;
      out += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    clearTimeout(timer);
    child.stdin.end();
    child.kill();
  }
  if (!done(out)) {
    const stderr = await new Response(child.stderr).text();
    throw new Error(`no answer from \`${sub}\` within ${PROBE_MS / 1000} s; stderr: ${stderr.trim().slice(0, 300) || "(empty)"}`);
  }
  return out;
};

const probeMcp = async (): Promise<Finding> => {
  const rpc = (id: number | null, method: string, params: unknown): string =>
    `${JSON.stringify({ jsonrpc: "2.0", ...(id === null ? {} : { id }), method, params })}\n`;
  try {
    const out = await launch(
      "mcp",
      [
        rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "channel-check", version: "1" } }),
        rpc(null, "notifications/initialized", {}),
        rpc(2, "tools/list", {}),
      ],
      (text) => text.split("\n").some((line) => line.includes('"id":2')),
    );
    const replies = out.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as { id?: number; result?: { tools?: ReadonlyArray<{ name: string }>; serverInfo?: { version?: string } } });
    const init = replies.find((reply) => reply.id === 1);
    const tools = replies.find((reply) => reply.id === 2)?.result?.tools ?? [];
    const names = tools.map((tool) => tool.name);
    const same = names.length === FACTS.mcp.tools && FACTS.mcp.toolNames.every((name) => names.includes(name));
    return {
      state: init?.result === undefined ? "error" : same ? "live" : "drift",
      detail: `initialize ok (server ${init?.result?.serverInfo?.version ?? "?"}), tools/list: ${names.length} tools${same ? "" : ` (FACTS.mcp says ${FACTS.mcp.tools}: ${FACTS.mcp.toolNames.join(", ")})`}`,
    };
  } catch (error) {
    return errorFinding("npx … mcp", error);
  }
};

const probeLsp = async (): Promise<Finding> => {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { processId: null, rootUri: null, capabilities: {} } });
  try {
    const out = await launch("lsp", [`Content-Length: ${new TextEncoder().encode(body).length}\r\n\r\n${body}`], (text) => /"id":\s*1\b[\s\S]*\}\s*$/.test(text) || text.includes('"capabilities"'));
    const json = out.slice(out.indexOf("{"));
    const reply = JSON.parse(json.slice(0, json.lastIndexOf("}") + 1)) as { result?: { capabilities?: Record<string, unknown> } };
    const capabilities = Object.keys(reply.result?.capabilities ?? {});
    return capabilities.length > 0
      ? { state: "live", detail: `initialize ok: ${capabilities.length} capabilities (${capabilities.slice(0, 4).join(", ")}, …)` }
      : { state: "error", detail: `initialize answered without capabilities: ${out.slice(0, 200)}` };
  } catch (error) {
    return errorFinding("npx … lsp", error);
  }
};

// ---------------------------------------------------------------------------------------------
// One check per channel
// ---------------------------------------------------------------------------------------------

/** "voiys/homebrew-tap" and "tiger-tla" from the channel's link and its `brew install` command. */
const tapAndFormula = (channel: Channel): { readonly tap: string; readonly formula: string } => {
  const link = channel.links[0]?.url;
  const formula = channel.commands[0]?.split("/").pop();
  if (link === undefined || formula === undefined) throw new Error("check-channels: the homebrew channel needs a tap link and a command");
  return { tap: new URL(link).pathname.slice(1), formula };
};

interface Release {
  readonly tag_name: string;
  readonly assets: ReadonlyArray<{ readonly name: string }>;
}

let releaseOnce: Promise<Finding & { readonly assets: ReadonlyArray<string> }> | undefined;
const latestRelease = (): Promise<Finding & { readonly assets: ReadonlyArray<string> }> => {
  releaseOnce ??= (async () => {
    const found = await exists(`https://api.github.com/repos/${REPO}/releases/latest`);
    if (found.state !== "live") return { ...found, assets: [] };
    const release = JSON.parse(found.body) as Release;
    const assets = release.assets.map((asset) => asset.name).sort();
    const expected: ReadonlyArray<string> = [...FACTS.platforms.releases.map((r) => r.asset), ...FACTS.platforms.libraryArchives.map((r) => r.asset), FACTS.platforms.checksums].sort();
    const missing = expected.filter((name) => !assets.includes(name));
    const extra = assets.filter((name) => !expected.includes(name));
    const same = release.tag_name === TAG && missing.length === 0 && extra.length === 0;
    const detail = `latest ${release.tag_name}, ${assets.length} assets${missing.length > 0 ? `; missing: ${missing.join(", ")}` : ""}${extra.length > 0 ? `; not in FACTS.platforms: ${extra.join(", ")}` : ""}`;
    return { state: same ? "live" : "drift", detail, assets };
  })();
  return releaseOnce;
};

const CHECKS: Readonly<Record<ChannelId, (channel: Channel) => Promise<Finding>>> = {
  homebrew: async (channel) => {
    const { tap, formula } = tapAndFormula(channel);
    const found = await exists(`https://raw.githubusercontent.com/${tap}/main/Formula/${formula}.rb`);
    if (found.state !== "live") return found;
    const version = /^\s*version\s+"([^"]+)"/m.exec(found.body)?.[1] ?? "?";
    return { state: version === VERSION ? "live" : "drift", detail: `${tap} Formula/${formula}.rb version ${version}` };
  },
  shell: async () => exists(FACTS.installScripts.sh),
  powershell: async () => exists(FACTS.installScripts.ps1),
  npm: async () => {
    const found = await npmLatest(FACTS.sdk.cliNpmPackage);
    if (found.state === "live" && !found.bin.includes(FACTS.binary)) return { state: "drift", detail: `${found.detail}: no \`${FACTS.binary}\` bin` };
    return found;
  },
  nix: async () => exists(RAW("main", "flake.nix")),
  pypi: async () => {
    const found = await exists(`https://pypi.org/pypi/${FACTS.sdk.cliNpmPackage}/json`);
    if (found.state !== "live") return found;
    const version = (JSON.parse(found.body) as { info?: { version?: string } }).info?.version ?? "?";
    return { state: version === VERSION ? "live" : "drift", detail: `PyPI ${FACTS.sdk.cliNpmPackage} ${version}` };
  },
  release: async () => latestRelease(),
  source: async () => {
    const found = await exists(RAW(TAG, "build.zig.zon"));
    if (found.state !== "live") return found;
    const version = /\.version\s*=\s*"([^"]+)"/.exec(found.body)?.[1] ?? "?";
    const zig = /\.minimum_zig_version\s*=\s*"([^"]+)"/.exec(found.body)?.[1] ?? "?";
    const same = version === VERSION && zig === FACTS.zig;
    return { state: same ? "live" : "drift", detail: `build.zig.zon at ${TAG}: version ${version}, minimum Zig ${zig}` };
  },
  "js-sdk": async () => npmLatest(FACTS.sdk.npmPackage),
  "native-sdk": async () => {
    const release = await latestRelease();
    const native = FACTS.platforms.releases.filter((r) => !r.asset.includes("wasm32")).map((r) => r.asset);
    const present = native.filter((asset) => release.assets.includes(asset));
    if (release.state === "error") return release;
    return present.length === native.length
      ? { state: "live", detail: `${present.length} native archives in ${TAG} (their lib/ and include/ contents: see the native-sdk entry in src/facts.ts)` }
      : { state: "drift", detail: `native archives missing from the release: ${native.filter((a) => !present.includes(a)).join(", ")}` };
  },
  action: async () => {
    const found = await exists(RAW(TAG, "action.yml"));
    if (found.state !== "live") return found;
    const fallback = /^\s{2}version:\s*\n(?:\s{4}.*\n)*?\s{4}default:\s*'?([^'\n]+)'?/m.exec(found.body)?.[1] ?? "?";
    const pinned = fmt.actionSnippet().includes(`version: ${FACTS.install.actionVersionInput}`);
    const note = fallback === FACTS.install.actionVersionInput ? "; the default now matches, the snippet's `with: version:` could go" : "; the snippet sets `with: version:`";
    return { state: pinned ? "live" : "drift", detail: `action.yml at ${TAG}: default version ${fallback}${note}` };
  },
  mcp: async () => {
    const npm = await npmLatest(FACTS.sdk.cliNpmPackage);
    if (npm.state !== "live" || !PROBE) return { ...npm, detail: `${npm.detail}${PROBE ? "" : " (probe skipped: --no-probe)"}` };
    return probeMcp();
  },
  skill: async () => {
    const file = await exists(RAW("main", "skills/tiger-tla/SKILL.md"));
    if (file.state !== "live") return file;
    const cli = await exists("https://registry.npmjs.org/skills/latest");
    if (cli.state !== "live") return { state: cli.state === "absent" ? "drift" : "error", detail: `skills/tiger-tla/SKILL.md 200; npm \`skills\`: ${cli.detail}` };
    return { state: "live", detail: "skills/tiger-tla/SKILL.md 200; npm `skills` CLI published (the add itself was not run)" };
  },
  editor: async () => {
    if (!PROBE) return { state: "live", detail: "ships in the binary (probe skipped: --no-probe)" };
    return probeLsp();
  },
};

/** External links of a live channel. npm and PyPI pages are behind a bot wall (403), so their registries answered above. */
const checkLinks = async (channel: Channel): Promise<Finding | null> => {
  const external = channel.links.filter((link) => /^https?:/.test(link.url) && !/\/\/(www\.npmjs\.com|pypi\.org)\//.test(link.url));
  if (external.length === 0) return null;
  const results = await Promise.all(external.map(async (link) => ({ link, found: await exists(link.url) })));
  const bad = results.filter((result) => result.found.state !== "live");
  if (bad.length === 0) return { state: "live", detail: external.map((link) => link.label).join(", ") + ": 200" };
  return { state: bad.some((b) => b.found.state === "error") ? "error" : "drift", detail: bad.map((b) => `${b.link.label}: ${b.found.detail}`).join("; ") };
};

// ---------------------------------------------------------------------------------------------
// Watched: not channels, but the site depends on their state
// ---------------------------------------------------------------------------------------------

const watched = async (): Promise<ReadonlyArray<Row>> => {
  const rows: Row[] = [];
  const ttla = await exists(`https://registry.npmjs.org/${FACTS.binary}`);
  rows.push({
    name: `npm \`${FACTS.binary}\``,
    expected: "watch",
    finding: ttla,
    // Someone else's package if it ever appears: the site keeps writing `npx tiger-tla`.
    verdict: ttla.state === "error" ? "ERROR" : "NOTE",
  });
  const registry = await (async (): Promise<Finding> => {
    try {
      const response = await get(`https://registry.modelcontextprotocol.io/v0.1/servers?search=${encodeURIComponent(FACTS.sdk.cliNpmPackage)}`);
      if (response.status !== 200) return { state: "error", detail: `MCP registry HTTP ${response.status}` };
      const servers = (JSON.parse(response.text) as { servers?: ReadonlyArray<{ server?: { name?: string } }> }).servers ?? [];
      return servers.length === 0
        ? { state: "absent", detail: "official MCP registry: 0 results" }
        : { state: "live", detail: `official MCP registry lists: ${servers.map((s) => s.server?.name ?? "?").join(", ")}; add it to FACTS.channels` };
    } catch (error) {
      return errorFinding("MCP registry", error);
    }
  })();
  rows.push({ name: "MCP registry listing", expected: "watch", finding: registry, verdict: registry.state === "error" ? "ERROR" : registry.state === "live" ? "FAIL" : "NOTE" });
  for (const [path, target] of [["/install.sh", FACTS.installScripts.sh], ["/install.ps1", FACTS.installScripts.ps1]] as const) {
    const url = `${SITE_ORIGIN}${path}`;
    const finding = await (async (): Promise<Finding> => {
      try {
        const response = await get(url, "manual");
        if (response.status === 302 && response.location === target) return { state: "live", detail: `302 -> ${target}` };
        if (response.status === 404) return { state: "absent", detail: "404 (expected until a deploy ships the redirect)" };
        return { state: "drift", detail: `HTTP ${response.status}${response.location === null ? "" : ` -> ${response.location}`}` };
      } catch (error) {
        return errorFinding(url, error);
      }
    })();
    rows.push({ name: `${SITE_ORIGIN.replace(/^https?:\/\//, "")}${path}`, expected: "watch", finding, verdict: finding.state === "error" ? "ERROR" : finding.state === "drift" ? "FAIL" : "NOTE" });
  }
  return rows;
};

// ---------------------------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------------------------

const verdictFor = (channel: Channel, finding: Finding): Row["verdict"] => {
  if (finding.state === "error") return "ERROR";
  if (channel.status === "live") return finding.state === "live" ? "OK" : "FAIL";
  return finding.state === "absent" ? "PENDING" : "FAIL";
};

const run = async (): Promise<number> => {
  const channels = FACTS.channels;
  // Network checks in parallel; the two launcher probes one after the other (they share npx's cache).
  const probed: ReadonlySet<ChannelId> = new Set(["mcp", "editor"]);
  const quick = await Promise.all(channels.filter((c) => !probed.has(c.id)).map(async (channel) => [channel.id, await CHECKS[channel.id](channel)] as const));
  const slow: Array<readonly [ChannelId, Finding]> = [];
  for (const channel of channels.filter((c) => probed.has(c.id))) slow.push([channel.id, await CHECKS[channel.id](channel)]);
  const findings = new Map<ChannelId, Finding>([...quick, ...slow]);

  const rows: Row[] = [];
  for (const channel of channels) {
    const finding = findings.get(channel.id);
    if (finding === undefined) throw new Error(`check-channels: no finding for ${channel.id}`);
    rows.push({ name: `${channel.label} (${channel.id})`, expected: channel.status, finding, verdict: verdictFor(channel, finding) });
    const links = channel.status === "live" ? await checkLinks(channel) : null;
    if (links !== null) {
      rows.push({ name: `  links`, expected: "live", finding: links, verdict: links.state === "error" ? "ERROR" : links.state === "live" ? "OK" : "FAIL" });
    }
  }
  rows.push(...(await watched()));

  const width = (pick: (row: Row) => string, title: string): number => Math.max(title.length, ...rows.map((row) => pick(row).length));
  const cols = [
    { title: "channel", pick: (row: Row) => row.name },
    { title: "marked", pick: (row: Row) => row.expected },
    { title: "found", pick: (row: Row) => row.finding.state },
    { title: "verdict", pick: (row: Row) => row.verdict },
  ] as const;
  const widths = cols.map((col) => width(col.pick, col.title));
  const line = (cells: ReadonlyArray<string>, rest: string): string => `${cells.map((cell, i) => cell.padEnd(widths[i] ?? 0)).join("  ")}  ${rest}`;
  console.log(`check-channels: FACTS.version ${VERSION}, ${new Date().toISOString().slice(0, 10)}${PROBE ? "" : " (--no-probe)"}\n`);
  console.log(line(cols.map((col) => col.title), "detail"));
  console.log(line(widths.map((w) => "-".repeat(w)), "------"));
  for (const row of rows) console.log(line(cols.map((col) => col.pick(row)), row.finding.detail));

  const fails = rows.filter((row) => row.verdict === "FAIL");
  const errors = rows.filter((row) => row.verdict === "ERROR");
  console.log("");
  if (fails.length > 0) {
    console.log(`FAIL: ${fails.length}. A live channel that is not live, a version that drifted from FACTS, or a pending one that went live (flip its status in src/facts.ts).`);
    return 1;
  }
  if (errors.length > 0) {
    console.log(`ERROR: ${errors.length} check(s) could not run; the state of those channels is unknown.`);
    return 2;
  }
  console.log("OK: every live channel answers with the current version; every pending one is still unpublished.");
  return 0;
};

process.exit(await run());
