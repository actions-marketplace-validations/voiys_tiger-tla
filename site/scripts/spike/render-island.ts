// SPIKE: renders /downloads both ways (the tree kit's toHtml, and the Effect UI island) and prints sizes.
import { Effect } from "effect";
import { HtmlServer } from "effect/ui/html";
import { DownloadsPage, SERVER_INSTALL_TAB } from "../../src/pages/downloads/island.ts";
import { downloadsTree } from "../../src/pages/downloads/tree.ts";
import { toHtml } from "../../src/ui/tree.ts";

const t0 = performance.now();
const rendered = await Effect.runPromise(HtmlServer.renderToHtml(DownloadsPage, { initialTab: SERVER_INSTALL_TAB, figureProbe: false }, { includeProps: true }));
const t1 = performance.now();
const kit = toHtml(downloadsTree({ target: "edge" }));
const state = HtmlServer.serializeState(rendered.state);
console.log(JSON.stringify({ islandHtml: rendered.html.length, state: state.length, kitHtml: kit.length, renderMs: Math.round(t1 - t0), failures: rendered.failures.length }));
if (process.argv.includes("--html")) console.log(rendered.html);
if (process.argv.includes("--state")) console.log(state);
