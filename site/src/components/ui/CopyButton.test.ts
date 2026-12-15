/** The copy button's messages and Commands (a Story: Commands are resolved by hand, no DOM). */
import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Component } from "effect/ui";
import { Story } from "effect/ui/testing";

import { Announce } from "../../status/Announce.ts";
import { COPIED_MESSAGE } from "../../ui/behaviors.ts";
import { CopyButton, CopyMessage, SelectCopyText, TIP_MS, WaitBeforeHidingTip, WriteClipboard, copyIdOf } from "./CopyButton.ts";

const props = { text: "brew install voiys/tap/tiger-tla", label: "Copy command: brew install voiys/tap/tiger-tla" };
const run = <A>(effect: Effect.Effect<A, never, import("effect").Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));

describe("CopyButton", () => {
  test("a press writes the clipboard; success shows Copied. for 2 s and says it once", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(CopyButton, props);
        story
          .send(CopyMessage.PressedCopy())
          .expectExact(WriteClipboard.make({ press: 1, text: props.text }))
          .resolve(WriteClipboard, CopyMessage.SucceededCopy({ press: 1 }))
          .expectExact(Announce.make({ text: COPIED_MESSAGE }), WaitBeforeHidingTip.make({ press: 1, millis: TIP_MS.done }));
        expect(story.model.tip).toEqual({ outcome: "done", text: COPIED_MESSAGE });
        story.resolve(Announce, Component.noop).resolve(WaitBeforeHidingTip, CopyMessage.ElapsedCopyTip({ press: 1 }));
        expect(story.model.tip).toBeNull();
      }),
    ));

  test("a refused clipboard selects the text, says how to copy, and keeps the tip for 4 s", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(CopyButton, props);
        story
          .send(CopyMessage.PressedCopy())
          .resolve(WriteClipboard, CopyMessage.FailedCopy({ press: 1, hint: "Not copied. The text is selected: press ⌘C." }))
          .expectExact(
            SelectCopyText.make({ id: copyIdOf(props.label) }),
            Announce.make({ text: "Not copied. The text is selected: press ⌘C." }),
            WaitBeforeHidingTip.make({ press: 1, millis: TIP_MS.manual }),
          );
        expect(story.model.tip?.outcome).toBe("manual");
        story
          .resolve(SelectCopyText, CopyMessage.CompletedSelectCopyText())
          .resolve(Announce, Component.noop)
          .resolve(WaitBeforeHidingTip, CopyMessage.ElapsedCopyTip({ press: 1 }));
        expect(story.model.tip).toBeNull();
      }),
    ));

  test("a timer from an earlier press never clears a newer tip", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(CopyButton, props);
        story.send(CopyMessage.PressedCopy()).resolve(WriteClipboard, CopyMessage.SucceededCopy({ press: 1 })).resolve(Announce, Component.noop);
        // The first tip's timer is still running when the reader presses again.
        story.keepPending(WaitBeforeHidingTip);
        story.send(CopyMessage.PressedCopy()).resolve(WriteClipboard, CopyMessage.SucceededCopy({ press: 2 })).resolve(Announce, Component.noop);
        story.resolve(WaitBeforeHidingTip, CopyMessage.ElapsedCopyTip({ press: 1 }));
        expect(story.model.tip?.outcome).toBe("done");
        story.resolve(WaitBeforeHidingTip, CopyMessage.ElapsedCopyTip({ press: 2 }));
        expect(story.model.tip).toBeNull();
      }),
    ));
});
