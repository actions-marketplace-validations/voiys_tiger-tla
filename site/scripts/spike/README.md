# Spike scripts (branch t3/tiger-site-foldkit-spike)

Evidence for `/tmp/tiger-site-redesign/brief/EFFECT-UI.md`. Nothing here runs in the build or the tests.

| script | what it shows | run |
|---|---|---|
| `probe-tabs.ts` | Effect UI's server render of the kit's `Tabs` and `Button` (markup, ids, hydration markers, state) | `bun scripts/spike/probe-tabs.ts` |
| `render-island.ts` | the `/downloads` island's server render: bytes, state bytes, render time, failures | `bun scripts/spike/render-island.ts [--html] [--state]` |
| `diff-markup.ts` | element-by-element diff of the kit page (`toHtml(downloadsTree())`) and the island | `bun scripts/spike/diff-markup.ts` |
| `foldkit-hydrate/` | Foldkit 0.171.1 `renderToString` + `Runtime.hydrate` on three hosts the view leaves empty | `bun scripts/spike/foldkit-hydrate/server.ts <dir>`, `bun build scripts/spike/foldkit-hydrate/client.ts --outfile <dir>/client.js --target browser`, serve `<dir>`, then `fk-probe.mjs` |

The browser probes (`spike-probe.mjs`, `nojs-probe.mjs`, `js-bytes.mjs`, `copy-fail.mjs`, `fig-control.mjs`,
`fk-probe.mjs`) live with the review toolkit's `common.mjs` in `/tmp/site-visual-review/effect-ui-spike/scripts/`:
copy them next to a toolkit checkout (`/tmp/tiger-site-redesign/tools/`, `npm install` there) and run with
`CHROME=<chrome binary> node <script> --base http://127.0.0.1:<port> ...`.

Browser probes on `/downloads` (spike code in src/pages/downloads/index.ts, browser only):
`?spike-mismatch=structure`, `?spike-mismatch=model`, `?spike-figure` (the Worker reads `?spike-figure` too).
Each writes `window.__spikeIsland`.
