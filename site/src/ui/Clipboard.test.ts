import { expect, test } from "bun:test";
import { Effect, Exit } from "effect";

import { Clipboard } from "./Clipboard.ts";

const write = (text: string) => Effect.gen(function* () {
  const clipboard = yield* Clipboard;
  yield* clipboard.writeText(text);
});

test("a test's clipboard keeps what it is given, or refuses with ClipboardUnavailable", async () => {
  const memory = Clipboard.memory();
  await Effect.runPromise(write("ttla Oversell.tla").pipe(Effect.provide(memory.layer)));
  expect(memory.written).toEqual(["ttla Oversell.tla"]);
  const refused = await Effect.runPromiseExit(write("x").pipe(Effect.provide(Clipboard.memory({ refuse: true }).layer)));
  expect(Exit.isFailure(refused) && JSON.stringify(refused.cause).includes("ClipboardUnavailable")).toBe(true);
});

test("the browser's clipboard fails as ClipboardUnavailable, with the reason, where there is none (Bun has no navigator.clipboard)", async () => {
  expect((globalThis.navigator as { clipboard?: unknown } | undefined)?.clipboard).toBeUndefined();
  const error = await Effect.runPromise(write("x").pipe(Effect.provide(Clipboard.layer), Effect.flip));
  expect(error._tag).toBe("ClipboardUnavailable");
  expect(error.reason).toContain("navigator.clipboard is unavailable");
});
