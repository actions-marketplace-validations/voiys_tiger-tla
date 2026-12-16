/**
 * A share's record (`/p/:id`), behind a service, on the server and in the browser: read it (`get`) or make
 * one (`create`, the browser's only). A page's `Query.Service` fetcher or Command asks `ShareSource` and never
 * names KV, `document` or `fetch`:
 *
 *   static readonly layer = this.toLayer(Effect.gen(function* () {
 *     const shares = yield* ShareSource;
 *     return ({ id }) => shares.get(id);
 *   }));
 *   // the Worker renders with `shareSourceFromKv(env)` (src/server/dataSources.ts); the browser hydrates with `ShareSource.layer`.
 *
 * The implementation is shareLive.ts, its own chunk: `ShareSource.layer` (and the other factories) load it
 * on first use, matching `WasmClient.layer`, so the entry chunk carries none of the share HTTP client or
 * response Schemas.
 */
import { Context, Effect, Layer, Schema } from "effect";

import type { ShareCreateInput, ShareCreateResponse, ShareRecord } from "../contracts.ts";

export class ShareNotFound extends Schema.TaggedError<ShareNotFound>()("ShareNotFound", { id: Schema.String }) {}

/** What a reader sees when a share cannot be read. It names no file, function or store; what went wrong for a developer rides in the error's `cause`. */
export const SHARE_LOAD_MESSAGE = "The saved spec could not be read";
/** The reader's sentence when the request itself did not get through. */
export const SHARE_NETWORK_MESSAGE = "The request did not get through";

/** `message` is the reader's sentence (it defaults to `SHARE_LOAD_MESSAGE`); `cause` is the detail for the console and the logs. */
export class ShareLoadError extends Schema.TaggedError<ShareLoadError>()("ShareLoadError", {
  id: Schema.String,
  message: Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed(SHARE_LOAD_MESSAGE))),
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

/** What a reader is told when a link could not be made (the reason a developer needs is the error's `cause`). */
export const SHARE_CREATE_FAILURE = {
  tooBig: "The spec is too big to share.",
  empty: "The spec is empty.",
  unavailable: "The link could not be made right now. Try again in a moment.",
} as const;

/** `message` is the reader's sentence (it defaults to `SHARE_CREATE_FAILURE.unavailable`); `cause` is the detail for the console and the logs. */
export class ShareCreateError extends Schema.TaggedError<ShareCreateError>()("ShareCreateError", {
  message: Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed(SHARE_CREATE_FAILURE.unavailable))),
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

/** What the browser's layer reads, injected so a test needs no browser. */
export interface ShareBrowser {
  /** `fetch`, as the browser's (a relative URL). */
  readonly fetch: (input: string, init?: RequestInit) => Promise<Response>;
}

export interface ShareSourceApi {
  /** The record for `id`: `ShareNotFound` when there is none, `ShareLoadError` when it could not be read. */
  readonly get: (id: string) => Effect.Effect<ShareRecord, ShareNotFound | ShareLoadError>;
  /** Makes a share of `input` and answers with its link: `ShareCreateError` (the reader's sentence, the detail in `cause`) when it could not be made. */
  readonly create: (input: ShareCreateInput) => Effect.Effect<ShareCreateResponse, ShareCreateError>;
}

const lazyLayer = (tag: typeof ShareSource, make: (live: typeof import("./shareLive.ts")) => ShareSourceApi) => {
  let cached: Promise<ShareSourceApi> | undefined;
  const service = () => (cached ??= import("./shareLive.ts").then(make));
  return Layer.succeed(tag, {
    get: (id) => Effect.tryPromise({ try: service, catch: (cause) => new ShareLoadError({ id, cause }) }).pipe(Effect.flatMap((api) => api.get(id))),
    create: (input) => Effect.tryPromise({ try: service, catch: (cause) => new ShareCreateError({ cause }) }).pipe(Effect.flatMap((api) => api.create(input))),
  });
};

export class ShareSource extends Context.Service<ShareSource, ShareSourceApi>()("tiger/data/ShareSource") {
  /** The browser's, over `GET /api/share/:id` and `POST /api/share`. `ShareSource.layer` uses the page's `fetch`; a test passes its own. */
  static readonly browser = (browser: ShareBrowser) => lazyLayer(this, (live) => live.browserService(browser));

  /** The browser's own: the page's `fetch`, read inside `get` and `create`. */
  static readonly layer = lazyLayer(this, (live) => live.pageService);

  /** A read-only source: the Worker's (it reads KV and renders, it never creates). */
  static readonly readOnly = (get: (id: string) => Effect.Effect<ShareRecord, ShareNotFound | ShareLoadError>) =>
    lazyLayer(this, (live) => live.readOnlyService(get));

  /** Shares kept in memory, by id: for tests. */
  static readonly memory = (records: ReadonlyArray<ShareRecord>) => lazyLayer(this, (live) => live.memoryService(records));
}
