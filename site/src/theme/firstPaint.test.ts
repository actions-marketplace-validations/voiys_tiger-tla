/**
 * index.html's first-paint script cannot import the site's modules (it runs before any loads), so it repeats
 * two rules: the theme (theme.ts `firstPaintTheme`) and the shortcut keys (ui/platform.ts `usesAppleKeys`).
 * This runs the script itself over every case and checks it against both.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { THEME_STORAGE_KEY } from "../contracts.ts";
import { usesAppleKeys, type PlatformProbe } from "../ui/platform.ts";
import { firstPaintTheme } from "./theme.ts";

const INDEX_HTML = readFileSync(path.join(import.meta.dir, "../../index.html"), "utf8");

/** The inline script in the head: the one `<script>` with no `src`. */
const firstPaintScript = (): string => {
  const inline = [...INDEX_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  if (inline.length !== 1 || inline[0]?.[1] === undefined) throw new Error(`index.html has ${inline.length} inline scripts, expected the first-paint one`);
  return inline[0][1];
};

interface FakeMeta {
  readonly media: string;
  attached: boolean;
  mediaKept: boolean;
}

interface Case {
  readonly stored: string | null | "throws";
  readonly served: string | undefined;
  readonly systemDark: boolean;
  readonly probe: PlatformProbe;
}

/** Runs the script with a fake document, storage, media query and navigator; returns what it set. */
const runScript = (c: Case) => {
  const dataset: Record<string, string | undefined> = c.served === undefined ? {} : { theme: c.served };
  const metas: Array<FakeMeta> = [
    { media: "(prefers-color-scheme: light)", attached: true, mediaKept: true },
    { media: "(prefers-color-scheme: dark)", attached: true, mediaKept: true },
  ];
  const document = {
    documentElement: { dataset },
    querySelectorAll: (selector: string) => {
      if (selector !== 'meta[name="theme-color"]') throw new Error(`unexpected selector ${selector}`);
      return metas.map((meta) => ({
        getAttribute: (name: string) => (name === "media" && meta.mediaKept ? meta.media : null),
        removeAttribute: (name: string) => {
          if (name === "media") meta.mediaKept = false;
        },
        remove: () => {
          meta.attached = false;
        },
      }));
    },
  };
  const localStorage = {
    getItem: (key: string) => {
      if (c.stored === "throws") throw new Error("storage blocked");
      return key === THEME_STORAGE_KEY ? c.stored : null;
    },
  };
  const matchMedia = (query: string) => ({ matches: query === "(prefers-color-scheme: dark)" && c.systemDark });
  const warnings: Array<unknown> = [];
  const console = { warn: (...args: ReadonlyArray<unknown>) => warnings.push(args) };
  new Function("document", "localStorage", "matchMedia", "navigator", "console", firstPaintScript())(document, localStorage, matchMedia, c.probe, console);
  return { theme: dataset.theme, keys: dataset.keys, metas, warnings };
};

const STORED = [null, "light", "dark", "sepia", "throws"] as const;
const SERVED = [undefined, "light", "dark", "auto"] as const;
const PROBES: ReadonlyArray<PlatformProbe> = [
  { userAgentData: { platform: "macOS" }, platform: "MacIntel" },
  { userAgentData: { platform: "" }, platform: "MacIntel" },
  { userAgentData: { platform: "Windows" }, platform: "Win32" },
  { platform: "iPhone" },
  { platform: "Linux x86_64" },
  {},
];

describe("index.html's first-paint script", () => {
  test("sets the theme by firstPaintTheme and the keys by usesAppleKeys, in every case", () => {
    for (const stored of STORED)
      for (const served of SERVED)
        for (const systemDark of [false, true])
          for (const probe of PROBES) {
            const c: Case = { stored, served, systemDark, probe };
            const got = runScript(c);
            const theme = firstPaintTheme(stored === "throws" ? null : stored, served, systemDark);
            expect({ case: c, theme: got.theme, keys: got.keys }).toEqual({ case: c, theme, keys: usesAppleKeys(probe) ? "apple" : "other" });
            // One theme-color stays, the applied theme's, with no media query.
            expect(got.metas.filter((meta) => meta.attached).map((meta) => [meta.media.includes(theme), meta.mediaKept])).toEqual([[true, false]]);
            expect(got.warnings.length).toBe(stored === "throws" ? 1 : 0);
          }
  });
});
