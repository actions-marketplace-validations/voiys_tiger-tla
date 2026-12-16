/**
 * The shell's failure boundary for pages and parts: what a page or a part shows in its place when its
 * code did not load, or it failed in its view or a Command (`failureFallback`, for a child's `fallback`),
 * and the Reload that loads the document again (`ReloadPage`). The runtime logs the cause.
 *
 *   SomePage(h, { key, props, fallback: failureFallback(h, Message.ClickedReload(), true) })
 *   Search(h, { key, props, fallback: overlayFailureFallback(h, { title: "Search did not load", open, onReload, onClose }) })
 *   ClickedReload: ($) => $.run(ReloadPage.make())
 */
import { Effect } from "effect";
import { Command, Component, Mount } from "effect/ui";
import type { Html } from "effect/ui/html";

import { BUG_REPORT_SUMMARY, describeFailure } from "../../ui/failure.ts";
import { shellKitFor } from "../ui/shellKit.ts";
import { PartFailed } from "./Shell.ts";

/** Loads the document again: the one way back for a page whose code did not arrive (a browser keeps a failed module import). */
export const ReloadPage = Command.make("ReloadPage", {}, () =>
  Effect.sync(() => {
    window.location.reload();
    return Component.noop;
  }),
);

/**
 * What a page shows in its place when its code did not load, or it failed in its view or a Command: the
 * failure inside the shell, with Reload (the runtime logs the cause). While its code loads: an empty box.
 * Every page is drawn with it; a part that can fail alone (a lazy part) is drawn with it too.
 */
export const failureFallback =
  <M>(h: Html.H<M>, onReload: M, page: boolean) =>
  (result: Component.Lazy.Result) =>
    result._tag === "Failure" ? PartFailed(h, shellKitFor(h), { failure: describeFailure(result.cause), onReload, page }) : h.div.attrs({ "aria-busy": "true" });

/** Focus on the element as it enters the page, held for as long as it stays (the overlay's Reload). */
const FocusOnMount = Mount.make("FocusOnMount", {}, (node: HTMLElement) => Effect.sync(() => node.focus()).pipe(Effect.andThen(Effect.never)));

/**
 * What a part that opens over the page (the search, the Menu drawer) shows when its code did not load: the
 * failure where the reader is looking, a panel at the top of the viewport (`site-part-failed-overlay`), with
 * focus on Reload and a Close that closes the part (`onClose`). No kit Dialog: it is the code that did not
 * arrive, and it is too big for the entry. While the code loads, nothing.
 */
export const overlayFailureFallback =
  <M>(h: Html.H<M>, o: { readonly title: string; readonly open: boolean; readonly id?: string; readonly onReload: M; readonly onClose: M }) =>
  (result: Component.Lazy.Result) => {
    const id = o.id === undefined ? {} : { id: o.id };
    if (result._tag !== "Failure" || !o.open) return h.div.attrs({ hidden: "", ...id });
    const failure = describeFailure(result.cause);
    const k = shellKitFor(h);
    return h.section
      .attrs({ class: "site-part-failed-overlay", role: "alertdialog", "aria-labelledby": "part-failed-overlay-title", "aria-describedby": "part-failed-overlay-words", ...id })
      .on("keydown", (event) => (event.key === "Escape" ? o.onClose : undefined))
      .children(
        h.h2.attrs({ class: "ui-h3", id: "part-failed-overlay-title" }).children(o.title),
        h.p.attrs({ class: "ui-lead", id: "part-failed-overlay-words" }).children(failure.words),
        h.div.attrs({ class: "ui-actions" }).children(
          h.button.attrs({ class: "ui-btn ui-btn--solid", type: "button" }).on("click", o.onReload).onMount(FocusOnMount()).children("Reload"),
          h.button.attrs({ class: "ui-btn ui-btn--line", type: "button" }).on("click", o.onClose).children("Close"),
        ),
        k.details({ summary: BUG_REPORT_SUMMARY }, [k.code(failure.detail)]),
      );
  };
