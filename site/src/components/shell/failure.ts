/**
 * The shell's failure boundary for pages and parts: what a page or a part shows in its place when its
 * code did not load, or it failed in its view or a Command (`failureFallback`, for a child's `fallback`),
 * and the Reload that loads the document again (`ReloadPage`). The runtime logs the cause.
 *
 *   SomePage(h, { key, props, fallback: failureFallback(h, Message.ClickedReload(), true) })
 *   ClickedReload: ($) => $.run(ReloadPage.make())
 */
import { Effect } from "effect";
import { Command, Component } from "effect/ui";
import type { Html } from "effect/ui/html";

import { describeFailure } from "../../ui/failure.ts";
import { kitFor } from "../ui/kit.ts";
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
    result._tag === "Failure" ? PartFailed(h, kitFor(h), { failure: describeFailure(result.cause), onReload, page }) : h.div.attrs({ "aria-busy": "true" });

