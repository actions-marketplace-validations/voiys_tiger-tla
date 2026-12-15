/**
 * The copy button: the kit's `Button` drawn with the site's `.ui-copy` markup, a component of its own
 * so every button owns its tip. The kit draws it for every `copyButton` (command rows, code blocks):
 *
 *   CopyButton(h, { key: "Copy command: brew …", props: { text: "brew …", label: "Copy command: brew …" } })
 *
 * A press writes the clipboard (`WriteClipboard`, a service, so a test provides its own) and shows
 * "Copied." in the tip and the live region for 2 s. When the clipboard refuses, the text next to the
 * button is selected and the tip says to press ⌘C / Ctrl+C, for 4 s. Each press counts: a timer from
 * an earlier press never clears a newer tip. Strings: COPY.md "Copy buttons".
 *
 * The text to select is found from the pressed button itself (a ref, which resolves within the
 * instance that issued the Command): two buttons with one label, one of them hidden, never select
 * each other's text.
 */
import { Effect, Layer, Schema } from "effect";
import { Command, Component, Renderer, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button } from "effect/ui/kit";

import { Announce } from "../../status/Announce.ts";
import { Clipboard } from "../../ui/Clipboard.ts";
import { isApplePlatform } from "../../ui/platform.ts";
import { cx } from "../../ui/tree.ts";
import { kitFor } from "./kit.ts";

/** COPY.md "Copy buttons": the tip after a copy, and the sentence when the clipboard refuses (this platform's keys). */
export const COPIED_MESSAGE = "Copied.";
export const manualCopyHint = (): string =>
  isApplePlatform() ? "Not copied. The text is selected: press ⌘C." : "Not copied. The text is selected: press Ctrl+C.";

/** How long the tip stays: "Copied." 2 s, the manual-copy sentence twice as long (it asks for a key press). */
export const TIP_MS = { done: 2000, manual: 4000 } as const;

const Outcome = Schema.Literals(["done", "manual"]);

export const CopyMessage = UiSchema.TaggedEnum({
  PressedCopy: {},
  SucceededCopy: { press: Schema.Number },
  FailedCopy: { press: Schema.Number, hint: Schema.String },
  CompletedSelectCopyText: {},
  ElapsedCopyTip: { press: Schema.Number },
});

/** The copy as a Command service over `Clipboard` (src/ui/Clipboard.ts), so a story resolves it by hand. */
export class WriteClipboard extends Command.Service<WriteClipboard>()("tiger/ui/WriteClipboard", {
  args: { press: Schema.Number, text: Schema.String },
  success: CopyMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const clipboard = yield* Clipboard;
      return ({ press, text }: { readonly press: number; readonly text: string }) =>
        clipboard.writeText(text).pipe(
          Effect.match({
            onSuccess: () => CopyMessage.SucceededCopy({ press }),
            onFailure: (error) => {
              console.warn(`[ui] clipboard write failed (${error.reason}); selecting the text for a manual copy`);
              return CopyMessage.FailedCopy({ press, hint: manualCopyHint() });
            },
          }),
        );
    }),
  );
}

/** The pressed button, for the Command that selects the text next to it. */
export const CopyTarget = Html.ref("copy-button", "button");

/** Selects the text the button copies (the command, or the code body) so ⌘C / Ctrl+C takes it. */
export const SelectCopyText = Command.make("SelectCopyText", { args: { button: Renderer.Ref } }, ({ button }) =>
  Renderer.Refs.use((refs) => refs.lookup(button)).pipe(
    Effect.map((found) => {
      if (found._tag === "None") throw new Error("[ui] copy failed and the pressed button is no longer on the page");
      const host = (found.value as HTMLButtonElement).closest(".ui-cmd, .ui-code");
      const source = host?.querySelector(host.classList.contains("ui-cmd") ? ".ui-cmd-text" : ".ui-term .ui-code-title, .ui-code-body") ?? null;
      const selection = window.getSelection();
      if (source === null || selection === null) throw new Error("[ui] copy failed and the pressed button has no text next to it to select");
      const range = document.createRange();
      range.selectNodeContents(source);
      selection.removeAllRanges();
      selection.addRange(range);
      return CopyMessage.CompletedSelectCopyText();
    }),
  ),
);

export const WaitBeforeHidingTip = Command.make("WaitBeforeHidingTip", { args: { press: Schema.Number, millis: Schema.Number } }, ({ press, millis }) =>
  Effect.sleep(millis).pipe(Effect.as(CopyMessage.ElapsedCopyTip({ press }))),
);

export const CopyButtonProps = Schema.Struct({
  text: Schema.String,
  label: Schema.String,
  className: Schema.optional(Schema.String),
});

const CopyButtonNoDeps = Html.component({
  name: "CopyButton",
  props: CopyButtonProps,
  model: Schema.Struct({
    press: Schema.Number,
    tip: Schema.NullOr(Schema.Struct({ outcome: Outcome, text: Schema.String })),
  }),
  message: CopyMessage,
}).make({
  init: () => ({ press: 0, tip: null }),
  update: {
    PressedCopy: ($) => {
      const press = $.model.press + 1;
      return $.evolve({ press }).run(WriteClipboard.make({ press, text: $.props.text }));
    },
    SucceededCopy: ($, { press }) =>
      press !== $.model.press
        ? $.model
        : $.evolve({ tip: { outcome: "done" as const, text: COPIED_MESSAGE } })
            .run(Announce.make({ text: COPIED_MESSAGE }).pipe(Command.asNoop))
            .run(WaitBeforeHidingTip.make({ press, millis: TIP_MS.done })),
    FailedCopy: ($, { press, hint }) =>
      press !== $.model.press
        ? $.model
        : $.evolve({ tip: { outcome: "manual" as const, text: hint } })
            .run(SelectCopyText.make({ button: CopyTarget }))
            .run(Announce.make({ text: hint }).pipe(Command.asNoop))
            .run(WaitBeforeHidingTip.make({ press, millis: TIP_MS.manual })),
    CompletedSelectCopyText: ($) => $.model,
    ElapsedCopyTip: ($, { press }) => (press === $.model.press ? $.evolve({ tip: null }) : $.model),
  },
  view: (h, model) => {
    const k = kitFor(h);
    return Button(h, { onPress: CopyMessage.PressedCopy() })
      .ref(CopyTarget)
      .attrs({
        class: cx("ui-copy", h.props.className),
        "aria-label": h.props.label,
        "data-copy-state": model.tip?.outcome,
      })
      .children(k.icon("copy", "ui-copy-idle"), k.icon("check", "ui-copy-done"), h.span.attrs({ class: "ui-copy-tip", "aria-hidden": "true" }).children(model.tip?.text ?? ""));
  },
});

export const CopyButton = CopyButtonNoDeps.pipe(Component.provide(Layer.mergeAll(WriteClipboard.layer.pipe(Layer.provide(Clipboard.layer)), Announce.layer)));
