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
 * Both sides read the same file, `/presets.js`, and end in one `Catalog` (the flat shape both of their
 * parsers produce); `PresetSource.fromCatalog` is the one place that checks it and maps it to the two
 * Schemas a page sees (`SyncedPreset`, `PresetList`: the three flags are one `flags` struct, as a share's).
 *
 * How the two catalogs were reconciled (the Worker's `parsePresetCatalog` in content/agent/presets.ts,
 * the browser's `toPresetCatalog` in pages/playground/workbench.ts), checked against public/presets.js (54
 * presets, 8 groups, every flag a boolean, every group named, every id unique):
 *
 * - Flags: the Worker read `entry.deadlock === true` (a missing flag is false), the browser demanded a
 *   boolean. The browser path here keeps the strict check (a flag that is not a boolean is a
 *   `PresetLoadError`); the Worker's parser is unchanged and lenient, and its output is the same shape.
 * - Integrity: only the browser checked that a preset's group exists. `fromCatalog` checks it for both,
 *   and that ids are unique (`get` would silently pick the first). Either is a `PresetLoadError`.
 * - `DEFAULT_PRESET_ID`: only the browser's catalog carried it, and nothing here needs it, so it is dropped.
 *   The spec's own `ref` field is ignored by both.
 */
import { Context, Effect, Layer, Schema } from "effect";


export const PresetFlags = Schema.Struct({ deadlock: Schema.Boolean, symbolic: Schema.Boolean, symmetry: Schema.Boolean });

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

/** A preset as `/presets.js` holds it (flags flat). */
const CatalogPreset = Schema.Struct({
  id: Schema.String,
  group: Schema.String,
  name: Schema.String,
  note: Schema.String,
  deadlock: Schema.Boolean,
  symbolic: Schema.Boolean,
  symmetry: Schema.Boolean,
  tla: Schema.String,
  cfg: Schema.String,
});

/** What both sides load: the groups, and the presets with flat flags. Structurally the Worker's `PresetCatalog` and the browser's. */
export const Catalog = Schema.Struct({
  groups: Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String })),
  presets: Schema.Array(CatalogPreset),
});
export type Catalog = typeof Catalog.Type;

/** The `PRESET_GROUPS` and `PRESETS` exports of `/presets.js` (its other exports are ignored). */
const PresetsModule = Schema.Struct({ PRESET_GROUPS: Catalog.fields.groups, PRESETS: Catalog.fields.presets });
const decodePresetsModule = Schema.decodeUnknownSync(PresetsModule);

const messageOf = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

/** The `PresetLoadError` for a failed load: the reader's sentence, with the failure as its `cause` (and in the console). */
const loadError = (cause: unknown): PresetLoadError => {
  console.error("[tiger-tla] the examples (/presets.js) could not be loaded:", cause);
  return new PresetLoadError({ cause });
};

const checked = (catalog: Catalog): Effect.Effect<Catalog, PresetLoadError> =>
  Effect.suspend(() => {
    const groups = new Set(catalog.groups.map((group) => group.id));
    const seen = new Set<string>();
    for (const preset of catalog.presets) {
      if (!groups.has(preset.group)) return Effect.fail(loadError(new Error(`preset ${preset.id} names unknown group ${preset.group}`)));
      if (seen.has(preset.id)) return Effect.fail(loadError(new Error(`preset id ${preset.id} appears twice`)));
      seen.add(preset.id);
    }
    return Effect.succeed(catalog);
  });

const flagsOf = ({ deadlock, symbolic, symmetry }: { readonly deadlock: boolean; readonly symbolic: boolean; readonly symmetry: boolean }) => ({ deadlock, symbolic, symmetry });

/** What the browser's catalog reads, injected so a test needs no browser. */
export interface PresetBrowser {
  /** The page's origin (`/presets.js` is imported by absolute URL). Throws where there is no window. */
  readonly origin: () => string;
  /** `import(url)`. */
  readonly importModule: (url: string) => Promise<unknown>;
}

/** The page's own `window` and dynamic `import`, read when the catalog loads and never before. */
const pageBrowser: PresetBrowser = {
  origin: () => {
    if (typeof window === "undefined") {
      throw new Error("PresetSource.layer is the browser's: there is no window here (the server uses presetSourceForWorker, src/server/dataSources.ts)");
    }
    return window.location.origin;
  },
  // Vite dev rewrites a root-relative dynamic import to `<path>?import`, which its public-dir middleware answers with a 500: so, an absolute URL, and `@vite-ignore`.
  importModule: (url) => import(/* @vite-ignore */ url) as Promise<unknown>,
};

/** `/presets.js` as a `Catalog`, imported once per visit (a failure is not kept, so a retry can succeed). */
const browserCatalog = (browser: PresetBrowser): Effect.Effect<Catalog, PresetLoadError> => {
  let pending: Promise<Catalog> | null = null;
  const read = async (): Promise<Catalog> => {
    const mod = await browser.importModule(new URL("/presets.js", browser.origin()).href);
    if (typeof mod !== "object" || mod === null) throw new Error("did not evaluate to a module namespace");
    const { PRESET_GROUPS, PRESETS } = mod as Record<string, unknown>;
    try {
      const decoded = decodePresetsModule({ PRESET_GROUPS, PRESETS });
      return { groups: decoded.PRESET_GROUPS, presets: decoded.PRESETS };
    } catch (error) {
      throw new Error(`PRESET_GROUPS / PRESETS do not match { id, group, name, note, deadlock, symbolic, symmetry, tla, cfg }: ${messageOf(error)}`, { cause: error });
    }
  };
  return Effect.tryPromise({
    try: () => {
      pending ??= read().catch((error: unknown) => {
        pending = null;
        throw error;
      });
      return pending;
    },
    catch: loadError,
  });
};

export class PresetSource extends Context.Service<
  PresetSource,
  {
    /** One preset, with its files: `PresetNotFound` when no preset has this id. */
    readonly get: (id: string) => Effect.Effect<SyncedPreset, PresetNotFound | PresetLoadError>;
    /** The groups and every preset without its files. */
    readonly list: Effect.Effect<PresetList, PresetLoadError>;
  }
>()("tiger/data/PresetSource") {
  /**
   * The shared core: a service over `load`, which runs on every `get` and `list` (cache in `load`, as
   * `worker` and `layer` do). The catalog is checked first (every group named, every id unique);
   * a breach is `PresetLoadError`.
   */
  static readonly fromCatalog = (load: Effect.Effect<Catalog, PresetLoadError>) => {
    const catalog = load.pipe(Effect.flatMap(checked));
    return Layer.succeed(this, {
      get: (id) =>
        catalog.pipe(
          Effect.flatMap(({ presets }): Effect.Effect<SyncedPreset, PresetNotFound> => {
            const preset = presets.find((candidate) => candidate.id === id);
            if (preset === undefined) return Effect.fail(new PresetNotFound({ id }));
            const { id: presetId, group, name, note, tla, cfg } = preset;
            return Effect.succeed({ id: presetId, group, name, note, flags: flagsOf(preset), tla, cfg });
          }),
        ),
      list: catalog.pipe(
        Effect.map(({ groups, presets }): PresetList => ({
          groups: groups.map(({ id, label }) => ({ id, label })),
          presets: presets.map((preset) => ({ id: preset.id, group: preset.group, name: preset.name, note: preset.note, flags: flagsOf(preset) })),
        })),
      ),
    });
  };

  /**
   * The browser's, over what it can read: `/presets.js` by dynamic import, once per visit. `PresetSource.layer`
   * is this over the page's `window` and `import()`; a test passes its own.
   */
  static readonly browser = (browser: PresetBrowser) => this.fromCatalog(browserCatalog(browser));

  /** The browser's own. Neither `window` nor `import()` is touched until the first `get` or `list`. */
  static readonly layer = this.browser(pageBrowser);

  /** A catalog kept in memory: for tests. It is checked like any other (`fromCatalog`). */
  static readonly memory = (catalog: Catalog) => this.fromCatalog(Effect.succeed(catalog));
}
