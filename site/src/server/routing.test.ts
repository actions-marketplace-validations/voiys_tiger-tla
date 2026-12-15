/**
 * The Worker's routing, black-box: one `worker.fetch` per request over a fake `ASSETS` (the real
 * `index.html` shell and the synced `/presets.js`) and a fake `SHARES_KV`.
 *
 *   1. a missing page answers a Markdown 404 when Markdown was asked for (Accept or `.md`), HTML otherwise
 *   2. `/learn/.md` is a 404 like `/.md`, not the learn index
 *   3. HEAD sends no body and the length a GET would send, never `content-length: 0` on a 200
 *   4. an error a reader or a client can see names no file, function, store or type
 */
import { describe, expect, mock, test } from "bun:test";
import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { forgetPresetCatalog } from "../content/agent/presets.ts";
import type { EdgeContext, WorkerEnv } from "../contracts.ts";
import { PresetLoadError, PresetSource, PRESET_LOAD_MESSAGE } from "../data/PresetSource.ts";
import { SHARE_LOAD_MESSAGE, ShareLoadError, ShareSource } from "../data/ShareSource.ts";
import { presetSourceForWorker, shareSourceFromKv } from "./dataSources.ts";

// og.ts statically imports workerd's wasm build, which cannot initialise under bun; the Worker only reaches it under /og/.
mock.module("@cf-wasm/og/workerd", () => ({ ImageResponse: { async: async () => new Response(null) } }));

const SITE = join(import.meta.dir, "..", "..");
const ORIGIN = "https://tiger-tla.test";
const SHELL_HTML = readFileSync(join(SITE, "index.html"), "utf8");
const PRESETS_JS = readFileSync(join(SITE, "public", "presets.js"), "utf8");

/** Anything that tells a reader which file, function, store or type the site is built from. */
const INTERNAL_NAME = /\.tsx?\b|\bsrc\/|SHARES_KV|\bshare:\S|shareSourceFromKv|presetSourceForWorker|dataSources|ShareCreateInput|ShareRecordSchema|loadPresetCatalog/;

const envWith = (kv: { readonly get: (key: string, type?: string) => Promise<unknown> }, assets?: (pathname: string) => Response): WorkerEnv =>
  ({
    ASSETS: {
      fetch: async (input: Request | string | URL) => {
        const pathname = new URL(input instanceof Request ? input.url : String(input)).pathname;
        return assets?.(pathname) ?? new Response(pathname === "/presets.js" ? PRESETS_JS : SHELL_HTML);
      },
    },
    SHARES_KV: kv,
    SITE_ORIGIN: ORIGIN,
  }) as unknown as WorkerEnv;

const NO_SHARES = { get: async () => null };
const CTX = { waitUntil() {}, passThroughOnException() {} } as unknown as EdgeContext["ctx"];

const request = async (path: string, init: RequestInit = {}, env: WorkerEnv = envWith(NO_SHARES)): Promise<Response> => {
  const { default: worker } = await import("../worker.ts");
  return worker.fetch(new Request(`${ORIGIN}${path}`, init), env, CTX);
};

const markdown = { headers: { accept: "text/markdown" } };
const summary = (path: string, res: Response) => ({ path, status: res.status, type: res.headers.get("content-type"), vary: res.headers.get("vary") });

describe("one rule for every missing page", () => {
  test("a missing page answers a Markdown 404 when Markdown was asked for by Accept, with Vary: Accept", async () => {
    for (const path of ["/nope", "/p/missing1234", "/docs/reference/missing", "/learn/99-nope"]) {
      const res = await request(path, markdown);
      expect(summary(path, res)).toEqual({ path, status: 404, type: "text/markdown; charset=utf-8", vary: "Accept" });
      expect(await res.text()).toContain("# Not found");
    }
  });

  test("a missing page answers a Markdown 404 for a `.md` path", async () => {
    for (const path of ["/nope.md", "/p/missing1234.md", "/docs/reference/missing.md", "/learn/99-nope.md"]) {
      const res = await request(path);
      expect({ path, status: res.status, type: res.headers.get("content-type") }).toEqual({ path, status: 404, type: "text/markdown; charset=utf-8" });
    }
  });

  test("a Markdown 404 says the path that was requested, with or without `.md`", async () => {
    for (const path of ["/nope", "/nope.md", "/p/missing1234", "/docs/reference/missing", "/docs/reference/missing.md", "/learn/99-nope", "/learn/99-nope.md"]) {
      const res = await request(path, markdown);
      expect(await res.text()).toContain(`Nothing lives at \`${path}\`.`);
    }
  });

  test("a missing page answers an HTML 404 when Markdown was not asked for", async () => {
    for (const path of ["/nope", "/p/missing1234", "/docs/reference/missing"]) {
      const res = await request(path, { headers: { accept: "text/html" } });
      expect({ path, status: res.status, type: res.headers.get("content-type") }).toEqual({ path, status: 404, type: "text/html; charset=utf-8" });
    }
  });

  test("a page that exists is not a 404 under Accept: text/markdown", async () => {
    const res = await request("/playground", markdown);
    expect(summary("/playground", res)).toEqual({ path: "/playground", status: 200, type: "text/markdown; charset=utf-8", vary: "Accept" });
  });
});

describe("/learn/.md", () => {
  test("is a 404 like /.md, not the learn index", async () => {
    for (const path of ["/.md", "/learn/.md", "/docs/.md", "/docs/reference/.md"]) {
      const res = await request(path);
      expect({ path, status: res.status, type: res.headers.get("content-type") }).toEqual({ path, status: 404, type: "text/markdown; charset=utf-8" });
    }
    expect((await request("/learn.md")).status).toBe(200);
  });
});

describe("HEAD", () => {
  test("sends no body and the length a GET would send, never `content-length: 0` on a 200", async () => {
    for (const path of ["/llms.txt", "/skill.md", "/", "/docs/reference/cli.md", "/robots.txt"]) {
      const get = await request(path);
      const length = new TextEncoder().encode(await get.text()).byteLength;
      const head = await request(path, { method: "HEAD" });
      expect({ path, status: head.status, body: head.body, length: head.headers.get("content-length") }).toEqual({
        path,
        status: get.status,
        body: null,
        length: String(length),
      });
      expect(length).toBeGreaterThan(0);
    }
  });

  test("a redirect has no body to measure: HEAD answers its status and location", async () => {
    const head = await request("/learn/", { method: "HEAD" });
    expect({ status: head.status, location: head.headers.get("location"), body: head.body }).toEqual({ status: 301, location: "/learn", body: null });
  });
});

describe("error strings name no file, function, store or type", () => {
  const shareId = "abcd1234";
  const kvThatThrows = (error: unknown) => ({
    get: async () => {
      throw error;
    },
  });
  const quiet = async <T>(run: () => Promise<T>): Promise<T> => {
    const original = console.error;
    console.error = () => {};
    try {
      return await run();
    } finally {
      console.error = original;
    }
  };

  test("a damaged share record: the client gets a fixed sentence, the detail stays in the log", async () => {
    const logged: Array<unknown> = [];
    const original = console.error;
    console.error = (...args: Array<unknown>) => void logged.push(...args.map((arg) => (arg instanceof Error ? arg.message : String(arg))));
    try {
      for (const kv of [kvThatThrows(new SyntaxError("Unexpected token")), { get: async () => ({ not: "a share" }) }]) {
        for (const [path, init] of [[`/api/share/${shareId}`, {}]] as const) {
          const res = await request(path, init, envWith(kv));
          const body = await res.text();
          expect({ path, status: res.status, code: (JSON.parse(body) as { code: string }).code }).toEqual({ path, status: 500, code: "CORRUPT_RECORD" });
          expect(body).not.toMatch(INTERNAL_NAME);
        }
      }
    } finally {
      console.error = original;
    }
    // The detail is still there for whoever reads the logs.
    expect(logged.join("\n")).toContain("SHARES_KV");
  });

  test("a share POST that is not a share names no type", async () => {
    const res = await request("/api/share", { method: "POST", body: JSON.stringify({ nope: true }) });
    const body = await res.text();
    expect(res.status).toBe(400);
    expect(body).not.toMatch(INTERNAL_NAME);
  });

  test("a share POST over a damaged record, and over a KV that is down, names no store", async () => {
    const post = { method: "POST", body: JSON.stringify({ spec: "---- MODULE M ----\n====", cfg: "" }) };
    for (const kv of [{ get: async () => ({ not: "a share" }) }, kvThatThrows(new Error("KV down"))]) {
      const res = await quiet(() => request("/api/share", post, envWith(kv)));
      expect([500, 503]).toContain(res.status);
      expect(await res.text()).not.toMatch(INTERNAL_NAME);
    }
  });

  test("the reader's sentence for a share that cannot be read is the default one, with the failure as its cause", async () => {
    const failure = new Error("KV is down");
    const shown = await quiet(() =>
      Effect.runPromise(ShareSource.use((source) => source.get(shareId)).pipe(Effect.flip, Effect.provide(shareSourceFromKv(envWith(kvThatThrows(failure)))))),
    );
    expect(shown).toBeInstanceOf(ShareLoadError);
    if (!(shown instanceof ShareLoadError)) return;
    expect(shown.message).toBe(SHARE_LOAD_MESSAGE);
    expect(shown.message).not.toMatch(INTERNAL_NAME);
    // The detail rides in the cause (a KvError naming the store, itself caused by the failure), for the console.
    const cause = shown.cause as Error;
    expect(cause.message).toContain("SHARES_KV");
    expect(cause.cause).toBe(failure);
  });

  test("the reader's sentence for examples that cannot be loaded is the default one, with the failure as its cause", async () => {
    const env = envWith(NO_SHARES, () => new Response("gone", { status: 500 }));
    forgetPresetCatalog(); // the catalog is cached per isolate
    const shown = await quiet(() =>
      Effect.runPromise(PresetSource.use((source) => source.list).pipe(Effect.flip, Effect.provide(presetSourceForWorker(env, `${ORIGIN}/x`)))),
    );
    expect(shown).toBeInstanceOf(PresetLoadError);
    if (!(shown instanceof PresetLoadError)) return;
    expect(shown.message).toBe(PRESET_LOAD_MESSAGE);
    expect(shown.message).not.toMatch(INTERNAL_NAME);
    expect((shown.cause as Error).message).toContain("/presets.js");
    forgetPresetCatalog();
  });
});
