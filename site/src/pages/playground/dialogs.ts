/**
 * The playground's three overlays, as pure view functions of what the page passes in:
 *  - `optionsView`: the checker switches (one checkbox with a hint per flag) and the "press Check" note.
 *  - `pickerView`: the example picker, the site's `Palette` over the Start here examples and the synced
 *    presets, filtered by the query here (the kit's own filter is off).
 *  - `shareView`: the share dialog on the site's `Dialog`: the title form, then the created link.
 * Every event is a PlaygroundMessage; nothing here reads the DOM or keeps state.
 */
import type { Html } from "effect/ui/html";

import { Button } from "../../components/ui/Button.ts";
import { Checkbox } from "../../components/ui/Checkbox.ts";
import { Dialog } from "../../components/ui/Dialog.ts";
import { Input } from "../../components/ui/Field.ts";
import { kitFor } from "../../components/ui/kit.ts";
import { Palette, type PaletteItem } from "../../components/ui/Palette.ts";
import { FLAG_NAMES, OPTION_TEXT, OPTIONS_STALE, PICKER, SHARE, type Flags } from "./copy.ts";
import { START_EXAMPLES, START_GROUP } from "./examples.ts";
import { PlaygroundMessage } from "./messages.ts";
import type { ShareState } from "./model.ts";
import type { PresetList } from "./queries.ts";
import { ShareLink } from "./commands.ts";

type M = PlaygroundMessage;
type H = Html.H<M>;

// ============================================================================
// The checker options
// ============================================================================

export const optionsView = (h: H, input: { readonly open: boolean; readonly flags: Flags; readonly staleNote: boolean }) => {
  const k = kitFor(h);
  return k.el("div", { class: "pg-options", id: "pg-options", ...(input.open ? {} : { hidden: true }) }, [
    k.el(
      "ul",
      { class: "pg-options-list", "aria-label": "Checker options" },
      FLAG_NAMES.map((flag) =>
        k.el("li", { class: "pg-option" }, [
          Checkbox(h, {
            id: `pg-opt-${flag}`,
            label: OPTION_TEXT[flag].label,
            checked: input.flags[flag],
            onToggle: () => PlaygroundMessage.ToggledFlag({ flag }),
            // Checkbox puts `ui-small` in front of this class itself.
            hint: { id: `pg-opt-${flag}-hint`, text: OPTION_TEXT[flag].hint, class: "pg-option-hint" },
          }),
        ]),
      ),
    ),
    input.staleNote ? k.el("p", { class: "ui-small" }, [OPTIONS_STALE]) : null,
  ]);
};

// ============================================================================
// The example picker
// ============================================================================

interface PickerItem extends PaletteItem {
  readonly id: string;
  readonly note: string;
  readonly group: string;
}

type PickerList =
  | { readonly _tag: "Loading" }
  | { readonly _tag: "Ready"; readonly value: PresetList }
  | { readonly _tag: "Failed"; readonly message: string };

export const pickerView = (
  h: H,
  input: { readonly open: boolean; readonly query: string; readonly list: PickerList; readonly currentId: string | null },
) => {
  const k = kitFor(h);
  const groups: Record<string, string> = { [START_GROUP.id]: START_GROUP.label };
  const all: Array<PickerItem> = START_EXAMPLES.map((example) => ({
    id: example.id,
    value: example.id,
    label: example.title,
    group: START_GROUP.id,
    note: example.description,
  }));
  if (input.list._tag === "Ready") {
    for (const group of input.list.value.groups) groups[group.id] = group.label;
    for (const preset of input.list.value.presets) all.push({ id: preset.id, value: preset.id, label: preset.name, group: preset.group, note: preset.note });
  }
  const needle = input.query.trim().toLowerCase();
  const items = all.filter(
    (item) =>
      needle === "" ||
      item.label.toLowerCase().includes(needle) ||
      item.id.toLowerCase().includes(needle) ||
      item.note.toLowerCase().includes(needle) ||
      (groups[item.group] ?? item.group).toLowerCase().includes(needle),
  );
  return Palette(h, {
    key: "pg-picker",
    open: input.open,
    label: PICKER.title,
    query: input.query,
    items,
    groups,
    renderItem: (item) => [k.el("span", { class: "pg-pick-name" }, [item.label]), k.el("span", { class: "pg-pick-note" }, [item.note])],
    count: PICKER.count(items.length),
    empty: { text: PICKER.empty },
    current: input.currentId,
    onQuery: (query) => PlaygroundMessage.UpdatedPickerQuery({ query }),
    onPick: (id) => PlaygroundMessage.PickedExample({ id }),
    onOpenChange: (open) => PlaygroundMessage.RequestedPicker({ open }),
    layout: { kind: "titled", title: PICKER.title, titleId: "pg-picker-h", inputLabel: PICKER.search, inputId: "pg-picker-search" },
    class: "pg-dialog pg-picker",
  });
};

// ============================================================================
// The share dialog
// ============================================================================

export const shareView = (h: H, share: ShareState) => {
  const k = kitFor(h);
  const posting = share.phase === "posting";
  return Dialog(
    h,
    {
      key: "pg-share",
      open: share.phase !== "closed",
      title: SHARE.title,
      titleId: "pg-share-h",
      class: "pg-dialog pg-share",
      headClass: "pg-dialog-head",
      close: null,
      // Any request, open or close, is the close request; the update ignores it while posting.
      onOpenChange: () => PlaygroundMessage.RequestedShareClose(),
    },
    (dialog) => [
      k.el("div", { class: "pg-dialog-body ui-flow" }, [
        dialog.description(h.p.attrs({ id: "pg-share-what" })).children(SHARE.what),
        ...(share.phase === "done"
          ? [
              k.el("p", { class: "pg-share-status", role: "status" }, [SHARE.created[share.copy]]),
              k.el("div", { class: "ui-field" }, [
                k.el("label", { class: "ui-field-label", for: "pg-share-link" }, [SHARE.link]),
                h.input.ref(ShareLink).attrs({ class: "ui-input ui-input--mono", id: "pg-share-link", type: "text", readonly: "" }).value(share.url),
              ]),
              k.el("div", { class: "ui-actions" }, [
                Button(h, { variant: "solid", label: SHARE.copy, id: "pg-share-copy", onPress: PlaygroundMessage.ClickedCopyLink() }),
                Button(h, { variant: "line", label: SHARE.close, onPress: PlaygroundMessage.RequestedShareClose() }),
              ]),
            ]
          : [
              Input(h, {
                id: "pg-share-title",
                label: SHARE.titleLabel,
                hint: SHARE.titleHint,
                value: share.title,
                placeholder: share.placeholder,
                onInput: (title) => PlaygroundMessage.UpdatedShareTitle({ title }),
                ...(share.error !== "" ? { error: share.error } : share.overLimit !== null ? { error: share.overLimit } : {}),
                disabled: posting,
              }),
              k.el("div", { class: "ui-actions" }, [
                Button(h, {
                  variant: "solid",
                  label: posting ? SHARE.creating : SHARE.create,
                  onPress: PlaygroundMessage.SubmittedShare(),
                  disabled: posting || share.overLimit !== null,
                }),
                Button(h, { variant: "line", label: SHARE.cancel, onPress: PlaygroundMessage.RequestedShareClose() }),
              ]),
            ]),
      ]),
    ],
  );
};
