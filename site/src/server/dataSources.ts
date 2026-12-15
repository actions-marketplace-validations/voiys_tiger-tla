/**
 * The Worker's layers for the data services (src/data): what a page's queries read on the server, from
 * the request's own bindings. They live here, not in src/data, so the browser never bundles the Worker's
 * KV and asset code (test/worker-graph.test.ts).
 *
 *   Layer.mergeAll(shareSourceFromKv(edge.env), presetSourceForWorker(edge.env, edge.request.url))
 */
import { Effect } from "effect";

import type { WorkerEnv } from "../contracts.ts";
import { loadPresetCatalog } from "../content/agent/presets.ts";
import { PresetLoadError, PresetSource } from "../data/PresetSource.ts";
import { ShareLoadError, ShareNotFound, ShareSource } from "../data/ShareSource.ts";
import { getShareRecord } from "./share.ts";

/** `getShareRecord(env, id)` over `SHARES_KV`. `null` (or an id that cannot be a share's) is `ShareNotFound`; a throw (KV down, a corrupt record) is `ShareLoadError`: the reader gets its default sentence, the throw is its `cause` and goes to the console. */
export const shareSourceFromKv = (env: WorkerEnv) =>
  // The Worker only reads: a share is created by POST /api/share (server/share.ts), never by a render.
  ShareSource.readOnly((id) =>
    Effect.tryPromise({
      try: () => getShareRecord(env, id),
      catch: (cause) => {
        console.error(`[tiger-tla] the share ${id} could not be loaded:`, cause);
        return new ShareLoadError({ id, cause });
      },
    }).pipe(Effect.flatMap((record) => (record === null ? Effect.fail(new ShareNotFound({ id })) : Effect.succeed(record)))),
  );

/** `loadPresetCatalog(env, requestUrl)` (`/presets.js` from `ASSETS`, parsed once per isolate). A missing or malformed asset is `PresetLoadError`: the reader gets its default sentence, the throw is its `cause` and goes to the console. */
export const presetSourceForWorker = (env: WorkerEnv, requestUrl: string) =>
  PresetSource.fromCatalog(
    Effect.tryPromise({
      try: () => loadPresetCatalog(env, requestUrl),
      catch: (cause) => {
        console.error("[tiger-tla] the examples could not be loaded:", cause);
        return new PresetLoadError({ cause });
      },
    }),
  );
