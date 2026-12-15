/**
 * Checkbox: the site's `.ui-check` (a native checkbox with its label, the tree kit's `checkbox()` markup)
 * as a controlled Effect UI field. The Model owns `checked`; a change sends `onToggle(next)`.
 *
 *   Checkbox(h, { id: "pg-opt-deadlock", label: "Check for deadlock", checked: model.flags.deadlock,
 *     onToggle: (on) => Message.SetFlag({ flag: "deadlock", on }),
 *     hint: { id: "pg-opt-deadlock-hint", text: "Report a state where no step can run.", class: "pg-option-hint" } })
 *
 * - A native `<input type="checkbox">`, not the kit's `Checkbox` (a `<button role="checkbox">`): the
 *   site's `.ui-checkbox` styles the native control, and it reads and toggles without scripting.
 *   `checked` is controlled (Effect UI puts the Model's value back after every event).
 * - `hint` draws `<p class="ui-small …" id>` after the label and names it in `aria-describedby`. Leave it
 *   out to draw your own text (with `describedBy` pointing at it, or not).
 * - `disabled` writes `disabled` and `aria-disabled="true"` and `.ui-check--disabled`, as the tree does.
 */
import type { Html } from "effect/ui/html";

import type { Kid } from "../../ui/kit.ts";
import { cx } from "../../ui/tree.ts";
import { kitFor, type Child } from "./kit.ts";

export interface CheckboxOptions<M> {
  readonly id: string;
  /** Text, or markup when the label is code. */
  readonly label: string | ReadonlyArray<Kid<Child<M>>>;
  readonly checked: boolean;
  readonly onToggle: (checked: boolean) => M;
  readonly hint?: { readonly id: string; readonly text: string | ReadonlyArray<Kid<Child<M>>>; readonly class?: string };
  /** More ids of text that describes the control. */
  readonly describedBy?: string | ReadonlyArray<string>;
  readonly name?: string;
  readonly value?: string;
  readonly disabled?: boolean;
}

const idsOf = (value: string | ReadonlyArray<string> | undefined): ReadonlyArray<string> => {
  const ids = value === undefined ? [] : (typeof value === "string" ? value.split(/\s+/) : value).filter((id) => id !== "");
  for (const id of ids) if (/\s/.test(id)) throw new Error(`[ui] Checkbox describedBy id "${id}" has whitespace; pass ids as separate entries`);
  return ids;
};

export const Checkbox = <M>(h: Html.H<M>, o: CheckboxOptions<M>): ReadonlyArray<Child<M>> => {
  const k = kitFor(h);
  const described = [...(o.hint === undefined ? [] : [o.hint.id]), ...idsOf(o.describedBy)];
  const input = h.input
    .attrs({
      class: "ui-check-input ui-checkbox",
      id: o.id,
      type: "checkbox",
      name: o.name,
      value: o.value,
      "aria-describedby": described.length > 0 ? described.join(" ") : undefined,
      disabled: o.disabled === true ? "" : undefined,
      "aria-disabled": o.disabled === true ? "true" : undefined,
    })
    .checked(o.checked)
    .on("change", ({ checked }) => o.onToggle(checked));
  const label = k.el("label", { class: cx("ui-check", o.disabled === true && "ui-check--disabled"), for: o.id }, [input, k.el("span", { class: "ui-check-label" }, typeof o.label === "string" ? [o.label] : o.label)]);
  if (o.hint === undefined) return [label];
  return [label, k.el("p", { class: cx("ui-small", o.hint.class), id: o.hint.id }, typeof o.hint.text === "string" ? [o.hint.text] : o.hint.text)];
};
