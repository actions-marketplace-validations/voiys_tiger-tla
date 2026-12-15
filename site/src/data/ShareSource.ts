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
 * The browser's layer reads, in order: the record the Worker embedded in the page for this id (the
 * `<script type="application/json" id="tiger-initial-share">` that `server/seo.ts` writes), else
 * `GET /api/share/:id`. Neither `document` nor `fetch` is touched when the Layer is built, only inside `get`.
 */
import { Context, Effect, Layer, Schema } from "effect";
import * as Result from "effect/Result";

import { SHARE_LIMITS, ShareRecordSchema, type ShareRecord } from "../contracts.ts";

export class ShareNotFound extends Schema.TaggedError<ShareNotFound>()("ShareNotFound", { id: Schema.String }) {}

export class ShareLoadError extends Schema.TaggedError<ShareLoadError>()("ShareLoadError", { id: Schema.String, message: Schema.String }) {}

/** The element `server/seo.ts` writes the share record into (a cold `/p/:id` load). */
export const INITIAL_SHARE_ELEMENT_ID = "tiger-initial-share";

const messageOf = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

const decodeRecord = Schema.decodeUnknownResult(ShareRecordSchema);

/** What the browser's layer reads, injected so a test needs no browser. */
export interface ShareBrowser {
  /** The text of the embedded record's element, `null` when the page has none. Throws where there is no document. */
  readonly embeddedText: () => string | null;
  /** `fetch`, as the browser's (a relative URL). */
  readonly fetch: (input: string, init?: RequestInit) => Promise<Response>;
}

/** The page's own `document` and `fetch`, read when `get` runs and never before. */
const pageBrowser: ShareBrowser = {
  embeddedText: () => {
    if (typeof document === "undefined") {
      throw new Error("ShareSource.layer is the browser's: there is no document here (the server uses shareSourceFromKv, src/server/dataSources.ts)");
    }
    return document.getElementById(INITIAL_SHARE_ELEMENT_ID)?.textContent ?? null;
  },
  fetch: (input, init) => fetch(input, init),
};

/** The embedded record when it is for `id`; `null` when there is none or it is another share's. A broken payload fails (a server bug is not a 404). */
const readEmbedded = (browser: ShareBrowser, id: string): Effect.Effect<ShareRecord | null, ShareLoadError> =>
  Effect.try({
    try: (): ShareRecord | null => {
      const text = browser.embeddedText();
      if (text === null) return null;
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch (error) {
        throw new Error(`#${INITIAL_SHARE_ELEMENT_ID} is not valid JSON`, { cause: error });
      }
      const decoded = decodeRecord(raw);
      if (Result.isFailure(decoded)) {
        throw new Error(`#${INITIAL_SHARE_ELEMENT_ID} does not match ShareRecordSchema: ${decoded.failure.message}`);
      }
      return decoded.success.id === id ? decoded.success : null;
    },
    catch: (cause) => new ShareLoadError({ id, message: messageOf(cause) }),
  });

/** A failed response's one-line reason: the API's `{ error }` when it sent one, else the status line. */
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
      const response = await browser.fetch(`/api/share/${encodeURIComponent(id)}`, { headers: { accept: "application/json" } });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(await failureReason(response));
      let raw: unknown;
      try {
        raw = await response.json();
      } catch (error) {
        throw new Error("The share API answered with invalid JSON.", { cause: error });
      }
      const decoded = decodeRecord(raw);
      if (Result.isFailure(decoded)) throw new Error(`Unexpected share record: ${decoded.failure.message}`);
      return decoded.success;
    },
    catch: (cause) => new ShareLoadError({ id, message: messageOf(cause) }),
  }).pipe(Effect.flatMap((record) => (record === null ? Effect.fail(new ShareNotFound({ id })) : Effect.succeed(record))));

export class ShareSource extends Context.Service<
  ShareSource,
  {
    /** The record for `id`: `ShareNotFound` when there is none, `ShareLoadError` when it could not be read. */
    readonly get: (id: string) => Effect.Effect<ShareRecord, ShareNotFound | ShareLoadError>;
  }
>()("tiger/data/ShareSource") {
  /**
   * The browser's, over what it can read: the record the Worker embedded for this id, else
   * `GET /api/share/:id` (200 decodes with `ShareRecordSchema`; 404 is `ShareNotFound`; any other
   * status, a network error, invalid JSON or a record that does not decode is `ShareLoadError`).
   * An id that cannot be a share's (`SHARE_LIMITS.ID_PATTERN`) is `ShareNotFound` without a request.
   * `ShareSource.layer` is this over the page's `document` and `fetch`; a test passes its own.
   */
  static readonly browser = (browser: ShareBrowser) =>
    Layer.succeed(this, {
      get: (id) =>
        SHARE_LIMITS.ID_PATTERN.test(id)
          ? readEmbedded(browser, id).pipe(
              Effect.flatMap((embedded) => (embedded === null ? fetchRecord(browser, id) : Effect.succeed(embedded))),
            )
          : Effect.fail(new ShareNotFound({ id })),
    });

  /** The browser's own: the page's `document` and `fetch`, read inside `get`. */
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
