/**
 * The synced presets (the playground's `?preset=<id>` and its picker), behind a service, on the server
 * and in the browser. A page's `Query.Service` fetcher asks `PresetSource` and never names `ASSETS`,
 * `import()` or `/presets.js`:
 *
 *   const presets = yield* PresetSource;
 *   return ({ id }) => presets.get(id);   // GetPreset
 *   return () => presets.list;            // ListPresets
 *   // the Worker renders with `presetSourceForWorker(env, request.url)` (src/server/dataSources.ts); the browser with `PresetSource.layer`.
 *
 * The implementation is presetLive.ts, its own chunk: `PresetSource.layer` (and the other factories) load it
 * on first use, matching `WasmClient.layer`, so the entry chunk carries none of the `/presets.js` loader or
 * catalog Schemas.
 */
import { Context, Effect, Layer, Schema } from "effect";

const PresetFlags = Schema.Struct({ deadlock: Schema.Boolean, symbolic: Schema.Boolean, symmetry: Schema.Boolean });

/** One synced preset, with its files: what `?preset=<id>` opens. */
export const SyncedPreset = Schema.Struct({
  id: Schema.String,
  group: Schema.String,
  name: Schema.String,
  note: Schema.String,
  flags: PresetFlags,
  tla: Schema.String,
  cfg: Schema.String,
});
export type SyncedPreset = typeof SyncedPreset.Type;

/** The picker's list: the groups, and every preset without its files. */
export const PresetList = Schema.Struct({
  groups: Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String })),
  presets: Schema.Array(Schema.Struct({ id: Schema.String, group: Schema.String, name: Schema.String, note: Schema.String, flags: PresetFlags })),
});
export type PresetList = typeof PresetList.Type;

export class PresetNotFound extends Schema.TaggedError<PresetNotFound>()("PresetNotFound", { id: Schema.String }) {}

/** What a reader sees when the examples cannot be loaded. It names no file, function or store; what went wrong for a developer rides in the error's `cause`. */
export const PRESET_LOAD_MESSAGE = "The examples could not be loaded";

/** `message` is the reader's sentence (it defaults to `PRESET_LOAD_MESSAGE`); `cause` is the detail for the console and the logs. */
export class PresetLoadError extends Schema.TaggedError<PresetLoadError>()("PresetLoadError", {
  message: Schema.String.pipe(Schema.withConstructorDefault(Effect.succeed(PRESET_LOAD_MESSAGE))),
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

/** What both sides load: the groups, and the presets with flat flags. Structurally the Worker's `PresetCatalog` and the browser's. */
export interface Catalog {
  readonly groups: ReadonlyArray<{ readonly id: string; readonly label: string }>;
  readonly presets: ReadonlyArray<{
    readonly id: string;
    readonly group: string;
    readonly name: string;
    readonly note: string;
    readonly deadlock: boolean;
    readonly symbolic: boolean;
    readonly symmetry: boolean;
    readonly tla: string;
    readonly cfg: string;
  }>;
}

/** What the browser's catalog reads, injected so a test needs no browser. */
export interface PresetBrowser {
  /** The page's origin (`/presets.js` is imported by absolute URL). Throws where there is no window. */
  readonly origin: () => string;
  /** `import(url)`. */
  readonly importModule: (url: string) => Promise<unknown>;
}

export interface PresetSourceApi {
  /** One preset, with its files: `PresetNotFound` when no preset has this id. */
  readonly get: (id: string) => Effect.Effect<SyncedPreset, PresetNotFound | PresetLoadError>;
  /** The groups and every preset without its files. */
  readonly list: Effect.Effect<PresetList, PresetLoadError>;
}

const lazyLayer = (tag: typeof PresetSource, make: (live: typeof import("./presetLive.ts")) => PresetSourceApi) => {
  let cached: Promise<PresetSourceApi> | undefined;
  const service = () => (cached ??= import("./presetLive.ts").then(make));
  return Layer.succeed(tag, {
    get: (id) => Effect.tryPromise({ try: service, catch: (cause) => new PresetLoadError({ cause }) }).pipe(Effect.flatMap((api) => api.get(id))),
    list: Effect.tryPromise({ try: service, catch: (cause) => new PresetLoadError({ cause }) }).pipe(Effect.flatMap((api) => api.list)),
  });
};

export class PresetSource extends Context.Service<PresetSource, PresetSourceApi>()("tiger/data/PresetSource") {
  /** The shared core: a service over `load`, checked first (every group named, every id unique). */
  static readonly fromCatalog = (load: Effect.Effect<Catalog, PresetLoadError>) => lazyLayer(this, (live) => live.fromCatalogService(load));

  /** The browser's, over `/presets.js` by dynamic import, once per visit. */
  static readonly browser = (browser: PresetBrowser) => lazyLayer(this, (live) => live.browserService(browser));

  /** The browser's own. Neither `window` nor `import()` is touched until the first `get` or `list`. */
  static readonly layer = lazyLayer(this, (live) => live.pageService);

  /** A catalog kept in memory: for tests. It is checked like any other (`fromCatalog`). */
  static readonly memory = (catalog: Catalog) => lazyLayer(this, (live) => live.memoryService(catalog));
}
