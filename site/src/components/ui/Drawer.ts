/**
 * Drawer: the kit's headless `Drawer` (effect/ui/kit, a `Dialog` that slides in from an edge and is
 * swiped away) drawn as the site's drawer: the `.site-drawer` sheet over the whole screen, inside it
 * the page frame (`.site-drawer-frame`) with a head row (the caller's start, then Close) and the body.
 *
 *   Drawer(h, {
 *     key: "site-drawer", id: SHELL_IDS.drawer, open: model.drawerOpen, label: "Menu",
 *     onOpenChange: (open) => (open ? Message.ClickedMenu() : Message.ClosedDrawer()),
 *     head: [brand(k)], close: "Close menu",
 *   }, [nav, tools])
 *
 * - The caller owns `open`. Escape, Close, a swipe towards `side` and the browser's close request ask
 *   for `onOpenChange(false, reason)`. Closing it when the window widens past 1024 stays with the
 *   caller (an `onMediaQuery` subscription, as the App's `WidenedPastDrawer`).
 * - Modal: the page behind is `inert` (live regions stay), Tab stays inside, the page doesn't scroll.
 *   The sheet is a `div[role=dialog][aria-modal=true]` named by `label`: `:modal` never matches it.
 * - Focus goes to what the body marks with `drawer.initialFocus(...)` (the docs list: the current
 *   page's link), else the first tab stop (the shell: the brand). On close it goes back to what had it
 *   before (the Menu button, "All docs").
 * - A mouse drag on the frame selects text (the frame is the kit's `content`); a finger swipes.
 * - Nothing is drawn while closed but an empty `div.ui-overlay` (`display: contents`), unless
 *   `keepMounted` keeps the sheet there, hidden (the shell's, whose id the Menu button names).
 */
import type { Html } from "effect/ui/html";
import { Drawer as KitDrawer, type DrawerDismissReason } from "effect/ui/kit";

import { cx } from "../../ui/cx.ts";
import type { Child } from "./kit.ts";

/** The kit Drawer's parts, as a body callback receives them. */
export type DrawerParts = Parameters<Parameters<typeof KitDrawer>[1]["view"]>[0];

/** What the body may use to mark its elements: the kit's own parts. */
export type DrawerBodyParts = Pick<DrawerParts, "initialFocus" | "finalFocus" | "close">;

export type DrawerChangeReason = DrawerDismissReason | "trigger-press";

export interface DrawerOptions<M> {
  /** The instance key: two drawers under one parent each need their own. */
  readonly key: string;
  readonly open: boolean;
  /** The drawer's accessible name ("Menu", "All docs"). */
  readonly label: string;
  /** The drawer asks to open or close. Store `open`, or refuse by leaving the Model as it is. */
  readonly onOpenChange: (open: boolean, reason: DrawerChangeReason) => M;
  /** The edge it sits on, which a swipe towards closes it. Default `"left"`. */
  readonly side?: "left" | "right";
  /** The sheet's id (`aria-controls` of the button that opens it). Generated when left out. */
  readonly id?: string;
  /** More classes on the sheet (`.site-drawer`). */
  readonly class?: string;
  /** The head row's start: the brand (shell), a label (docs). */
  readonly head: ReadonlyArray<Child<M>>;
  /** The Close button's label. Default "Close menu". */
  readonly close?: string;
  /** `false` leaves focus where it is as the drawer opens (modal: the sheet takes it). */
  readonly initialFocus?: boolean;
  /**
   * Keep it in the page while closed, hidden (a closed popover), so its id is always there: the
   * shell's drawer, which the Menu button names in `aria-controls` from the first frame.
   */
  readonly keepMounted?: boolean;
  /**
   * It finished opening or closing (the kit's `Settled`): once closed, focus has gone back where it
   * goes, so this is the moment for what waits on the drawer being gone (open the search; send focus
   * to the page when the Menu button that would take it back is hidden).
   */
  readonly onSettled?: (open: boolean) => M | undefined;
}

export type DrawerBody<M> = ReadonlyArray<Child<M>> | ((drawer: DrawerBodyParts) => ReadonlyArray<Child<M>>);

export const Drawer = <M>(h: Html.H<M>, opts: DrawerOptions<M>, body: DrawerBody<M>) =>
  KitDrawer(h, {
    key: opts.key,
    props: {
      open: opts.open,
      modal: true,
      swipeDirection: opts.side ?? "left",
      ...(opts.id === undefined ? {} : { id: opts.id }),
      ...(opts.initialFocus === undefined ? {} : { initialFocus: opts.initialFocus }),
      ...(opts.keepMounted === undefined ? {} : { keepMounted: opts.keepMounted }),
    },
    onEmit: {
      RequestedOpen: () => opts.onOpenChange(true, "trigger-press"),
      RequestedClose: ({ reason }) => opts.onOpenChange(false, reason),
      Settled: ({ open }) => opts.onSettled?.(open),
      Snapped: () => undefined,
    },
    view: (drawer) => {
      const children = typeof body === "function" ? body(drawer) : body;
      return h.div.attrs({ class: "ui-overlay" }).children(
        drawer.portal(h.div)?.children(
          drawer.backdrop(h.div.attrs({ class: "site-drawer-backdrop" })),
          drawer.viewport(h.div.attrs({ class: "site-drawer-viewport" })).children(
            drawer.popup(h.div.attrs({ class: cx("site-drawer", opts.class), "aria-label": opts.label })).children(
              drawer.content(h.div.attrs({ class: "site-drawer-frame" })).children(
                h.div.attrs({ class: "site-drawer-head" }).children(
                  ...opts.head,
                  drawer.close(h.button.attrs({ class: "ui-btn ui-btn--line" })).children(opts.close ?? "Close menu"),
                ),
                ...children,
              ),
            ),
          ),
        ),
      );
    },
  });
