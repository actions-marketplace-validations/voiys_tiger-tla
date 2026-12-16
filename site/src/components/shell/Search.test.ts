/** The ⌘K search's update: a pick, a pick into a new tab (⌘/Ctrl+Enter, ⌘/Ctrl+click), a close. */
import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { Query } from "effect/ui";
import { Story } from "effect/ui/testing";

import { PresetLoadError, PresetSource } from "../../data/PresetSource.ts";
import { OpenInNewTab, PresetSearchItems, SearchEvents, SearchMessage, SearchNoDeps } from "./Search.ts";

const run = <A>(effect: Effect.Effect<A, never, import("effect").Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));
const CLI = "doc:reference/cli";

describe("Search", () => {
  test("a pick asks the App to go there; typing and a category are the Model's", () =>
    run(
      Effect.gen(function* () {
        const story = (yield* Story.make(SearchNoDeps, {})).loaded("learn", []).loaded("presets", []);
        story.send(SearchMessage.TypedSearch({ query: "cli" })).send(SearchMessage.ChoseCategory({ category: "docs" }));
        expect(story.model).toMatchObject({ query: "cli", category: "docs", pressedForNewTab: null });
        story.send(SearchMessage.PickedResult({ key: CLI })).emitted(SearchEvents.Picked({ href: "/docs/reference/cli" }));
      }),
    ));

  test("⌘/Ctrl+Enter opens the result in a new tab and keeps the search", () =>
    run(
      Effect.gen(function* () {
        const story = (yield* Story.make(SearchNoDeps, {})).loaded("learn", []).loaded("presets", []);
        story
          .send(SearchMessage.PickedResultInNewTab({ key: CLI }))
          .expectExact(OpenInNewTab.make({ href: "/docs/reference/cli" }))
          .resolve(OpenInNewTab, SearchMessage.CompletedOpenInNewTab());
      }),
    ));

  test("a ⌘/Ctrl press before the kit's pick makes that pick a new tab; a plain press does not", () =>
    run(
      Effect.gen(function* () {
        const story = (yield* Story.make(SearchNoDeps, {})).loaded("learn", []).loaded("presets", []);
        story
          .send(SearchMessage.PressedResult({ key: CLI, newTab: true }))
          .send(SearchMessage.PickedResult({ key: CLI }))
          .expectExact(OpenInNewTab.make({ href: "/docs/reference/cli" }))
          .resolve(OpenInNewTab, SearchMessage.CompletedOpenInNewTab());
        expect(story.model.pressedForNewTab).toBeNull();
        story.send(SearchMessage.PressedResult({ key: CLI, newTab: false })).send(SearchMessage.PickedResult({ key: CLI })).emitted(SearchEvents.Picked({ href: "/docs/reference/cli" }));
      }),
    ));

  test("a close request is passed up", () =>
    run(
      Effect.gen(function* () {
        const story = (yield* Story.make(SearchNoDeps, {})).loaded("learn", []).loaded("presets", []);
        story.send(SearchMessage.RequestedClose()).emitted(SearchEvents.Closed());
      }),
    ));

  test("the examples come from the root's PresetSource (the playground's catalog), not an import of its own", async () => {
    const catalog = {
      groups: [{ id: "start", label: "Start here" }],
      presets: [{ id: "lease-lock", group: "start", name: "Late save", note: "Two servers take turns.", deadlock: false, symbolic: false, symmetry: false, tla: "", cfg: "" }],
    };
    const items = await Effect.runPromise(PresetSearchItems.get({}).pipe(Effect.provide(Layer.merge(PresetSearchItems.layer.pipe(Layer.provide(PresetSource.memory(catalog))), Query.layer()))));
    expect(items.map((item) => [item.key, item.title, item.tag, item.href])).toEqual([["preset:lease-lock", "Late save", "Start here", "/playground?preset=lease-lock"]]);
    // The source's failure is the query's error, typed.
    const broken = PresetSource.fromCatalog(Effect.fail(new PresetLoadError({})));
    const failed = await Effect.runPromise(Effect.flip(PresetSearchItems.get({})).pipe(Effect.provide(Layer.merge(PresetSearchItems.layer.pipe(Layer.provide(broken)), Query.layer()))));
    expect(failed).toBeInstanceOf(PresetLoadError);
    expect(failed._tag === "PresetLoadError" && failed.message).toBe("The examples could not be loaded");
  });
});
