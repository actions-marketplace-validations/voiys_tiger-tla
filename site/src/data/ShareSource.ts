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
 * Three errors. Two for reading, so a page can tell a missing share (the Worker answers 404) from one that failed to load
 * (a retry can fix it, and it must never read as "not found"):
 *
 * - `ShareNotFound`: no record for this id (including an id that cannot be one).
 * - `ShareLoadError`: KV or the API failed, or the record is corrupt or does not decode.
 *
 * And `ShareCreateError` when a link could not be made (the API refused it, did not answer, or answered
 * with something that is not a share).
 *
 * The browser's layer fetches `GET /api/share/:id` and posts `POST /api/share`. It serves a client navigation to a share: a cold
 * `/p/:id` load never reaches it, because the page adopts the server's `GetShare` result from the App's
 * state (src/pages/playground/queries.ts). `fetch` is not touched when the Layer is built, only inside `get`
 * and `create`.
 */
import { Context, Effect, Layer, Schema } from "effect";
import * as Result from "effect/Result";

import { SHARE_LIMITS, ShareRecordSchema, type ShareCreateInput, type ShareCreateResponse, type ShareRecord } from "../contracts.ts";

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

/** A request that failed in a way a reader can be told about: their sentence, and the developer's detail as the Error's own message. */
class ShareFailure extends Error {
  readonly reader: string;
  constructor(reader: string, detail: string, options?: { readonly cause?: unknown }) {
    super(detail, options);
    this.reader = reader;
  }
}

/** The `ShareLoadError` for a failed read: the sentence of a `ShareFailure`, else the default one; the failure is the `cause`. */
const loadError = (id: string, cause: unknown): ShareLoadError => {
  console.error(`[tiger-tla] the share ${id} could not be loaded:`, cause);
  return cause instanceof ShareFailure ? new ShareLoadError({ id, message: cause.reader, cause }) : new ShareLoadError({ id, cause });
};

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

/** The `ShareCreateError` for a failed create: the sentence of a `ShareFailure`, else the default one; the failure is the `cause`. */
const createError = (cause: unknown): ShareCreateError =>
  cause instanceof ShareFailure ? new ShareCreateError({ message: cause.reader, cause }) : new ShareCreateError({ cause });

/** The API's `201` body: the link and its record's id and time (the server's `ShareCreateResponse`). */
export const ShareCreatedSchema = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(SHARE_LIMITS.ID_PATTERN)),
  url: Schema.String,
  ogUrl: Schema.String,
  createdAt: Schema.String,
});

/** The API's error body (`ShareErrorPayload`): only what the client reads of it. */
const ApiErrorSchema = Schema.Struct({ error: Schema.optionalKey(Schema.String), code: Schema.optionalKey(Schema.String) });

const decodeRecord = Schema.decodeUnknownResult(ShareRecordSchema);
const decodeCreated = Schema.decodeUnknownResult(ShareCreatedSchema);
const decodeApiError = Schema.decodeUnknownResult(ApiErrorSchema);

/** What the browser's layer reads, injected so a test needs no browser. */
export interface ShareBrowser {
  /** `fetch`, as the browser's (a relative URL). */
  readonly fetch: (input: string, init?: RequestInit) => Promise<Response>;
}

/** The page's own `fetch`, read when `get` runs and never before. */
const pageBrowser: ShareBrowser = {
  fetch: (input, init) => fetch(input, init),
};

/** A failed response's code and one-line reason: the API's `{ error, code }` when it sent them, else the status line. For the log, not the page. */
const failureDetail = async (response: Response): Promise<{ readonly code: string | null; readonly detail: string }> => {
  try {
    const body = decodeApiError(await response.json());
    if (Result.isSuccess(body) && body.success.error !== undefined) return { code: body.success.code ?? null, detail: `${body.success.error} (HTTP ${response.status})` };
  } catch {
    // Not JSON: the status line says it.
  }
  return { code: null, detail: `HTTP ${response.status} ${response.statusText}`.trim() };
};

const fetchRecord = (browser: ShareBrowser, id: string): Effect.Effect<ShareRecord, ShareNotFound | ShareLoadError> =>
  Effect.tryPromise({
    try: async (): Promise<ShareRecord | null> => {
      let response: Response;
      try {
        response = await browser.fetch(`/api/share/${encodeURIComponent(id)}`, { headers: { accept: "application/json" } });
      } catch (error) {
        throw new ShareFailure(SHARE_NETWORK_MESSAGE, error instanceof Error ? error.message : String(error), { cause: error });
      }
      if (response.status === 404) return null;
      if (!response.ok) throw new ShareFailure(`The server answered with an error (HTTP ${response.status})`, (await failureDetail(response)).detail);
      let raw: unknown;
      try {
        raw = await response.json();
      } catch (error) {
        throw new ShareFailure(SHARE_LOAD_MESSAGE, "the share API answered with invalid JSON", { cause: error });
      }
      const decoded = decodeRecord(raw);
      if (Result.isFailure(decoded)) throw new ShareFailure(SHARE_LOAD_MESSAGE, `unexpected share record: ${decoded.failure.message}`);
      return decoded.success;
    },
    catch: (cause) => loadError(id, cause),
  }).pipe(Effect.flatMap((record) => (record === null ? Effect.fail(new ShareNotFound({ id })) : Effect.succeed(record))));

/** Posts `input` to `POST /api/share`: a `201` decodes with `ShareCreatedSchema`; anything else is the reader's sentence for it. */
const postRecord = (browser: ShareBrowser, input: ShareCreateInput): Effect.Effect<ShareCreateResponse, ShareCreateError> =>
  Effect.tryPromise({
    try: async (): Promise<ShareCreateResponse> => {
      let response: Response;
      try {
        response = await browser.fetch("/api/share", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(input),
        });
      } catch (error) {
        throw new ShareFailure(SHARE_CREATE_FAILURE.unavailable, `network error: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
      if (response.status !== 201) {
        const { code, detail } = await failureDetail(response);
        const reader =
          response.status === 413 || code === "PAYLOAD_TOO_LARGE" ? SHARE_CREATE_FAILURE.tooBig : code === "EMPTY_SPEC" ? SHARE_CREATE_FAILURE.empty : SHARE_CREATE_FAILURE.unavailable;
        throw new ShareFailure(reader, detail);
      }
      let raw: unknown;
      try {
        raw = await response.json();
      } catch (error) {
        throw new ShareFailure(SHARE_CREATE_FAILURE.unavailable, "the share API answered with invalid JSON", { cause: error });
      }
      const decoded = decodeCreated(raw);
      if (Result.isFailure(decoded)) throw new ShareFailure(SHARE_CREATE_FAILURE.unavailable, `unexpected share reply: ${decoded.failure.message}`);
      return decoded.success;
    },
    catch: createError,
  });

export class ShareSource extends Context.Service<
  ShareSource,
  {
    /** The record for `id`: `ShareNotFound` when there is none, `ShareLoadError` when it could not be read. */
    readonly get: (id: string) => Effect.Effect<ShareRecord, ShareNotFound | ShareLoadError>;
    /** Makes a share of `input` and answers with its link: `ShareCreateError` (the reader's sentence, the detail in `cause`) when it could not be made. */
    readonly create: (input: ShareCreateInput) => Effect.Effect<ShareCreateResponse, ShareCreateError>;
  }
>()("tiger/data/ShareSource") {
  /**
   * The browser's, over `GET /api/share/:id` (200 decodes with `ShareRecordSchema`; 404 is `ShareNotFound`; any other
   * status, a network error, invalid JSON or a record that does not decode is `ShareLoadError`).
   * An id that cannot be a share's (`SHARE_LIMITS.ID_PATTERN`) is `ShareNotFound` without a request.
   * `create` posts to `POST /api/share` (201 decodes with `ShareCreatedSchema`; 413 or `PAYLOAD_TOO_LARGE` says the
   * spec is too big, `EMPTY_SPEC` that it is empty, anything else, a network error or a reply that does not decode
   * that the link could not be made now: `ShareCreateError`).
   * `ShareSource.layer` is this over the page's `fetch`; a test passes its own.
   */
  static readonly browser = (browser: ShareBrowser) =>
    Layer.succeed(this, {
      get: (id) =>
        SHARE_LIMITS.ID_PATTERN.test(id)
          ? fetchRecord(browser, id)
          : Effect.fail(new ShareNotFound({ id })),
      create: (input) => postRecord(browser, input),
    });

  /** The browser's own: the page's `fetch`, read inside `get`. */
  static readonly layer = this.browser(pageBrowser);

  /**
   * A read-only source: the Worker's (it reads KV and renders, it never creates). `create` fails with a
   * `ShareCreateError` whose `cause` says so.
   */
  static readonly readOnly = (get: (id: string) => Effect.Effect<ShareRecord, ShareNotFound | ShareLoadError>) =>
    Layer.succeed(this, {
      get,
      create: () => Effect.fail(new ShareCreateError({ cause: new Error("this ShareSource only reads shares") })),
    });

  /** Shares kept in memory, by id: for tests. Anything else is `ShareNotFound`; `create` keeps the share it makes (`mem_000001`, `mem_000002`, ...) so `get` finds it. */
  static readonly memory = (records: ReadonlyArray<ShareRecord>) => {
    const byId = new Map(records.map((record) => [record.id, record]));
    return Layer.succeed(this, {
      get: (id) => {
        const record = byId.get(id);
        return record === undefined ? Effect.fail(new ShareNotFound({ id })) : Effect.succeed(record);
      },
      create: (input) =>
        Effect.sync(() => {
          const id = `mem_${String(byId.size + 1).padStart(6, "0")}`;
          const createdAt = new Date(0).toISOString();
          byId.set(id, {
            id,
            title: input.title ?? "Untitled spec",
            spec: input.spec,
            cfg: input.cfg,
            flags: input.flags ?? { deadlock: true, symbolic: false, symmetry: false },
            ...(input.presetId === undefined ? {} : { presetId: input.presetId }),
            createdAt,
          });
          return { id, url: `https://tiger-tla.test/p/${id}`, ogUrl: `https://tiger-tla.test/og/p/${id}.png`, createdAt };
        }),
    });
  };
}
