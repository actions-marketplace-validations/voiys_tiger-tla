/**
 * The clipboard, behind a service, for every page that copies text: `CopyButton` (through its
 * `WriteClipboard` Command service) and a page's own action, such as docs' "Copy page as Markdown",
 * which says its own sentence when it fails.
 *
 *   const CopyPage = Command.make("CopyPage", { args: { text: Schema.String } }, ({ text }) =>
 *     Effect.gen(function* () {
 *       const clipboard = yield* Clipboard;
 *       return yield* clipboard.writeText(text).pipe(
 *         Effect.as(Message.CopiedPage()),
 *         Effect.catchTag("ClipboardUnavailable", () => Effect.succeed(Message.FailedCopyPage())),
 *       );
 *     }));
 *   export const Page = PageNoDeps.pipe(Component.provide(Clipboard.layer));
 *
 * The browser layer uses `navigator.clipboard.writeText`. It refuses outside a secure context, in an old
 * browser, or when the page has no focus: that is `ClipboardUnavailable`, with the browser's reason, and
 * the caller decides what the reader sees (select the text, say how to copy). A test provides its own
 * layer, so no test touches a real clipboard.
 */
import { Context, Data, Effect, Layer } from "effect";

export class ClipboardUnavailable extends Data.TaggedError("ClipboardUnavailable")<{
  readonly reason: string;
}> {}

export class Clipboard extends Context.Service<
  Clipboard,
  {
    readonly writeText: (text: string) => Effect.Effect<void, ClipboardUnavailable>;
  }
>()("tiger/ui/Clipboard") {
  /** The browser's clipboard. */
  static readonly layer = Layer.succeed(this, {
    writeText: (text) =>
      Effect.tryPromise({
        try: () => {
          // Structural: this module's `Clipboard` is the service, not the DOM's.
          const clipboard = (globalThis.navigator as { readonly clipboard?: { readonly writeText?: (text: string) => Promise<void> } } | undefined)?.clipboard;
          if (clipboard === undefined || typeof clipboard.writeText !== "function") {
            return Promise.reject(new Error("navigator.clipboard is unavailable (insecure context or old browser)"));
          }
          return clipboard.writeText(text);
        },
        catch: (error) => new ClipboardUnavailable({ reason: error instanceof Error ? error.message : String(error) }),
      }),
  });

  /** A clipboard that keeps what it is given (`written`), or refuses every write: for tests. */
  static readonly memory = (options: { readonly refuse?: boolean } = {}) => {
    const written: Array<string> = [];
    const layer = Layer.succeed(Clipboard, {
      writeText: (text) => (options.refuse === true ? Effect.fail(new ClipboardUnavailable({ reason: "refused by the test" })) : Effect.sync(() => void written.push(text))),
    });
    return { layer, written } as const;
  };
}
