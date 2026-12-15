/**
 * Parses the token blocks in src/tokens.css and checks every text/background
 * pair DESIGN.md requires, in both themes (WCAG 2.x relative luminance).
 * A failure names the pair, the theme, the ratio and the floor.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const CSS = readFileSync(path.join(import.meta.dir, "../tokens.css"), "utf8");
const INDEX_HTML = readFileSync(path.join(import.meta.dir, "../../index.html"), "utf8");

/** The declarations of the first rule whose selector text is exactly `selector`. */
const block = (selector: string, from = 0): Record<string, string> => {
  const start = CSS.indexOf(`${selector} {`, from);
  if (start === -1) throw new Error(`tokens.css has no "${selector} {" block`);
  const open = CSS.indexOf("{", start);
  const close = CSS.indexOf("}", open);
  const out: Record<string, string> = {};
  for (const m of CSS.slice(open + 1, close).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1] ?? ""] = (m[2] ?? "").trim();
  return out;
};

const resolve = (tokens: Record<string, string>, name: string, depth = 0): string => {
  if (depth > 8) throw new Error(`var() cycle at ${name}`);
  const raw = tokens[name];
  if (raw === undefined) throw new Error(`token ${name} is not defined in this theme block`);
  const ref = /^var\((--[a-z0-9-]+)\)$/.exec(raw);
  if (ref !== null) return resolve(tokens, ref[1] ?? "", depth + 1);
  if (!/^#[0-9a-f]{6}$/i.test(raw)) throw new Error(`token ${name} = "${raw}" is not a #rrggbb colour`);
  return raw.toLowerCase();
};

const channel = (value: number): number => {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string): number => {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};
export const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

const LIGHT = block(':root, :root[data-theme="light"]');
const DARK = block(':root[data-theme="dark"]');
const DARK_SYSTEM = block(":root:not([data-theme])");

type Pair = readonly [fg: string, bg: string, floor: number, why: string];

const TEXT = ["--paper", "--panel"] as const;
const PAIRS: ReadonlyArray<Pair> = [
  // Body and muted text: AAA on paper and panel.
  ...TEXT.flatMap((bg): ReadonlyArray<Pair> => [
    ["--ink", bg, 7, "body text"],
    ["--muted", bg, 7, "muted text (DESIGN 2: >= 7:1 on paper AND panel)"],
    ["--faint", bg, 4.5, "faint text"],
    ["--signal", bg, 4.5, "violated text"],
    ["--pass", bg, 4.5, "passed text"],
  ]),
  // Hover and marked rows (panel-2): ink, faint line numbers, the violated flag. Muted never goes here.
  ["--ink", "--panel-2", 7, "text on a hovered or marked row"],
  ["--faint", "--panel-2", 4.5, "line numbers on a marked line"],
  ["--signal", "--panel-2", 4.5, "the violated flag on a violated line"],
  // The ink block.
  ["--on-ink", "--ink", 7, "text on the ink block"],
  ["--on-ink", "--ink-hover", 4.5, "solid button text on hover"],
  // Syntax: >= 4.5 on panel (DESIGN 2) and on panel-2 (marked lines).
  ...(["--syn-keyword", "--syn-string", "--syn-number", "--syn-comment", "--syn-operator", "--syn-name"] as const).flatMap(
    (syn): ReadonlyArray<Pair> => [
      [syn, "--panel", 4.5, "syntax on a code block"],
      [syn, "--panel-2", 4.5, "syntax on a marked line"],
    ],
  ),
  // Meaningful non-text: frame rules, control borders, focus rings, lamps.
  ["--rule", "--paper", 3, "frame rule and control border"],
  ["--rule", "--panel", 3, "rule on panel"],
  ["--focus", "--paper", 3, "focus ring"],
  ["--focus", "--panel", 3, "focus ring on panel"],
  ["--on-ink", "--ink", 3, "focus ring on the ink block"],
  ["--signal-fill", "--paper", 3, "violation lamp"],
  ["--signal-fill", "--panel", 3, "violation lamp on a plate"],
];

const report = (name: string, tokens: Record<string, string>): ReadonlyArray<string> =>
  PAIRS.map(([fg, bg, floor, why]) => {
    const ratio = contrast(resolve(tokens, fg), resolve(tokens, bg));
    return `${name} ${fg} on ${bg}: ${ratio.toFixed(2)} (>= ${floor}, ${why})${ratio + 1e-9 < floor ? "  FAIL" : ""}`;
  });

describe("contrast", () => {
  for (const [name, tokens] of [["light", LIGHT], ["dark", DARK]] as const) {
    test(`${name}: every required pair meets its floor`, () => {
      const lines = report(name, tokens);
      if (process.env.CONTRAST_REPORT === "1") console.log(lines.join("\n"));
      expect(lines.filter((line) => line.endsWith("FAIL"))).toEqual([]);
    });
  }

  test("the no-script dark block (prefers-color-scheme) equals the dark theme", () => {
    expect(DARK_SYSTEM).toEqual(DARK);
  });

  test("DESIGN.md v2 values are used verbatim", () => {
    expect(LIGHT["--muted"]).toBe("#504d45");
    expect(LIGHT["--signal"]).toBe("#b3131f");
    expect(LIGHT["--signal-fill"]).toBe("#d92534");
    expect(DARK["--rule"]).toBe("#c9c5ba");
    expect(DARK["--signal"]).toBe("#ff6b6b"); // lead: #ff7a80 read coral-pink on tags in dark
    expect(DARK["--signal-fill"]).toBe("#e5484d");
  });

  test("index.html's first-paint theme-color values are each theme's --paper", () => {
    const light = /<meta name="theme-color" content="(#[0-9a-f]{6})" media="\(prefers-color-scheme: light\)"/.exec(INDEX_HTML)?.[1];
    const dark = /<meta name="theme-color" content="(#[0-9a-f]{6})" media="\(prefers-color-scheme: dark\)"/.exec(INDEX_HTML)?.[1];
    expect(light).toBe(resolve(LIGHT, "--paper"));
    expect(dark).toBe(resolve(DARK, "--paper"));
  });

  test("the bridge tokens third-party assets read are all defined", () => {
    const names = [
      "--bg", "--text", "--muted", "--line", "--line-strong", "--surface", "--surface-2", "--accent", "--accent-soft", "--focus", "--mono",
      "--font-mono", "--font-sans", "--graph-node", "--graph-node-stroke", "--graph-edge", "--graph-label", "--graph-path",
      "--graph-selected", "--space-1", "--space-2", "--space-3", "--space-4", "--space-5", "--radius-s", "--radius-m", "--ease-out",
      "--dur-fast", "--active-line", "--selection-bg", "--ok", "--err", "--warn",
      "--fig-paper", "--fig-ink", "--fig-rule", "--fig-muted", "--fig-violation", "--fig-pass", "--fig-focus", "--fig-mono",
    ];
    const missing = names.filter((name) => !new RegExp(`\\s${name}\\s*:`).test(CSS));
    expect(missing).toEqual([]);
    expect(CSS).toMatch(/--accent:\s*var\(--ink\)/);
    expect(CSS).toMatch(/--err:\s*var\(--signal\)/);
    expect(CSS).toMatch(/--ok:\s*var\(--pass\)/);
  });
});
