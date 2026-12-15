import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";

import type { ShareRecord, WorkerEnv } from "../contracts.ts";
import { INITIAL_SHARE_ELEMENT_ID, ShareSource, type ShareBrowser } from "./ShareSource.ts";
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

  test("KV failing is ShareLoadError carrying the message, never ShareNotFound", async () => {
    const { env } = envWith(async () => {
      throw new Error("kv exploded");
    });
    const error = await failed(shareSourceFromKv(env), record.id);
    expect(error._tag).toBe("ShareLoadError");
    expect(error._tag === "ShareLoadError" && error.id).toBe(record.id);
    expect(error._tag === "ShareLoadError" && error.message).toContain(`SHARES_KV get share:${record.id} failed`);
  });

  test("a stored value that is not a ShareRecord is ShareLoadError", async () => {
    const { env } = envWith(async () => ({ id: record.id, title: 5 }));
    const error = await failed(shareSourceFromKv(env), record.id);
    expect(error._tag).toBe("ShareLoadError");
    expect(error._tag === "ShareLoadError" && error.message).toContain("does not match ShareRecordSchema");
  });
});

describe("ShareSource.browser", () => {
  interface Spy {
    readonly browser: ShareBrowser;
    readonly requests: Array<{ readonly url: string; readonly init: RequestInit | undefined }>;
    readonly reads: { count: number };
  }

  /** An injected document (`embedded`: the element's text, or null for none) and `fetch` (`answer`). */
  const spy = (embedded: string | null | (() => never), answer: () => Promise<Response> = async () => new Response("unexpected request", { status: 500 })): Spy => {
    const requests: Spy["requests"] = [];
    const reads = { count: 0 };
    const browser: ShareBrowser = {
      embeddedText: () => {
        reads.count += 1;
        return typeof embedded === "function" ? embedded() : embedded;
      },
      fetch: async (url, init) => (requests.push({ url, init }), answer()),
    };
    return { browser, requests, reads };
  };

  const json = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

  test("building the Layer touches neither the document nor fetch", () => {
    const probe = spy("{}");
    ShareSource.browser(probe.browser);
    expect(probe.reads.count).toBe(0);
    expect(probe.requests).toEqual([]);
  });

  test("the record the Worker embedded for this id is the share, with no request", async () => {
    const probe = spy(JSON.stringify(record));
    expect(await found(ShareSource.browser(probe.browser), record.id)).toEqual(record);
    expect(probe.requests).toEqual([]);
  });

  test("an embedded record for another id is not used: the API answers", async () => {
    const probe = spy(JSON.stringify(other), json(record));
    expect(await found(ShareSource.browser(probe.browser), record.id)).toEqual(record);
    expect(probe.requests.map((request) => request.url)).toEqual([`/api/share/${record.id}`]);
  });

  test("no embedded record: GET /api/share/:id (JSON accepted), a 200 decodes with ShareRecordSchema", async () => {
    const probe = spy(null, json(record));
    expect(await found(ShareSource.browser(probe.browser), record.id)).toEqual(record);
    expect(probe.requests).toHaveLength(1);
    expect(probe.requests[0]?.url).toBe(`/api/share/${record.id}`);
    expect(probe.requests[0]?.init?.headers).toEqual({ accept: "application/json" });
  });

  test("a 404 is ShareNotFound", async () => {
    const probe = spy(null, json({ error: "Share not found", code: "NOT_FOUND" }, 404));
    const error = await failed(ShareSource.browser(probe.browser), record.id);
    expect(error._tag).toBe("ShareNotFound");
    expect(error._tag === "ShareNotFound" && error.id).toBe(record.id);
  });

  test("any other status is ShareLoadError, with the API's own reason when it sent one", async () => {
    const withReason = await failed(ShareSource.browser(spy(null, json({ error: "Share storage is unavailable", code: "KV_UNAVAILABLE" }, 503)).browser), record.id);
    expect(withReason._tag).toBe("ShareLoadError");
    expect(withReason._tag === "ShareLoadError" && withReason.message).toBe("Share storage is unavailable (HTTP 503)");
    const bare = await failed(ShareSource.browser(spy(null, async () => new Response("boom", { status: 502 })).browser), record.id);
    expect(bare._tag === "ShareLoadError" && bare.message).toContain("HTTP 502");
  });

  test("a 200 that is invalid JSON, or not a ShareRecord, is ShareLoadError", async () => {
    const invalid = await failed(ShareSource.browser(spy(null, async () => new Response("<html>", { status: 200 })).browser), record.id);
    expect(invalid._tag === "ShareLoadError" && invalid.message).toContain("invalid JSON");
    const wrong = await failed(ShareSource.browser(spy(null, json({ id: record.id, title: 1 })).browser), record.id);
    expect(wrong._tag).toBe("ShareLoadError");
    expect(wrong._tag === "ShareLoadError" && wrong.message).toContain("Unexpected share record");
  });

  test("a network error is ShareLoadError", async () => {
    const probe = spy(null, async () => {
      throw new TypeError("Failed to fetch");
    });
    const error = await failed(ShareSource.browser(probe.browser), record.id);
    expect(error._tag).toBe("ShareLoadError");
    expect(error._tag === "ShareLoadError" && error.message).toBe("Failed to fetch");
  });

  test("a broken embedded payload is ShareLoadError (a server bug is not a 404), and no request follows", async () => {
    const notJson = spy("{ nope");
    const first = await failed(ShareSource.browser(notJson.browser), record.id);
    expect(first._tag === "ShareLoadError" && first.message).toBe(`#${INITIAL_SHARE_ELEMENT_ID} is not valid JSON`);
    const notRecord = spy(JSON.stringify({ id: record.id }));
    const second = await failed(ShareSource.browser(notRecord.browser), record.id);
    expect(second._tag === "ShareLoadError" && second.message).toContain("does not match ShareRecordSchema");
    expect(notJson.requests).toEqual([]);
    expect(notRecord.requests).toEqual([]);
  });

  test("an id that cannot be a share's is ShareNotFound before the document or the network is read", async () => {
    const probe = spy(JSON.stringify(record), json(record));
    const error = await failed(ShareSource.browser(probe.browser), "../etc/passwd");
    expect(error._tag).toBe("ShareNotFound");
    expect(probe.reads.count).toBe(0);
    expect(probe.requests).toEqual([]);
  });

  test("an id is one path segment in the request", async () => {
    const probe = spy(null, json({}, 404));
    await failed(ShareSource.browser(probe.browser), "a_b-c_d-e1");
    expect(probe.requests[0]?.url).toBe("/api/share/a_b-c_d-e1");
  });

  test("a document that throws is ShareLoadError", async () => {
    const probe = spy(() => {
      throw new Error("no document");
    });
    const error = await failed(ShareSource.browser(probe.browser), record.id);
    expect(error._tag === "ShareLoadError" && error.message).toBe("no document");
  });
});

describe("ShareSource.layer", () => {
  test("outside a browser (Bun has no document) get fails as ShareLoadError, naming what is missing; building it did not throw", async () => {
    expect(typeof document).toBe("undefined");
    const error = await failed(ShareSource.layer, record.id);
    expect(error._tag).toBe("ShareLoadError");
    expect(error._tag === "ShareLoadError" && error.message).toContain("there is no document here");
  });
});
