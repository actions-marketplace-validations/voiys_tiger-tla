import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";

import type { ShareCreateInput, ShareRecord, WorkerEnv } from "../contracts.ts";
import { SHARE_CREATE_FAILURE, SHARE_LOAD_MESSAGE, SHARE_NETWORK_MESSAGE, ShareNotFound, ShareSource, type ShareBrowser } from "./ShareSource.ts";
import { shareSourceFromKv } from "../server/dataSources.ts";

const record: ShareRecord = {
  id: "abcDEF1234",
  title: "Oversell",
  spec: "---- MODULE Oversell ----\n====",
  cfg: "INIT Init\nNEXT Next",
  flags: { deadlock: true, symbolic: false, symmetry: true },
  createdAt: "2026-12-08T00:00:00.000Z",
};
const other: ShareRecord = { ...record, id: "zyxWVU9876", title: "Other" };

const get = (layer: Layer.Layer<ShareSource>, id: string) =>
  Effect.gen(function* () {
    const shares = yield* ShareSource;
    return yield* shares.get(id);
  }).pipe(Effect.provide(layer));

const found = (layer: Layer.Layer<ShareSource>, id: string) => Effect.runPromise(get(layer, id));
const failed = (layer: Layer.Layer<ShareSource>, id: string) => Effect.runPromise(get(layer, id).pipe(Effect.flip));

const create = (layer: Layer.Layer<ShareSource>, input: ShareCreateInput) => ShareSource.use((shares) => shares.create(input)).pipe(Effect.provide(layer));
const created = (layer: Layer.Layer<ShareSource>, input: ShareCreateInput) => Effect.runPromise(create(layer, input));
const creationFailed = (layer: Layer.Layer<ShareSource>, input: ShareCreateInput) => Effect.runPromise(create(layer, input).pipe(Effect.flip));

const input: ShareCreateInput = { title: "Oversell", spec: record.spec, cfg: record.cfg, flags: record.flags };

/** A message a reader can see names no file, function or store. */
const READER_SAFE = /\.(?:ts|js)\b|\bsrc\/|Schema|Source|KV|JSON/;

/** The developer's detail of a `ShareLoadError`: its `cause`'s message. */
const detailOf = (error: { readonly cause?: unknown }): string => (error.cause instanceof Error ? error.cause.message : String(error.cause));

describe("ShareSource.memory", () => {
  test("serves the records it was given by id, and anything else is ShareNotFound", async () => {
    const layer = ShareSource.memory([record, other]);
    expect(await found(layer, record.id)).toEqual(record);
    expect(await found(layer, other.id)).toEqual(other);
    const error = await failed(layer, "nope000000");
    expect(error._tag).toBe("ShareNotFound");
    expect(error._tag === "ShareNotFound" && error.id).toBe("nope000000");
  });
});

describe("ShareSource.memory create", () => {
  test("keeps the share it makes, so get finds it", async () => {
    const layer = ShareSource.memory([record]);
    const reply = await Effect.runPromise(
      Effect.gen(function* () {
        const shares = yield* ShareSource;
        const made = yield* shares.create({ ...input, presetId: "lease" });
        return { made, read: yield* shares.get(made.id) };
      }).pipe(Effect.provide(layer)),
    );
    expect(reply.made.url).toBe(`https://tiger-tla.test/p/${reply.made.id}`);
    expect(reply.read).toEqual({ ...record, id: reply.made.id, createdAt: reply.made.createdAt, presetId: "lease" });
  });
});

describe("ShareSource.readOnly", () => {
  test("get is the one it was given; create fails with a ShareCreateError whose cause says it only reads", async () => {
    const layer = ShareSource.readOnly((id) => (id === record.id ? Effect.succeed(record) : Effect.fail(new ShareNotFound({ id }))));
    expect(await found(layer, record.id)).toEqual(record);
    const error = await creationFailed(layer, input);
    expect(error._tag).toBe("ShareCreateError");
    expect(error.message).toBe(SHARE_CREATE_FAILURE.unavailable);
    expect(detailOf(error)).toContain("only reads");
  });
});

describe("shareSourceFromKv (src/server/dataSources.ts)", () => {
  /** A fake SHARES_KV (as agent.test.ts builds one): `get(key, "json")`, keyed `share:<id>`. */
  const envWith = (get: (key: string, type?: unknown) => Promise<unknown>): { readonly env: WorkerEnv; readonly keys: Array<string> } => {
    const keys: Array<string> = [];
    const env = {
      ASSETS: { fetch: async () => new Response("not used", { status: 500 }) },
      SHARES_KV: { get: async (key: string, type?: unknown) => (keys.push(key), get(key, type)) },
    } as unknown as WorkerEnv;
    return { env, keys };
  };

  test("a stored record is the share; its key is share:<id>", async () => {
    const { env, keys } = envWith(async () => record);
    expect(await found(shareSourceFromKv(env), record.id)).toEqual(record);
    expect(keys).toEqual([`share:${record.id}`]);
  });

  test("no record in KV is ShareNotFound", async () => {
    const { env } = envWith(async () => null);
    const error = await failed(shareSourceFromKv(env), record.id);
    expect(error._tag).toBe("ShareNotFound");
  });

  test("an id that cannot be a share's is ShareNotFound without asking KV", async () => {
    const { env, keys } = envWith(async () => record);
    const error = await failed(shareSourceFromKv(env), "../etc");
    expect(error._tag).toBe("ShareNotFound");
    expect(keys).toEqual([]);
  });

  test("KV failing is ShareLoadError: a reader's sentence, the detail in its cause, never ShareNotFound", async () => {
    const { env } = envWith(async () => {
      throw new Error("kv exploded");
    });
    const error = await failed(shareSourceFromKv(env), record.id);
    expect(error._tag).toBe("ShareLoadError");
    expect(error._tag === "ShareLoadError" && error.id).toBe(record.id);
    expect(error._tag === "ShareLoadError" && error.message).not.toMatch(/SHARES_KV|share:/);
    expect(error._tag === "ShareLoadError" && detailOf(error)).toContain(`SHARES_KV get share:${record.id} failed`);
  });

  test("a stored value that is not a ShareRecord is ShareLoadError", async () => {
    const { env } = envWith(async () => ({ id: record.id, title: 5 }));
    const error = await failed(shareSourceFromKv(env), record.id);
    expect(error._tag).toBe("ShareLoadError");
    expect(error._tag === "ShareLoadError" && detailOf(error)).toContain("does not match ShareRecordSchema");
  });
});

describe("ShareSource.browser", () => {
  interface Spy {
    readonly browser: ShareBrowser;
    readonly requests: Array<{ readonly url: string; readonly init: RequestInit | undefined }>;
  }

  /** An injected `fetch` (`answer`). */
  const spy = (answer: () => Promise<Response> = async () => new Response("unexpected request", { status: 500 })): Spy => {
    const requests: Spy["requests"] = [];
    const browser: ShareBrowser = {
      fetch: async (url, init) => (requests.push({ url, init }), answer()),
    };
    return { browser, requests };
  };

  const json = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

  test("building the Layer does not fetch", () => {
    const probe = spy();
    ShareSource.browser(probe.browser);
    expect(probe.requests).toEqual([]);
  });

  test("GET /api/share/:id (JSON accepted), a 200 decodes with ShareRecordSchema", async () => {
    const probe = spy(json(record));
    expect(await found(ShareSource.browser(probe.browser), record.id)).toEqual(record);
    expect(probe.requests).toHaveLength(1);
    expect(probe.requests[0]?.url).toBe(`/api/share/${record.id}`);
    expect(probe.requests[0]?.init?.headers).toEqual({ accept: "application/json" });
  });

  test("a 404 is ShareNotFound", async () => {
    const probe = spy(json({ error: "Share not found", code: "NOT_FOUND" }, 404));
    const error = await failed(ShareSource.browser(probe.browser), record.id);
    expect(error._tag).toBe("ShareNotFound");
    expect(error._tag === "ShareNotFound" && error.id).toBe(record.id);
  });

  test("any other status is ShareLoadError, with the API's own reason when it sent one", async () => {
    const withReason = await failed(ShareSource.browser(spy(json({ error: "Share storage is unavailable", code: "KV_UNAVAILABLE" }, 503)).browser), record.id);
    expect(withReason._tag).toBe("ShareLoadError");
    if (withReason._tag !== "ShareLoadError") throw new Error("expected ShareLoadError");
    expect(withReason.message).toBe("The server answered with an error (HTTP 503)");
    expect(detailOf(withReason)).toBe("Share storage is unavailable (HTTP 503)");
    const bare = await failed(ShareSource.browser(spy(async () => new Response("boom", { status: 502 })).browser), record.id);
    if (bare._tag !== "ShareLoadError") throw new Error("expected ShareLoadError");
    expect(bare.message).toBe("The server answered with an error (HTTP 502)");
    expect(detailOf(bare)).toContain("HTTP 502");
  });

  test("a 200 that is invalid JSON, or not a ShareRecord, is ShareLoadError", async () => {
    const invalid = await failed(ShareSource.browser(spy(async () => new Response("<html>", { status: 200 })).browser), record.id);
    if (invalid._tag !== "ShareLoadError") throw new Error("expected ShareLoadError");
    expect(invalid.message).toBe(SHARE_LOAD_MESSAGE);
    expect(detailOf(invalid)).toContain("invalid JSON");
    const wrong = await failed(ShareSource.browser(spy(json({ id: record.id, title: 1 })).browser), record.id);
    if (wrong._tag !== "ShareLoadError") throw new Error("expected ShareLoadError");
    expect(wrong.message).toBe(SHARE_LOAD_MESSAGE);
    expect(detailOf(wrong)).toContain("unexpected share record");
  });

  test("a network error is ShareLoadError", async () => {
    const probe = spy(async () => {
      throw new TypeError("Failed to fetch");
    });
    const error = await failed(ShareSource.browser(probe.browser), record.id);
    if (error._tag !== "ShareLoadError") throw new Error("expected ShareLoadError");
    expect(error.message).toBe(SHARE_NETWORK_MESSAGE);
    expect(detailOf(error)).toBe("Failed to fetch");
  });

  test("an id that cannot be a share's is ShareNotFound before the network is read", async () => {
    const probe = spy(json(record));
    const error = await failed(ShareSource.browser(probe.browser), "../etc/passwd");
    expect(error._tag).toBe("ShareNotFound");
    expect(probe.requests).toEqual([]);
  });

  test("an id is one path segment in the request", async () => {
    const probe = spy(json({}, 404));
    await failed(ShareSource.browser(probe.browser), "a_b-c_d-e1");
    expect(probe.requests[0]?.url).toBe("/api/share/a_b-c_d-e1");
  });

  test("no ShareLoadError message from the browser's source names a file, function or store", async () => {
    const cases = [
      spy(json({ error: "Share storage is unavailable (KV)", code: "KV_UNAVAILABLE" }, 503)),
      spy(async () => new Response("<html>", { status: 200 })),
      spy(json({ id: record.id, title: 1 })),
      spy(async () => {
        throw new TypeError("Failed to fetch");
      }),
    ];
    for (const probe of cases) {
      const error = await failed(ShareSource.browser(probe.browser), record.id);
      if (error._tag !== "ShareLoadError") throw new Error("expected ShareLoadError");
      expect({ message: error.message, leaks: READER_SAFE.test(error.message) }).toEqual({ message: error.message, leaks: false });
      expect(error.cause).toBeInstanceOf(Error);
    }
  });
});

describe("ShareSource.browser create", () => {
  const spy = (answer: () => Promise<Response>) => {
    const requests: Array<{ readonly url: string; readonly init: RequestInit | undefined }> = [];
    const browser: ShareBrowser = { fetch: async (url, init) => (requests.push({ url, init }), answer()) };
    return { browser, requests };
  };
  const json = (body: unknown, status: number) => async () => new Response(JSON.stringify(body), { status });
  const made = { id: record.id, url: `https://tiger.test/p/${record.id}`, ogUrl: `https://tiger.test/og/p/${record.id}.png`, createdAt: record.createdAt };

  test("POST /api/share with the input as JSON; a 201 decodes with ShareCreatedSchema", async () => {
    const probe = spy(json(made, 201));
    expect(await created(ShareSource.browser(probe.browser), input)).toEqual(made);
    expect(probe.requests).toHaveLength(1);
    expect(probe.requests[0]?.url).toBe("/api/share");
    expect(probe.requests[0]?.init?.method).toBe("POST");
    expect(probe.requests[0]?.init?.headers).toEqual({ "content-type": "application/json", accept: "application/json" });
    expect(JSON.parse(String(probe.requests[0]?.init?.body))).toEqual(input);
  });

  test("a failure is plain words for the reader, the API's reason only in the cause (QA: raw error text on screen)", async () => {
    const tooBig = await creationFailed(ShareSource.browser(spy(json({ error: "Payload too large: spec" }, 413)).browser), input);
    expect(tooBig.message).toBe(SHARE_CREATE_FAILURE.tooBig);
    expect(detailOf(tooBig)).toBe("Payload too large: spec (HTTP 413)");
    const tooBigByCode = await creationFailed(ShareSource.browser(spy(json({ error: "Payload too large: cfg", code: "PAYLOAD_TOO_LARGE" }, 400)).browser), input);
    expect(tooBigByCode.message).toBe(SHARE_CREATE_FAILURE.tooBig);
    const empty = await creationFailed(ShareSource.browser(spy(json({ error: "The spec is empty", code: "EMPTY_SPEC" }, 400)).browser), input);
    expect(empty.message).toBe(SHARE_CREATE_FAILURE.empty);
    const down = await creationFailed(ShareSource.browser(spy(json({ error: "Share storage is unavailable", code: "KV_UNAVAILABLE" }, 503)).browser), input);
    expect(down.message).toBe(SHARE_CREATE_FAILURE.unavailable);
    expect(detailOf(down)).toBe("Share storage is unavailable (HTTP 503)");
    const bare = await creationFailed(ShareSource.browser(spy(async () => new Response("boom", { status: 502, statusText: "Bad Gateway" })).browser), input);
    expect(bare.message).toBe(SHARE_CREATE_FAILURE.unavailable);
    expect(detailOf(bare)).toBe("HTTP 502 Bad Gateway");
  });

  test("a network error, invalid JSON, or a reply that is not a share is the 'unavailable' sentence with the detail in the cause", async () => {
    const offline = await creationFailed(
      ShareSource.browser(
        spy(async () => {
          throw new TypeError("Failed to fetch");
        }).browser,
      ),
      input,
    );
    expect(offline.message).toBe(SHARE_CREATE_FAILURE.unavailable);
    expect(detailOf(offline)).toBe("network error: Failed to fetch");
    const invalid = await creationFailed(ShareSource.browser(spy(async () => new Response("<html>", { status: 201 })).browser), input);
    expect(invalid.message).toBe(SHARE_CREATE_FAILURE.unavailable);
    expect(detailOf(invalid)).toContain("invalid JSON");
    for (const body of [{ id: "nope" }, { ...made, id: "../etc" }, { ...made, url: 5 }]) {
      const malformed = await creationFailed(ShareSource.browser(spy(json(body, 201)).browser), input);
      expect(malformed.message).toBe(SHARE_CREATE_FAILURE.unavailable);
      expect(detailOf(malformed)).toContain("unexpected share reply");
    }
  });

  test("no reader's sentence carries a status code, a field name or the API's words", async () => {
    const answers = [
      spy(json({ error: "Payload too large: spec" }, 413)),
      spy(json({ error: "Share storage is unavailable", code: "KV_UNAVAILABLE" }, 503)),
      spy(async () => {
        throw new TypeError("Failed to fetch");
      }),
      spy(json({ id: "nope" }, 201)),
    ];
    for (const probe of answers) {
      const error = await creationFailed(ShareSource.browser(probe.browser), input);
      expect(error.message).not.toMatch(/HTTP|\{|network|API|Payload|fetch/i);
    }
  });
});
