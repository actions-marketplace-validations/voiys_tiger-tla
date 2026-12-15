/**
 * Dialog: the kit's headless `Dialog` (effect/ui/kit) drawn as the site's dialog: a backdrop that
 * dims the page, a frame with a head row (the title, then Close) and the caller's body.
 *
 *   Dialog(h, {
 *     key: "share", open: model.shareOpen, title: "Share", titleId: "pg-share-h",
 *     onOpenChange: (open) => Message.ChangedShareOpen({ open }),
 *     class: "pg-share", close: null,
 *   }, (dialog) => [
 *     dialog.description(h.p.attrs({ id: "pg-share-what" })).children("…"),
 *     dialog.initialFocus(h.input.attrs({ class: "ui-input", id: "pg-share-title" })),
 *   ])
 *
 * - The caller owns `open`. Escape, a press outside the frame, Close and the browser's close request
 *   (Android back) ask for `onOpenChange(false, reason)`; the dialog stays open until `open` changes,
 *   so a caller can refuse (a half-typed title).
 * - Modal by default: the kit puts the frame in the top layer, makes the page behind it `inert` (live
 *   regions stay), keeps Tab inside and locks the page's scroll. The frame is a `div[role=dialog]`
 *   with `aria-modal="true"`, not a `<dialog>`: `:modal` never matches it (match
 *   `[role="dialog"][aria-modal="true"]:not([inert])` instead).
 * - Focus goes to the element the body marks with `dialog.initialFocus(...)` (the kit writes
 *   `autofocus` on it), else the first tab stop in the frame. On close it goes back to what had it
 *   before the dialog opened, unless the body marks another with `dialog.finalFocus(...)`.
 * - The title names the dialog (`aria-labelledby`); `dialog.description(...)` describes it.
 * - Nothing is drawn while closed but an empty `div.ui-overlay` (`display: contents`): the kit's
 *   portal only exists while the dialog shows.
 * - Look: `.ui-dialog` (tokens.css), the frame every site dialog uses; the caller's `class` adds its
 *   own (a full-screen sheet under 640 is the caller's CSS).
 */
import type { Html } from "effect/ui/html";
import { Dialog as KitDialog, type DialogDismissReason } from "effect/ui/kit";

import { cx } from "../../ui/tree.ts";
import type { Child } from "./kit.ts";

/** The kit Dialog's parts, as a body callback receives them. */
export type DialogParts = Parameters<Parameters<typeof KitDialog>[1]["view"]>[0];

/** What the body may use to mark its elements: the kit's own parts. */
export type DialogBodyParts = Pick<DialogParts, "initialFocus" | "finalFocus" | "description" | "close">;

/** Why the dialog asks to open or close: a press on Close, Escape, a press outside, the browser. */
export type DialogChangeReason = DialogDismissReason | "trigger-press";

export interface DialogOptions<M> {
  /** The instance key: two dialogs under one parent each need their own. */
  readonly key: string;
  readonly open: boolean;
  /** The heading in the head row; it names the dialog. */
  readonly title: string;
  /** The title's id (kept for links and tests); generated when left out. */
  readonly titleId?: string;
  /** The title's class. Default `ui-h3`. */
  readonly titleClass?: string;
  /** The dialog asks to open or close. Store `open`, or refuse by leaving the Model as it is. */
  readonly onOpenChange: (open: boolean, reason: DialogChangeReason) => M;
  /** `true` (default): the page behind is inert and Tab stays inside. `false`: the page stays usable. */
  readonly modal?: boolean;
  /** The frame's id (the kit generates one when left out). */
  readonly id?: string;
  /** More classes on the frame (`.ui-dialog`). */
  readonly class?: string;
  /** More classes on the head row (`.ui-dialog-head`). */
  readonly headClass?: string;
  /** The Close button in the head row: its label (default "Close"), or `null` for none (the body has its own). */
  readonly close?: string | null;
  /** `false` leaves focus where it is as the dialog opens (modal: the frame takes it). */
  readonly initialFocus?: boolean;
  /**
   * Keep it in the page while closed, hidden (a closed popover), so its id is always there: the
   * shell's drawer, which the Menu button names in `aria-controls` from the first frame.
   */
  readonly keepMounted?: boolean;
}

export type DialogBody<M> = ReadonlyArray<Child<M>> | ((dialog: DialogBodyParts) => ReadonlyArray<Child<M>>);

/** The kit's events as the caller's Message. */
export const dialogEvents = <M>(onOpenChange: (open: boolean, reason: DialogChangeReason) => M) => ({
  RequestedOpen: () => onOpenChange(true, "trigger-press"),
  RequestedClose: ({ reason }: { readonly reason: DialogDismissReason }) => onOpenChange(false, reason),
  Settled: () => undefined,
});

export const Dialog = <M>(h: Html.H<M>, opts: DialogOptions<M>, body: DialogBody<M>) =>
  KitDialog(h, {
    key: opts.key,
    props: {
      open: opts.open,
      modal: opts.modal ?? true,
      ...(opts.id === undefined ? {} : { id: opts.id }),
      ...(opts.initialFocus === undefined ? {} : { initialFocus: opts.initialFocus }),
      ...(opts.keepMounted === undefined ? {} : { keepMounted: opts.keepMounted }),
    },
    onEmit: dialogEvents(opts.onOpenChange),
    view: (dialog) => {
      const closeLabel = opts.close === undefined ? "Close" : opts.close;
      const children = typeof body === "function" ? body(dialog) : body;
      return h.div.attrs({ class: "ui-overlay" }).children(
        dialog.portal(h.div)?.children(
          dialog.backdrop(h.div.attrs({ class: "ui-dialog-backdrop" })),
          dialog.viewport(h.div.attrs({ class: "ui-dialog-viewport" })).children(
            dialog.popup(h.div.attrs({ class: cx("ui-dialog", opts.class) })).children(
              h.div.attrs({ class: cx("ui-dialog-head", opts.headClass) }).children(
                dialog.title(h.h2.attrs({ class: opts.titleClass ?? "ui-h3", id: opts.titleId })).children(opts.title),
                closeLabel === null ? null : dialog.close(h.button.attrs({ class: "ui-btn ui-btn--line" })).children(closeLabel),
              ),
              ...children,
            ),
          ),
        ),
      );
    },
  });
