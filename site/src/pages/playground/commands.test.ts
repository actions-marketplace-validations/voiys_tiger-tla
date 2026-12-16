/**
 * The playground's Commands that reach a service, run through their Layers over test services: `ReadLink`
 * over a memory Router, `CreateShare` over `ShareSource`.
 */
import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { Router } from "effect/ui";

import { SHARE_CREATE_FAILURE, ShareCreateError, ShareSource } from "../../data/ShareSource.ts";
import { AppRoute } from "../../routes.ts";
import { CreateShare, ReadLink } from "./commands.ts";
import { PlaygroundMessage as Msg } from "./messages.ts";
import { BAD_HASH_SPEC_MESSAGE, encodeHashSpec } from "./source.ts";

const readLinkAt = (url: string) =>
  Effect.runPromise(ReadLink.make().effect.pipe(Effect.provide(ReadLink.layer.pipe(Layer.provide(Router.memory({ routes: AppRoute, url }))))));

describe("ReadLink reads the hash from the Router's location", () => {
  const spec = { tla: "---- MODULE M ----\n====", cfg: "INIT Init", flags: { deadlock: false, symbolic: true, symmetry: false } };

  test("no hash is None", async () => {
    expect(await readLinkAt("/playground")).toEqual(Msg.ReadLink({ link: { _tag: "None" } }));
  });

  test("#preset= is the example's id", async () => {
    expect(await readLinkAt("/playground#preset=lease")).toEqual(Msg.ReadLink({ link: { _tag: "Preset", id: "lease" } }));
  });

  test("#spec= is the spec it carries", async () => {
    expect(await readLinkAt(`/playground#spec=${encodeHashSpec(spec)}`)).toEqual(Msg.ReadLink({ link: { _tag: "Spec", ...spec } }));
  });

  test("a #spec= that is not a spec is BadSpec with the reader's reason", async () => {
    expect(await readLinkAt("/playground#spec=!!!")).toEqual(Msg.ReadLink({ link: { _tag: "BadSpec", reason: BAD_HASH_SPEC_MESSAGE } }));
  });
});

describe("CreateShare makes the share through ShareSource", () => {
  const args = { title: "Mine", flags: { deadlock: true, symbolic: false, symmetry: false }, presetId: null, tla: "---- MODULE Mine ----\n====", cfg: "" };
  const run = (shares: Layer.Layer<ShareSource>) => Effect.runPromise(CreateShare.make(args).effect.pipe(Effect.provide(CreateShare.layer.pipe(Layer.provide(shares)))));

  test("a created share is CreatedShare with its id and link", async () => {
    const message = await run(ShareSource.memory([]));
    expect(message).toEqual(Msg.CreatedShare({ id: "mem_000001", url: "https://tiger-tla.test/p/mem_000001", title: "Mine" }));
  });

  test("a failure is FailedCreateShare with the reader's sentence, not the detail in its cause", async () => {
    const failing = Layer.succeed(ShareSource, {
      get: () => Effect.die("not used"),
      create: () => Effect.fail(new ShareCreateError({ message: SHARE_CREATE_FAILURE.tooBig, cause: new Error("Payload too large: spec (HTTP 413)") })),
    });
    expect(await run(failing)).toEqual(Msg.FailedCreateShare({ message: SHARE_CREATE_FAILURE.tooBig }));
  });
});
