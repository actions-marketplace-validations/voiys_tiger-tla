/**
 * Text fields and selects as controlled Effect UI fields: the `.ui-field` markup
 * (the label, the control, its hint and error linked by `aria-describedby`), with the value
 * in the Model and every edit sent as a Message.
 *
 *   Input(h, { id: "cli-spec", label: "Spec", value: model.spec, mono: true, placeholder: "Spec.tla", onInput: (spec) => Message.SetSpec({ spec }) })
 *   Select(h, { id: "cli-mode", label: "Run mode", value: model.mode, options: MODES, onChange: (mode) => Message.SetMode({ mode }) })
 *   // a bare control, named by aria-label (a flag's value beside its checkbox)
 *   InputControl(h, { value, ariaLabel: "-workers value", disabled: !ticked, describedBy: errorId, onInput: … })
 *
 * - Native controls, not the kit's `Select` (a popup listbox): the site's `.ui-input` / `.ui-select` style
 *   them, and they read without scripting. `value` is controlled (Effect UI puts the Model's value back
 *   after every event; a field being composed by an input method is left alone until it ends).
 * - `error` marks the control invalid (`aria-invalid`, `.ui-field--invalid`) and says why under it;
 *   `hint` is the muted help under it. Both are named in `aria-describedby`, hint first.
 * - `disabled` writes `disabled` and `aria-disabled="true"`, as the site kit's fields do.
 */
import type { Html } from "effect/ui/html";

import { cx } from "../../ui/cx.ts";
import { kitFor, type Child, type FieldOptions, type Node } from "./kit.ts";

interface ControlAria {
  readonly ariaLabel?: string;
  /** ids of the text that describes the control. */
  readonly describedBy?: string | ReadonlyArray<string>;
  readonly invalid?: boolean;
  readonly disabled?: boolean;
  readonly required?: boolean;
}

interface InputControlOptions<M> extends ControlAria {
  readonly id?: string;
  readonly value: string;
  readonly onInput: (value: string) => M;
  readonly type?: "text" | "search" | "email" | "url" | "number";
  readonly name?: string;
  readonly placeholder?: string;
  readonly autocomplete?: string;
  readonly spellcheck?: boolean;
  readonly mono?: boolean;
  readonly class?: string;
}

interface SelectControlOptions<M> extends ControlAria {
  readonly id?: string;
  readonly value: string;
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  readonly onChange: (value: string) => M;
  readonly name?: string;
  readonly class?: string;
}

const idsOf = (value: string | ReadonlyArray<string> | undefined): ReadonlyArray<string> => {
  const ids = value === undefined ? [] : (typeof value === "string" ? value.split(/\s+/) : value).filter((id) => id !== "");
  for (const id of ids) if (/\s/.test(id)) throw new Error(`[ui] field describedBy id "${id}" has whitespace; pass ids as separate entries`);
  return ids;
};

const ariaOf = (o: ControlAria) => {
  const described = idsOf(o.describedBy);
  return {
    "aria-label": o.ariaLabel,
    "aria-describedby": described.length > 0 ? described.join(" ") : undefined,
    "aria-invalid": o.invalid === true ? ("true" as const) : undefined,
    disabled: o.disabled === true ? "" : undefined,
    "aria-disabled": o.disabled === true ? ("true" as const) : undefined,
    required: o.required === true ? "" : undefined,
  };
};

/** A text control without the field around it. */
export const InputControl = <M>(h: Html.H<M>, o: InputControlOptions<M>) =>
  h.input
    .attrs({
      class: cx("ui-input", o.mono === true && "ui-input--mono", o.class),
      id: o.id,
      type: o.type ?? "text",
      name: o.name,
      placeholder: o.placeholder,
      autocomplete: o.autocomplete,
      spellcheck: o.spellcheck === undefined ? undefined : o.spellcheck ? "true" : "false",
      ...ariaOf(o),
    })
    .value(o.value)
    .on("input", ({ value }) => o.onInput(value));

/** A select without the field around it. */
export const SelectControl = <M>(h: Html.H<M>, o: SelectControlOptions<M>) => {
  if (!o.options.some((option) => option.value === o.value)) throw new Error(`[ui] select${o.id === undefined ? "" : ` "${o.id}"`}: value "${o.value}" is not one of its options`);
  return h.select
    .attrs({ class: cx("ui-select", o.class), id: o.id, name: o.name, ...ariaOf(o) })
    .value(o.value)
    .on("change", ({ value }) => o.onChange(value))
    .children(...o.options.map((option) => h.option.attrs({ value: option.value, selected: option.value === o.value ? "" : undefined }).children(option.label)));
};

type Shell = FieldOptions;

const describedByOf = (o: Shell): ReadonlyArray<string> => [...(o.hint !== undefined ? [`${o.id}-hint`] : []), ...(o.error !== undefined ? [`${o.id}-error`] : [])];

/** The field around a control: its label, then the control, its hint and its error. */
const fieldShell = <M>(h: Html.H<M>, o: Shell, control: Child<M>): Node<M> => {
  const k = kitFor(h);
  return k.el("div", { class: cx("ui-field", o.error !== undefined && "ui-field--invalid", o.disabled === true && "ui-field--disabled", o.class) }, [
    k.el("label", { class: "ui-field-label", for: o.id }, [o.label]),
    control,
    o.hint !== undefined ? k.el("p", { class: "ui-field-hint", id: `${o.id}-hint` }, [o.hint]) : null,
    o.error !== undefined ? k.el("p", { class: "ui-field-error", id: `${o.id}-error` }, [o.error]) : null,
  ]);
};

interface InputOptions<M> extends Shell, Omit<InputControlOptions<M>, "id" | "class" | "invalid" | "disabled" | "required" | "describedBy" | "ariaLabel"> {}

interface SelectOptions<M> extends Shell, Omit<SelectControlOptions<M>, "id" | "class" | "invalid" | "disabled" | "required" | "describedBy" | "ariaLabel"> {}

/** A labelled text field. */
export const Input = <M>(h: Html.H<M>, o: InputOptions<M>): Node<M> => {
  // The field's class is the shell's; the control takes the rest.
  const { class: _shell, ...control } = o;
  return fieldShell(h, o, InputControl(h, { ...control, invalid: o.error !== undefined, describedBy: describedByOf(o) }));
};

/** A labelled select. */
export const Select = <M>(h: Html.H<M>, o: SelectOptions<M>): Node<M> => {
  const { class: _shell, ...control } = o;
  return fieldShell(h, o, SelectControl(h, { ...control, invalid: o.error !== undefined, describedBy: describedByOf(o) }));
};
