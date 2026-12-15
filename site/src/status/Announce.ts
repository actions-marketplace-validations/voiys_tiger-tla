/**
 * Speaks a sentence through the shell's polite live region (`#ui-status`, STATUS_REGION_ID). A
 * `Command.Service`, so a test provides its own layer and a component's `update` stays pure:
 *
 *   $.run(Announce.make({ text: "Copied." }).pipe(Command.asNoop))
 *
 * The region is cleared first, so the same words twice in a row are read twice. Throws when the
 * document has no region (a wiring bug, never silent).
 */
import { Effect, Schema } from "effect";
import { Command, Component } from "effect/ui";

import { STATUS_REGION_ID } from "../ui/kit.ts";

let token = 0;

export class Announce extends Command.Service<Announce>()("tiger/status/Announce", {
  args: { text: Schema.String },
  success: Component.Noop,
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ text }: { readonly text: string }) =>
      Effect.sync(() => {
        const region = document.getElementById(STATUS_REGION_ID);
        if (region === null) throw new Error(`[status] Announce("${text}"): no #${STATUS_REGION_ID} live region in the document`);
        token += 1;
        const mine = token;
        region.textContent = "";
        window.setTimeout(() => {
          if (mine === token) region.textContent = text;
        }, 60);
        return Component.noop;
      }),
    ),
  );
}
