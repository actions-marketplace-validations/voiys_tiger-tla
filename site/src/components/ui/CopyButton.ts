/**
 * The copy button: the kit's `Button` drawn with the site's `.ui-copy` markup, a component of its own
 * so every button owns its tip. The kit draws it for every `copyButton` (command rows, code blocks):
 *
 *   CopyButton(h, { key: "Copy command: brew …", props: { text: "brew …", label: "Copy command: brew …" } })
 *
 * A press writes the clipboard (`WriteClipboard`, a service, so a test provides its own) and shows
 * "Copied." in the tip and the live region for 2 s. When the clipboard refuses, the text next to the
 * button is selected and the tip says to press ⌘C / Ctrl+C, for 4 s. Each press counts: a timer from
 * an earlier press never clears a newer tip. Strings: COPY.md "Copy buttons" (behaviors.ts constants).
 */
import { Effect, Layer, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button } from "effect/ui/kit";

import { Announce } from "../../status/Announce.ts";
import { COPIED_MESSAGE, manualCopyHint } from "../../ui/behaviors.ts";
import { cx } from "../../ui/tree.ts";
import { kitFor } from "./kit.ts";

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

/** The clipboard, behind a service. The browser layer uses `navigator.clipboard.writeText`. */
export class WriteClipboard extends Command.Service<WriteClipboard>()("tiger/ui/WriteClipboard", {
  args: { press: Schema.Number, text: Schema.String },
  success: CopyMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ press, text }: { readonly press: number; readonly text: string }) =>
      Effect.tryPromise(() => {
        const clipboard = navigator.clipboard as Clipboard | undefined;
        if (clipboard === undefined || typeof clipboard.writeText !== "function") {
          return Promise.reject(new Error("navigator.clipboard is unavailable (insecure context or old browser)"));
        }
        return clipboard.writeText(text);
      }).pipe(
        Effect.match({
          onSuccess: () => CopyMessage.SucceededCopy({ press }),
          onFailure: (error) => {
            console.warn("[ui] clipboard write failed; selecting the text for a manual copy:", error);
            return CopyMessage.FailedCopy({ press, hint: manualCopyHint() });
          },
        }),
      ),
    ),
  );
}

/** Selects the text the button copies (the command, or the code body) so ⌘C / Ctrl+C takes it. */
export const SelectCopyText = Command.make("SelectCopyText", { args: { id: Schema.String } }, ({ id }) =>
  Effect.sync(() => {
    const button = document.querySelector(`[data-copy="${id}"]`);
    const host = button?.closest(".ui-cmd, .ui-code") ?? null;
    const source = host?.querySelector(host.classList.contains("ui-cmd") ? ".ui-cmd-text" : ".ui-term .ui-code-title, .ui-code-body") ?? null;
    const selection = window.getSelection();
    if (source === null || selection === null) throw new Error(`[ui] copy failed and the button ${id} has no text next to it to select`);
    const range = document.createRange();
    range.selectNodeContents(source);
    selection.removeAllRanges();
    selection.addRange(range);
    return CopyMessage.CompletedSelectCopyText();
  }),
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
            .run(SelectCopyText.make({ id: copyIdOf($.props.label) }))
            .run(Announce.make({ text: hint }).pipe(Command.asNoop))
            .run(WaitBeforeHidingTip.make({ press, millis: TIP_MS.manual })),
    CompletedSelectCopyText: ($) => $.model,
    ElapsedCopyTip: ($, { press }) => (press === $.model.press ? $.evolve({ tip: null }) : $.model),
  },
  view: (h, model) => {
    const k = kitFor(h);
    return Button(h, { onPress: CopyMessage.PressedCopy() })
      .attrs({
        class: cx("ui-copy", h.props.className),
        "aria-label": h.props.label,
        "data-copy": copyIdOf(h.props.label),
        "data-copy-state": model.tip?.outcome,
      })
      .children(k.icon("copy", "ui-copy-idle"), k.icon("check", "ui-copy-done"), h.span.attrs({ class: "ui-copy-tip", "aria-hidden": "true" }).children(model.tip?.text ?? ""));
  },
});

/**
 * The button's handle for selecting its text: a stable id from its label, which already names what it
 * copies ("Copy command: …", "Copy Oversell.tla"). Two buttons with one label copy the same text.
 */
export const copyIdOf = (label: string): string => {
  let hash = 2166136261;
  for (let index = 0; index < label.length; index += 1) hash = Math.imul(hash ^ label.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
};

export const CopyButton = CopyButtonNoDeps.pipe(Component.provide(Layer.mergeAll(WriteClipboard.layer, Announce.layer)));
