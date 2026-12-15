/**
 * Builds the figure host lab into a static folder, the way the site serves a page:
 *   bun src/figures/__fixtures__/lab/build.ts <out-dir>
 * - index.html: `HtmlServer.renderToHtml(Lab)`, its hosts filled by the Worker's own registry
 *   (src/server/hosts.ts `fillHosts`), then the state script; the page's CSS (tokens + figures) and fonts.
 * - client.js (+ the figures' lazy chunks): the hosts defined, then `HtmlHydrate.hydrate`.
 * - Before the app runs, an inline script keeps the served figure nodes in `window.__served`, so a probe can
 *   tell whether hydration kept them (the same node) or replaced them.
 */
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import { HtmlServer } from "effect/ui/html";

import { fillHosts } from "../../../server/hosts.ts";
import { Lab } from "./Lab.ts";

const out = process.argv[2];
if (!out) throw new Error("usage: bun src/figures/__fixtures__/lab/build.ts <out-dir>");
const SRC = join(import.meta.dir, "..", "..", "..");

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "fonts"), { recursive: true });

const rendered = await Effect.runPromise(HtmlServer.renderToHtml(Lab, {}, { budget: "2 seconds" }));
if (rendered.failures.length > 0) throw new Error(`[lab] the server render failed: ${JSON.stringify(rendered.failures)}`);
const body = fillHosts(rendered.html, {});

const tokens = readFileSync(join(SRC, "tokens.css"), "utf8");
const fonts = [...tokens.matchAll(/url\("\.\/assets\/fonts\/([^"]+)"\)/g)].map((match) => match[1]!);
if (fonts.length === 0) throw new Error("[lab] tokens.css has no ./assets/fonts/ urls");
for (const font of fonts) copyFileSync(join(SRC, "assets", "fonts", font), join(out, "fonts", font));
const layout =
  ".lab{width:min(720px,calc(100% - 32px));margin:32px auto 96px;display:grid;gap:48px}" +
  ".lab-spacer{min-height:1400px}.lab-lesson{aspect-ratio:4/3}.lab-lesson .fig-host{height:100%}" +
  ".fig-root--stage,.fig-root--stage .fig-stage{height:100%;margin:0}.fig-root--stage .iso-svg{height:100%}";
writeFileSync(join(out, "lab.css"), `${tokens.replace(/url\("\.\/assets\/fonts\//g, 'url("fonts/')}\n${readFileSync(join(SRC, "figures", "figures.css"), "utf8")}\n${layout}`);

const built = await Bun.build({ entrypoints: [join(import.meta.dir, "client.ts")], outdir: out, target: "browser", splitting: true, minify: true, naming: { entry: "client.js", chunk: "[name]-[hash].js" } });
if (!built.success) throw new Error(`[lab] the client bundle failed:\n${built.logs.join("\n")}`);

const keep = `window.__served={svgs:[...document.querySelectorAll("tiger-figure svg.iso-svg")],roots:[...document.querySelectorAll("tiger-figure .fig-root")]};`;
writeFileSync(
  join(out, "index.html"),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>Figure host lab</title><link rel="stylesheet" href="lab.css"></head><body>` +
    `<div id="app">${body}</div><script type="application/json" id="app-state">${HtmlServer.serializeState(rendered.state)}</script>` +
    `<script>${keep}</script><script type="module" src="client.js"></script></body></html>`,
);
console.log(`lab: ${out}/index.html (${(body.length / 1024).toFixed(1)} kB of app markup), ${built.outputs.length} scripts`);
