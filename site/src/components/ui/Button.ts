/**
 * Button: the kit's `Button` (effect/ui/kit) drawn as the site's `.ui-btn`, the markup of the site kit's
 * `button()`. A press sends `onPress` to the caller's `update`.
 *
 *   Button(h, { variant: "solid", label: "Check", onPress: Message.PressedCheck(), keyshortcuts: "Control+Enter Meta+Enter" })
 *   Button(h, { variant: "line", label: "Next", onPress: Message.Stepped({ by: 1 }), disabled: model.atEnd, describedBy: "trace-end" })
 *   Button(h, { variant: "bare", class: "learn-text-btn", label: "Try again", onPress: Message.Reset(), ref: TryAgain })
 *
 * - `variant`: `solid` (ink fill), `line` (1px ink border), `text` (a quiet action: ink text with the link
 *   underline, still a 44px target), `bare` (only your `class`).
 * - `disabled` keeps the button in the tab order, so the reason it is off can be read (`describedBy`):
 *   `aria-disabled="true"`, and the kit cancels the press (`focusableWhenDisabled`). It is the site kit's
 *   off button, plus the kit's `data-disabled`.
 * - `pressed` writes `aria-pressed` (a toggle), `busy` writes `aria-busy` (announce progress in a status
 *   region too: screen readers do not reliably read `aria-busy` on a focused button).
 * - `ref` reaches the button from a Command (`HtmlCommand.focus(ref, …)`), e.g. to give focus back.
 * - A text `label` sets "TLA+" with the raised plus, as the site kit's `button()` does.
 *
 * A link styled as a button is not this: draw `k.button({ href, label, variant })`, which BrowserRouter follows.
 */
import type { Renderer } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button as KitButton } from "effect/ui/kit";

import { cx } from "../../ui/cx.ts";
import { shellKitFor, type Child } from "./shellKit.ts";

interface ButtonOptions<M> {
  readonly variant: "solid" | "line" | "text" | "bare";
  readonly label: string | ReadonlyArray<Child<M>>;
  readonly onPress: M;
  readonly disabled?: boolean;
  readonly pressed?: boolean;
  readonly busy?: boolean;
  /** `aria-keyshortcuts`, e.g. "Control+Enter Meta+Enter". */
  readonly keyshortcuts?: string;
  /** ids of the text that says what it does or why it is off (`aria-describedby`). */
  readonly describedBy?: string | ReadonlyArray<string>;
  readonly ariaLabel?: string;
  readonly id?: string;
  readonly class?: string;
  /** More attributes (`data-*`, `aria-controls`, …); the ones above win. */
  readonly attrs?: Readonly<Record<string, string | undefined>>;
  readonly ref?: Renderer.Ref<HTMLButtonElement>;
}

const describedByOf = (value: string | ReadonlyArray<string> | undefined): string | undefined => {
  if (value === undefined) return undefined;
  const ids = (typeof value === "string" ? value.split(/\s+/) : value).filter((id) => id !== "");
  for (const id of ids) if (/\s/.test(id)) throw new Error(`[ui] Button describedBy id "${id}" has whitespace; pass ids as separate entries`);
  return ids.length > 0 ? ids.join(" ") : undefined;
};

export const Button = <M>(h: Html.H<M>, o: ButtonOptions<M>) => {
  const k = shellKitFor(h);
  const parts = typeof o.label === "string" ? k.withTlaPlus(o.label, { plain: true }) : o.label;
  // A plain label stays one text node; markup goes in one span, so the flex button keeps its spaces.
  const first = parts[0];
  const label: ReadonlyArray<Child<M>> = parts.length === 1 && typeof first === "string" ? [first] : [k.el("span", { class: "ui-btn-label" }, parts)];
  const button = KitButton(h, { onPress: o.onPress, props: { disabled: o.disabled === true, focusableWhenDisabled: true } });
  return (o.ref === undefined ? button : button.ref(o.ref))
    .attrs({
      ...o.attrs,
      class: cx(o.variant !== "bare" && "ui-btn", o.variant !== "bare" && `ui-btn--${o.variant}`, o.class),
      id: o.id,
      "aria-label": o.ariaLabel,
      "aria-describedby": describedByOf(o.describedBy),
      "aria-pressed": o.pressed === undefined ? undefined : o.pressed ? "true" : "false",
      "aria-busy": o.busy === true ? "true" : undefined,
      "aria-keyshortcuts": o.keyshortcuts,
    })
    .children(...label);
};
