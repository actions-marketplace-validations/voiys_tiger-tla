/**
 * The share service's implementation, in its own chunk: `ShareSource.layer` (ShareSource.ts) loads it on
 * the first `get` or `create`, so the entry chunk carries none of the share API client, response Schemas,
 * or test/read-only factories.
 */
import { Effect, Schema } from "effect";
import * as Result from "effect/Result";

import { SHARE_LIMITS, ShareRecordSchema, type ShareCreateInput, type ShareCreateResponse, type ShareRecord } from "../contracts.ts";
import {
  SHARE_CREATE_FAILURE,
  SHARE_LOAD_MESSAGE,
  SHARE_NETWORK_MESSAGE,
  ShareCreateError,
  ShareLoadError,
  ShareNotFound,
  type ShareBrowser,
  type ShareSourceApi,
} from "./ShareSource.ts";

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

/** The page's own `fetch`, read when `get` or `create` runs and never before. */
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

export const browserService = (browser: ShareBrowser): ShareSourceApi => ({
  get: (id) => (SHARE_LIMITS.ID_PATTERN.test(id) ? fetchRecord(browser, id) : Effect.fail(new ShareNotFound({ id }))),
  create: (input) => postRecord(browser, input),
});

export const pageService: ShareSourceApi = browserService(pageBrowser);

export const readOnlyService = (get: (id: string) => Effect.Effect<ShareRecord, ShareNotFound | ShareLoadError>): ShareSourceApi => ({
  get,
  create: () => Effect.fail(new ShareCreateError({ cause: new Error("this ShareSource only reads shares") })),
});

export const memoryService = (records: ReadonlyArray<ShareRecord>): ShareSourceApi => {
  const byId = new Map(records.map((record) => [record.id, record]));
  return {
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
  };
};
