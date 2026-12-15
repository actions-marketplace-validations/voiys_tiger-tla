// SPIKE: element-by-element diff of the kit's /downloads markup and the Effect UI island's.
import { Effect } from "effect";
import { HtmlServer } from "effect/ui/html";
import { DownloadsPage, SERVER_INSTALL_TAB } from "../../src/pages/downloads/island.ts";
import { downloadsTree } from "../../src/pages/downloads/tree.ts";
import { toHtml } from "../../src/ui/tree.ts";

const rendered = await Effect.runPromise(HtmlServer.renderToHtml(DownloadsPage, { initialTab: SERVER_INSTALL_TAB, figureProbe: false }, { includeProps: true }));
const tags = (html: string) =>
  [...html.replace(/<!--.*?-->/g, "").matchAll(/<([a-z0-9-]+)([^>]*)>/g)].map(([, tag, attrs]) => {
    const a = [...attrs!.matchAll(/([a-z-:]+)(?:="([^"]*)")?/g)].map(([, n, v]) => [n!, v ?? ""] as const).sort(([x], [y]) => x.localeCompare(y));
    return `${tag} ${a.map(([n, v]) => `${n}=${v}`).join(" ")}`;
  });
const a = tags(toHtml(downloadsTree({ target: "edge" })));
const b = tags(rendered.html);
console.log(`elements: kit ${a.length}, island ${b.length}`);
let shown = 0;
for (let i = 0; i < Math.max(a.length, b.length) && shown < 40; i++) {
  if (a[i] !== b[i]) {
    console.log(`#${i}\n  kit:    ${a[i]}\n  island: ${b[i]}`);
    shown++;
  }
}
