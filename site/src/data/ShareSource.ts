/**
 * A share's record (`/p/:id`), behind a service, on the server and in the browser. A page's
 * `Query.Service` fetcher asks `ShareSource` and never names KV, `document` or `fetch`:
 *
 *   static readonly layer = this.toLayer(Effect.gen(function* () {
 *     const shares = yield* ShareSource;
 *     return ({ id }) => shares.get(id);
 *   }));
 *   // the Worker renders with `shareSourceFromKv(env)` (src/server/dataSources.ts); the browser hydrates with `ShareSource.layer`.
 *
 * Two errors, so a page can tell a missing share (the Worker answers 404) from one that failed to load
 * (a retry can fix it, and it must never read as "not found"):
 *
 * - `ShareNotFound`: no record for this id (including an id that cannot be one).
 * - `ShareLoadError`: KV or the API failed, or the record is corrupt or does not decode.
 *
 * The browser's layer fetches `GET /api/share/:id`. It serves a client navigation to a share: a cold
 * `/p/:id` load never reaches it, because the page adopts the server's `GetShare` result from the App's
 * state (src/pages/playground/queries.ts). `fetch` is not touched when the Layer is built, only inside `get`.
 */
import { Context, Effect, Layer, Schema } from "effect";
import * as Result from "effect/Result";

import { SHARE_LIMITS, ShareRecordSchema, type ShareRecord } from "../contracts.ts";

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

/** A read that failed in a way a reader can be told about: their sentence, and the developer's detail as the Error's own message. */
class ShareReadFailure extends Error {
  readonly reader: string;
  constructor(reader: string, detail: string, options?: { readonly cause?: unknown }) {
    super(detail, options);
    this.reader = reader;
  }
}

/** The `ShareLoadError` for a failed read: the sentence of a `ShareReadFailure`, else the default one; the failure is the `cause`. */
const loadError = (id: string, cause: unknown): ShareLoadError => {
  console.error(`[tiger-tla] the share ${id} could not be loaded:`, cause);
  return cause instanceof ShareReadFailure ? new ShareLoadError({ id, message: cause.reader, cause }) : new ShareLoadError({ id, cause });
};

const decodeRecord = Schema.decodeUnknownResult(ShareRecordSchema);

/** What the browser's layer reads, injected so a test needs no browser. */
export interface ShareBrowser {
  /** `fetch`, as the browser's (a relative URL). */
  readonly fetch: (input: string, init?: RequestInit) => Promise<Response>;
}

/** The page's own `fetch`, read when `get` runs and never before. */
const pageBrowser: ShareBrowser = {
  fetch: (input, init) => fetch(input, init),
};

/** A failed response's one-line reason: the API's `{ error }` when it sent one, else the status line. For the log, not the page. */
const failureReason = async (response: Response): Promise<string> => {
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && typeof (body as { error?: unknown }).error === "string") {
      return `${(body as { error: string }).error} (HTTP ${response.status})`;
    }
  } catch {
    // Not JSON: the status line says it.
  }
  return `HTTP ${response.status} ${response.statusText}`.trim();
};

const fetchRecord = (browser: ShareBrowser, id: string): Effect.Effect<ShareRecord, ShareNotFound | ShareLoadError> =>
  Effect.tryPromise({
    try: async (): Promise<ShareRecord | null> => {
      let response: Response;
      try {
        response = await browser.fetch(`/api/share/${encodeURIComponent(id)}`, { headers: { accept: "application/json" } });
      } catch (error) {
        throw new ShareReadFailure(SHARE_NETWORK_MESSAGE, error instanceof Error ? error.message : String(error), { cause: error });
      }
      if (response.status === 404) return null;
      if (!response.ok) throw new ShareReadFailure(`The server answered with an error (HTTP ${response.status})`, await failureReason(response));
      let raw: unknown;
      try {
        raw = await response.json();
      } catch (error) {
        throw new ShareReadFailure(SHARE_LOAD_MESSAGE, "the share API answered with invalid JSON", { cause: error });
      }
      const decoded = decodeRecord(raw);
      if (Result.isFailure(decoded)) throw new ShareReadFailure(SHARE_LOAD_MESSAGE, `unexpected share record: ${decoded.failure.message}`);
      return decoded.success;
    },
    catch: (cause) => loadError(id, cause),
  }).pipe(Effect.flatMap((record) => (record === null ? Effect.fail(new ShareNotFound({ id })) : Effect.succeed(record))));

export class ShareSource extends Context.Service<
  ShareSource,
  {
    /** The record for `id`: `ShareNotFound` when there is none, `ShareLoadError` when it could not be read. */
    readonly get: (id: string) => Effect.Effect<ShareRecord, ShareNotFound | ShareLoadError>;
  }
>()("tiger/data/ShareSource") {
  /**
   * The browser's, over `GET /api/share/:id` (200 decodes with `ShareRecordSchema`; 404 is `ShareNotFound`; any other
   * status, a network error, invalid JSON or a record that does not decode is `ShareLoadError`).
   * An id that cannot be a share's (`SHARE_LIMITS.ID_PATTERN`) is `ShareNotFound` without a request.
   * `ShareSource.layer` is this over the page's `fetch`; a test passes its own.
   */
  static readonly browser = (browser: ShareBrowser) =>
    Layer.succeed(this, {
      get: (id) =>
        SHARE_LIMITS.ID_PATTERN.test(id)
          ? fetchRecord(browser, id)
          : Effect.fail(new ShareNotFound({ id })),
    });

  /** The browser's own: the page's `fetch`, read inside `get`. */
  static readonly layer = this.browser(pageBrowser);

  /** Shares kept in memory, by id: for tests. Anything else is `ShareNotFound`. */
  static readonly memory = (records: ReadonlyArray<ShareRecord>) => {
    const byId = new Map(records.map((record) => [record.id, record]));
    return Layer.succeed(this, {
      get: (id) => {
        const record = byId.get(id);
        return record === undefined ? Effect.fail(new ShareNotFound({ id })) : Effect.succeed(record);
      },
    });
  };
}
