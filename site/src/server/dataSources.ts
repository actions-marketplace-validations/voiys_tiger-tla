/**
 * The Worker's layers for the data services (src/data): what a page's queries read on the server, from
 * the request's own bindings. They live here, not in src/data, so the browser never bundles the Worker's
 * KV and asset code (test/worker-graph.test.ts).
 *
 *   Layer.mergeAll(shareSourceFromKv(edge.env), presetSourceForWorker(edge.env, edge.request.url))
 */
import { Effect, Layer } from "effect";

import type { WorkerEnv } from "../contracts.ts";
import { loadPresetCatalog } from "../content/agent/presets.ts";
import { PresetLoadError, PresetSource } from "../data/PresetSource.ts";
import { ShareLoadError, ShareNotFound, ShareSource } from "../data/ShareSource.ts";
import { getShareRecord } from "./share.ts";

const messageOf = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

/** `getShareRecord(env, id)` over `SHARES_KV`. `null` (or an id that cannot be a share's) is `ShareNotFound`; a throw (KV down, a corrupt record) is `ShareLoadError` with its message. */
export const shareSourceFromKv = (env: WorkerEnv) =>
  Layer.succeed(ShareSource, {
    get: (id) =>
      Effect.tryPromise({
        try: () => getShareRecord(env, id),
        catch: (cause) => new ShareLoadError({ id, message: messageOf(cause) }),
      }).pipe(Effect.flatMap((record) => (record === null ? Effect.fail(new ShareNotFound({ id })) : Effect.succeed(record)))),
  });

/** `loadPresetCatalog(env, requestUrl)` (`/presets.js` from `ASSETS`, parsed once per isolate). A missing or malformed asset is `PresetLoadError` with its message. */
export const presetSourceForWorker = (env: WorkerEnv, requestUrl: string) =>
  PresetSource.fromCatalog(
    Effect.tryPromise({
      try: () => loadPresetCatalog(env, requestUrl),
      catch: (cause) => new PresetLoadError({ message: messageOf(cause) }),
    }),
  );
