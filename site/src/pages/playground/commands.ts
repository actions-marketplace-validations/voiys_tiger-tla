/**
 * Every side effect of the playground, as a Command: the checker, the third-party widgets (through the
 * page's `Studio`), the share API, the clipboard, the hash link and bringing the result into
 * view. `update` issues them as data, so a Story resolves them by hand.
 *
 * The checker service `WasmClient` is provided once at the app's root (src/entry.ts); the widget Commands
 * need the page's `Studio`, and their Layers (`studioLayer`) live in studioService.ts. The rest are complete here.
 */
import { Effect, Schema } from "effect";
import { Command, Component, Router } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";

import { ShareSource } from "../../data/ShareSource.ts";
import { Clipboard } from "../../ui/Clipboard.ts";
import { SHARE } from "./copy.ts";
import { EditorFile, FlagsSchema, Variant } from "./model.ts";
import { PlaygroundMessage as Msg } from "./messages.ts";
import { GetShare } from "./queries.ts";
import { readHashSource } from "./source.ts";

// ---------------------------------------------------------------------------
// The checker (WasmClient)
// ---------------------------------------------------------------------------

/** Was the checker already loaded when the page mounted? (never starts loading it) */
export class PeekChecker extends Command.Service<PeekChecker>()("playground/PeekChecker", { success: Msg }) {}

/** Loads the checker and says when it is in (or why it is not). */
export class WatchChecker extends Command.Service<WatchChecker>()("playground/WatchChecker", { success: Msg }) {}

export const CheckFigure = Schema.Struct({ id: Schema.String, kind: Variant });

/**
 * Checks the spec. Hands the full result to the Studio (the graph's model, the live figure) and returns
 * what the page keeps: `CompletedCheck { seq, summary, figure }`, or `FailedCheck`.
 */
export class RunCheck extends Command.Service<RunCheck>()("playground/RunCheck", {
  args: {
    seq: Schema.Number,
    flags: FlagsSchema,
    presetId: Schema.NullOr(Schema.String),
    title: Schema.String,
    tla: Schema.String,
    cfg: Schema.String,
    /** A Start here example that may have a figure, and which of its specs this is. */
    figure: Schema.NullOr(CheckFigure),
  },
  success: Msg,
  // A newer check interrupts the one in flight (its run stops: WasmClient), and a cut run delivers nothing.
  mode: "switch",
}) {}

// ---------------------------------------------------------------------------
// The widgets (the page's Studio): silent
// ---------------------------------------------------------------------------

/** Moves the trace to step `index` (the graph, the figure and the editor's marks follow). */
export class GoStep extends Command.Service<GoStep>()("playground/GoStep", { args: { index: Schema.Number }, success: Component.Noop }) {}

export class SetPlaying extends Command.Service<SetPlaying>()("playground/SetPlaying", { args: { on: Schema.Boolean }, success: Component.Noop }) {}

export class GotoLine extends Command.Service<GotoLine>()("playground/GotoLine", {
  args: { file: EditorFile, line: Schema.Number, col: Schema.NullOr(Schema.Number) },
  success: Component.Noop,
}) {}

/** Takes the last result off the graph and the editor (a new example is loading). */
export class ClearResult extends Command.Service<ClearResult>()("playground/ClearResult", { success: Component.Noop }) {}

/** After the fixed version passes: the editor marks the definitions the fix changed, not `Init`. */
export class MarkFix extends Command.Service<MarkFix>()("playground/MarkFix", { args: { names: Schema.Array(Schema.String) }, success: Component.Noop }) {}

// ---------------------------------------------------------------------------
// The share API and the clipboard
// ---------------------------------------------------------------------------

export class CreateShare extends Command.Service<CreateShare>()("playground/CreateShare", {
  args: { title: Schema.String, flags: FlagsSchema, presetId: Schema.NullOr(Schema.String), tla: Schema.String, cfg: Schema.String },
  success: Msg,
}) {
  /** Makes the share through `ShareSource.create`: the link, or the reader's sentence for why not (the API's own reason goes to the console). */
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const shares = yield* ShareSource;
      return ({ title, flags, presetId, tla, cfg }) =>
        shares.create({ title, spec: tla, cfg, flags, ...(presetId === null ? {} : { presetId }) }).pipe(
          Effect.map((created) => Msg.CreatedShare({ id: created.id, url: created.url, title })),
          Effect.catchTag("ShareCreateError", (error) =>
            Effect.logError(`[playground] the share link could not be made: ${error.cause instanceof Error ? error.cause.message : String(error.cause)}`).pipe(
              Effect.as(Msg.FailedCreateShare({ message: error.message })),
            ),
          ),
        );
    }),
  );
}

/** Copies the share's link (the dialog says whether it worked; the link stays selectable either way). */
export class CopyShareLink extends Command.Service<CopyShareLink>()("playground/CopyShareLink", { args: { url: Schema.String }, success: Msg }) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const clipboard = yield* Clipboard;
      return ({ url }: { readonly url: string }) =>
        clipboard.writeText(url).pipe(
          Effect.as(Msg.CopiedLink({ ok: true })),
          Effect.catchTag("ClipboardUnavailable", (error) =>
            Effect.sync(() => {
              console.warn(`[playground] the share link could not be copied (${error.reason})`);
              return Msg.CopiedLink({ ok: false });
            }),
          ),
        );
    }),
  );
}

/** The share API refuses an empty spec; the page says it before asking. */
export const EMPTY_SPEC = SHARE.empty;

// ---------------------------------------------------------------------------
// The browser
// ---------------------------------------------------------------------------

/** A `#preset=` / `#spec=` link: the hash is the Router's location's, so this needs no `window`. */
export class ReadLink extends Command.Service<ReadLink>()("playground/ReadLink", { success: Msg }) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const router = yield* Router.Router;
      return () =>
        Effect.sync(() => {
          const parsed = readHashSource(router.location().hash);
          switch (parsed._tag) {
            case "None":
              return Msg.ReadLink({ link: { _tag: "None" } });
            case "Preset":
              return Msg.ReadLink({ link: { _tag: "Preset", id: parsed.id } });
            case "Spec":
              return Msg.ReadLink({ link: { _tag: "Spec", tla: parsed.spec.tla, cfg: parsed.spec.cfg, flags: parsed.spec.flags } });
            case "BadSpec":
              return Msg.ReadLink({ link: { _tag: "BadSpec", reason: parsed.reason } });
          }
        });
    }),
  );
}

/** The result pane and its heading: a phone scrolls to it after Check, and focus goes to its heading. */
export const ResultPane = Html.ref("pg-result", "section");
export const ExampleButton = Html.ref("pg-example-btn", "button");
export const ShareLink = Html.ref("pg-share-link", "input");

/** The clipboard said no: the link is focused and selected, so the reader copies it themselves. */
export const selectShareLink = () => [HtmlCommand.focus(ShareLink, () => Component.noop), HtmlCommand.select(ShareLink, () => Component.noop)];

/** Asks for a share again after it failed to load (its query is watched, so it refetches at once). */
export const RetryShare = Command.make("RetryShare", { args: { id: Schema.String } }, ({ id }) => GetShare.invalidate({ id }).pipe(Effect.as(Component.noop)));
export const ResultHeading = Html.ref("pg-result-h", "h2");

/**
 * Brings the result to the reader. On a stacked layout (under 1024 px) the pane scrolls to the top of the
 * screen and its heading takes focus; on a wide one the heading takes focus, which scrolls it into view
 * only when it is off screen (after Try the fix / Back to the bug, whose button is gone).
 */
export const revealResult = (narrow: boolean) =>
  narrow
    ? [HtmlCommand.scrollIntoView(ResultPane, () => Component.noop, { block: "start" }), HtmlCommand.focus(ResultHeading, () => Component.noop, { preventScroll: true })]
    : [HtmlCommand.focus(ResultHeading, () => Component.noop)];
