/**
 * What the playground fetches, as queries (data from the request is a query, so
 * the server renders it within the budget and ships it in the state):
 *
 * - `GetShare`: a share's record, for `/p/:id` (title, both files, flags). A missing one is
 *   `ShareNotFound` (the page says so; the Worker answers 404).
 * - `GetPreset`: one synced preset, for `?preset=<id>` (any id that is not a Start here example).
 * - `ListPresets`: every example, for the picker and for the list the page serves (a reader without
 *   scripting and a crawler get a link to every `?preset=`), so it renders on the server too.
 *
 * Their fetchers ask the root's `ShareSource` and `PresetSource` (src/data): the Worker's read KV and
 * the catalog from ASSETS, the browser's the embedded record, the share API and /presets.js.
 */
import { Effect, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Query } from "effect/ui";

import { PresetList, PresetLoadError, PresetNotFound, PresetSource, SyncedPreset } from "../../data/PresetSource.ts";
import { ShareLoadError, ShareNotFound, ShareSource } from "../../data/ShareSource.ts";
import { FlagsSchema, type Loaded, type SharedSpec } from "./model.ts";

/** A share as the page reads it; `createdAt` is for the head (its JSON-LD). */
export const SharedSpecSchema = Schema.Struct({ title: Schema.String, tla: Schema.String, cfg: Schema.String, flags: FlagsSchema, createdAt: Schema.String });

export class GetShare extends Query.Service<GetShare>()("playground/GetShare", {
  args: { id: Schema.String },
  success: SharedSpecSchema,
  error: Schema.Union([ShareNotFound, ShareLoadError]),
  // A share never changes.
  staleTime: "Infinity",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const shares = yield* ShareSource;
      return ({ id }: { readonly id: string }) =>
        shares.get(id).pipe(Effect.map((record) => ({ title: record.title, tla: record.spec, cfg: record.cfg, flags: record.flags, createdAt: record.createdAt })));
    }),
  );
}

export class GetPreset extends Query.Service<GetPreset>()("playground/GetPreset", {
  args: { id: Schema.String },
  success: SyncedPreset,
  error: Schema.Union([PresetNotFound, PresetLoadError]),
  // The catalog changes with a deploy, never within a visit.
  staleTime: "Infinity",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const presets = yield* PresetSource;
      return ({ id }: { readonly id: string }) => presets.get(id);
    }),
  );
}

export class ListPresets extends Query.Service<ListPresets>()("playground/ListPresets", {
  success: PresetList,
  error: PresetLoadError,
  staleTime: "Infinity",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const presets = yield* PresetSource;
      return () => presets.list;
    }),
  );
}

/** A query's result as the page's pure functions take it (model.ts `Loaded`). */
export const loadedOf = <A>(result: AsyncResult.AsyncResult<A, { readonly _tag: string; readonly message?: string }> | undefined): Loaded<A> => {
  if (result === undefined) return { _tag: "Idle" };
  if (AsyncResult.isSuccess(result)) return { _tag: "Ready", value: result.value };
  if (AsyncResult.isFailure(result)) {
    const error = AsyncResult.error(result);
    if (error._tag === "None") return { _tag: "Failed", message: "the request failed" };
    if (error.value._tag === "ShareNotFound" || error.value._tag === "PresetNotFound") return { _tag: "Missing" };
    return { _tag: "Failed", message: error.value.message ?? error.value._tag };
  }
  return { _tag: "Loading" };
};

export type { PresetList, SharedSpec, SyncedPreset };
