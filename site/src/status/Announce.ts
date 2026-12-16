/**
 * Speaks a sentence through the shell's polite live region (`#ui-status`, STATUS_REGION_ID). A
 * `Command.Service`, so a test provides its own layer and a component's `update` stays pure:
 *
 *   $.run(Announce.make({ text: "Copied." }).pipe(Command.asNoop))
 *
 * The region is cleared first, so the same words twice in a row are read twice. Throws when the
 * document has no region (a wiring bug, never silent).
 */
import { Effect, Ref, Schema } from "effect";
import { Command, Component } from "effect/ui";

import { STATUS_REGION_ID } from "../components/ui/kit/options.ts";


export class Announce extends Command.Service<Announce>()("tiger/status/Announce", {
  args: { text: Schema.String },
  success: Component.Noop,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      // The latest sentence wins: one cleared before its words land is not written over a newer one.
      const latest = yield* Ref.make(0);
      return ({ text }: { readonly text: string }) =>
        Effect.gen(function* () {
          const region = document.getElementById(STATUS_REGION_ID);
          if (region === null) throw new Error(`[status] Announce("${text}"): no #${STATUS_REGION_ID} live region in the document`);
          const mine = yield* Ref.updateAndGet(latest, (n) => n + 1);
          region.textContent = "";
          // A moment empty, so a screen reader hears the same words twice in a row.
          yield* Effect.sleep("60 millis");
          if ((yield* Ref.get(latest)) === mine) region.textContent = text;
          return Component.noop;
        });
    }),
  );
}
