/**
 * The preset service's implementation, in its own chunk: `PresetSource.layer` (PresetSource.ts) loads it on
 * the first `get` or `list`, so the entry chunk carries none of the `/presets.js` loader, catalog Schemas,
 * or validation logic.
 */
import { Effect, Schema } from "effect";

import {
  PresetLoadError,
  PresetNotFound,
  type Catalog,
  type PresetBrowser,
  type PresetList,
  type PresetSourceApi,
  type SyncedPreset,
} from "./PresetSource.ts";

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

const CatalogSchema = Schema.Struct({
  groups: Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String })),
  presets: Schema.Array(CatalogPreset),
});

/** The `PRESET_GROUPS` and `PRESETS` exports of `/presets.js` (its other exports are ignored). */
const PresetsModule = Schema.Struct({ PRESET_GROUPS: CatalogSchema.fields.groups, PRESETS: CatalogSchema.fields.presets });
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

/** The page's own `window` and dynamic `import`, read when the catalog loads and never before. */
const pageBrowser: PresetBrowser = {
  origin: () => {
    if (typeof window === "undefined") {
      throw new Error("PresetSource.layer is the browser's: there is no window here (the server uses presetSourceForWorker)");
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

export const fromCatalogService = (load: Effect.Effect<Catalog, PresetLoadError>): PresetSourceApi => {
  const catalog = load.pipe(Effect.flatMap(checked));
  return {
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
  };
};

export const browserService = (browser: PresetBrowser): PresetSourceApi => fromCatalogService(browserCatalog(browser));
export const pageService: PresetSourceApi = browserService(pageBrowser);
export const memoryService = (catalog: Catalog): PresetSourceApi => fromCatalogService(Effect.succeed(catalog));
