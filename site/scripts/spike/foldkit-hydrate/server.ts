// SPIKE: renders app.ts with foldkit/experimental/server and writes a page that hydrates it.
//   bun scripts/spike/foldkit-hydrate/server.ts <outdir>
import { Effect } from "effect";
import { renderToString } from "foldkit/experimental/server";
import { writeFileSync } from "node:fs";
import { CARD, Flags, init, view } from "./app.ts";

const outdir = process.argv[2] ?? ".";
const rendered = await Effect.runPromise(renderToString({ Flags, init, view }, { flags: { tab: "shell" }, buildId: "spike-build" }));
// The server puts the card into the two hosts the view leaves empty (as the site does for figures).
const html = rendered.html
  .replace(/(<div id="plain-host"[^>]*>)(<\/div>)/, `$1${CARD}$2`)
  .replace(/(<tiger-x id="custom-host"[^>]*>)(<\/tiger-x>)/, `$1${CARD}$2`);
writeFileSync(`${outdir}/rendered.html`, rendered.html);
writeFileSync(
  `${outdir}/index.html`,
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${rendered.title}</title></head><body>${html}<script type="module" src="/client.js"></script></body></html>`,
);
console.log(JSON.stringify({ bytes: rendered.html.length, identityMarkers: (rendered.html.match(/data-foldkit-identity/g) ?? []).length, keyMarkers: (rendered.html.match(/data-foldkit-key/g) ?? []).length }));
