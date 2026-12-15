import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";

import type { WorkerEnv } from "../contracts.ts";
import { forgetPresetCatalog } from "../content/agent/presets.ts";
import { PRESET_LOAD_MESSAGE, PresetLoadError, PresetSource, type Catalog, type PresetBrowser } from "./PresetSource.ts";
import { presetSourceForWorker } from "../server/dataSources.ts";

const ORIGIN = "https://tiger-tla.test";

const catalog: Catalog = {
  groups: [
    { id: "everyday", label: "Everyday machines" },
    { id: "bugs", label: "Deceivingly simple bugs" },
  ],
  presets: [
    { id: "lights", group: "everyday", name: "Lights", note: "A traffic light.", deadlock: true, symbolic: false, symmetry: false, tla: "---- MODULE Lights ----\n====", cfg: "INIT Init" },
    { id: "oversell", group: "bugs", name: "Oversell", note: "Two buyers, one ticket.", deadlock: false, symbolic: true, symmetry: true, tla: "---- MODULE Oversell ----\n====", cfg: "INIT Init\nNEXT Next" },
  ],
};

const get = (layer: Layer.Layer<PresetSource>, id: string) =>
  Effect.gen(function* () {
    const presets = yield* PresetSource;
    return yield* presets.get(id);
  }).pipe(Effect.provide(layer));

const list = (layer: Layer.Layer<PresetSource>) =>
  Effect.gen(function* () {
    const presets = yield* PresetSource;
    return yield* presets.list;
  }).pipe(Effect.provide(layer));

const found = (layer: Layer.Layer<PresetSource>, id: string) => Effect.runPromise(get(layer, id));
const getFailed = (layer: Layer.Layer<PresetSource>, id: string) => Effect.runPromise(get(layer, id).pipe(Effect.flip));
const listed = (layer: Layer.Layer<PresetSource>) => Effect.runPromise(list(layer));
const listFailed = (layer: Layer.Layer<PresetSource>) => Effect.runPromise(list(layer).pipe(Effect.flip));

/** A message a reader can see names no file, function or store. */
const READER_SAFE = /\.(?:ts|js)\b|\bsrc\/|PRESET|Source|presets/;

/** The developer's detail of a `PresetLoadError`: its `cause`'s message. */
const detailOf = (error: { readonly cause?: unknown }): string => (error.cause instanceof Error ? error.cause.message : String(error.cause));

describe("PresetSource.memory / fromCatalog", () => {
  test("get is one preset with its files, the three flags gathered into `flags`", async () => {
    const layer = PresetSource.memory(catalog);
    expect(await found(layer, "oversell")).toEqual({
      id: "oversell",
      group: "bugs",
      name: "Oversell",
      note: "Two buyers, one ticket.",
      flags: { deadlock: false, symbolic: true, symmetry: true },
      tla: "---- MODULE Oversell ----\n====",
      cfg: "INIT Init\nNEXT Next",
    });
  });

  test("an id no preset has is PresetNotFound", async () => {
    const error = await getFailed(PresetSource.memory(catalog), "nope");
    expect(error._tag).toBe("PresetNotFound");
    expect(error._tag === "PresetNotFound" && error.id).toBe("nope");
  });

  test("list is the groups and every preset without its files", async () => {
    const result = await listed(PresetSource.memory(catalog));
    expect(result.groups).toEqual(catalog.groups);
    expect(result.presets).toEqual([
      { id: "lights", group: "everyday", name: "Lights", note: "A traffic light.", flags: { deadlock: true, symbolic: false, symmetry: false } },
      { id: "oversell", group: "bugs", name: "Oversell", note: "Two buyers, one ticket.", flags: { deadlock: false, symbolic: true, symmetry: true } },
    ]);
    for (const preset of result.presets) expect(Object.keys(preset)).not.toContain("tla");
  });

  test("a load that fails is PresetLoadError on both get and list", async () => {
    const layer = PresetSource.fromCatalog(Effect.fail(new PresetLoadError({ message: "asset is down" })));
    const fromGet = await getFailed(layer, "lights");
    expect(fromGet._tag).toBe("PresetLoadError");
    expect(fromGet._tag === "PresetLoadError" && fromGet.message).toBe("asset is down");
    expect((await listFailed(layer))._tag).toBe("PresetLoadError");
  });

  test("a preset naming a group the catalog lacks is PresetLoadError (both get and list)", async () => {
    const layer = PresetSource.memory({ ...catalog, presets: [{ ...catalog.presets[0]!, group: "ghost" }] });
    const fromGet = await getFailed(layer, "lights");
    if (fromGet._tag !== "PresetLoadError") throw new Error("expected PresetLoadError");
    expect(fromGet.message).toBe(PRESET_LOAD_MESSAGE);
    expect(detailOf(fromGet)).toBe("preset lights names unknown group ghost");
    expect((await listFailed(layer))._tag).toBe("PresetLoadError");
  });

  test("two presets with one id are PresetLoadError, not a silent first match", async () => {
    const layer = PresetSource.memory({ ...catalog, presets: [catalog.presets[0]!, { ...catalog.presets[1]!, id: "lights" }] });
    const error = await getFailed(layer, "lights");
    if (error._tag !== "PresetLoadError") throw new Error("expected PresetLoadError");
    expect(error.message).toBe(PRESET_LOAD_MESSAGE);
    expect(detailOf(error)).toBe("preset id lights appears twice");
  });

  test("the load runs per call (the caller caches), so a recovered load is seen", async () => {
    let attempts = 0;
    const layer = PresetSource.fromCatalog(
      Effect.suspend(() => {
        attempts += 1;
        return attempts === 1 ? Effect.fail(new PresetLoadError({ message: "first try" })) : Effect.succeed(catalog);
      }),
    );
    expect((await getFailed(layer, "lights"))._tag).toBe("PresetLoadError");
    expect((await found(layer, "lights")).name).toBe("Lights");
  });
});

/** A small `/presets.js`, as the sync writes it (JSON array literals; the closing `];` on its own line). */
const PRESETS_JS = `export const DEFAULT_PRESET_ID = "lights";

export const PRESET_GROUPS = ${JSON.stringify(catalog.groups, null, 2)};

export const PRESETS = ${JSON.stringify(
  catalog.presets.map((preset) => ({ ...preset, ref: "somewhere" })),
  null,
  2,
)};

export const findPreset = (id) => PRESETS.find((preset) => preset.id === id);
`;

describe("presetSourceForWorker (src/server/dataSources.ts)", () => {
  /** A fake ASSETS (as agent.test.ts builds one) serving `body`; `urls` records what was asked. */
  const envServing = (body: string, status = 200) => {
    const urls: Array<string> = [];
    const env = {
      ASSETS: {
        fetch: async (request: Request) => {
          urls.push(request.url);
          return new Response(body, { status });
        },
      },
      SHARES_KV: { get: async () => null },
    } as unknown as WorkerEnv;
    return { env, urls };
  };

  test("reads /presets.js from ASSETS (at the request's origin), and its presets are the service's", async () => {
    forgetPresetCatalog();
    const { env, urls } = envServing(PRESETS_JS);
    const layer = presetSourceForWorker(env, `${ORIGIN}/p/abcDEF1234?x=1`);
    expect(await found(layer, "oversell")).toEqual({ ...(await found(PresetSource.memory(catalog), "oversell")) });
    expect((await listed(layer)).groups).toEqual(catalog.groups);
    expect(urls).toEqual([`${ORIGIN}/presets.js`]);
    forgetPresetCatalog();
  });

  test("an unknown id is PresetNotFound", async () => {
    forgetPresetCatalog();
    const error = await getFailed(presetSourceForWorker(envServing(PRESETS_JS).env, ORIGIN), "nope");
    expect(error._tag).toBe("PresetNotFound");
    forgetPresetCatalog();
  });

  test("a failing asset is PresetLoadError: a reader's sentence, the Worker's detail in its cause", async () => {
    forgetPresetCatalog();
    const error = await getFailed(presetSourceForWorker(envServing("down", 500).env, ORIGIN), "lights");
    expect(error._tag).toBe("PresetLoadError");
    expect(error._tag === "PresetLoadError" && error.message).not.toContain("/presets.js");
    expect(error._tag === "PresetLoadError" && detailOf(error)).toBe("/presets.js from ASSETS returned HTTP 500");
    expect((await listFailed(presetSourceForWorker(envServing("down", 500).env, ORIGIN)))._tag).toBe("PresetLoadError");
    forgetPresetCatalog();
  });

  test("a malformed asset is PresetLoadError (a deployment bug is loud, not an empty list)", async () => {
    forgetPresetCatalog();
    const error = await listFailed(presetSourceForWorker(envServing("export const PRESETS = 1;").env, ORIGIN));
    expect(error._tag).toBe("PresetLoadError");
    expect(error._tag === "PresetLoadError" && detailOf(error)).toContain("/presets.js");
    forgetPresetCatalog();
  });
});

describe("PresetSource.browser", () => {
  interface Spy {
    readonly browser: PresetBrowser;
    readonly urls: Array<string>;
    readonly origins: { count: number };
  }

  /** An injected window origin and `import()`; `modules` is what each successive import yields (an Error is a rejection). */
  const spy = (...modules: ReadonlyArray<unknown>): Spy => {
    const urls: Array<string> = [];
    const origins = { count: 0 };
    const browser: PresetBrowser = {
      origin: () => (origins.count += 1, ORIGIN),
      importModule: async (url) => {
        const next = modules[Math.min(urls.length, modules.length - 1)];
        urls.push(url);
        if (next instanceof Error) throw next;
        return next;
      },
    };
    return { browser, urls, origins };
  };

  /** The module namespace `/presets.js` evaluates to. */
  const namespace = (overrides: Record<string, unknown> = {}) => ({
    DEFAULT_PRESET_ID: "lights",
    PRESET_GROUPS: catalog.groups,
    PRESETS: catalog.presets.map((preset) => ({ ...preset, ref: "somewhere" })),
    findPreset: () => undefined,
    ...overrides,
  });

  test("building the Layer imports nothing and reads no window", () => {
    const probe = spy(namespace());
    PresetSource.browser(probe.browser);
    expect(probe.urls).toEqual([]);
    expect(probe.origins.count).toBe(0);
  });

  test("imports /presets.js by absolute URL, and serves get and list from it (extra exports and fields ignored)", async () => {
    const probe = spy(namespace());
    const layer = PresetSource.browser(probe.browser);
    expect((await found(layer, "lights")).flags).toEqual({ deadlock: true, symbolic: false, symmetry: false });
    expect(await listed(layer)).toEqual(await listed(PresetSource.memory(catalog)));
    expect(probe.urls).toEqual([`${ORIGIN}/presets.js`]);
  });

  test("loads once per visit: many gets and lists, one import", async () => {
    const probe = spy(namespace());
    const layer = PresetSource.browser(probe.browser);
    await Promise.all([found(layer, "lights"), found(layer, "oversell"), listed(layer)]);
    await listed(layer);
    expect(probe.urls).toHaveLength(1);
  });

  test("an unknown id is PresetNotFound", async () => {
    const error = await getFailed(PresetSource.browser(spy(namespace()).browser), "nope");
    expect(error._tag).toBe("PresetNotFound");
  });

  test("a failed import is PresetLoadError and is not kept: the next call imports again", async () => {
    const probe = spy(new Error("Failed to fetch dynamically imported module"), namespace());
    const layer = PresetSource.browser(probe.browser);
    const error = await getFailed(layer, "lights");
    expect(error._tag).toBe("PresetLoadError");
    if (error._tag !== "PresetLoadError") throw new Error("expected PresetLoadError");
    expect(error.message).toBe(PRESET_LOAD_MESSAGE);
    expect(detailOf(error)).toBe("Failed to fetch dynamically imported module");
    expect((await found(layer, "lights")).name).toBe("Lights");
    expect(probe.urls).toHaveLength(2);
  });

  test("an exotic module is PresetLoadError: not an object, no PRESETS, or a flag that is not a boolean", async () => {
    for (const mod of [
      "nope",
      null,
      { PRESET_GROUPS: catalog.groups },
      namespace({ PRESETS: [{ ...catalog.presets[0]!, deadlock: "yes" }] }),
      namespace({ PRESETS: [{ ...catalog.presets[0]!, symmetry: undefined }] }),
      namespace({ PRESET_GROUPS: [{ id: "everyday" }] }),
    ]) {
      const error = await listFailed(PresetSource.browser(spy(mod).browser));
      if (error._tag !== "PresetLoadError") throw new Error("expected PresetLoadError");
      expect({ message: error.message, leaks: READER_SAFE.test(error.message) }).toEqual({ message: PRESET_LOAD_MESSAGE, leaks: false });
      expect(error.cause).toBeInstanceOf(Error);
    }
  });

  test("an orphan group or a duplicate id in the file is PresetLoadError, as on the Worker", async () => {
    const orphan = namespace({ PRESETS: [{ ...catalog.presets[0]!, group: "ghost" }] });
    expect((await listFailed(PresetSource.browser(spy(orphan).browser)))._tag).toBe("PresetLoadError");
    const twice = namespace({ PRESETS: [catalog.presets[0]!, catalog.presets[0]!] });
    expect((await listFailed(PresetSource.browser(spy(twice).browser)))._tag).toBe("PresetLoadError");
  });
});

describe("PresetSource.layer", () => {
  test("outside a browser (Bun has no window) the first call fails as PresetLoadError, the missing window in its cause; building it did not throw", async () => {
    expect(typeof window).toBe("undefined");
    const error = await listFailed(PresetSource.layer);
    if (error._tag !== "PresetLoadError") throw new Error("expected PresetLoadError");
    expect(error.message).toBe(PRESET_LOAD_MESSAGE);
    expect(detailOf(error)).toContain("there is no window here");
  });
});

describe("the real public/presets.js, through both sides", () => {
  test("the Worker's parser and the browser's import give the same service: same list, same presets", async () => {
    forgetPresetCatalog();
    const path = new URL("../../public/presets.js", import.meta.url);
    const source = await Bun.file(path).text();
    const env = { ASSETS: { fetch: async () => new Response(source) }, SHARES_KV: { get: async () => null } } as unknown as WorkerEnv;
    const worker = presetSourceForWorker(env, ORIGIN);
    const browser = PresetSource.browser({ origin: () => ORIGIN, importModule: () => import(path.href) });

    const fromWorker = await listed(worker);
    const fromBrowser = await listed(browser);
    expect(fromWorker.presets.length).toBeGreaterThan(40);
    expect(fromWorker.groups.length).toBeGreaterThan(1);
    expect(fromBrowser).toEqual(fromWorker);
    for (const { id } of fromWorker.presets) expect(await found(browser, id)).toEqual(await found(worker, id));
    forgetPresetCatalog();
  });
});
