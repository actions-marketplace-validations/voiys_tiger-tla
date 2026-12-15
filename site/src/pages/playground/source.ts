/**
 * Where the playground's spec comes from, and what a share must fit in. DOM-free and side-effect free,
 * so it is unit tested.
 *
 * - Hash links from the docs/ workbench: `#preset=<id>` and
 *   `#spec=<base64url JSON { tla, cfg, d, s, y }>` (the format links have always used)
 *   still decode: `HashSpec` is the one Schema for the payload, in both directions.
 * - Reading a share and creating one are `ShareSource`'s (src/data).
 */
import { Effect, Schema, SchemaGetter, SchemaIssue } from "effect";
import * as Result from "effect/Result";

import { SHARE_LIMITS, ShareFlagsSchema } from "../../contracts.ts";

/** A spec as the playground opens it: both files and the check's flags. */
export const SpecSourceSchema = Schema.Struct({ tla: Schema.String, cfg: Schema.String, flags: ShareFlagsSchema });
export type SpecSource = typeof SpecSourceSchema.Type;

// ---------------------------------------------------------------------------
// Hash links
// ---------------------------------------------------------------------------

export type HashSource =
  | { readonly _tag: "None" }
  | { readonly _tag: "Preset"; readonly id: string }
  | { readonly _tag: "Spec"; readonly spec: SpecSource }
  | { readonly _tag: "BadSpec"; readonly reason: string };

/** The bytes of a link, read as UTF-8 text (bytes that are not UTF-8 are not a link, not replaced by U+FFFD). */
const Utf8FromBase64Url = Schema.Uint8ArrayFromBase64Url.pipe(
  Schema.decodeTo(Schema.String, {
    decode: SchemaGetter.transformEffect((bytes: Uint8Array) =>
      Effect.try({
        try: () => new TextDecoder("utf-8", { fatal: true }).decode(bytes),
        catch: () => new SchemaIssue.InvalidValue({ message: "the link is not UTF-8 text" }),
      }),
    ),
    encode: SchemaGetter.transform((text: string) => new TextEncoder().encode(text)),
  }),
);

/**
 * The JSON a link carries (`{ tla, cfg, d, s, y }`), as `SpecSource`. Only `tla` is required;
 * `cfg` that is not text is empty, and the flags are read as every link already shared expects: `d !== 0` is deadlock
 * on, `s === 1` symbolic, `y === 1` symmetry. Other keys are ignored.
 */
const SpecFromPayload = Schema.Struct({
  tla: Schema.String,
  cfg: Schema.optionalKey(Schema.Unknown),
  d: Schema.optionalKey(Schema.Unknown),
  s: Schema.optionalKey(Schema.Unknown),
  y: Schema.optionalKey(Schema.Unknown),
}).pipe(
  Schema.decodeTo(SpecSourceSchema, {
    decode: SchemaGetter.transform((payload) => ({
      tla: payload.tla,
      cfg: typeof payload.cfg === "string" ? payload.cfg : "",
      flags: { deadlock: payload.d !== 0, symbolic: payload.s === 1, symmetry: payload.y === 1 },
    })),
    encode: SchemaGetter.transform((spec) => ({
      tla: spec.tla,
      cfg: spec.cfg,
      d: spec.flags.deadlock ? 1 : 0,
      s: spec.flags.symbolic ? 1 : 0,
      y: spec.flags.symmetry ? 1 : 0,
    })),
  }),
);

/** A `#spec=` value (base64url of the UTF-8 JSON payload) and the `SpecSource` it carries. */
export const HashSpec = Utf8FromBase64Url.pipe(Schema.decodeTo(Schema.fromJsonString(SpecFromPayload)));

/** A `#spec=` link that is not a spec: the reader's sentence, and what the Schema said as `cause`. */
export class BadHashSpec extends Schema.TaggedError<BadHashSpec>()("BadHashSpec", {
  message: Schema.String,
  cause: Schema.optionalKey(Schema.Unknown),
}) {}

/** What a reader is told about a `#spec=` link that cannot be read (it follows "could not be read (" in `badLinkNote`). */
export const BAD_HASH_SPEC_MESSAGE = "it is damaged or carries no spec";

const decodeHashSpecResult = Schema.decodeUnknownResult(HashSpec);

/** The spec a `#spec=` value carries, or `BadHashSpec`. Accepts the payload of every link already shared. */
export const decodeHashSpec = (encoded: string): Result.Result<SpecSource, BadHashSpec> =>
  Result.mapError(decodeHashSpecResult(encoded), (cause) => new BadHashSpec({ message: BAD_HASH_SPEC_MESSAGE, cause }));

/** Same encoding every link already shared uses, so old and new links round-trip. */
export const encodeHashSpec = (spec: SpecSource): string => Schema.encodeSync(HashSpec)(spec);

export const readHashSource = (hash: string): HashSource => {
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const preset = params.get("preset");
  if (preset !== null && preset !== "") return { _tag: "Preset", id: preset };
  const spec = params.get("spec");
  if (spec === null) return { _tag: "None" };
  const decoded = decodeHashSpec(spec);
  return Result.isSuccess(decoded) ? { _tag: "Spec", spec: decoded.success } : { _tag: "BadSpec", reason: decoded.failure.message };
};

// ---------------------------------------------------------------------------
// Sizes vs share caps
// ---------------------------------------------------------------------------

const encoder = new TextEncoder();

export interface ShareSizes {
  readonly specBytes: number;
  readonly cfgBytes: number;
  readonly titleChars: number;
}

export const measureShare = (spec: string, cfg: string, title: string): ShareSizes => {
  let titleChars = 0;
  for (const _ of title.trim()) titleChars += 1;
  return { specBytes: encoder.encode(spec).byteLength, cfgBytes: encoder.encode(cfg).byteLength, titleChars };
};

/** First cap the sizes break, or null when the share fits. */
export const shareOverLimit = (sizes: ShareSizes): string | null => {
  if (sizes.specBytes > SHARE_LIMITS.MAX_SPEC_BYTES) return "The spec is over the 64 KiB share limit.";
  if (sizes.cfgBytes > SHARE_LIMITS.MAX_CFG_BYTES) return "The config is over the 16 KiB share limit.";
  if (sizes.titleChars > SHARE_LIMITS.MAX_TITLE_CHARS) return `The title is over ${SHARE_LIMITS.MAX_TITLE_CHARS} characters.`;
  return null;
};
